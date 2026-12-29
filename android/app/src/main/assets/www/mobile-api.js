// Standalone On-Device API Adapter for Android WebView
// Intercepts /api/* fetch calls when running in Standalone Mode (no remote server needed).
(function () {
    if (typeof AndroidBridge === 'undefined' || !AndroidBridge.isStandalone || !AndroidBridge.isStandalone()) {
        return;
    }

    console.log('[Standalone] Initializing On-Device Mobile API Adapter');
    const rawFetch = window.fetch.bind(window);

    const GEMINI_VOICE_PROFILES = {
        'gemini-mr-aarav': { geminiVoice: 'Puck', stylePrompt: 'Speak in an authentic, energetic 22-year-old Maharashtrian Indian male voice from Pune/Mumbai with natural Indian English or Marathi pronunciation.' },
        'gemini-mr-rohan': { geminiVoice: 'Achird', stylePrompt: 'Speak in a warm, friendly 26-year-old Maharashtrian Indian male voice with a natural, conversational Marathi-inflected Indian accent.' },
        'gemini-mr-aditya': { geminiVoice: 'Charon', stylePrompt: 'Speak in a crisp, confident 28-year-old Maharashtrian Indian male voice suited for commercial promos and narration.' },
        'gemini-mr-siddharth': { geminiVoice: 'Fenrir', stylePrompt: 'Speak in a rich, deep, authoritative 31-year-old Maharashtrian Indian male voice with cinematic storytelling presence.' },
        'gemini-mr-omkar': { geminiVoice: 'Orus', stylePrompt: 'Speak in a calm, grounded, mature 34-year-old Maharashtrian Indian male storyteller voice.' }
    };

    function getGeminiKey() {
        return (AndroidBridge.getGeminiApiKey && AndroidBridge.getGeminiApiKey()) || '';
    }

    async function callGemini(prompt, useJsonMode = false) {
        const key = getGeminiKey();
        if (!key) throw new Error('Gemini API key not configured. Open Settings -> Mobile to set it.');
        const models = ['gemini-3.8-flash', 'gemini-2.5-flash'];
        let lastErr = null;
        for (const model of models) {
            try {
                const body = { contents: [{ parts: [{ text: prompt }] }] };
                if (useJsonMode) body.generationConfig = { responseMimeType: 'application/json' };
                const res = await rawFetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
                const data = await res.json();
                if (data.error) { lastErr = data.error.message; continue; }
                return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
            } catch (e) {
                lastErr = e.message;
            }
        }
        throw new Error(lastErr || 'Gemini API request failed');
    }

    function pcmBase64ToWavDataUrl(pcmBase64, sampleRate = 24000) {
        const bin = atob(pcmBase64);
        const pcmLen = bin.length;
        const wav = new Uint8Array(44 + pcmLen);
        const view = new DataView(wav.buffer);
        const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) wav[off + i] = s.charCodeAt(i); };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + pcmLen, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, 1, true); // mono
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, pcmLen, true);
        for (let i = 0; i < pcmLen; i++) wav[44 + i] = bin.charCodeAt(i);

        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < wav.length; i += chunk) {
            binary += String.fromCharCode.apply(null, wav.subarray(i, i + chunk));
        }
        return 'data:audio/wav;base64,' + btoa(binary);
    }

    async function synthesizeVoiceBase64(text, voiceName) {
        const key = getGeminiKey();
        if (!key) throw new Error('Gemini API key not configured.');
        const profile = GEMINI_VOICE_PROFILES[voiceName];
        const isFemale = /Jenny|Aria|Ana|Michelle|Sonia|Mia|Natasha|Clara|Emily/i.test(voiceName || '');
        const geminiVoice = profile ? profile.geminiVoice : (isFemale ? (/Aria|Sonia/i.test(voiceName) ? 'Aoede' : 'Kore') : (/Guy|Ryan/i.test(voiceName) ? 'Fenrir' : 'Puck'));
        const style = profile ? profile.stylePrompt : (isFemale ? 'Speak in a natural, expressive female voice.' : 'Speak in a natural, clear male voice.');

        const res = await rawFetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${key}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: `${style}\n\nRead only the following line naturally:\n"${text}"` }] }],
                generationConfig: {
                    responseModalities: ['AUDIO'],
                    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: geminiVoice } } }
                }
            })
        });
        const data = await res.json();
        const pcmBase64 = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (!pcmBase64) throw new Error(data.error?.message || 'TTS returned no audio');
        return pcmBase64ToWavDataUrl(pcmBase64, 24000);
    }

    function fileToDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function jsonResponse(obj, status = 200) {
        return new Response(JSON.stringify(obj), {
            status,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    window.fetch = async function (input, init) {
        const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
        const method = ((init && init.method) || 'GET').toUpperCase();

        // Only intercept relative /api/* calls
        if (!urlStr.startsWith('/api/')) {
            return rawFetch(input, init);
        }

        try {
            if (urlStr === '/api/test-voice' && method === 'POST') {
                const { text, voiceName } = JSON.parse(init.body);
                const audioUrl = await synthesizeVoiceBase64(text, voiceName);
                return jsonResponse({ audioUrl });
            }

            if (urlStr === '/api/generate-music' && method === 'POST') {
                const { prompt } = JSON.parse(init.body);
                const term = encodeURIComponent((prompt || 'cinematic').slice(0, 60));
                const res = await rawFetch(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=5`);
                const data = await res.json();
                const track = (data.results || []).find(t => t.previewUrl);
                if (track) {
                    return jsonResponse({
                        musicUrl: track.previewUrl,
                        trackName: track.trackName,
                        artistName: track.artistName
                    });
                }
                return jsonResponse({ musicUrl: 'https://actions.google.com/sounds/v1/ambiences/ambient_hum_meadow.ogg', trackName: 'Ambient', artistName: 'Default' });
            }

            if (urlStr === '/api/generate-thumbnail' && method === 'POST') {
                const { title, style } = JSON.parse(init.body);
                const p = encodeURIComponent(`${title}, ${style || 'cinematic'}, high quality YouTube thumbnail, vibrant`);
                return jsonResponse({ thumbnailUrl: `https://image.pollinations.ai/prompt/${p}?width=1280&height=720&nologo=true` });
            }

            if (urlStr === '/api/write-script' && method === 'POST') {
                const { topic, tone, sceneCount } = JSON.parse(init.body);
                const count = sceneCount || 4;
                const prompt = `Write a ${count}-scene video script about: "${topic}". Tone: ${tone || 'cinematic'}.\nReturn ONLY JSON array: [{"sceneTitle":"...","voiceoverScript":"...","visualPrompt":"...","duration":5}]`;
                const txt = await callGemini(prompt, true);
                const scenes = JSON.parse(txt.replace(/```json|```/g, '').trim());
                return jsonResponse({ scenes });
            }

            if (urlStr === '/api/parse-prompt' && method === 'POST') {
                const { masterPrompt } = JSON.parse(init.body);
                const prompt = `You are a video director AI. Parse this prompt into scenes and multi-character dialogues.
Prompt: "${masterPrompt}"

Available voices:
- Maharashtrian Young Male (20-35): gemini-mr-aarav (22, energetic), gemini-mr-rohan (26, warm), gemini-mr-aditya (28, confident), gemini-mr-siddharth (31, deep), gemini-mr-omkar (34, calm)
- Global Male: en-US-ChristopherNeural (professional), en-US-GuyNeural (energetic), en-GB-RyanNeural (UK)
- Female: en-US-JennyNeural (clear), en-US-AriaNeural (expressive), en-GB-SoniaNeural (UK bright)

Rules:
1. If multiple characters speak in one scene, list each spoken line in "dialogues": [{"character":"Name","line":"exact words"}].
2. Assign each unique character a consistent voice ID in "characterVoiceMap" matching their gender/age/tone (female characters MUST get female voices).
3. Return ONLY valid JSON:
{"scenes":[{"sceneTitle":"...","visualPrompt":"detailed visual prompt","duration":6,"motion":"cinematic","dialogues":[{"character":"Narrator","line":"..."}]}],"characterVoiceMap":{"Narrator":"gemini-mr-aditya"},"soundtrackMood":"cinematic","subtitlesEnabled":true,"subtitleColor":"white","subtitlePosition":"bottom"}`;
                const txt = await callGemini(prompt, true);
                return jsonResponse(JSON.parse(txt.replace(/```json|```/g, '').trim()));
            }

            if (urlStr === '/api/history' && method === 'GET') {
                return jsonResponse(JSON.parse(AndroidBridge.listLocalHistory()));
            }

            if (urlStr.startsWith('/api/history/') && method === 'DELETE') {
                const filename = decodeURIComponent(urlStr.replace('/api/history/', ''));
                AndroidBridge.deleteLocalVideo(filename);
                return jsonResponse({ success: true });
            }

            if (urlStr === '/api/process' && method === 'POST') {
                const formData = init.body;
                const files = formData.getAll('videos');
                const groupsRaw = JSON.parse(formData.get('groupMapping') || formData.get('groups') || '[]');
                const aspectRatio = formData.get('aspectRatio') || '16:9';
                const globalVoice = formData.get('voiceName') || 'gemini-mr-aditya';

                // Convert uploaded images to base64
                const fileDataUrls = [];
                for (const f of files) {
                    if (f && typeof f === 'object' && f.type && f.type.startsWith('image/')) {
                        fileDataUrls.push(await fileToDataUrl(f));
                    } else {
                        fileDataUrls.push('');
                    }
                }

                // Map files into scenes using fileIndices
                const scenes = [];
                for (let g = 0; g < groupsRaw.length; g++) {
                    const grp = groupsRaw[g];
                    const indices = Array.isArray(grp.fileIndices) ? grp.fileIndices : [];
                    let imgBase64 = '';
                    for (const idx of indices) {
                        if (fileDataUrls[idx]) { imgBase64 = fileDataUrls[idx]; break; }
                    }
                    // If no image uploaded, let native Kotlin LocalVideoRenderer download AI image from prompt
                    let imageUrl = '';
                    if (!imgBase64 && grp.prompt) {
                        const w = aspectRatio === '9:16' ? 720 : (aspectRatio === '1:1' ? 1080 : 1280);
                        const h = aspectRatio === '9:16' ? 1280 : (aspectRatio === '1:1' ? 1080 : 720);
                        imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(grp.prompt)}?width=${w}&height=${h}&nologo=true`;
                    }

                    const duration = parseInt(grp.duration) || 5;
                    const dialogues = Array.isArray(grp.dialogues) && grp.dialogues.length > 0
                        ? grp.dialogues.filter(d => d && (d.line || '').trim())
                        : ((grp.script || grp.voiceoverScript || '').trim()
                            ? [{ character: 'Narrator', line: (grp.script || grp.voiceoverScript).trim(), voiceName: grp.voiceName || globalVoice }]
                            : []);

                    const audioClips = [];
                    for (const d of dialogues) {
                        try {
                            const v = (d.voiceName && d.voiceName.trim()) ? d.voiceName : (grp.voiceName || globalVoice);
                            const wav = await synthesizeVoiceBase64(d.line.trim(), v);
                            if (wav) audioClips.push(wav);
                        } catch (ttsErr) {
                            console.warn('[Standalone TTS]', ttsErr.message);
                        }
                    }

                    scenes.push({
                        title: grp.sceneTitle || grp.prompt || `Scene ${g + 1}`,
                        duration,
                        motion: grp.motion || 'cinematic',
                        imageBase64: imgBase64,
                        imageUrl,
                        audioBase64: audioClips[0] || '',
                        audioClips
                    });
                }

                if (scenes.length === 0) {
                    return jsonResponse({ error: 'Please add at least one scene or image.' }, 400);
                }

                const jobId = 'mob_' + Date.now();
                AndroidBridge.startLocalRender(jobId, aspectRatio, JSON.stringify(scenes));
                return jsonResponse({ jobId, status: 'processing' });
            }

            if (urlStr.startsWith('/api/status/') && method === 'GET') {
                const jobId = urlStr.replace('/api/status/', '');
                return jsonResponse(JSON.parse(AndroidBridge.getLocalJobStatus(jobId)));
            }

            return jsonResponse({ error: `Unsupported standalone endpoint: ${urlStr}` }, 404);
        } catch (err) {
            console.error('[Standalone API Error]', urlStr, err);
            return jsonResponse({ error: err.message || 'Standalone error' }, 500);
        }
    };
})();
