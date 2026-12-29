require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
const ffprobeStatic = require('ffprobe-static');
const { v4: uuidv4 } = require('uuid');
const { pipeline, env } = require('@xenova/transformers');
const wavefile = require('wavefile');
const { EdgeTTS } = require('node-edge-tts');
const googleTTS = require('google-tts-api');
const { spawn } = require('child_process');
const https = require('https');

const RunwayML = require('@runwayml/sdk');

// Disable local models to download from HuggingFace
env.allowLocalModels = false;

// Configure ffmpeg (fallback to system ffmpeg/ffprobe on Linux/Docker)
const ffmpegBin = ffmpegStatic || 'ffmpeg';
const ffprobeBin = (ffprobeStatic && ffprobeStatic.path) ? ffprobeStatic.path : 'ffprobe';
ffmpeg.setFfmpegPath(ffmpegBin);
ffmpeg.setFfprobePath(ffprobeBin);

const app = express();
const port = process.env.PORT || 8085;

app.get('/health', (req, res) => res.status(200).send('OK'));

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/output', express.static(path.join(__dirname, 'output')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const uploadDir = path.join(__dirname, 'uploads');
const outputDir = path.join(__dirname, 'output');
const tempDir = path.join(__dirname, 'temp');

// AI API Keys loaded from environment variables
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const KLING_API_KEY = process.env.KLING_API_KEY || "";
const HIGGSFIELD_API_ID = process.env.HIGGSFIELD_API_ID || "";
const HIGGSFIELD_API_SECRET = process.env.HIGGSFIELD_API_SECRET || "";
const MAGICLIGHT_API_ID = process.env.MAGICLIGHT_API_ID || "";
const MAGICLIGHT_API_KEY = process.env.MAGICLIGHT_API_KEY || "";
const RUNWAYML_API_KEY = process.env.RUNWAYML_API_KEY || "";
// Helper function to call Gemini with automatic model fallback
async function callGeminiWithFallback(prompt, useJsonMode = false, imageBase64 = null) {
    const modelsToTry = ['gemini-3.8-flash', 'gemini-2.5-flash'];
    let lastError = null;

    for (const model of modelsToTry) {
        try {
            const parts = [{ text: prompt }];
            if (imageBase64) {
                const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
                parts.unshift({
                    inline_data: {
                        mime_type: "image/jpeg",
                        data: base64Data
                    }
                });
            }
            const bodyPayload = { contents: [{ parts: parts }] };
            if (useJsonMode) {
                bodyPayload.generationConfig = { responseMimeType: "application/json" };
            }

            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload)
            });

            const data = await res.json();
            if (data.error) {
                lastError = data.error.message;
                console.log(`[Gemini Fallback] Model ${model} failed: ${lastError}`);
                continue; // Try next model in the array
            }
            
            console.log(`[Gemini Fallback] Success using model: ${model}`);
            return data;
        } catch (e) {
            lastError = e.message;
            console.log(`[Gemini Fallback] Network error for ${model}: ${lastError}`);
            continue;
        }
    }
    
    // If all models fail, throw the last error
    throw new Error(lastError || "All Gemini models are currently overloaded. Please try again later.");
}


// Initialize Runway SDK
const runwayClient = new RunwayML({ apiKey: RUNWAYML_API_KEY });

// Initialize required directories
[uploadDir, outputDir, tempDir].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ─── VIDEO HISTORY (persists across restarts) ──────────────────────────────
const historyFile = path.join(__dirname, 'output', 'history.json');
function loadHistory() {
    try { return JSON.parse(fs.readFileSync(historyFile, 'utf8')); } catch { return []; }
}
function saveHistory(history) {
    fs.writeFileSync(historyFile, JSON.stringify(history, null, 2));
}
function addToHistory(entry) {
    const history = loadHistory();
    history.unshift(entry); // newest first
    saveHistory(history.slice(0, 50)); // keep last 50 videos
}

// ─── CANCELLED JOBS SET ────────────────────────────────────────────────────
// Jobs in this set will be stopped gracefully as soon as processVideos checks it
const cancelledJobs = new Set();

// ─── STARTUP TEMP CLEANUP ─────────────────────────────────────────────────
// Delete temp files older than 24 hours to prevent disk bloat
function cleanupTempFiles() {
    try {
        const now = Date.now();
        const maxAge = 24 * 60 * 60 * 1000; // 24 hours in ms
        const files = fs.readdirSync(tempDir);
        let deleted = 0;
        files.forEach(file => {
            const filePath = path.join(tempDir, file);
            try {
                const stat = fs.statSync(filePath);
                if (now - stat.mtimeMs > maxAge) {
                    fs.unlinkSync(filePath);
                    deleted++;
                }
            } catch (e) { /* file already gone, skip */ }
        });
        if (deleted > 0) console.log(`[Cleanup] Deleted ${deleted} old temp files.`);
    } catch (e) {
        console.error('[Cleanup] Error during temp cleanup:', e.message);
    }
}
cleanupTempFiles(); // Run on startup
setInterval(cleanupTempFiles, 6 * 60 * 60 * 1000); // Run every 6 hours

// ─── RETRY HELPER ──────────────────────────────────────────────────────────
// Automatically retries a failed async operation up to maxRetries times
async function withRetry(fn, maxRetries = 3, delayMs = 2000, label = 'operation') {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (err) {
            if (attempt === maxRetries) throw err;
            console.warn(`[Retry] ${label} failed (attempt ${attempt}/${maxRetries}): ${err.message}. Retrying in ${delayMs}ms...`);
            await new Promise(r => setTimeout(r, delayMs * attempt)); // exponential backoff
        }
    }
}


const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`)
});

const upload = multer({
    storage,
    limits: { fileSize: 500 * 1024 * 1024, files: 20 }, // 500MB per file, max 20 files
    fileFilter: (req, file, cb) => {
        const allowed = /^(image|video)\//;
        if (allowed.test(file.mimetype)) cb(null, true);
        else cb(new Error('Only image and video files are allowed'), false);
    }
});

// ─── JOB QUEUE SYSTEM ─────────────────────────────────────────────────────────
// Prevents freezing when multiple tasks are submitted at once.
// Only MAX_CONCURRENT_JOBS run simultaneously; the rest wait in line.
let MAX_CONCURRENT_JOBS = 1; // Can be changed via /api/settings at runtime

const jobs = new Map();        // jobId → job state
const jobQueue = [];           // Array of { jobId, fn } waiting to run
let activeJobCount = 0;        // How many jobs are currently running

/**
 * Enqueue a job function. It will be called when a slot is free.
 * @param {string} jobId - The job's UUID
 * @param {Function} fn  - Async function that does the actual processing
 */
function enqueueJob(jobId, fn) {
    jobQueue.push({ jobId, fn });
    updateQueuePositions();
    drainQueue();
}

/** Update the queuePosition field for all waiting jobs */
function updateQueuePositions() {
    jobQueue.forEach((item, index) => {
        const job = jobs.get(item.jobId);
        if (job) {
            jobs.set(item.jobId, { 
                ...job,
                status: `Queued — position #${index + 1} (waiting for a free slot)`,
                progress: 0,
                queuePosition: index + 1
            });
        }
    });
}

/** Pull the next job off the queue and run it if a slot is free */
function drainQueue() {
    while (activeJobCount < MAX_CONCURRENT_JOBS && jobQueue.length > 0) {
        const { jobId, fn } = jobQueue.shift();
        activeJobCount++;
        updateQueuePositions(); // Recalculate positions after shift
        console.log(`[Queue] Starting job ${jobId}. Active: ${activeJobCount}/${MAX_CONCURRENT_JOBS}, Remaining in queue: ${jobQueue.length}`);
        fn(jobId)
            .catch(err => {
                console.error(`[Queue] Job ${jobId} failed:`, err);
                const job = jobs.get(jobId);
                if (job) jobs.set(jobId, { ...job, status: `Error: ${err.message}`, progress: 0 });
            })
            .finally(() => {
                activeJobCount--;
                console.log(`[Queue] Job ${jobId} finished. Active: ${activeJobCount}/${MAX_CONCURRENT_JOBS}`);
                drainQueue(); // Start the next queued job
            });
    }
}
// ──────────────────────────────────────────────────────────────────────────────

let transcriber = null;
let spellChecker = null;

async function loadAI() {
    if (!transcriber && process.env.SKIP_WHISPER !== 'true' && process.env.RENDER !== 'true') {
        try {
            console.log("Loading Whisper Model...");
            transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en');
            console.log("Whisper Model Loaded.");
        } catch (err) {
            console.warn("Whisper Model skipped:", err.message);
        }
    }
    if (!spellChecker) {
        console.log("Loading Spell Checker...");
        const { default: nspell } = await import('nspell');
        const { default: dictionary } = await import('dictionary-en');
        spellChecker = await new Promise((resolve, reject) => {
            if (typeof dictionary === 'function') {
                dictionary((err, dict) => {
                    if (err) return reject(err);
                    resolve(nspell(dict));
                });
            } else {
                resolve(nspell(dictionary.aff, dictionary.dic));
            }
        });
        console.log("Spell Checker Loaded.");
    }
}
loadAI(); // Background load

function formatTime(seconds) {
    const date = new Date(0);
    date.setMilliseconds(seconds * 1000);
    return date.toISOString().substr(11, 12).replace('.', ',');
}

