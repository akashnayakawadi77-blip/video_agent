document.addEventListener('DOMContentLoaded', () => {
    const fileInput = document.getElementById('file-input');
    const addMediaBtn = document.getElementById('add-media-btn');
    const attachedMediaInfo = document.getElementById('attached-media-info');
    const masterPromptInput = document.getElementById('master-prompt-input');
    const aspectRatioSelect = document.getElementById('aspect-ratio-select');
    const globalVoiceSelect = document.getElementById('global-voice-select');
    const voiceTestBtn = document.getElementById('ai-voice-test-btn');
    const voiceAudio = document.getElementById('ai-voice-audio');
    const musicPromptInput = document.getElementById('ai-music-prompt');
    const musicBtn = document.getElementById('ai-music-btn');
    const musicPlayerContainer = document.getElementById('ai-music-player-container');
    const musicTrackInfo = document.getElementById('ai-music-track-info');
    const musicAudio = document.getElementById('ai-music-audio');
    const musicClearBtn = document.getElementById('ai-music-clear');

    const prepareScenesBtn = document.getElementById('prepare-scenes-btn');
    const generateNowBtn = document.getElementById('generate-now-btn');
    const progressSection = document.getElementById('progress-section');
    const progressBar = document.getElementById('progress-bar');
    const statusText = document.getElementById('status-text');
    const statusPercentage = document.getElementById('percentage');
    const cancelJobBtn = document.getElementById('cancel-job-btn');

    const resultContainer = document.getElementById('result-container');
    const resultVideo = document.getElementById('result-video');
    const downloadLink = document.getElementById('download-link');
    const shareResultBtn = document.getElementById('share-result-btn');

    const filesList = document.getElementById('files-list');
    const scenesEmpty = document.getElementById('scenes-empty');
    const scenesBadge = document.getElementById('scenes-badge');
    const renderScenesBtn = document.getElementById('render-scenes-btn');
    const addSceneBtn = document.getElementById('add-scene-btn');
    const clearAllScenesBtn = document.getElementById('clear-all-scenes-btn');

    const historyList = document.getElementById('history-list');
    const refreshHistoryBtn = document.getElementById('refresh-history-btn');

    let selectedGroups = [];
    let pendingFiles = [];
    let characterVoiceMap = {};
    let currentMusicUrl = '';
    let currentJobId = null;
    let pollTimer = null;
    let lastParsedPrompt = '';

    const VOICE_OPTIONS = [
        { value: '', label: '— Same as Narrator —' },
        { value: 'gemini-mr-aarav', label: 'Aarav (Maharashtrian, 22)' },
        { value: 'gemini-mr-rohan', label: 'Rohan (Maharashtrian, 26)' },
        { value: 'gemini-mr-aditya', label: 'Aditya (Maharashtrian, 28)' },
        { value: 'gemini-mr-siddharth', label: 'Siddharth (Maharashtrian, 31)' },
        { value: 'gemini-mr-omkar', label: 'Omkar (Maharashtrian, 34)' },
        { value: 'en-US-ChristopherNeural', label: 'Christopher (US)' },
        { value: 'en-US-GuyNeural', label: 'Guy (US)' },
        { value: 'en-GB-RyanNeural', label: 'Ryan (UK)' },
        { value: 'en-US-JennyNeural', label: 'Jenny (US Female)' },
        { value: 'en-US-AriaNeural', label: 'Aria (US Female)' },
        { value: 'en-GB-SoniaNeural', label: 'Sonia (UK Female)' }
    ];

    const TEMPLATES = {
        reel: {
            ratio: '9:16',
            voice: 'gemini-mr-aarav',
            prompt: 'Scene 1 (4s): Glowing smartphone on a dark desk with neon lights. Aarav says energetically: "Stop scrolling! Create studio videos in seconds with AI."\nScene 2 (5s): Sleek futuristic workspace with floating video clips. Aarav says: "Just type your idea and tap Generate."'
        },
        youtube: {
            ratio: '16:9',
            voice: 'gemini-mr-aditya',
            prompt: 'Scene 1 (6s): Wide cinematic shot of a sunlit city skyline at sunrise. Aditya says confidently: "Welcome back! Today we explore how AI is transforming video creation."\nScene 2 (6s): Clean creative studio desk with warm lighting. Aditya says: "Let us get started."'
        },
        product: {
            ratio: '1:1',
            voice: 'gemini-mr-rohan',
            prompt: 'Scene 1 (5s): Luxury product shot on dark marble with golden rim lighting. Rohan says warmly: "Meet the upgrade your daily routine has been waiting for."\nScene 2 (5s): Bright morning lifestyle shot. Rohan says: "Built for speed and style."'
        },
        marathi: {
            ratio: '9:16',
            voice: 'gemini-mr-siddharth',
            prompt: 'Scene 1 (6s): Golden sunrise over Sahyadri hills with morning mist. Siddharth says deeply: "Namaskar mitranno! Aaj apan ek navin ani prabhavi AI video banavnar ahot."\nScene 2 (6s): Modern Pune city skyline at dusk. Siddharth says: "Chala, shuru karuya!"'
        },
        realestate: {
            ratio: '16:9',
            voice: 'gemini-mr-omkar',
            prompt: 'Scene 1 (6s): Modern luxury apartment exterior surrounded by green trees in golden hour. Omkar says calmly: "Welcome to your dream home, crafted for peaceful living."\nScene 2 (6s): Bright spacious living room with large windows. Omkar says: "Book your visit today."'
        }
    };

    // ─── TOAST NOTIFICATIONS ─────────────────────────────────────────────────
    function showToast(message, type = 'info', durationMs = 3500) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const el = document.createElement('div');
        el.className = `toast-item ${type}`;
        el.textContent = message;
        container.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transition = 'opacity 0.2s';
            setTimeout(() => el.remove(), 220);
        }, durationMs);
    }
    window.showToast = showToast;

    // ─── NAVIGATION (Desktop Tabs + Mobile Bottom Bar) ───────────────────────
    function switchView(viewName) {
        document.querySelectorAll('.view-panel').forEach(p => p.classList.remove('active'));
        document.getElementById(`view-${viewName}`)?.classList.add('active');

        document.querySelectorAll('.nav-tab, .bottom-nav-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.view === viewName);
        });

        if (viewName === 'videos') loadHistory();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    document.querySelectorAll('.nav-tab, .bottom-nav-btn').forEach(btn => {
        btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // ─── THEME & SETTINGS DRAWER ─────────────────────────────────────────────
    const themeToggle = document.getElementById('theme-toggle');
    let isLight = localStorage.getItem('theme') === 'light';
    function applyTheme() {
        document.body.classList.toggle('light-mode', isLight);
        if (themeToggle) themeToggle.textContent = isLight ? '☀️' : '🌙';
    }
    applyTheme();
    themeToggle?.addEventListener('click', () => {
        isLight = !isLight;
        localStorage.setItem('theme', isLight ? 'light' : 'dark');
        applyTheme();
    });

    const settingsPanel = document.getElementById('settings-panel');
    document.getElementById('settings-btn')?.addEventListener('click', () => {
        if (settingsPanel) settingsPanel.style.display = 'block';
    });
    document.getElementById('settings-close')?.addEventListener('click', () => {
        if (settingsPanel) settingsPanel.style.display = 'none';
    });

    // ─── TEMPLATES ───────────────────────────────────────────────────────────
    document.querySelectorAll('.template-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const preset = TEMPLATES[btn.dataset.template];
            if (!preset) return;
            aspectRatioSelect.value = preset.ratio;
            globalVoiceSelect.value = preset.voice;
            masterPromptInput.value = preset.prompt;
            showToast(`Loaded "${btn.textContent.trim()}" template`, 'success');
        });
    });

    // ─── ATTACH IMAGES ───────────────────────────────────────────────────────
    addMediaBtn?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        pendingFiles.push(...files);
        attachedMediaInfo.style.display = 'block';
        attachedMediaInfo.textContent = `📎 ${pendingFiles.length} image/clip(s) attached`;
        // Also create scenes if none exist yet
        if (selectedGroups.length === 0) {
            files.forEach((f, idx) => {
                selectedGroups.push({
                    id: Date.now() + idx,
                    files: [f],
                    prompt: '',
                    script: '',
                    duration: 5,
                    voiceName: '',
                    motion: 'cinematic',
                    speed: 1.0
                });
            });
            renderScenes();
        } else {
            // Attach to existing scenes that have no file
            let fIdx = 0;
            selectedGroups.forEach(g => {
                if (g.files.length === 0 && fIdx < files.length) {
                    g.files.push(files[fIdx++]);
                }
            });
            renderScenes();
        }
        showToast(`Attached ${files.length} file(s)`, 'success');
        fileInput.value = '';
    });

    // ─── VOICE TEST ──────────────────────────────────────────────────────────
    voiceTestBtn?.addEventListener('click', async () => {
        const sample = 'Namaskar! Welcome to AI Video Agent.';
        const orig = voiceTestBtn.textContent;
        voiceTestBtn.textContent = '...';
        voiceTestBtn.disabled = true;
        try {
            const res = await fetch('/api/test-voice', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: sample, voiceName: globalVoiceSelect.value })
            });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            voiceAudio.src = data.audioUrl;
            voiceAudio.style.display = 'block';
            voiceAudio.play().catch(() => {});
        } catch (err) {
            showToast('Voice test failed: ' + err.message, 'error');
        } finally {
            voiceTestBtn.textContent = orig;
            voiceTestBtn.disabled = false;
        }
    });

    // ─── MUSIC SEARCH ────────────────────────────────────────────────────────
    musicBtn?.addEventListener('click', async () => {
        const prompt = musicPromptInput.value.trim();
        if (!prompt) { showToast('Enter a music mood first', 'error'); return; }
        const orig = musicBtn.textContent;
        musicBtn.textContent = '...';
        musicBtn.disabled = true;
        try {
            const res = await fetch('/api/generate-music', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt })
            });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            currentMusicUrl = data.musicUrl;
            musicTrackInfo.textContent = `🎵 ${data.trackName || 'Soundtrack'}${data.artistName ? ' — ' + data.artistName : ''}`;
            musicAudio.src = currentMusicUrl;
            musicPlayerContainer.style.display = 'block';
            showToast('Soundtrack ready', 'success');
        } catch (err) {
            showToast('Music search failed: ' + err.message, 'error');
        } finally {
            musicBtn.textContent = orig;
            musicBtn.disabled = false;
        }
    });

    musicClearBtn?.addEventListener('click', () => {
        currentMusicUrl = '';
        musicAudio.pause();
        musicPlayerContainer.style.display = 'none';
    });

    // ─── PARSE PROMPT INTO SCENES ────────────────────────────────────────────
    async function parsePromptIntoScenes() {
        const prompt = masterPromptInput.value.trim();
        if (!prompt) throw new Error('Please describe your video first.');

        const res = await fetch('/api/parse-prompt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ masterPrompt: prompt })
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        if (!data.scenes || !data.scenes.length) throw new Error('Could not parse scenes from prompt.');

        const voiceMap = data.characterVoiceMap || {};
        characterVoiceMap = { ...voiceMap };
        selectedGroups = data.scenes.map((s, idx) => {
            const rawDialogues = Array.isArray(s.dialogues) && s.dialogues.length > 0
                ? s.dialogues.map(d => ({
                    character: d.character || 'Narrator',
                    line: d.line || '',
                    voiceName: voiceMap[d.character] || globalVoiceSelect.value || ''
                }))
                : (s.voiceoverScript ? [{
                    character: s.character || 'Narrator',
                    line: s.voiceoverScript,
                    voiceName: voiceMap[s.character] || globalVoiceSelect.value || ''
                }] : []);
            return {
                id: Date.now() + idx,
                files: pendingFiles[idx] ? [pendingFiles[idx]] : [],
                prompt: s.visualPrompt || s.sceneTitle || `Scene ${idx + 1}`,
                script: rawDialogues.map(d => d.line).join(' '),
                dialogues: rawDialogues,
                duration: parseInt(s.duration) || 5,
                voiceName: rawDialogues[0]?.voiceName || globalVoiceSelect.value || '',
                motion: s.motion || 'cinematic',
                speed: 1.0
            };
        });
        renderCharacterVoices();
        renderScenes();
        lastParsedPrompt = prompt;
        return data;
    }

    prepareScenesBtn?.addEventListener('click', async () => {
        const orig = prepareScenesBtn.textContent;
        prepareScenesBtn.textContent = '⏳ Parsing...';
        prepareScenesBtn.disabled = true;
        try {
            await parsePromptIntoScenes();
            showToast(`Created ${selectedGroups.length} scene(s)!`, 'success');
            switchView('scenes');
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            prepareScenesBtn.textContent = orig;
            prepareScenesBtn.disabled = false;
        }
    });

    // ─── RENDER CHARACTER CAST VOICES ────────────────────────────────────────
    function renderCharacterVoices() {
        const card = document.getElementById('character-voices-card');
        const list = document.getElementById('character-voices-list');
        if (!card || !list) return;

        const chars = Object.keys(characterVoiceMap);
        if (chars.length === 0) {
            card.style.display = 'none';
            list.innerHTML = '';
            return;
        }
        card.style.display = 'block';
        list.innerHTML = '';
        chars.forEach(charName => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex; gap:0.5rem; align-items:center;';
            const opts = VOICE_OPTIONS.filter(v => v.value !== '').map(v =>
                `<option value="${v.value}" ${characterVoiceMap[charName] === v.value ? 'selected' : ''}>${v.label}</option>`
            ).join('');
            row.innerHTML = `
                <span style="min-width:95px; font-weight:600; font-size:0.85rem; color:#c4b5fd;">🎭 ${charName}</span>
                <select class="cast-voice-sel" style="flex:1;">${opts}</select>
            `;
            row.querySelector('.cast-voice-sel').addEventListener('change', (e) => {
                const newVoice = e.target.value;
                characterVoiceMap[charName] = newVoice;
                selectedGroups.forEach(g => {
                    if (Array.isArray(g.dialogues)) {
                        g.dialogues.forEach(d => {
                            if (d.character === charName) d.voiceName = newVoice;
                        });
                    }
                });
                renderScenes();
                showToast(`Updated ${charName}'s voice across all scenes`, 'success');
            });
            list.appendChild(row);
        });
    }

    // ─── RENDER SCENES LIST ──────────────────────────────────────────────────
    function renderScenes() {
        if (scenesBadge) scenesBadge.textContent = String(selectedGroups.length);
        if (scenesEmpty) scenesEmpty.style.display = selectedGroups.length ? 'none' : 'block';
        if (renderScenesBtn) renderScenesBtn.style.display = selectedGroups.length ? 'block' : 'none';
        filesList.innerHTML = '';

        selectedGroups.forEach((group, idx) => {
            if (!Array.isArray(group.dialogues)) {
                group.dialogues = group.script
                    ? [{ character: 'Narrator', line: group.script, voiceName: group.voiceName || '' }]
                    : [];
            }
            const card = document.createElement('div');
            card.className = 'scene-card';

            const file = group.files[0];
            const thumbHtml = file && file.type.startsWith('image/')
                ? `<img src="${URL.createObjectURL(file)}" class="scene-thumb">`
                : `<div class="scene-thumb" style="display:flex;align-items:center;justify-content:center;font-size:1.4rem;">🎬</div>`;

            card.innerHTML = `
                <div style="display:flex; gap:0.75rem; align-items:center;">
                    ${thumbHtml}
                    <div style="flex:1; min-width:0;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
                            <strong>Scene ${idx + 1}</strong>
                            <div style="display:flex; gap:0.35rem; align-items:center;">
                                <input type="number" min="2" max="60" value="${group.duration}" class="sc-dur" style="width:62px; padding:0.3rem 0.4rem; text-align:center;">
                                <span class="hint">sec</span>
                                <button type="button" class="pill-btn danger sc-del" style="padding:0.25rem 0.55rem; min-height:32px;">✕</button>
                            </div>
                        </div>
                        <input type="text" class="sc-prompt" value="${(group.prompt || '').replace(/"/g, '&quot;')}" placeholder="Visual description...">
                    </div>
                </div>
                <div class="sc-dialogues" style="display:flex; flex-direction:column; gap:0.45rem;"></div>
                <div class="grid-2">
                    <button type="button" class="pill-btn sc-add-line">+ Add Dialogue</button>
                    <select class="sc-motion">
                        <option value="cinematic" ${group.motion === 'cinematic' ? 'selected' : ''}>🎬 Cinematic Drift</option>
                        <option value="zoom_in" ${group.motion === 'zoom_in' ? 'selected' : ''}>🔍 Zoom In</option>
                        <option value="zoom_out" ${group.motion === 'zoom_out' ? 'selected' : ''}>🔎 Zoom Out</option>
                        <option value="pan_left" ${group.motion === 'pan_left' ? 'selected' : ''}>⬅️ Pan Left</option>
                        <option value="pan_right" ${group.motion === 'pan_right' ? 'selected' : ''}>➡️ Pan Right</option>
                    </select>
                </div>
            `;

            const dlgWrap = card.querySelector('.sc-dialogues');
            group.dialogues.forEach((d, dIdx) => {
                const lineBox = document.createElement('div');
                lineBox.style.cssText = 'background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:8px; padding:0.5rem; display:flex; flex-direction:column; gap:0.35rem;';
                const voiceOpts = VOICE_OPTIONS.map(v =>
                    `<option value="${v.value}" ${(d.voiceName || '') === v.value ? 'selected' : ''}>${v.label}</option>`
                ).join('');
                lineBox.innerHTML = `
                    <div style="display:flex; gap:0.35rem; align-items:center;">
                        <input type="text" class="dl-char" value="${(d.character || 'Narrator').replace(/"/g, '&quot;')}" placeholder="Character" style="width:95px; padding:0.3rem 0.5rem; font-size:0.8rem; font-weight:600;">
                        <select class="dl-voice" style="flex:1; padding:0.3rem 0.4rem; font-size:0.8rem;">${voiceOpts}</select>
                        <button type="button" class="pill-btn danger dl-del" style="padding:0.2rem 0.45rem; min-height:28px;">✕</button>
                    </div>
                    <textarea rows="2" class="dl-line" placeholder="Dialogue line..." style="padding:0.45rem; font-size:0.85rem;">${d.line || ''}</textarea>
                `;
                lineBox.querySelector('.dl-char').addEventListener('input', (e) => { d.character = e.target.value; });
                lineBox.querySelector('.dl-voice').addEventListener('change', (e) => { d.voiceName = e.target.value; });
                lineBox.querySelector('.dl-line').addEventListener('input', (e) => {
                    d.line = e.target.value;
                    group.script = group.dialogues.map(x => x.line).join(' ');
                });
                lineBox.querySelector('.dl-del').addEventListener('click', () => {
                    group.dialogues.splice(dIdx, 1);
                    group.script = group.dialogues.map(x => x.line).join(' ');
                    renderScenes();
                });
                dlgWrap.appendChild(lineBox);
            });

            card.querySelector('.sc-add-line').addEventListener('click', () => {
                group.dialogues.push({ character: 'Speaker', line: '', voiceName: globalVoiceSelect.value || '' });
                renderScenes();
            });
            card.querySelector('.sc-dur').addEventListener('change', (e) => { group.duration = parseInt(e.target.value) || 5; });
            card.querySelector('.sc-prompt').addEventListener('input', (e) => { group.prompt = e.target.value; });
            card.querySelector('.sc-motion').addEventListener('change', (e) => { group.motion = e.target.value; });
            card.querySelector('.sc-del').addEventListener('click', () => {
                selectedGroups.splice(idx, 1);
                renderScenes();
            });

            filesList.appendChild(card);
        });
    }

    addSceneBtn?.addEventListener('click', () => {
        selectedGroups.push({
            id: Date.now(),
            files: [],
            prompt: '',
            script: '',
            dialogues: [{ character: 'Narrator', line: '', voiceName: '' }],
            duration: 5,
            voiceName: '',
            motion: 'cinematic',
            speed: 1.0
        });
        renderScenes();
    });

    clearAllScenesBtn?.addEventListener('click', () => {
        selectedGroups = [];
        pendingFiles = [];
        characterVoiceMap = {};
        if (attachedMediaInfo) attachedMediaInfo.style.display = 'none';
        renderCharacterVoices();
        renderScenes();
        showToast('Scenes cleared');
    });

    // ─── GENERATE VIDEO ──────────────────────────────────────────────────────
    async function startVideoGeneration(fromScenesTab = false) {
        const currentPrompt = masterPromptInput.value.trim();
        const promptChanged = !fromScenesTab && currentPrompt && currentPrompt !== lastParsedPrompt;
        if (selectedGroups.length === 0 || promptChanged) {
            if (!currentPrompt) {
                showToast('Write a prompt or add an image first', 'error');
                return;
            }
            statusText.textContent = 'Analyzing prompt into scenes...';
            progressSection.style.display = 'block';
            resultContainer.style.display = 'none';
            await parsePromptIntoScenes();
        }

        const formData = new FormData();
        formData.append('videoEngine', document.getElementById('video-engine-select')?.value || 'cinematic');
        formData.append('aspectRatio', aspectRatioSelect.value);
        formData.append('voiceName', globalVoiceSelect.value);
        formData.append('subtitlesEnabled', document.getElementById('subtitles-enabled')?.checked ?? true);
        formData.append('subtitleSize', document.getElementById('subtitle-size')?.value || '24');
        formData.append('subtitlePosition', document.getElementById('subtitle-position')?.value || 'bottom');
        formData.append('subtitleColor', 'white');
        const vol = document.getElementById('music-volume-slider')?.value || 50;
        formData.append('musicVolume', (vol / 100).toFixed(2));
        if (currentMusicUrl) formData.append('backgroundMusicUrl', currentMusicUrl);

        let fileIdx = 0;
        const groupMapping = selectedGroups.map(g => {
            const indices = [];
            g.files.forEach(f => {
                formData.append('videos', f);
                indices.push(fileIdx++);
            });
            return {
                id: g.id,
                prompt: g.prompt,
                script: g.script || '',
                dialogues: g.dialogues || [],
                voiceName: g.voiceName || '',
                speed: g.speed || 1.0,
                duration: g.duration || 5,
                motion: g.motion || 'cinematic',
                fileIndices: indices
            };
        });
        formData.append('groupMapping', JSON.stringify(groupMapping));

        progressSection.style.display = 'block';
        resultContainer.style.display = 'none';
        generateNowBtn.disabled = true;
        if (renderScenesBtn) renderScenesBtn.disabled = true;
        progressBar.style.width = '5%';
        statusPercentage.textContent = '5%';
        statusText.textContent = 'Starting video generation...';

        try {
            const res = await fetch('/api/process', { method: 'POST', body: formData });
            const data = await res.json();
            if (!res.ok || data.error) throw new Error(data.error || 'Failed to start job');
            currentJobId = data.jobId;
            pollJobStatus(data.jobId);
        } catch (err) {
            progressSection.style.display = 'none';
            generateNowBtn.disabled = false;
            if (renderScenesBtn) renderScenesBtn.disabled = false;
            showToast(err.message, 'error');
        }
    }

    function pollJobStatus(jobId) {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(async () => {
            try {
                const res = await fetch(`/api/status/${jobId}`);
                const data = await res.json();

                if (data.status === 'failed' || (data.status && data.status.startsWith('Error:'))) {
                    clearInterval(pollTimer);
                    progressSection.style.display = 'none';
                    generateNowBtn.disabled = false;
                    if (renderScenesBtn) renderScenesBtn.disabled = false;
                    showToast(data.error || data.status, 'error', 5000);
                    return;
                }

                const pct = data.progress || 0;
                progressBar.style.width = `${pct}%`;
                statusPercentage.textContent = `${pct}%`;
                statusText.textContent = data.statusMessage || data.status || 'Rendering...';

                const p1 = document.getElementById('step-pill-1');
                const p2 = document.getElementById('step-pill-2');
                const p3 = document.getElementById('step-pill-3');
                if (p1 && p2 && p3) {
                    p1.className = pct >= 25 ? 'step-pill done' : 'step-pill active';
                    p2.className = pct >= 55 ? 'step-pill done' : (pct >= 25 ? 'step-pill active' : 'step-pill');
                    p3.className = pct >= 100 ? 'step-pill done' : (pct >= 55 ? 'step-pill active' : 'step-pill');
                }

                if (data.status === 'completed' || pct === 100) {
                    clearInterval(pollTimer);
                    currentJobId = null;
                    progressSection.style.display = 'none';
                    generateNowBtn.disabled = false;
                    if (renderScenesBtn) renderScenesBtn.disabled = false;
                    resultVideo.src = data.videoUrl;
                    downloadLink.href = data.videoUrl;
                    downloadLink.download = data.videoUrl.split('/').pop();
                    resultContainer.style.display = 'block';
                    showToast('Video ready!', 'success');
                    loadHistory();
                }
            } catch (err) {
                console.warn('Poll error:', err);
            }
        }, 1500);
    }

    generateNowBtn?.addEventListener('click', () => startVideoGeneration(false));
    renderScenesBtn?.addEventListener('click', () => {
        switchView('create');
        startVideoGeneration(true);
    });

    cancelJobBtn?.addEventListener('click', async () => {
        if (pollTimer) clearInterval(pollTimer);
        if (currentJobId) {
            try { await fetch(`/api/cancel/${currentJobId}`, { method: 'POST' }); } catch (_) {}
        }
        currentJobId = null;
        progressSection.style.display = 'none';
        generateNowBtn.disabled = false;
        if (renderScenesBtn) renderScenesBtn.disabled = false;
        showToast('Cancelled');
    });

    // ─── MY VIDEOS HISTORY ───────────────────────────────────────────────────
    async function loadHistory() {
        if (!historyList) return;
        try {
            const res = await fetch('/api/history');
            const videos = await res.json();
            if (!videos.length) {
                historyList.innerHTML = '<p class="hint">No videos generated yet.</p>';
                return;
            }
            historyList.innerHTML = videos.map(v => `
                <div class="history-card">
                    <video src="${v.videoUrl}" controls playsinline style="width:100%; border-radius:8px; max-height:170px; background:#000;"></video>
                    <div style="display:flex; gap:0.4rem;">
                        <a href="${v.videoUrl}" download class="pill-btn" style="flex:1; text-align:center; text-decoration:none;">⬇️ Save</a>
                        ${typeof AndroidBridge !== 'undefined' ? `<button type="button" class="pill-btn share-vid-btn" data-url="${v.videoUrl}">📤 Share</button>` : ''}
                        <button type="button" class="pill-btn danger del-vid-btn" data-filename="${encodeURIComponent(v.filename)}">🗑️</button>
                    </div>
                </div>
            `).join('');

            historyList.querySelectorAll('.share-vid-btn').forEach(b => {
                b.addEventListener('click', () => AndroidBridge.shareVideo(b.dataset.url));
            });
            historyList.querySelectorAll('.del-vid-btn').forEach(b => {
                b.addEventListener('click', async () => {
                    await fetch(`/api/history/${b.dataset.filename}`, { method: 'DELETE' });
                    loadHistory();
                    showToast('Video deleted');
                });
            });
        } catch (err) {
            historyList.innerHTML = '<p class="hint" style="color:#f87171;">Failed to load videos.</p>';
        }
    }
    refreshHistoryBtn?.addEventListener('click', loadHistory);
    loadHistory();

    // ─── ANDROID BRIDGE INTEGRATION ──────────────────────────────────────────
    if (typeof AndroidBridge !== 'undefined') {
        if (shareResultBtn) {
            shareResultBtn.style.display = 'block';
            shareResultBtn.addEventListener('click', () => {
                if (resultVideo.src) {
                    const url = new URL(resultVideo.src, window.location.origin);
                    AndroidBridge.shareVideo(url.pathname);
                }
            });
        }
        document.addEventListener('click', (e) => {
            const link = e.target.closest('a[download]');
            if (link && link.href) {
                e.preventDefault();
                const url = new URL(link.href, window.location.origin);
                AndroidBridge.downloadVideo(url.pathname);
                AndroidBridge.vibrate(40);
            }
        }, true);

        const slot = document.getElementById('mobile-settings-slot');
        if (slot) {
            const currentServer = AndroidBridge.getServerUrl ? AndroidBridge.getServerUrl() : '';
            slot.innerHTML = `
                <div class="field" style="border-top:1px solid var(--border-color); padding-top:1rem;">
                    <label>Mode: ${AndroidBridge.isStandalone && AndroidBridge.isStandalone() ? 'Standalone (On-Device)' : 'Remote Server'}</label>
                    <input id="mobile-server-url" type="url" value="${currentServer}" placeholder="Leave empty for Standalone Mode">
                    <button type="button" onclick="updateMobileServer()" class="pill-btn" style="margin-top:0.5rem; width:100%;">Apply Mode</button>
                    <p class="hint" style="margin-top:0.5rem;">App v${AndroidBridge.getAppVersion()}</p>
                </div>
            `;
        }
    }
});

function updateMobileServer() {
    const input = document.getElementById('mobile-server-url');
    if (input && typeof AndroidBridge !== 'undefined') {
        const clean = (input.value || '').trim().replace(/\/+$/, '');
        AndroidBridge.setServerUrl(clean);
        AndroidBridge.showToast(clean ? 'Connecting to remote server...' : 'Switching to Standalone Mode...');
        setTimeout(() => window.location.reload(), 800);
    }
}