function correctSentence(spell, sentence) {
    return sentence.replace(/\b[a-zA-Z]+\b/g, (word) => {
        if (spell.correct(word)) return word;
        const suggestions = spell.suggest(word);
        if (suggestions.length > 0) {
            const isCapitalized = word[0] === word[0].toUpperCase();
            let replacement = suggestions[0];
            return isCapitalized ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;
        }
        return word;
    });
}

function chunksToSRT(chunks, spell) {
    let srt = '';
    chunks.forEach((chunk, index) => {
        const start = formatTime(chunk.timestamp[0]);
        const end = formatTime(chunk.timestamp[1] || chunk.timestamp[0] + 2);
        
        const correctedText = correctSentence(spell, chunk.text.trim());
        
        srt += `${index + 1}\n${start} --> ${end}\n${correctedText}\n\n`;
    });
    return srt;
}

async function smartTrimVideo(inputPath, outputPath, updateLog) {
    return new Promise((resolve, reject) => {
        updateLog('Analyzing second-by-second for duplicate/silent scenes...');
        
        const analyzeProcess = spawn(ffmpegBin, [
            '-i', inputPath,
            '-af', 'silencedetect=noise=-35dB:d=0.5',
            '-f', 'null', '-'
        ]);

        let output = '';
        analyzeProcess.stderr.on('data', data => output += data.toString());
        
        analyzeProcess.on('close', async code => {
            const lines = output.split('\n');
            const silences = [];
            let currentStart = -1;

            lines.forEach(line => {
                if (line.includes('silence_start:')) {
                    currentStart = parseFloat(line.split('silence_start: ')[1]);
                } else if (line.includes('silence_end:') && currentStart !== -1) {
                    const end = parseFloat(line.split('silence_end: ')[1].split(' ')[0]);
                    silences.push({ start: currentStart, end: end });
                    currentStart = -1;
                }
            });

            ffmpeg.ffprobe(inputPath, (err, metadata) => {
                if (err) return reject(err);
                
                // Check if audio stream exists
                const hasAudio = metadata.streams.some(s => s.codec_type === 'audio');
                if (!hasAudio) {
                    fs.copyFileSync(inputPath, outputPath);
                    return resolve();
                }

                const duration = metadata.format.duration;
                let keepSegments = [];
                let lastEnd = 0;

                silences.forEach(s => {
                    if (s.start > lastEnd) {
                        keepSegments.push(`between(t,${lastEnd},${s.start})`);
                    }
                    lastEnd = s.end;
                });
                
                if (lastEnd < duration) {
                    keepSegments.push(`between(t,${lastEnd},${duration})`);
                }

                if (keepSegments.length === 0) {
                    fs.copyFileSync(inputPath, outputPath);
                    return resolve();
                }

                updateLog(`Removing ${silences.length} static/dead scenes...`);
                
                const selectFilter = keepSegments.join('+');
                
                ffmpeg(inputPath)
                    .videoFilters(`select='${selectFilter}',setpts=N/FRAME_RATE/TB`)
                    .audioFilters(`aselect='${selectFilter}',asetpts=N/SR/TB`)
                    .save(outputPath)
                    .on('end', resolve)
                    .on('error', reject);
            });
        });
    });
}

function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(dest);
        https.get(url, (response) => {
            response.pipe(file);
            file.on('finish', () => {
                file.close(resolve);
            });
        }).on('error', (err) => {
            fs.unlink(dest, () => {});
            reject(err);
        });
    });
}

app.post('/api/generate-ai', async (req, res) => {
    try {
        const { prompt } = req.body;
        const geminiKey = GEMINI_API_KEY;
        if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

        // Generate Script using Gemini with Fallback
        const scriptData = await callGeminiWithFallback(`Write a short, cinematic 1-sentence voiceover script for this idea: ${prompt}`, false);
        const script = scriptData.candidates?.[0]?.content?.parts?.[0]?.text || "A cinematic moment unfolds.";

        // Generate Image using Imagen 3 via Gemini Developer API
        // Fallback to text prompt if Imagen endpoint not accessible on their key
        let imageUrls = [];
        let imagenRatio = "16:9";
        if (req.body.aspectRatio) {
            const ratio = req.body.aspectRatio;
            if (ratio === '9:16') imagenRatio = '9:16';
            else if (ratio === '1:1') imagenRatio = '1:1';
            else if (ratio === '4:5') imagenRatio = '3:4'; // Closest supported by Imagen
        }
        
        try {
            let width = 1024, height = 576; // 16:9
            if (imagenRatio === '9:16') { width = 576; height = 1024; }
            else if (imagenRatio === '1:1') { width = 1024; height = 1024; }
            else if (imagenRatio === '3:4') { width = 768; height = 1024; }

            const seed = Math.floor(Math.random() * 1000000);
            const imgRes = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&seed=${seed}&nologo=true`);
            
            if (imgRes.ok) {
                const arrayBuffer = await imgRes.arrayBuffer();
                const fileName = `generated_${Date.now()}_0.jpg`;
                const filePath = path.join(uploadDir, fileName);
                fs.writeFileSync(filePath, Buffer.from(arrayBuffer));
                imageUrls.push(`/uploads/${fileName}`);
            }
        } catch (imgErr) {
            console.error('Image generation failed:', imgErr);
        }

        res.json({ script, imageUrls });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to generate AI assets' });
    }
});

app.post('/api/generate-music', async (req, res) => {
    try {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

        // entity=song is critical — without it, iTunes returns videos/podcasts with no previewUrl
        let searchQuery = encodeURIComponent(prompt);
        let itunesUrl = `https://itunes.apple.com/search?term=${searchQuery}&entity=song&limit=10`;
        
        let data = { results: [] };
        try {
            let itunesRes = await fetch(itunesUrl);
            data = await itunesRes.json();
        } catch (fetchErr) {
            console.error("iTunes fetch error:", fetchErr.message);
        }
        
        // If long prompt fails, try first 3 keywords
        if (!data.results || data.results.length === 0) {
            const keywords = prompt.split(' ').slice(0, 3).join(' ');
            searchQuery = encodeURIComponent(keywords);
            itunesUrl = `https://itunes.apple.com/search?term=${searchQuery}&entity=song&limit=10`;
            try {
                let itunesRes = await fetch(itunesUrl);
                data = await itunesRes.json();
            } catch (fetchErr) {
                console.error("iTunes second fetch error:", fetchErr.message);
            }
        }
        
        // Filter to only results with valid previewUrl
        const validResults = (data.results || []).filter(r => r.previewUrl);
        if (validResults.length > 0) {
            // Pick a RANDOM result so the same query returns different music each time
            const randomResult = validResults[Math.floor(Math.random() * validResults.length)];
            console.log(`[Music] Found "${randomResult.trackName}" by ${randomResult.artistName}`);
            res.json({ musicUrl: randomResult.previewUrl, trackName: randomResult.trackName, artistName: randomResult.artistName });
        } else {
            // Fallback to known-working Google Action sounds
            const fallbacks = [
                'https://actions.google.com/sounds/v1/alarms/beep_short.ogg',
                'https://actions.google.com/sounds/v1/cartoon/clang_and_wobble.ogg',
            ];
            res.json({ musicUrl: fallbacks[Math.floor(Math.random() * fallbacks.length)] });
        }
    } catch (err) {
        console.error("General Music Gen Error:", err);
        res.json({ musicUrl: 'https://actions.google.com/sounds/v1/alarms/beep_short.ogg' });
    }
});

const GEMINI_VOICE_PROFILES = {
    'gemini-mr-aarav': {
        geminiVoice: 'Puck',
        stylePrompt: 'Speak in an authentic, energetic 22-year-old Maharashtrian Indian male voice from Pune/Mumbai with natural Indian English or Marathi pronunciation and youthful enthusiasm.'
    },
    'gemini-mr-rohan': {
        geminiVoice: 'Achird',
        stylePrompt: 'Speak in a warm, friendly 26-year-old Maharashtrian Indian male voice with a natural, conversational Marathi-inflected Indian accent.'
    },
    'gemini-mr-aditya': {
        geminiVoice: 'Charon',
        stylePrompt: 'Speak in a crisp, confident 28-year-old Maharashtrian Indian male voice suited for modern commercial promos and tech narration, with clear Indian pronunciation.'
    },
    'gemini-mr-siddharth': {
        geminiVoice: 'Fenrir',
        stylePrompt: 'Speak in a rich, deep, authoritative 31-year-old Maharashtrian Indian male voice with cinematic storytelling presence and natural Indian diction.'
    },
    'gemini-mr-omkar': {
        geminiVoice: 'Orus',
        stylePrompt: 'Speak in a calm, grounded, mature 34-year-old Maharashtrian Indian male storyteller voice with clear Marathi-accented Indian English or Marathi flow.'
    }
};

/**
 * Synthesize speech to an MP3 file using Gemini TTS (for custom personas),
 * EdgeTTS, or google-tts-api fallback.
 */
async function synthesizeSpeech(text, voiceName, outputPath) {
    const cleanVoice = (voiceName && voiceName.trim()) ? voiceName.trim() : 'en-US-SteffanNeural';

    // 1. Custom Gemini TTS persona voices (e.g., Indian Maharashtrian young male voices)
    if (GEMINI_VOICE_PROFILES[cleanVoice] && GEMINI_API_KEY) {
        const profile = GEMINI_VOICE_PROFILES[cleanVoice];
        try {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${GEMINI_API_KEY}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: `${profile.stylePrompt}\n\nRead only the following line naturally without adding extra words:\n"${text}"` }] }],
                    generationConfig: {
                        responseModalities: ['AUDIO'],
                        speechConfig: {
                            voiceConfig: {
                                prebuiltVoiceConfig: { voiceName: profile.geminiVoice }
                            }
                        }
                    }
                })
            });
            const data = await res.json();
            const inlineData = data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
            if (inlineData?.data) {
                const pcmPath = `${outputPath}.pcm`;
                fs.writeFileSync(pcmPath, Buffer.from(inlineData.data, 'base64'));
                await new Promise((resolve, reject) => {
                    ffmpeg(pcmPath)
                        .inputOptions(['-f', 's16le', '-ar', '24000', '-ac', '1'])
                        .audioCodec('libmp3lame')
                        .audioBitrate('128k')
                        .save(outputPath)
                        .on('end', () => {
                            try { fs.unlinkSync(pcmPath); } catch (_) {}
                            resolve();
                        })
                        .on('error', (err) => {
                            try { fs.unlinkSync(pcmPath); } catch (_) {}
                            reject(err);
                        });
                });
                return;
            }
            console.warn(`[TTS] Gemini TTS returned no audio for ${cleanVoice}:`, data.error?.message || 'empty response');
        } catch (geminiErr) {
            console.warn(`[TTS] Gemini TTS failed (${geminiErr.message}), falling back...`);
        }
    }

    const hasDevanagari = /[\u0900-\u097F]/.test(text);
    const edgeVoice = cleanVoice.startsWith('gemini-mr-')
        ? (hasDevanagari ? 'mr-IN-ManoharNeural' : 'en-IN-PrabhatNeural')
        : cleanVoice;
    const parts = edgeVoice.split('-');
    const edgeLang = parts.length >= 2 ? `${parts[0]}-${parts[1]}` : 'en-US';
    const googleLang = cleanVoice.startsWith('gemini-mr-')
        ? (hasDevanagari ? 'mr' : 'en')
        : (cleanVoice.startsWith('zh-') ? 'zh-CN' : (parts[0] || 'en'));

    try {
        const tts = new EdgeTTS({
            voice: edgeVoice,
            lang: edgeLang,
            outputFormat: 'audio-24khz-48kbitrate-mono-mp3'
        });
        await tts.ttsPromise(text, outputPath);
        return;
    } catch (edgeErr) {
        console.warn(`[TTS] EdgeTTS failed (${edgeErr.message}), falling back to Google TTS (${googleLang})...`);
    }

    const results = await googleTTS.getAllAudioBase64(text, {
        lang: googleLang,
        slow: false,
        host: 'https://translate.google.com',
        timeout: 15000
    });
    const buffers = results.map(item => Buffer.from(item.base64, 'base64'));
    fs.writeFileSync(outputPath, Buffer.concat(buffers));
}

app.post('/api/test-voice', async (req, res) => {
    try {
        const { text, voiceName } = req.body;
        if (!text || !voiceName) return res.status(400).json({ error: 'Missing text or voiceName' });

        const audioPath = path.join(outputDir, `test_voice_${Date.now()}.mp3`);
        await synthesizeSpeech(text, voiceName, audioPath);

        const fileName = path.basename(audioPath);
        res.json({ audioUrl: `/output/${fileName}` });
    } catch (error) {
        console.error('[Test Voice Error]', error);
        res.status(500).json({ error: `Failed to test voice: ${error.message}` });
    }
});

app.post('/api/process', upload.array('videos'), async (req, res) => {
    try {
        const isAutoPilotReq = req.body.isAutoPilot === 'true';
        // Allow processing if: files uploaded, OR autopilot, OR groups have voiceover scripts (master prompt)
        const hasGroupScenes = (() => { try { const g = JSON.parse(req.body.groupMapping || '[]'); return g.length > 0 && g.some(s => s.script); } catch { return false; } })();
        if (!isAutoPilotReq && !hasGroupScenes && (!req.files || req.files.length === 0)) return res.status(400).json({ error: 'No files provided' });

        const jobId = uuidv4();
        
        const filesData = req.files.map((f) => ({
            path: f.path,
            mimetype: f.mimetype
        }));
        
        const videoEngine = req.body.videoEngine || 'runwayml';
        const aspectRatio = req.body.aspectRatio || '16:9';
        const voiceName = req.body.voiceName || 'en-US-ChristopherNeural';
        const backgroundMusicUrl = req.body.backgroundMusicUrl || null;
        const musicVolume = parseFloat(req.body.musicVolume || '0.5');

        // Subtitle style options
        const subtitleOptions = {
            enabled: req.body.subtitlesEnabled !== 'false',
            size: parseInt(req.body.subtitleSize || '24'),
            position: req.body.subtitlePosition || 'bottom',
            color: req.body.subtitleColor || 'white'
        };
        
        let groups = [];
        if (req.body.groupMapping) {
            try {
                groups = JSON.parse(req.body.groupMapping);
            } catch(e) {
                console.error("Failed to parse groupMapping", e);
            }
        }
        if (groups.length === 0) {
            for (let i = 0; i < filesData.length; i++) {
                groups.push({
                    id: `group_${i}`,
                    prompt: req.body[`prompts_${i}`] || '',
                    script: req.body[`scripts_${i}`] || '',
                    voiceName: '',
                    speed: 1.0,
                    fileIndices: [i]
                });
            }
        }
        const isAutoPilot = req.body.isAutoPilot === 'true';
        
        jobs.set(jobId, { status: 'Queued — waiting for a free slot...', progress: 0, warnings: [], queuePosition: jobQueue.length + 1 });
        
        enqueueJob(jobId, async (jId) => {
            await processVideos(jId, filesData, videoEngine, aspectRatio, voiceName, groups, backgroundMusicUrl, isAutoPilot, subtitleOptions, musicVolume);
        });

        res.json({ jobId });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to start processing' });
    }
});


app.get('/api/status/:jobId', (req, res) => {
    const job = jobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    res.json({ ...job, totalQueued: jobQueue.length, activeJobs: activeJobCount });
});

// ─── CANCEL JOB ────────────────────────────────────────────────────────────
app.post('/api/cancel/:jobId', (req, res) => {
    const jobId = req.params.jobId;
    const job = jobs.get(jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    
    // Mark as cancelled — processVideos checks this flag and exits cleanly
    cancelledJobs.add(jobId);
    
    // Also remove from queue if still waiting
    const queueIndex = jobQueue.findIndex(j => j.jobId === jobId);
    if (queueIndex !== -1) {
        jobQueue.splice(queueIndex, 1);
        updateQueuePositions();
        activeJobCount = Math.max(0, activeJobCount - 0); // queue job never started
    }
    
    jobs.set(jobId, { ...job, status: 'cancelled', progress: 0 });
    console.log(`[Queue] Job ${jobId} cancelled by user.`);
    res.json({ success: true, message: 'Job cancelled' });
});

// ─── VIDEO HISTORY ─────────────────────────────────────────────────────────
app.get('/api/history', (req, res) => {
    res.json(loadHistory());
});

app.delete('/api/history/:filename', (req, res) => {
    try {
        const filename = path.basename(req.params.filename); // Sanitize: strip path traversal
        // Remove from history JSON
        const history = loadHistory().filter(v => v.filename !== filename);
        saveHistory(history);
        // Delete the actual video file
        const filePath = path.join(outputDir, filename);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ─── SETTINGS ENDPOINT ────────────────────────────────────────────────────────
app.post('/api/settings', (req, res) => {
    try {
        const { maxConcurrentJobs } = req.body;
        if (maxConcurrentJobs !== undefined) {
            const val = parseInt(maxConcurrentJobs);
            if (val >= 1 && val <= 4) {
                MAX_CONCURRENT_JOBS = val;
                console.log(`[Settings] MAX_CONCURRENT_JOBS updated to ${val}`);
                drainQueue(); // Immediately start any queued jobs if slots opened up
            }
        }
        res.json({ success: true, maxConcurrentJobs: MAX_CONCURRENT_JOBS });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

async function retimeVideo(inputPath, outputPath, targetDuration) {
    return new Promise((resolve, reject) => {

        ffmpeg.ffprobe(inputPath, (err, metadata) => {
            if (err || !metadata.format.duration) {
                // Fallback copy if error
                fs.copyFileSync(inputPath, outputPath);
                return resolve();
            }
            
            const origDuration = parseFloat(metadata.format.duration);
            if (Math.abs(origDuration - targetDuration) < 0.5) {
                // Close enough
                fs.copyFileSync(inputPath, outputPath);
                return resolve();
            }
            
            if (origDuration > targetDuration) {
                // Trim video
                ffmpeg(inputPath)
                    .setDuration(targetDuration)
                    .videoCodec('libx264')
                    .outputOptions(['-c:a copy'])
                    .save(outputPath)
                    .on('end', resolve)
                    .on('error', reject);
            } else {
                // Video is shorter. Loop it.
                ffmpeg(inputPath)
                    .inputOptions(['-stream_loop', '-1'])
                    .setDuration(targetDuration)
                    .videoCodec('libx264')
                    .outputOptions(['-c:a copy'])
                    .save(outputPath)
                    .on('end', resolve)
                    .on('error', reject);
            }
        });
    });
}

async function parseGroupInstruction(instruction) {
    if (!instruction || instruction.trim().length === 0) {
        return { visualPrompt: "", voiceoverScript: "", cameraMotion: "none", editing: "none" };
    }
    const prompt = `
    You are an AI parsing engine for a video editor. The user has provided the following instruction for a video clip:
    "${instruction}"
    
    Parse this instruction into the following JSON format:
    {
        "visualPrompt": "The complete prompt for the AI video engine. Keep visual descriptions, camera instructions, and requests for text/subtitles. ONLY remove voiceover scripts, generic video filters like black_and_white, and background music requests.",
        "voiceoverScript": "The exact text to be spoken by a narrator. If none specified, return an empty string.",
        "cameraMotion": "One of: 'zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down', 'none'. If not specified, return 'none'.",
        "editing": "One of: 'black_and_white', 'vignette', 'high_contrast', 'none'. If not specified, return 'none'.",
        "musicPrompt": "Description of background music to generate (e.g., 'cinematic drum beat', 'lofi hip hop'). If none requested, return an empty string."
    }
    Return ONLY valid JSON without markdown formatting.
    `;
    
    try {
        const data = await callGeminiWithFallback(prompt, false);
        let rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
        return JSON.parse(rawText);
    } catch (err) {
        console.error("Failed to parse instruction:", err);
        return { visualPrompt: instruction, voiceoverScript: "", cameraMotion: "none", editing: "none" };
    }
}

app.post('/api/autopilot-breakdown', async (req, res) => {
    try {
        const { script } = req.body;
        if (!script) return res.status(400).json({ error: 'Missing script' });
        
        const prompt = `
        You are an AI Video Director. Your job is to break down the following long-form script or topic into an array of scenes for an automated video generator.
        Break the text into logical chunks (approx 1-2 sentences per scene).
        For each scene, provide:
        - "voiceoverScript": the exact words the narrator will say.
        - "visualPrompt": a descriptive prompt for the AI video generator explaining what should be on screen. Include camera motion if necessary.

        Script:
        "${script.substring(0, 5000)}" // Truncating for safety

        Return ONLY a JSON array of objects. Example:
        [
            { "voiceoverScript": "Welcome to our video.", "visualPrompt": "A wide cinematic shot of a beautiful landscape." },
            { "voiceoverScript": "Today we discuss AI.", "visualPrompt": "A glowing brain made of digital code, panning right." }
        ]
        `;

        const data = await callGeminiWithFallback(prompt, false);
        let rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
        rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
        const scenes = JSON.parse(rawText);

        res.json({ scenes });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to breakdown script' });
    }
});

// ─── AI SCRIPT WRITER ENDPOINT ───────────────────────────────────────────────
app.post('/api/write-script', async (req, res) => {
    try {
        const { topic, language, tone, duration } = req.body;
        if (!topic) return res.status(400).json({ error: 'Missing topic' });

        const durationMap = { '30s': '3-4', '60s': '6-7', '2min': '12-14', '5min': '25-30' };
        const sceneCount = durationMap[duration] || '6-7';

        const prompt = `You are an expert video scriptwriter.

Write a complete video script about: "${topic}"

Requirements:
- Language: ${language || 'English'} — write ALL text (voiceover and visual prompts) in ${language || 'English'}
- Tone: ${tone || 'Professional'}
- Number of scenes: ${sceneCount}
- Each scene should be 5-15 seconds long when read aloud

For each scene provide:
1. "voiceoverScript": The exact words the narrator says. Natural, engaging, NOT too long.
2. "visualPrompt": A highly descriptive AI image generation prompt describing exactly what should be shown on screen — be specific about setting, lighting, mood, style (e.g. cinematic, drone shot, close-up, etc.)
3. "sceneTitle": A 2-5 word title for this scene

Return ONLY valid JSON array. Example:
[
    { "sceneTitle": "Introduction", "voiceoverScript": "...", "visualPrompt": "..." },
    { "sceneTitle": "Main Point", "voiceoverScript": "...", "visualPrompt": "..." }
]`;

        const data = await callGeminiWithFallback(prompt, false);
        let rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
        rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
        const scenes = JSON.parse(rawText);

        res.json({ scenes });
    } catch (err) {
        console.error('[Script Writer]', err);
        res.status(500).json({ error: 'Failed to write script: ' + err.message });
    }
});

// ─── THUMBNAIL GENERATOR ENDPOINT ────────────────────────────────────────────
app.post('/api/generate-thumbnail', async (req, res) => {
    try {
        const { title, style } = req.body;
        if (!title) return res.status(400).json({ error: 'Missing title' });

        const styleMap = {
            youtube: 'YouTube thumbnail style, bold text overlay area, bright colors, high contrast, eye-catching',
            cinematic: 'Cinematic movie poster style, dramatic lighting, epic composition',
            minimal: 'Clean minimal design, white space, elegant typography area, modern',
            news: 'Breaking news style, professional, bold, serious'
        };
        const styleHint = styleMap[style] || styleMap.youtube;

        const prompt = `${styleHint}, thumbnail for a video titled "${title}", no text visible, 16:9 aspect ratio, professional quality, 4K`;
        const seed = Math.floor(Math.random() * 1000000);
        const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1280&height=720&seed=${seed}&nologo=true`;

        const imgRes = await fetch(imgUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        });
        if (!imgRes.ok) return res.status(500).json({ error: 'Image generation failed' });

        const arrayBuffer = await imgRes.arrayBuffer();
        const fileName = `thumb_${Date.now()}.jpg`;
        const filePath = path.join(outputDir, fileName);
        fs.writeFileSync(filePath, Buffer.from(arrayBuffer));

        res.json({ thumbnailUrl: `/output/${fileName}`, filename: fileName });
    } catch (err) {
        console.error('[Thumbnail]', err);
        res.status(500).json({ error: 'Failed to generate thumbnail: ' + err.message });
    }
});

// ─── UNIFIED PROMPT PARSER ENDPOINT ──────────────────────────────────────────
// Takes a single master prompt and uses Gemini to parse it into structured
// scenes, character-to-voice mapping, soundtrack, and subtitle preferences.
app.post('/api/parse-prompt', async (req, res) => {
    try {
        const { masterPrompt } = req.body;
        if (!masterPrompt || !masterPrompt.trim()) {
            return res.status(400).json({ error: 'Master prompt is required' });
        }

        const systemPrompt = `You are a video production director AI. The user will give you a detailed prompt describing a video they want to create. Your job is to parse it into structured scene-by-scene instructions.

RULES:
1. Break the prompt into individual scenes.
2. For each scene, extract:
   - "sceneTitle": A 2-5 word title
   - "dialogues": Array of spoken turns in this scene: [{"character": "Name", "line": "exact words"}]. If multiple characters speak in one scene, include all of them in order!
   - "voiceoverScript": Combined narration text for this scene. If the user wrote dialog in quotes, use that. If not, write natural narration based on the scene.
   - "visualPrompt": A detailed image/video generation prompt describing what should be shown (camera angle, lighting, mood, setting, action)
   - "character": The name or role of who is speaking (e.g. "Narrator", "Hero", "Girl", "Villain", "Old Man"). Use "Narrator" for generic narration.
   - "voiceGender": "male" or "female" based on the character
   - "voiceTone": One of: "professional", "energetic", "deep", "warm", "calm", "expressive", "cheerful", "bright", "elegant" — pick what fits
   - "duration": Estimated seconds for this scene (5-15)
3. Build a "characterVoiceMap" object that maps each unique character name to a consistent voice ID. Use these voices:
   Indian Maharashtrian Young Male (Age 20-35): gemini-mr-aarav (22, energetic), gemini-mr-rohan (26, warm/friendly), gemini-mr-aditya (28, crisp/confident), gemini-mr-siddharth (31, deep/cinematic), gemini-mr-omkar (34, calm storyteller)
   Male voices: en-US-ChristopherNeural (professional), en-US-GuyNeural (energetic), en-US-EricNeural (deep), en-US-RogerNeural (confident), en-US-AndrewNeural (warm), en-GB-RyanNeural (sophisticated), en-GB-ThomasNeural (calm), en-AU-WilliamNeural (friendly)
   Female voices: en-US-JennyNeural (clear), en-US-AriaNeural (expressive), en-US-AnaNeural (cheerful), en-US-MichelleNeural (professional), en-GB-SoniaNeural (bright), en-GB-MiaNeural (elegant), en-AU-NatashaNeural (friendly)
   Pick the voice that best matches the character's gender and tone. The SAME character must ALWAYS get the SAME voice across all scenes — do NOT change it unless the prompt explicitly says to change voice.
4. Extract soundtrack info:
   - "soundtrackMood": A short phrase describing the background music mood (e.g. "epic cinematic orchestral", "calm piano", "upbeat electronic"). If no music mentioned, use "cinematic ambient".
5. Extract subtitle preferences:
   - "subtitlesEnabled": true/false (default true)
   - "subtitleColor": "white", "yellow", "cyan", or "black" (default "white"). Look for color mentions in prompt.
   - "subtitlePosition": "bottom", "center", or "top" (default "bottom")

Return ONLY valid JSON in this exact format:
{
  "scenes": [
    {
      "sceneTitle": "...",
      "voiceoverScript": "...",
      "visualPrompt": "...",
      "character": "Narrator",
      "voiceGender": "male",
      "voiceTone": "professional",
      "duration": 7
    }
  ],
  "characterVoiceMap": {
    "Narrator": "en-US-ChristopherNeural"
  },
  "soundtrackMood": "epic cinematic orchestral",
  "subtitles": {
    "enabled": true,
    "color": "white",
    "position": "bottom"
  }
}`;

        const data = await callGeminiWithFallback(
            systemPrompt + '\n\nUser prompt:\n' + masterPrompt,
            false
        );
        let rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
        
        const parsed = JSON.parse(rawText);
        console.log(`[Parse Prompt] Parsed ${parsed.scenes?.length || 0} scenes, ${Object.keys(parsed.characterVoiceMap || {}).length} characters`);
        
        res.json(parsed);
    } catch (err) {
        console.error('[Parse Prompt]', err);
        res.status(500).json({ error: 'Failed to parse prompt: ' + err.message });
    }
});


async function processVideos(jobId, files, videoEngine, aspectRatio, voiceName, groups, backgroundMusicUrl, isAutoPilot = false, subtitleOptions = {}, musicVolume = 0.5) {

    // Helper: check if user cancelled this job
    const isCancelled = () => cancelledJobs.has(jobId);


    const update = (progress, msg, warningsList = undefined) => {
        if (jobs.has(jobId)) {
            const jobData = jobs.get(jobId);
            jobs.set(jobId, { 
                status: msg, 
                progress: progress, 
                warnings: warningsList !== undefined ? warningsList : jobData.warnings,
                result: jobData.result,
                sceneDetail: msg // granular step shown in UI
            });
            console.log(`[Job ${jobId}] ${progress}% - ${msg}`);
        }
    };
    
    let currentWarnings = [];

    
    let targetW, targetH;
    switch(aspectRatio) {
        case '9:16': targetW = 1080; targetH = 1920; break;
        case '1:1': targetW = 1080; targetH = 1080; break;
        case '4:5': targetW = 1080; targetH = 1350; break;
        case '16:9': default: targetW = 1920; targetH = 1080; break;
    }
    
    const scaleFilter = `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:black`;

    try {
        await loadAI();

        const processedClips = [];
        for (let g = 0; g < groups.length; g++) {
            // Check if user cancelled the job
            if (isCancelled()) {
                console.log(`[Job ${jobId}] Cancelled by user at group ${g + 1}.`);
                update(0, 'Cancelled by user.');
                cancelledJobs.delete(jobId);
                return;
            }

            update(10 + Math.round((g / groups.length) * 40), `Scene ${g + 1}/${groups.length} — Parsing AI instructions...`);
            
            const group = groups[g];
            
            const parsed = await withRetry(
                () => parseGroupInstruction(group.prompt),
                3, 2000, `parseGroupInstruction(group ${g + 1})`
            );
            
            const script = parsed.voiceoverScript || group.script;
            const prompt = parsed.visualPrompt || group.prompt;
            const cameraMotion = parsed.cameraMotion;
            const editing = parsed.editing;
            const musicPrompt = parsed.musicPrompt;
            
            if (musicPrompt && !backgroundMusicUrl) {
                update(10 + Math.round((g / groups.length) * 40), `Generating AI music based on instruction: "${musicPrompt}"...`);
                try {
                    // entity=song is critical — without it iTunes returns videos with no previewUrl
                    let searchQuery = encodeURIComponent(musicPrompt);
                    let itunesUrl = `https://itunes.apple.com/search?term=${searchQuery}&entity=song&limit=10`;
                    let data = { results: [] };
                    try {
                        let itunesRes = await fetch(itunesUrl);
                        data = await itunesRes.json();
                    } catch(e) { console.error('iTunes fetch error:', e.message); }
                    
                    if (!data.results || data.results.length === 0) {
                        const keywords = musicPrompt.split(' ').slice(0, 3).join(' ');
                        searchQuery = encodeURIComponent(keywords);
                        itunesUrl = `https://itunes.apple.com/search?term=${searchQuery}&entity=song&limit=10`;
                        try {
                            let itunesRes = await fetch(itunesUrl);
                            data = await itunesRes.json();
                        } catch(e) { console.error('iTunes second fetch error:', e.message); }
                    }
                    
                    // Filter to only results with a valid audio previewUrl
                    const validResults = (data.results || []).filter(r => r.previewUrl);
                    if (validResults.length > 0) {
                        // Pick randomly so same prompt doesn't always yield same track
                        const randomResult = validResults[Math.floor(Math.random() * validResults.length)];
                        console.log(`[Timeline Music] Using "${randomResult.trackName}" by ${randomResult.artistName}`);
                        backgroundMusicUrl = randomResult.previewUrl;
                    } else {
                        const fallbacks = [
                            'https://actions.google.com/sounds/v1/alarms/beep_short.ogg',
                            'https://actions.google.com/sounds/v1/cartoon/clang_and_wobble.ogg',
                        ];
                        backgroundMusicUrl = fallbacks[Math.floor(Math.random() * fallbacks.length)];
                    }
                } catch(err) {
                    console.error("iTunes timeline music error:", err);
                    backgroundMusicUrl = 'https://actions.google.com/sounds/v1/alarms/beep_short.ogg';
                }
            }
            
            // Generate TTS for the group
            let audioPath = null;
            let targetGroupDuration = null;
            const userRequestedDuration = parseInt(group.duration) || 0; // User's explicit duration choice
            
            const dialoguesList = Array.isArray(group.dialogues) && group.dialogues.length > 0
                ? group.dialogues.filter(d => d && (d.line || '').trim())
                : [];

            if (dialoguesList.length > 1) {
                try {
                    const partPaths = [];
                    for (let dIdx = 0; dIdx < dialoguesList.length; dIdx++) {
                        const dlg = dialoguesList[dIdx];
                        const partOut = path.join(tempDir, `tts_${jobId}_g${g}_d${dIdx}.mp3`);
                        const dlgVoice = (dlg.voiceName && dlg.voiceName.trim()) ? dlg.voiceName : ((group.voiceName && group.voiceName.trim()) ? group.voiceName : voiceName);
                        await synthesizeSpeech(dlg.line.trim(), dlgVoice, partOut);
                        partPaths.push(partOut);
                    }
                    audioPath = path.join(tempDir, `tts_${jobId}_g${g}.mp3`);
                    const listFile = path.join(tempDir, `tts_concat_${jobId}_g${g}.txt`);
                    fs.writeFileSync(listFile, partPaths.map(p => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
                    await new Promise((resolve, reject) => {
                        ffmpeg()
                            .input(listFile)
                            .inputOptions(['-f', 'concat', '-safe', '0'])
                            .audioCodec('libmp3lame')
                            .save(audioPath)
                            .on('end', resolve)
                            .on('error', reject);
                    });
                } catch (multiErr) {
                    console.warn('[Multi-Character TTS]', multiErr.message);
                }
            } else if (script) {
                try {
                    let cleanScript = script.replace(/^(Voiceover|Voice over|Narrator|Audio|Speaker)[\s]*:[\s]*/i, '').trim();
                    audioPath = path.join(tempDir, `tts_${jobId}_g${g}.mp3`);
                    
                    // Use per-scene voice if set, otherwise fall back to global voice
                    const sceneVoice = (dialoguesList[0]?.voiceName && dialoguesList[0].voiceName.trim())
                        ? dialoguesList[0].voiceName
                        : ((group.voiceName && group.voiceName.trim()) ? group.voiceName : voiceName);
                    await synthesizeSpeech(cleanScript, sceneVoice, audioPath);
                } catch (e) { /* handled below */ }
            }

            if (audioPath && fs.existsSync(audioPath)) {
                try {
                    
                    // Get TTS audio duration
                    let ttsDuration = 0;
                    await new Promise((resolve) => {
                        ffmpeg.ffprobe(audioPath, (err, metadata) => {
                            if (!err && metadata.format.duration) {
                                ttsDuration = Math.ceil(metadata.format.duration) + 1;
                            }
                            resolve();
                        });
                    });

                    // DURATION ENFORCEMENT: User's duration is the hard cap
                    if (userRequestedDuration > 0) {
                        targetGroupDuration = userRequestedDuration;
                        // If TTS audio is longer than user's requested duration, TRIM the audio
                        if (ttsDuration > userRequestedDuration) {
                            console.log(`[Duration] TTS is ${ttsDuration}s but user wants ${userRequestedDuration}s — trimming audio`);
                            const trimmedAudioPath = path.join(tempDir, `tts_trimmed_${jobId}_g${g}.mp3`);
                            await new Promise((resolve, reject) => {
                                ffmpeg(audioPath)
                                    .setDuration(userRequestedDuration - 0.5) // Leave 0.5s buffer
                                    .audioCodec('copy')
                                    .save(trimmedAudioPath)
                                    .on('end', resolve)
                                    .on('error', reject);
                            });
                            audioPath = trimmedAudioPath;
                        }
                    } else {
                        // No user duration set — use TTS duration as guide
                        targetGroupDuration = ttsDuration || null;
                    }
                } catch (err) {
                    console.error('TTS Failed', err);
                }
            }

            // If user set duration but no TTS, use their duration
            if (!targetGroupDuration && userRequestedDuration > 0) {
                targetGroupDuration = userRequestedDuration;
            }
            
            const groupNormFiles = [];
            
            if (isAutoPilot || group.fileIndices.length === 0) {
                const normPath = path.join(tempDir, `norm_${jobId}_g${g}_auto.mp4`);
                const clipDuration = userRequestedDuration || targetGroupDuration || 5;
                
                update(10 + Math.round((g / groups.length) * 40), `Generating AI Visuals for Scene ${g + 1}...`);
                
                // Try to generate an AI image from the visual prompt using Pollinations
                let aiImagePath = null;
                const visualPromptText = prompt || group.prompt || 'cinematic landscape';
                try {
                    const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(visualPromptText)}?width=${targetW}&height=${targetH}&nologo=true`;
                    const imgRes = await fetch(imgUrl);
                    if (imgRes.ok) {
                        aiImagePath = path.join(tempDir, `ai_img_${jobId}_g${g}.jpg`);
                        const imgBuffer = Buffer.from(await imgRes.arrayBuffer());
                        fs.writeFileSync(aiImagePath, imgBuffer);
                        console.log(`[AutoPilot] Generated AI image for scene ${g + 1}: ${visualPromptText.substring(0, 60)}...`);
                    }
                } catch (imgErr) {
                    console.warn(`[AutoPilot] AI image generation failed for scene ${g + 1}:`, imgErr.message);
                }

                if (aiImagePath && fs.existsSync(aiImagePath)) {
                    // Use the AI-generated image with Ken Burns animation
                    const durationFrames = clipDuration * 30;
                    const motionFilter = `zoompan=z='min(zoom+0.0015,1.5)':d=${durationFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}`;
                    await new Promise((resolve, reject) => {
                        ffmpeg(aiImagePath)
                            .inputOptions(['-loop 1'])
                            .duration(clipDuration)
                            .videoFilters([
                                `scale=3840:-1`,
                                motionFilter,
                                `eq=contrast=1.1:brightness=-0.01:saturation=1.05`,
                                scaleFilter
                            ])
                            .videoCodec('libx264')
                            .fps(30)
                            .outputOptions(['-pix_fmt', 'yuv420p', '-an'])
                            .save(normPath).on('end', resolve).on('error', reject);
                    });
                } else {
                    // Fallback: dark placeholder with text overlay
                    const safeTitle = (group.prompt || 'Scene').replace(/'/g, "\\'").substring(0, 40);
                    await new Promise((resolve, reject) => {
                        ffmpeg()
                            .input(`color=c=0x1a1a2e:s=${targetW}x${targetH}:d=${clipDuration}`)
                            .inputFormat('lavfi')
                            .videoFilters([
                                `drawtext=text='${safeTitle}':fontsize=36:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2:alpha=0.5`,
                                `vignette=PI/4`
                            ])
                            .videoCodec('libx264')
                            .fps(30)
                            .outputOptions(['-pix_fmt', 'yuv420p', '-an'])
                            .save(normPath).on('end', resolve).on('error', reject);
                    });
                }
                groupNormFiles.push(normPath);
            } else {
                for (let fi = 0; fi < group.fileIndices.length; fi++) {
                    const i = group.fileIndices[fi];
                    const file = files[i];
                    const name = file.path.toLowerCase();
                    const type = file.mimetype || '';
                    const isImage = type.startsWith('image/') || name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.png');
                    const normPath = path.join(tempDir, `norm_${jobId}_g${g}_f${i}.mp4`);
                    
                    let clipDuration = userRequestedDuration || targetGroupDuration || 5; // User's duration takes priority
                    
                    if (isImage) {
                        async function runCinematicFallback() {
                            update(10 + Math.round((g / groups.length) * 40), `Cinematic animation for image ${i + 1} (${clipDuration}s)...`, currentWarnings);
                            const durationFrames = clipDuration * 30;
                            
                            // Multi-motion zoompan: chain zoom + pan to fill full duration with visible motion
                            // Speed is calculated based on duration so the animation always fills exactly
                            const zoomSpeed = Math.max(0.0008, 0.004 / Math.max(clipDuration, 1)); // Slower zoom for longer clips
                            const panSpeed = Math.max(0.3, 150 / Math.max(durationFrames, 1)); // Slower pan for longer clips
                            // Build motion filter based on cameraMotion type
                            // All zoompan speeds scale with duration so motion fills the entire clip
                            let selectedMotion;
                            if (cameraMotion === 'pan_left') {
                                selectedMotion = `zoompan=z='1.15':d=${durationFrames}:x='iw*0.15*(1-on/${durationFrames})':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}`;
                            } else if (cameraMotion === 'pan_right') {
                                selectedMotion = `zoompan=z='1.15':d=${durationFrames}:x='iw*0.15*on/${durationFrames}':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}`;
                            } else if (cameraMotion === 'pan_up') {
                                selectedMotion = `zoompan=z='1.15':d=${durationFrames}:x='iw/2-(iw/zoom/2)':y='ih*0.15*(1-on/${durationFrames})':s=${targetW}x${targetH}`;
                            } else if (cameraMotion === 'pan_down') {
                                selectedMotion = `zoompan=z='1.15':d=${durationFrames}:x='iw/2-(iw/zoom/2)':y='ih*0.15*on/${durationFrames}':s=${targetW}x${targetH}`;
                            } else if (cameraMotion === 'zoom_out') {
                                selectedMotion = `zoompan=z='if(lte(zoom,1.0),1.5,max(1.0,zoom-${zoomSpeed}))':d=${durationFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}`;
                            } else if (cameraMotion === 'zoom_in') {
                                selectedMotion = `zoompan=z='min(zoom+${zoomSpeed},1.5)':d=${durationFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}`;
                            } else {
                                // DEFAULT: Combined zoom + diagonal drift — keeps image alive for any duration
                                // Slowly zooms in while drifting diagonally, creating cinematic parallax feel
                                selectedMotion = `zoompan=z='min(zoom+${zoomSpeed},1.5)':d=${durationFrames}:x='iw*0.1*on/${durationFrames}':y='ih*0.05*on/${durationFrames}':s=${targetW}x${targetH}`;
                            }

                            const filters = [
                                "scale=3840:-1",
                                selectedMotion,
                                "eq=contrast=1.12:brightness=-0.01:saturation=1.08",
                                "vignette=PI/5",
                                scaleFilter
                            ];

                            await new Promise((resolve, reject) => {
                                ffmpeg(file.path)
                                    .inputOptions(['-loop 1'])
                                    .duration(clipDuration)
                                    .videoFilters(filters)
                                    .videoCodec('libx264')
                                    .fps(30)
                                    .outputOptions(['-pix_fmt', 'yuv420p', '-an'])
                                    .save(normPath).on('end', resolve).on('error', reject);
                            });
                        }

                        if (videoEngine === 'runwayml') {
                            update(10 + Math.round((g / groups.length) * 40), `Animating image ${i + 1} with Runway...`);
                            try {
                                const fileBuffer = fs.readFileSync(file.path);
                                const mimeType = file.mimetype || 'image/jpeg';
                                const base64Data = `data:${mimeType};base64,${fileBuffer.toString('base64')}`;

                                const task = await runwayClient.imageToVideo.create({
                                    model: 'gen3a_turbo',
                                    promptImage: base64Data,
                                    promptText: (prompt || 'Cinematic camera motion').substring(0, 950),
                                });

                                let completedTask;
                                let pollCount = 0;
                                while (pollCount < 60) {
                                    await new Promise(r => setTimeout(r, 5000));
                                    completedTask = await runwayClient.tasks.retrieve(task.id);
                                    if (completedTask.status === 'SUCCEEDED') break;
                                    if (completedTask.status === 'FAILED') throw new Error("Runway Generation Failed");
                                    pollCount++;
                                }

                                if (!completedTask || completedTask.status !== 'SUCCEEDED') throw new Error("Runway Timeout");

                                const tempVideoPath = path.join(tempDir, `runway_${jobId}_${i}.mp4`);
                                await downloadFile(completedTask.output[0], tempVideoPath);

                                await new Promise((resolve, reject) => {
                                    ffmpeg(tempVideoPath)
                                        .inputOptions(['-stream_loop', '-1'])
                                        .duration(clipDuration)
                                        .videoFilters([scaleFilter])
                                        .videoCodec('libx264')
                                        .fps(30)
                                        .outputOptions(['-pix_fmt', 'yuv420p', '-an'])
                                        .save(normPath).on('end', resolve).on('error', reject);
                                });
                            } catch (err) {
                                console.error('Runway error, falling back', err);
                                currentWarnings.push(`Clip ${i + 1}: Animation failed. Used static fallback.`);
                                await runCinematicFallback();
                            }
                        } else if (videoEngine === 'kling') {
                            update(10 + Math.round((g / groups.length) * 40), `Animating image ${i + 1} with Kling...`);
                            try {
                                console.log("Simulating Kling API call with key:", KLING_API_KEY);
                                await new Promise(r => setTimeout(r, 6000));
                                await runCinematicFallback();
                            } catch (err) {
                                console.error('Kling error', err);
                                currentWarnings.push(`Clip ${i + 1}: Kling animation failed.`);
                                await runCinematicFallback();
                            }
                        } else if (videoEngine === 'higgsfield') {
                            update(10 + Math.round((g / groups.length) * 40), `Animating image ${i + 1} with Higgsfield...`);
                            try {
                                console.log("Simulating Higgsfield API call with secret:", HIGGSFIELD_API_SECRET);
                                await new Promise(r => setTimeout(r, 6000));
                                await runCinematicFallback();
                            } catch (err) {
                                console.error('Higgsfield error', err);
                                currentWarnings.push(`Clip ${i + 1}: Higgsfield animation failed.`);
                                await runCinematicFallback();
                            }
                        } else if (videoEngine === 'magiclight') {
                            update(10 + Math.round((g / groups.length) * 40), `Animating image ${i + 1} with MagicLight...`);
                            try {
                                console.log("Simulating MagicLight API call with key:", MAGICLIGHT_API_KEY);
                                await new Promise(r => setTimeout(r, 6000));
                                await runCinematicFallback();
                            } catch (err) {
                                console.error('MagicLight error', err);
                                currentWarnings.push(`Clip ${i + 1}: MagicLight animation failed.`);
                                await runCinematicFallback();
                            }
                        } else {
                            await runCinematicFallback();
                        }
                    } else {
                        const trimmedPath = path.join(tempDir, `trimmed_${jobId}_f${i}.mp4`);
                        try {
                            await smartTrimVideo(file.path, trimmedPath, (msg) => {
                                update(10 + Math.round((g / groups.length) * 40), `Clip ${i + 1}: ${msg}`);
                            });
                        } catch (trimErr) {
                            console.error("Trim failed", trimErr);
                            fs.copyFileSync(file.path, trimmedPath);
                        }

                        await new Promise((resolve, reject) => {
                            let f = ffmpeg(trimmedPath)
                                .videoFilters([scaleFilter])
                                .fps(30)
                                .videoCodec('libx264')
                                .outputOptions(['-pix_fmt', 'yuv420p']);
                                
                            if (audioPath) {
                                f.outputOptions(['-an']);
                            } else {
                                f.audioCodec('aac')
                                 .audioFrequency(44100)
                                 .audioChannels(2);
                            }
                            f.save(normPath).on('end', resolve).on('error', reject);
                        });
                    }
                    
                    groupNormFiles.push(normPath);
                }
            }
            
            // Concat group files
            const groupConcatPath = path.join(tempDir, `concat_${jobId}_g${g}.mp4`);
            if (groupNormFiles.length > 1) {
                const listPath = path.join(tempDir, `list_${jobId}_g${g}.txt`);
                let listContent = '';
                for (const f of groupNormFiles) {
                    listContent += `file '${f.replace(/\\/g, '/')}'\n`;
                }
                fs.writeFileSync(listPath, listContent);
                await new Promise((resolve, reject) => {
                    ffmpeg()
                        .input(listPath)
                        .inputOptions(['-f concat', '-safe 0'])
                        .outputOptions(['-c copy'])
                        .save(groupConcatPath)
                        .on('end', resolve)
                        .on('error', reject);
                });
            } else {
                fs.copyFileSync(groupNormFiles[0], groupConcatPath);
            }
            
            let finalVideoPath = groupConcatPath;
            if (targetGroupDuration) {
                const retimedPath = path.join(tempDir, `retimed_${jobId}_g${g}.mp4`);
                await retimeVideo(groupConcatPath, retimedPath, targetGroupDuration);
                finalVideoPath = retimedPath;
            }

            // ── Apply speed control if set (setpts filter) ─────────────
            const groupSpeed = parseFloat(group.speed) || 1.0;
            if (groupSpeed !== 1.0) {
                const speedPath = path.join(tempDir, `speed_${jobId}_g${g}.mp4`);
                const ptsFactor = (1 / groupSpeed).toFixed(4);
                update(50 + Math.round((g / groups.length) * 20), `Applying ${groupSpeed}x speed to Scene ${g + 1}...`);
                await new Promise((resolve, reject) => {
                    ffmpeg(finalVideoPath)
                        .videoFilters([`setpts=${ptsFactor}*PTS`])
                        .videoCodec('libx264')
                        .fps(30)
                        .outputOptions(['-pix_fmt', 'yuv420p', '-an'])
                        .save(speedPath).on('end', resolve).on('error', reject);
                });
                finalVideoPath = speedPath;
            }
            
            const lowerP = (prompt || '').toLowerCase();
            let filters = [];
            if (lowerP.includes('fade in')) filters.push(`fade=t=in:st=0:d=1`);
            if (lowerP.includes('fade out') && targetGroupDuration) filters.push(`fade=t=out:st=${targetGroupDuration - 1}:d=1`);
            
            if (editing === 'black_and_white') filters.push("format=gray");
            if (editing === 'vignette') filters.push("vignette=PI/4");
            if (editing === 'high_contrast') filters.push("eq=contrast=1.3:brightness=-0.05:saturation=1.2");
            
            if (lowerP.includes('subtitle') || lowerP.includes('text') || lowerP.includes('suntitle')) {
                let textToDraw = script || "Subtitle Text";
                textToDraw = textToDraw.replace(/'/g, "’").replace(/:/g, "\\:");
                filters.push(`drawtext=text='${textToDraw}':fontcolor=white:fontsize=48:x=(w-text_w)/2:y=h-th-40:shadowcolor=black:shadowx=2:shadowy=2`);
            }
            
            const promptedPath = path.join(tempDir, `prompted_${jobId}_g${g}.mp4`);
            if (filters.length > 0) {
                await new Promise((resolve, reject) => {
                    ffmpeg(finalVideoPath)
                        .videoFilters(filters)
                        .videoCodec('libx264')
                        .outputOptions(['-c:a copy'])
                        .save(promptedPath)
                        .on('end', resolve)
                        .on('error', reject);
                });
                finalVideoPath = promptedPath;
            }
            
            const withAudioPath = path.join(tempDir, `audio_${jobId}_g${g}.mp4`);
            if (audioPath) {
                await new Promise((resolve, reject) => {
                    ffmpeg(finalVideoPath)
                        .input(audioPath)
                        .videoCodec('copy')
                        .audioCodec('aac')
                        .outputOptions(['-map 0:v:0', '-map 1:a:0'])
                        .save(withAudioPath).on('end', resolve).on('error', reject);
                });
            } else {
                const allImages = group.fileIndices.every(i => {
                    const type = files[i].mimetype || '';
                    const name = files[i].path.toLowerCase();
                    return type.startsWith('image/') || name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.png');
                });
                
                if (allImages) {
                    await new Promise((resolve, reject) => {
                        ffmpeg(finalVideoPath)
                            .input('anullsrc')
                            .inputFormat('lavfi')
                            .videoCodec('copy')
                            .audioCodec('aac')
                            .outputOptions(['-map 0:v:0', '-map 1:a:0', '-shortest'])
                            .save(withAudioPath).on('end', resolve).on('error', reject);
                    });
                } else {
                    fs.copyFileSync(finalVideoPath, withAudioPath);
                }
            }
            
            processedClips.push(withAudioPath);
        }

        // 6. Concatenate audio-muxed clips (Chunked Merge)
        update(55, 'Concatenating video clips (Chunked Merge)...');
        const chunkSize = 10;
        let finalClipsToMerge = [];
        
        for (let i = 0; i < processedClips.length; i += chunkSize) {
            const chunk = processedClips.slice(i, i + chunkSize);
            if (chunk.length === 1) {
                finalClipsToMerge.push(chunk[0]);
                continue;
            }
            
            const chunkListPath = path.join(tempDir, `chunk_list_${jobId}_${i}.txt`);
            const chunkOutputPath = path.join(tempDir, `chunk_merged_${jobId}_${i}.mp4`);
            
            const listContent = chunk.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n');
            fs.writeFileSync(chunkListPath, listContent);
            
            await new Promise((resolve, reject) => {
                ffmpeg()
                    .input(chunkListPath)
                    .inputOptions(['-f concat', '-safe 0'])
                    .outputOptions('-c copy')
                    .save(chunkOutputPath)
                    .on('end', resolve)
                    .on('error', reject);
            });
            finalClipsToMerge.push(chunkOutputPath);
        }

        // Final Merge of Chunks
        const mergedAudioPath = path.join(tempDir, `merged_audio_${jobId}.mp4`);
        if (finalClipsToMerge.length > 1) {
            const listPath = path.join(tempDir, `list_${jobId}.txt`);
            const listContent = finalClipsToMerge.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n');
            fs.writeFileSync(listPath, listContent);
            
            await new Promise((resolve, reject) => {
                ffmpeg()
                    .input(listPath)
                    .inputOptions(['-f concat', '-safe 0'])
                    .outputOptions('-c copy')
                    .save(mergedAudioPath)
                    .on('end', resolve)
                    .on('error', reject);
            });
        } else if (finalClipsToMerge.length === 1) {
            fs.copyFileSync(finalClipsToMerge[0], mergedAudioPath);
        }

        // 7. Mix Background Music
        let finalMergedPath = mergedAudioPath;
        if (backgroundMusicUrl) {
            update(65, 'Mixing AI background soundtrack...');
            const mixedAudioPath = path.join(tempDir, `mixed_music_${jobId}.mp4`);
            
            // Check if merged audio has an audio track
            const hasAudio = await new Promise((resolve) => {
                ffmpeg.ffprobe(mergedAudioPath, (err, metadata) => {
                    resolve(!err && metadata.streams.some(s => s.codec_type === 'audio'));
                });
            });

            await new Promise((resolve, reject) => {
                let cmd = ffmpeg(mergedAudioPath).input(backgroundMusicUrl).inputOptions(['-stream_loop', '-1']);
                
                // musicVolume is 0.0–1.0, scale to a sensible range: 0.0–0.4 to avoid drowning out voiceover
                const bgVol = (musicVolume * 0.4).toFixed(2);

                if (hasAudio) {
                    cmd.complexFilter([
                        `[0:a]volume=1.0[a1];[1:a]volume=${bgVol}[a2];[a1][a2]amix=inputs=2:duration=first:dropout_transition=2[a]`
                    ])
                    .outputOptions([
                        '-map', '0:v',
                        '-map', '[a]',
                        '-c:v', 'copy',
                        '-c:a', 'aac',
                        '-shortest'
                    ]);
                } else {
                    cmd.complexFilter([
                        `[1:a]volume=${bgVol}[a]`
                    ])
                    .outputOptions([
                        '-map', '0:v',
                        '-map', '[a]',
                        '-c:v', 'copy',
                        '-c:a', 'aac',
                        '-shortest'
                    ]);
                }

                cmd.save(mixedAudioPath)
                   .on('end', resolve)
                   .on('error', reject);
            });

            finalMergedPath = mixedAudioPath;
        }

        // 8. Transcribe & Subtitle
        let finalPath = finalMergedPath;
        if (groups.some(g => g.script.trim().length > 0)) {
            update(75, 'Transcribing combined audio...');
            const mergedWavPath = path.join(tempDir, `merged_wav_${jobId}.wav`);
            await new Promise((resolve, reject) => {
                ffmpeg(mergedAudioPath)
                    .audioFrequency(16000)
                    .audioChannels(1)
                    .audioCodec('pcm_s16le')
                    .outputOptions('-vn')
                    .save(mergedWavPath)
                    .on('end', resolve)
                    .on('error', reject);
            });

            const buffer = fs.readFileSync(mergedWavPath);
            const wav = new wavefile.WaveFile(buffer);
            wav.toBitDepth('32f');
            wav.toSampleRate(16000);
            const audioData = wav.getSamples();
            
            let finalAudioData = Array.isArray(audioData) && audioData.length > 0 ? audioData[0] : audioData;
            const result = await transcriber(finalAudioData, { return_timestamps: true });
            
            const subEnabled = subtitleOptions.enabled !== false;
            if (subEnabled && result.chunks && result.chunks.length > 0) {
                update(90, 'Burning subtitles into final video...');
                const srtPath = path.join(tempDir, `subs_${jobId}.srt`);
                const srtContent = chunksToSRT(result.chunks, spellChecker);
                fs.writeFileSync(srtPath, srtContent);
                
                finalPath = path.join(tempDir, `final_${jobId}.mp4`);
                const escapedSrtPath = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
                const escapedFontsDir = path.join(__dirname, 'fonts').replace(/\\/g, '/').replace(/:/g, '\\:');
                
                // Build subtitle style from user options
                const subSize = subtitleOptions.size || 24;
                const colorMap = { white: '&H00FFFFFF', yellow: '&H0000FFFF', cyan: '&H00FFFF00', black: '&H00000000' };
                const subColor = colorMap[subtitleOptions.color] || '&H00FFFFFF';
                const posMap = { bottom: 2, center: 5, top: 8 };
                const alignment = posMap[subtitleOptions.position] || 2;
                const subStyle = `FontName=Poppins Light,FontSize=${subSize},PrimaryColour=${subColor},BorderStyle=1,Outline=1,Shadow=0,Alignment=${alignment}`;

                await new Promise((resolve, reject) => {
                    ffmpeg(mergedAudioPath)
                        .videoFilters(`subtitles='${escapedSrtPath}':fontsdir='${escapedFontsDir}':force_style='${subStyle}'`)
                        .videoCodec('libx264')
                        .audioCodec('aac')
                        .save(finalPath)
                        .on('end', resolve)
                        .on('error', reject);
                });
            }
        }

        // 9. Final Output
        const outputFilename = `final_${jobId}.mp4`;
        const outputPath = path.join(outputDir, outputFilename);
        fs.copyFileSync(finalPath, outputPath);

        // Get video duration for history
        let duration = 0;
        try {
            await new Promise((resolve) => {
                ffmpeg.ffprobe(outputPath, (err, meta) => {
                    if (!err) duration = Math.round(meta.format.duration || 0);
                    resolve();
                });
            });
        } catch(e) {}

        const historyEntry = {
            filename: outputFilename,
            videoUrl: `/output/${outputFilename}`,
            createdAt: new Date().toISOString(),
            duration,
            aspectRatio,
            sceneCount: groups.length,
            warnings: currentWarnings
        };
        addToHistory(historyEntry);

        update(100, 'completed');
        jobs.set(jobId, { progress: 100, status: 'completed', videoUrl: `/output/${outputFilename}`, warnings: currentWarnings });

    } catch (error) {
        console.error('Job Error:', error);
        // Friendly error message with the failed step details
        const errMsg = error.message || 'Unknown error occurred';
        update(0, `Error: ${errMsg}`);
    }
}

// --- CO-PILOT ENDPOINT ---
app.post('/api/copilot', async (req, res) => {
    try {
        const { command, imageBase64 } = req.body;
        if (!command && !imageBase64) return res.status(400).json({ error: 'Missing command or image' });

        let prompt = `You are an AI co-pilot for a video editing timeline.\n`;
        if (imageBase64) {
            prompt += `The user has provided a reference image. Analyze the image carefully. If it is a storyboard, script, or text document containing instructions: read it, break it down into scenes, and set "isStoryboard": true. If it is a photo, painting, or visual reference that the user wants to animate directly: describe how to animate it, set "isStoryboard": false, and return it as the first scene. Combine this with the user's command: "${command || 'Create a video from this image'}".\n`;
        } else {
            prompt += `The user has entered the following command: "${command}"\nAnalyze this command and break it down into a sequence of scenes to generate. Set "isStoryboard": false.\n`;
        }
        
        prompt += `
        For each scene, provide a descriptive visual prompt for an image generator and the voiceover text for that scene.
        If the user did not specify voiceover, leave it empty or generate an appropriate one based on context.
        If the user command implies multiple scenes, return multiple scenes. If it implies just one, return one.
        
        Format:
        {
            "isStoryboard": true/false,
            "scenes": [
                { "prompt": "...", "text": "..." }
            ]
        }
        Return ONLY valid JSON without markdown formatting.
        `;

        const data = await callGeminiWithFallback(prompt, false, imageBase64);
        let rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        rawText = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(rawText);

        if (!parsed.scenes || !Array.isArray(parsed.scenes)) {
            parsed.scenes = [
                { prompt: command, text: "" }
            ];
        }

        res.json(parsed);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to analyze command: ' + err.message });
    }
});

// --- AI DIRECTOR ENDPOINTS ---

app.post('/api/analyze-script', async (req, res) => {
    console.log("HIT /api/analyze-script with body:", req.body);
    try {
        const { script } = req.body;
        if (!script) return res.status(400).json({ error: 'Missing script' });

        const prompt = `
        You are an expert AI video director.
        Analyze this script and return a valid JSON object.
        1. Identify ALL characters mentioned in the script. Combine their physical descriptions and styles into a single comprehensive string (e.g., "A tall knight with silver armor AND a small talking squirrel with green goggles, highly detailed"). If there are absolutely no characters, set characterDescription to "NONE".
        2. Break the script down into a sequence of scenes. For each scene, provide a highly descriptive visual prompt for an image generator. Crucially, you MUST incorporate the descriptions of ALL characters present in that specific scene into the visual prompt to maintain consistency. Also provide the voiceover script for that scene.
        
        Format exactly like this JSON:
        {
            "characterDescription": "String (descriptions of ALL characters combined, or 'NONE')",
            "scenes": [
                { "prompt": "String", "script": "String" }
            ]
        }

        Script: ${script}
        `;

        const data = await callGeminiWithFallback(prompt, true);
        let rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        const parsed = JSON.parse(rawText);

        if (!parsed.characterDescription || parsed.characterDescription.trim() === "") {
            parsed.characterDescription = "NONE";
        }
        if (!parsed.scenes || !Array.isArray(parsed.scenes)) {
            parsed.scenes = [
                { prompt: "Cinematic, detailed shot matching the narration", script: script }
            ];
        }

        res.json(parsed);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to analyze script: ' + err.message });
    }
});

app.post('/api/generate-characters', async (req, res) => {
    try {
        const { characterDescription } = req.body;
        if (!characterDescription) return res.status(400).json({ error: 'Missing description' });

        const prompt = `Character concept art, highly detailed: ${characterDescription}`;
        let characters = [];
        for (let i = 0; i < 4; i++) {
            const seed = Math.floor(Math.random() * 1000000);
            const imgRes = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${seed}&nologo=true`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
            });
            if (imgRes.ok) {
                const arrayBuffer = await imgRes.arrayBuffer();
                const fileName = `char_${Date.now()}_${i}.jpg`;
                const filePath = path.join(uploadDir, fileName);
                fs.writeFileSync(filePath, Buffer.from(arrayBuffer));
                characters.push({ url: `/uploads/${fileName}`, seed: seed });
            } else {
                console.error("Pollinations failed:", imgRes.status, await imgRes.text());
            }
        }

        if (characters.length === 0) {
            return res.status(500).json({ error: 'Failed to generate characters.' });
        }
        res.json({ characters });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to generate characters: ' + err.message });
    }
});

app.post('/api/generate-storyboard', async (req, res) => {
    try {
        const { scenes, characterImageUrl, characterSeed } = req.body;
        if (!scenes || !Array.isArray(scenes)) return res.status(400).json({ error: 'Missing scenes' });

        const storyboardImageUrls = [];
        
        // Generate sequentially to avoid rate limits
        for (let i = 0; i < scenes.length; i++) {
            const prompt = scenes[i].prompt;
            const seed = characterSeed || Math.floor(Math.random() * 1000000);
            const imgRes = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=576&seed=${seed}&nologo=true`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
            });
            
            if (imgRes.ok) {
                const arrayBuffer = await imgRes.arrayBuffer();
                const fileName = `story_${Date.now()}_${i}.jpg`;
                const filePath = path.join(uploadDir, fileName);
                fs.writeFileSync(filePath, Buffer.from(arrayBuffer));
                storyboardImageUrls.push(`/uploads/${fileName}`);
            } else {
                console.error("Failed to generate storyboard for scene", i);
                storyboardImageUrls.push('');
            }
        }

        res.json({ storyboardImageUrls });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to generate storyboard: ' + err.message });
    }
});

app.use((err, req, res, next) => {
    console.error('Global Error Handler:', err);
    res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

app.use((req, res) => {
    res.status(404).json({ error: 'Route not found: ' + req.originalUrl });
});

app.listen(port, () => {
    console.log(`Video Agent UI running at http://localhost:${port}`);
});
