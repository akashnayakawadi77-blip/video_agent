document.addEventListener('DOMContentLoaded', () => {
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const filesList = document.getElementById('files-list');
    const processBtn = document.getElementById('process-btn');
    const progressSection = document.getElementById('progress-section');
    const progressBar = document.getElementById('progress-bar');
    const statusText = document.getElementById('status-text');
    const sceneDetail = document.getElementById('scene-detail');
    const statusPercentage = document.getElementById('percentage');
    const resultSection = document.getElementById('result-container');
    const resultVideo = document.getElementById('result-video');
    const downloadBtn = document.getElementById('download-link');
    const cancelJobBtn = document.getElementById('cancel-job-btn');
    const historyList = document.getElementById('history-list');
    const refreshHistoryBtn = document.getElementById('refresh-history-btn');

    let currentJobId = null; // Track active job for cancel

    // ─── IN-APP TOAST NOTIFICATIONS (replaces native browser alert popups) ───
    function showToast(message, type = 'info', durationMs = 3800) {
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

    // ─── 1-TAP VIDEO TEMPLATES ────────────────────────────────────────────────
    const TEMPLATE_PRESETS = {
        reel: {
            ratio: '9:16',
            voice: 'gemini-mr-aarav',
            prompt: 'Scene 1 (4s): Hook shot of a modern smartphone glowing in neon light. Aarav says energetically: "Stop scrolling! Here is how AI makes studio videos in 60 seconds."\nScene 2 (5s): Sleek futuristic workspace with floating video timelines. Aarav says: "Just type your idea and pick a voice."\nMusic: upbeat electronic\nSubtitles: yellow, center'
        },
        youtube: {
            ratio: '16:9',
            voice: 'gemini-mr-aditya',
            prompt: 'Scene 1 (6s): Wide cinematic shot of a sunlit city skyline at sunrise. Aditya says confidently: "Welcome back! Today we explore how artificial intelligence is transforming everyday creativity."\nScene 2 (6s): Close-up of a clean creative desk with warm lighting. Aditya says: "Let us break it down step by step."\nMusic: inspiring corporate ambient\nSubtitles: white, bottom'
        },
        product: {
            ratio: '1:1',
            voice: 'gemini-mr-rohan',
            prompt: 'Scene 1 (5s): Dramatic studio product shot on dark marble with golden rim lighting. Rohan says warmly: "Meet the upgrade your daily routine has been waiting for."\nScene 2 (5s): Clean lifestyle shot in bright morning sunlight. Rohan says: "Designed for speed, built to last."\nMusic: modern upbeat pop\nSubtitles: white, bottom'
        },
        marathi: {
            ratio: '9:16',
            voice: 'gemini-mr-siddharth',
            prompt: 'Scene 1 (6s): Golden sunrise over Sahyadri hills with mist. Siddharth says deeply: "Namaskar mitranno! Aaj apan ek navin ani prabhavi AI video banavnar ahot."\nScene 2 (6s): Modern Pune city skyline at dusk with warm lights. Siddharth says: "Shuru karuya!"\nMusic: inspiring cinematic orchestral\nSubtitles: yellow, bottom'
        },
        realestate: {
            ratio: '16:9',
            voice: 'gemini-mr-omkar',
            prompt: 'Scene 1 (6s): Luxury modern apartment exterior surrounded by green trees in golden hour. Omkar says calmly: "Welcome to your dream residence, crafted for peaceful modern living."\nScene 2 (6s): Bright spacious living room with floor-to-ceiling windows. Omkar says: "Book your private tour today."\nMusic: calm acoustic piano\nSubtitles: white, bottom'
        }
    };

    document.querySelectorAll('.template-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const preset = TEMPLATE_PRESETS[btn.dataset.template];
            if (!preset) return;
            const ratioEl = document.getElementById('aspect-ratio-select');
            const voiceEl = document.getElementById('global-voice-select');
            const mpEl = document.getElementById('master-prompt-input');
            if (ratioEl) ratioEl.value = preset.ratio;
            if (voiceEl) voiceEl.value = preset.voice;
            if (mpEl) {
                mpEl.value = preset.prompt;
                mpEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            showToast(`Loaded "${btn.textContent.trim()}" template — tap Parse & Auto-Configure!`, 'success');
        });
    });

    // ─── THEME TOGGLE (Dark / Light) ──────────────────────────────────────────
    const themeToggle = document.getElementById('theme-toggle');
    let isLightMode = localStorage.getItem('theme') === 'light';

    function applyTheme() {
        if (isLightMode) {
            document.body.classList.add('light-mode');
            if (themeToggle) themeToggle.textContent = '☀️';
        } else {
            document.body.classList.remove('light-mode');
            if (themeToggle) themeToggle.textContent = '🌙';
        }
    }
    applyTheme();

    if (themeToggle) {
        themeToggle.addEventListener('click', () => {
            isLightMode = !isLightMode;
            localStorage.setItem('theme', isLightMode ? 'light' : 'dark');
            applyTheme();
        });
    }

    // ─── SETTINGS PANEL ────────────────────────────────────────────────────────
    const settingsBtn = document.getElementById('settings-btn');
    const settingsPanel = document.getElementById('settings-panel');
    const settingsClose = document.getElementById('settings-close');
    const settingsBackdrop = document.getElementById('settings-backdrop');
    const settingsSave = document.getElementById('settings-save');
    const settingsEngine = document.getElementById('settings-engine');
    const settingsRatio = document.getElementById('settings-ratio');
    const settingsConcurrency = document.getElementById('settings-concurrency');

    function openSettings() {
        if (settingsPanel) settingsPanel.style.display = 'block';
        if (settingsBackdrop) settingsBackdrop.style.display = 'block';
        // Populate from localStorage
        if (settingsEngine) settingsEngine.value = localStorage.getItem('videoEngine') || 'runwayml';
        if (settingsRatio) settingsRatio.value = localStorage.getItem('aspectRatio') || '16:9';
        if (settingsConcurrency) settingsConcurrency.value = localStorage.getItem('maxConcurrency') || '1';
    }
    function closeSettings() {
        if (settingsPanel) settingsPanel.style.display = 'none';
        if (settingsBackdrop) settingsBackdrop.style.display = 'none';
    }

    if (settingsBtn) settingsBtn.addEventListener('click', openSettings);
    if (settingsClose) settingsClose.addEventListener('click', closeSettings);
    if (settingsBackdrop) settingsBackdrop.addEventListener('click', closeSettings);

    if (settingsSave) {
        settingsSave.addEventListener('click', async () => {
            if (settingsEngine) localStorage.setItem('videoEngine', settingsEngine.value);
            if (settingsRatio) localStorage.setItem('aspectRatio', settingsRatio.value);
            if (settingsConcurrency) {
                const val = parseInt(settingsConcurrency.value);
                localStorage.setItem('maxConcurrency', val);
                // Apply to server
                try { await fetch('/api/settings', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ maxConcurrentJobs: val }) }); } catch(e) {}
            }
            settingsSave.textContent = '✅ Saved!';
            setTimeout(() => { settingsSave.textContent = '💾 Save Settings'; closeSettings(); }, 1200);
        });
    }

    // ─── KEYBOARD SHORTCUTS ────────────────────────────────────────────────────
    document.addEventListener('keydown', (e) => {
        // Ctrl+Enter = Generate
        if (e.ctrlKey && e.key === 'Enter') {
            e.preventDefault();
            if (processBtn && !processBtn.disabled) processBtn.click();
        }
        // Ctrl+U = Upload
        if (e.ctrlKey && e.key === 'u') {
            e.preventDefault();
            const fi = document.getElementById('file-input');
            if (fi) fi.click();
        }
        // Esc = Cancel job or close settings
        if (e.key === 'Escape') {
            if (settingsPanel && settingsPanel.style.display !== 'none') { closeSettings(); return; }
            if (currentJobId && cancelJobBtn) cancelJobBtn.click();
        }
    });

    // Tabs Logic — 3 tabs
    const tabManual = document.getElementById('tab-manual');
    const tabDirector = document.getElementById('tab-director');
    const tabScriptwriter = document.getElementById('tab-scriptwriter');
    const viewManual = document.getElementById('view-manual');
    const viewDirector = document.getElementById('view-director');
    const viewScriptwriter = document.getElementById('view-scriptwriter');

    function setActiveTab(activeTabBtn, activeView) {
        [tabManual, tabDirector, tabScriptwriter].forEach(b => {
            if (b) { b.classList.remove('active'); b.style.opacity = '0.6'; b.style.borderBottom = 'none'; }
        });
        [viewManual, viewDirector, viewScriptwriter].forEach(v => {
            if (v) v.style.display = 'none';
        });
        if (activeTabBtn) { activeTabBtn.classList.add('active'); activeTabBtn.style.opacity = '1'; activeTabBtn.style.borderBottom = '2px solid var(--primary)'; }
        if (activeView) { activeView.style.display = 'flex'; activeView.style.flexDirection = 'column'; }
    }

    // Make viewManual display block by default (not flex)
    if (viewManual) viewManual.style.display = 'block';

    if (tabManual) tabManual.addEventListener('click', () => { setActiveTab(tabManual, null); if (viewManual) viewManual.style.display = 'block'; });
    if (tabDirector) tabDirector.addEventListener('click', () => setActiveTab(tabDirector, viewDirector));
    if (tabScriptwriter) tabScriptwriter.addEventListener('click', () => setActiveTab(tabScriptwriter, viewScriptwriter));

    // ─── AI SCRIPT WRITER LOGIC ──────────────────────────────────────────────
    let swScenes = []; // holds last generated scenes

    const swGenerateBtn = document.getElementById('sw-generate-btn');
    const swOutputSection = document.getElementById('sw-output-section');
    const swScenesList = document.getElementById('sw-scenes-list');
    const swCopyBtn = document.getElementById('sw-copy-btn');
    const swSendDirectorBtn = document.getElementById('sw-send-director-btn');
    const swSendAutopilotBtn = document.getElementById('sw-send-autopilot-btn');

    if (swGenerateBtn) {
        swGenerateBtn.addEventListener('click', async () => {
            const topic = document.getElementById('sw-topic')?.value?.trim();
            if (!topic) { showToast('Please enter a topic first.'); return; }

            const lang = document.getElementById('sw-language')?.value || 'English';
            const tone = document.getElementById('sw-tone')?.value || 'Professional';
            const duration = document.getElementById('sw-duration')?.value || '60s';

            swGenerateBtn.disabled = true;
            swGenerateBtn.textContent = '⏳ Writing Script...';
            if (swOutputSection) swOutputSection.style.display = 'none';

            try {
                const res = await fetch('/api/write-script', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ topic, language: lang, tone, duration })
                });
                const data = await res.json();
                if (data.error) throw new Error(data.error);
                swScenes = data.scenes || [];
                renderScriptScenes(swScenes);
                if (swOutputSection) swOutputSection.style.display = 'block';
            } catch (err) {
                showToast('Script generation failed: ' + err.message);
            } finally {
                swGenerateBtn.disabled = false;
                swGenerateBtn.textContent = '✨ Write Script with AI';
            }
        });
    }

    function renderScriptScenes(scenes) {
        if (!swScenesList) return;
        swScenesList.innerHTML = '';
        scenes.forEach((scene, i) => {
            const card = document.createElement('div');
            card.style.cssText = 'background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:1rem;display:flex;flex-direction:column;gap:0.5rem;';

            const header = document.createElement('div');
            header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
            header.innerHTML = `
                <span style="font-weight:600;color:var(--primary);font-size:0.9rem;">Scene ${i+1}: ${scene.sceneTitle || ''}</span>
                <span style="font-size:0.72rem;color:var(--text-muted);background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:10px;">Scene ${i+1}/${scenes.length}</span>
            `;
            card.appendChild(header);

            // Voiceover editable
            const voLabel = document.createElement('label');
            voLabel.style.cssText = 'font-size:0.75rem;color:var(--text-muted);';
            voLabel.textContent = '🎤 Voiceover:';
            const voText = document.createElement('textarea');
            voText.style.cssText = 'width:100%;min-height:48px;resize:vertical;font-size:0.88rem;';
            voText.value = scene.voiceoverScript || '';
            voText.addEventListener('input', e => { swScenes[i].voiceoverScript = e.target.value; });
            card.appendChild(voLabel);
            card.appendChild(voText);

            // Visual prompt editable
            const vpLabel = document.createElement('label');
            vpLabel.style.cssText = 'font-size:0.75rem;color:var(--text-muted);';
            vpLabel.textContent = '🎬 Visual Prompt:';
            const vpText = document.createElement('textarea');
            vpText.style.cssText = 'width:100%;min-height:48px;resize:vertical;font-size:0.88rem;';
            vpText.value = scene.visualPrompt || '';
            vpText.addEventListener('input', e => { swScenes[i].visualPrompt = e.target.value; });
            card.appendChild(vpLabel);
            card.appendChild(vpText);

            swScenesList.appendChild(card);
        });
    }

    // Copy script as plain text
    if (swCopyBtn) {
        swCopyBtn.addEventListener('click', () => {
            const text = swScenes.map((s, i) => `Scene ${i+1}: ${s.sceneTitle}\nVoiceover: ${s.voiceoverScript}\nVisual: ${s.visualPrompt}`).join('\n\n');
            navigator.clipboard.writeText(text).then(() => {
                swCopyBtn.textContent = '✅ Copied!';
                setTimeout(() => { swCopyBtn.textContent = '📋 Copy'; }, 1500);
            });
        });
    }

    // Send to AI Director tab — populate the DIRECTOR script input and switch tab
    if (swSendDirectorBtn) {
        swSendDirectorBtn.addEventListener('click', () => {
            const directorScript = document.getElementById('director-script');
            if (directorScript && swScenes.length > 0) {
                // Build a combined scene-by-scene script for the Director
                const combined = swScenes.map((s, i) => `Scene ${i+1}: ${s.voiceoverScript}\nVisuals: ${s.visualPrompt}`).join('\n\n');
                directorScript.value = combined;
            }
            setActiveTab(tabDirector, viewDirector);
        });
    }

    // Full Auto-Pilot — create scene groups directly and trigger processing
    if (swSendAutopilotBtn) {
        swSendAutopilotBtn.addEventListener('click', async () => {
            if (swScenes.length === 0) { showToast('Please generate a script first.'); return; }

            // Build scene groups from Script Writer output
            swScenes.forEach((scene, i) => {
                selectedGroups.push({
                    id: 'group_autopilot_' + Date.now() + '_' + i,
                    files: [],
                    prompt: scene.visualPrompt || '',
                    script: scene.voiceoverScript || '',
                    voiceName: '',
                    speed: 1.0,
                    duration: 7
                });
            });

            // Switch to Manual tab to show progress
            setActiveTab(tabManual, null);
            if (viewManual) viewManual.style.display = 'block';
            renderFilesList();
            updateProcessButton();

            // Auto-trigger the process button after a short delay
            setTimeout(() => {
                if (processBtn && !processBtn.disabled) processBtn.click();
            }, 500);
        });
    }


    let selectedGroups = [];

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.add('dragover'), false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.remove('dragover'), false);
    });

    dropZone.addEventListener('drop', handleDrop, false);
    fileInput.addEventListener('change', handleFiles, false);

    function handleDrop(e) {
        const dt = e.dataTransfer;
        const files = dt.files;
        handleFiles({ target: { files } });
    }

    function handleFiles(e) {
        const files = Array.from(e.target.files).filter(f => {
            const type = f.type || '';
            const name = f.name.toLowerCase();
            return type.startsWith('video/') || type.startsWith('image/') || 
                   name.endsWith('.mp4') || name.endsWith('.mov') || 
                   name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.png');
        });
        
        if (files.length > 0) {
            selectedGroups.push({
                id: 'group_' + Date.now(),
                files: files,
                prompt: '',
                script: ''
            });
        }
        
        renderFilesList();
        updateProcessButton();
    }

    const VOICE_OPTIONS = [
        { value: '', label: '— Same as Global —' },
        { value: 'gemini-mr-aarav', label: 'Aarav (Maharashtrian, 22)' },
        { value: 'gemini-mr-rohan', label: 'Rohan (Maharashtrian, 26)' },
        { value: 'gemini-mr-aditya', label: 'Aditya (Maharashtrian, 28)' },
        { value: 'gemini-mr-siddharth', label: 'Siddharth (Maharashtrian, 31)' },
        { value: 'gemini-mr-omkar', label: 'Omkar (Maharashtrian, 34)' },
        { value: 'en-US-ChristopherNeural', label: 'Christopher (US Male)' },
        { value: 'en-US-GuyNeural', label: 'Guy (US Male)' },
        { value: 'en-US-EricNeural', label: 'Eric (US Male)' },
        { value: 'en-US-RogerNeural', label: 'Roger (US Male)' },
        { value: 'en-US-SteffanNeural', label: 'Steffan (US Male)' },
        { value: 'en-US-BrianNeural', label: 'Brian (US Male)' },
        { value: 'en-US-AndrewNeural', label: 'Andrew (US Male)' },
        { value: 'en-GB-RyanNeural', label: 'Ryan (UK Male)' },
        { value: 'en-GB-ThomasNeural', label: 'Thomas (UK Male)' },
        { value: 'en-AU-WilliamNeural', label: 'William (AU Male)' },
        { value: 'en-CA-LiamNeural', label: 'Liam (CA Male)' },
        { value: 'en-IE-ConnorNeural', label: 'Connor (IE Male)' },
        { value: 'en-US-JennyNeural', label: 'Jenny (US Female)' },
        { value: 'en-US-AriaNeural', label: 'Aria (US Female)' },
        { value: 'en-US-AnaNeural', label: 'Ana (US Female)' },
        { value: 'en-US-MichelleNeural', label: 'Michelle (US Female)' },
        { value: 'en-GB-SoniaNeural', label: 'Sonia (UK Female)' },
        { value: 'en-GB-MiaNeural', label: 'Mia (UK Female)' },
        { value: 'en-AU-NatashaNeural', label: 'Natasha (AU Female)' },
        { value: 'en-CA-ClaraNeural', label: 'Clara (CA Female)' },
        { value: 'en-IE-EmilyNeural', label: 'Emily (IE Female)' },
    ];

    let dragSrcIndex = null;

    function renderFilesList() {
        filesList.innerHTML = '';
        selectedGroups.forEach((group, groupIndex) => {
            const item = document.createElement('div');
            item.className = 'file-item';
            item.style.cssText = 'display:flex;flex-direction:column;gap:10px;padding:15px;background:rgba(255,255,255,0.05);border-radius:12px;margin-bottom:10px;border:1px solid rgba(255,255,255,0.08);transition:opacity 0.15s,transform 0.15s;';
            item.draggable = true;
            item.dataset.index = groupIndex;

            // ── Drag events ───────────────────────────────────────
            item.addEventListener('dragstart', (e) => {
                dragSrcIndex = groupIndex;
                e.dataTransfer.effectAllowed = 'move';
                item.style.opacity = '0.4';
            });
            item.addEventListener('dragend', () => { item.style.opacity = '1'; });
            item.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; item.style.transform = 'scale(1.01)'; });
            item.addEventListener('dragleave', () => { item.style.transform = ''; });
            item.addEventListener('drop', (e) => {
                e.preventDefault();
                item.style.transform = '';
                if (dragSrcIndex === null || dragSrcIndex === groupIndex) return;
                // Reorder selectedGroups
                const moved = selectedGroups.splice(dragSrcIndex, 1)[0];
                selectedGroups.splice(groupIndex, 0, moved);
                dragSrcIndex = null;
                renderFilesList();
            });
            
            // ── Header row ──────────────────────────────────────

            const headerRow = document.createElement('div');
            headerRow.style.cssText = 'display:flex;justify-content:space-between;align-items:flex-start;';

            const thumbnailsContainer = document.createElement('div');
            thumbnailsContainer.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;';

            group.files.forEach(file => {
                const type = file.type || '';
                const name = file.name.toLowerCase();
                const isVideo = type.startsWith('video/') || name.endsWith('.mp4') || name.endsWith('.mov');
                const mediaPreview = document.createElement(isVideo ? 'video' : 'img');
                mediaPreview.src = URL.createObjectURL(file);
                mediaPreview.style.cssText = 'width:80px;height:80px;object-fit:cover;border-radius:6px;';
                if (isVideo) { mediaPreview.muted = true; mediaPreview.play().catch(() => {}); }
                const thumbWrapper = document.createElement('div');
                thumbWrapper.style.cssText = 'display:flex;flex-direction:column;align-items:center;width:80px;';
                const label = document.createElement('span');
                label.textContent = file.name;
                label.style.cssText = 'font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%;text-align:center;margin-top:4px;color:var(--text-muted);';
                thumbWrapper.appendChild(mediaPreview);
                thumbWrapper.appendChild(label);
                thumbnailsContainer.appendChild(thumbWrapper);
            });

            const headerLeft = document.createElement('div');
            headerLeft.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;';
            const sceneLabel = document.createElement('span');
            sceneLabel.style.cssText = 'font-weight:600;color:var(--primary);font-size:0.95rem;';
            sceneLabel.textContent = `Scene ${groupIndex + 1}  (${group.files.length} file${group.files.length > 1 ? 's' : ''})`;
            headerLeft.appendChild(sceneLabel);
            headerLeft.appendChild(thumbnailsContainer);

            const removeBtn = document.createElement('button');
            removeBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
            removeBtn.style.cssText = 'background:none;border:none;color:#ef4444;cursor:pointer;padding:4px;flex-shrink:0;';
            removeBtn.onclick = () => { selectedGroups.splice(groupIndex, 1); renderFilesList(); updateProcessButton(); };

            headerRow.appendChild(headerLeft);
            headerRow.appendChild(removeBtn);
            item.appendChild(headerRow);

            // ── AI Prompt ────────────────────────────────────────
            const promptInput = document.createElement('textarea');
            promptInput.placeholder = 'Enter AI instructions for this scene (e.g. cinematic pan right, dramatic lighting)...';
            promptInput.style.cssText = 'width:100%;min-height:55px;resize:vertical;';
            promptInput.value = group.prompt || '';
            promptInput.addEventListener('input', e => group.prompt = e.target.value);
            item.appendChild(promptInput);

            // ── Voiceover Script (if set from master prompt) ──────
            if (group.script) {
                const scriptRow = document.createElement('div');
                scriptRow.style.cssText = 'display:flex;gap:0.5rem;align-items:flex-start;background:rgba(255,46,147,0.06);border:1px solid rgba(255,46,147,0.15);border-radius:8px;padding:0.5rem 0.75rem;';
                const scriptIcon = document.createElement('span');
                scriptIcon.textContent = '🎤';
                scriptIcon.style.cssText = 'font-size:1rem;line-height:1.5;';
                const scriptInput = document.createElement('textarea');
                scriptInput.placeholder = 'Voiceover narration for this scene...';
                scriptInput.style.cssText = 'flex:1;min-height:40px;resize:vertical;font-size:0.85rem;background:transparent;border:none;color:var(--text-main);outline:none;font-family:inherit;';
                scriptInput.value = group.script;
                scriptInput.addEventListener('input', e => group.script = e.target.value);
                scriptRow.appendChild(scriptIcon);
                scriptRow.appendChild(scriptInput);
                if (group.duration) {
                    const durBadge = document.createElement('span');
                    durBadge.textContent = `${group.duration}s`;
                    durBadge.style.cssText = 'font-size:0.72rem;color:var(--text-muted);background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:10px;white-space:nowrap;align-self:center;';
                    scriptRow.appendChild(durBadge);
                }
                item.appendChild(scriptRow);
            }

            // ── Scene Controls Row (Voice + Speed) ───────────────
            const controlsRow = document.createElement('div');
            controlsRow.style.cssText = 'display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;';

            // Per-scene voice selector
            const voiceWrap = document.createElement('div');
            voiceWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;flex:1;min-width:160px;';
            voiceWrap.innerHTML = `<label style="font-size:0.75rem;color:var(--text-muted);">🎤 Voice (this scene)</label>`;
            const voiceSel = document.createElement('select');
            voiceSel.style.cssText = 'padding:0.5rem 0.7rem;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.5);color:white;font-size:0.85rem;outline:none;';
            VOICE_OPTIONS.forEach(opt => {
                const o = document.createElement('option');
                o.value = opt.value;
                o.textContent = opt.label;
                if ((group.voiceName || '') === opt.value) o.selected = true;
                voiceSel.appendChild(o);
            });
            voiceSel.addEventListener('change', e => group.voiceName = e.target.value);
            voiceWrap.appendChild(voiceSel);
            controlsRow.appendChild(voiceWrap);

            // Speed control
            const speedWrap = document.createElement('div');
            speedWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;min-width:130px;';
            const speedVal = group.speed || 1.0;
            speedWrap.innerHTML = `<label style="font-size:0.75rem;color:var(--text-muted);">⏩ Speed: <span id="speed-label-${groupIndex}">${speedVal}x</span></label>`;
            const speedSlider = document.createElement('input');
            speedSlider.type = 'range';
            speedSlider.min = '0.5'; speedSlider.max = '2.0'; speedSlider.step = '0.25';
            speedSlider.value = speedVal;
            speedSlider.style.cssText = 'width:100%;accent-color:var(--primary);cursor:pointer;';
            speedSlider.addEventListener('input', e => {
                group.speed = parseFloat(e.target.value);
                const lbl = document.getElementById(`speed-label-${groupIndex}`);
                if (lbl) lbl.textContent = group.speed + 'x';
            });
            speedWrap.appendChild(speedSlider);
            controlsRow.appendChild(speedWrap);

            item.appendChild(controlsRow);
            filesList.appendChild(item);
        });
    }


    function updateProcessButton() {
        processBtn.disabled = selectedGroups.length === 0;
        // Show/hide scenes header and clear all button
        const scenesHeader = document.getElementById('scenes-header');
        const clearAllBtn = document.getElementById('clear-all-scenes-btn');
        if (scenesHeader) scenesHeader.style.display = selectedGroups.length > 0 ? 'block' : 'none';
        if (clearAllBtn) clearAllBtn.style.display = selectedGroups.length > 0 ? 'block' : 'none';
    }

    // Wire "Clear All" button
    const clearAllScenesBtn = document.getElementById('clear-all-scenes-btn');
    if (clearAllScenesBtn) {
        clearAllScenesBtn.addEventListener('click', () => {
            if (selectedGroups.length === 0) return;
            if (!confirm(`Remove all ${selectedGroups.length} scenes?`)) return;
            selectedGroups.length = 0;
            renderFilesList();
            updateProcessButton();
        });
    }

    // ── Subtitle color picker ──────────────────────────────────────────────
    let selectedSubtitleColor = 'white';
    document.querySelectorAll('.sub-color-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.sub-color-btn').forEach(b => b.style.border = '2px solid transparent');
            btn.style.border = '2px solid var(--primary)';
            selectedSubtitleColor = btn.dataset.color;
        });
    });

    // ─── MASTER PROMPT — PARSE & AUTO-CONFIGURE ──────────────────────────────────
    const masterParseBtn = document.getElementById('master-parse-btn');
    const masterPromptInput = document.getElementById('master-prompt-input');
    const masterParseStatus = document.getElementById('master-parse-status');
    const masterParsedPreview = document.getElementById('master-parsed-preview');
    const masterParsedScenes = document.getElementById('master-parsed-scenes');
    const masterParsedConfig = document.getElementById('master-parsed-config');
    const masterApplyBtn = document.getElementById('master-apply-btn');

    let lastParsedResult = null;

    if (masterParseBtn) {
        masterParseBtn.addEventListener('click', async () => {
            const prompt = masterPromptInput?.value?.trim();
            if (!prompt) { showToast('Please write a detailed prompt first.'); return; }

            masterParseBtn.disabled = true;
            masterParseBtn.textContent = '⏳ Parsing with AI...';
            if (masterParseStatus) { masterParseStatus.style.display = 'inline'; masterParseStatus.textContent = 'Analyzing your prompt...'; }
            if (masterParsedPreview) masterParsedPreview.style.display = 'none';

            try {
                const res = await fetch('/api/parse-prompt', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ masterPrompt: prompt })
                });
                const data = await res.json();
                if (data.error) throw new Error(data.error);

                lastParsedResult = data;
                renderParsedPreview(data);
                if (masterParsedPreview) masterParsedPreview.style.display = 'block';
                if (masterParseStatus) masterParseStatus.textContent = `✅ Parsed ${data.scenes?.length || 0} scenes, ${Object.keys(data.characterVoiceMap || {}).length} characters`;

            } catch (err) {
                showToast('Parse failed: ' + err.message);
                if (masterParseStatus) masterParseStatus.textContent = '❌ Failed';
            } finally {
                masterParseBtn.disabled = false;
                masterParseBtn.textContent = '🧠 Parse & Auto-Configure';
            }
        });
    }

    function renderParsedPreview(data) {
        if (!masterParsedScenes || !masterParsedConfig) return;
        masterParsedScenes.innerHTML = '';
        (data.scenes || []).forEach((scene, i) => {
            const voiceId = (data.characterVoiceMap || {})[scene.character] || 'Default';
            const card = document.createElement('div');
            card.style.cssText = 'background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:0.75rem;';
            card.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <span style="font-weight:600;color:var(--primary);font-size:0.85rem;">Scene ${i+1}: ${scene.sceneTitle || ''}</span>
                    <span style="font-size:0.7rem;color:var(--text-muted);background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:10px;">${scene.duration || 5}s</span>
                </div>
                <div style="font-size:0.8rem;margin-bottom:3px;">🎤 <strong>${scene.character}</strong> → <em style="color:var(--accent);">${voiceId.replace('Neural','')}</em></div>
                <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:2px;">💬 "${scene.voiceoverScript || ''}"</div>
                <div style="font-size:0.72rem;color:rgba(255,255,255,0.35);">🎬 ${scene.visualPrompt || ''}</div>
            `;
            masterParsedScenes.appendChild(card);
        });
        const subs = data.subtitles || {};
        const charMap = data.characterVoiceMap || {};
        const charList = Object.entries(charMap).map(([name, voice]) => `${name} → ${voice.replace('Neural','')}`).join(' • ');
        masterParsedConfig.innerHTML = `
            <div style="background:rgba(255,255,255,0.04);padding:6px 12px;border-radius:8px;">🎵 <strong>Music:</strong> ${data.soundtrackMood || 'cinematic ambient'}</div>
            <div style="background:rgba(255,255,255,0.04);padding:6px 12px;border-radius:8px;">💬 <strong>Subtitles:</strong> ${subs.enabled !== false ? '✅ On' : '❌ Off'} • ${subs.color || 'white'} • ${subs.position || 'bottom'}</div>
            <div style="background:rgba(255,255,255,0.04);padding:6px 12px;border-radius:8px;">👥 <strong>Voices:</strong> ${charList || 'Default'}</div>
        `;
    }

    if (masterApplyBtn) {
        masterApplyBtn.addEventListener('click', () => {
            if (!lastParsedResult || !lastParsedResult.scenes) {
                showToast('Nothing parsed yet. Click "Parse & Auto-Configure" first.');
                return;
            }
            const data = lastParsedResult;
            const charMap = data.characterVoiceMap || {};

            // 1. Build scene groups from parsed scenes
            const parsedScenes = data.scenes || [];
            parsedScenes.forEach((scene, i) => {
                const voiceId = charMap[scene.character] || '';
                selectedGroups.push({
                    id: 'group_master_' + Date.now() + '_' + i,
                    files: [],
                    prompt: scene.visualPrompt || scene.sceneTitle || '',
                    script: scene.voiceoverScript || '',
                    voiceName: voiceId,
                    speed: 1.0,
                    duration: scene.duration || 5
                });
            });

            // 2. Auto-fill soundtrack prompt
            const soundtrackMood = data.soundtrackMood || '';
            const musicPromptEl = document.getElementById('ai-music-prompt');
            if (musicPromptEl && soundtrackMood) musicPromptEl.value = soundtrackMood;

            // 3. Auto-set subtitle settings
            const subs = data.subtitles || {};
            const subEnabled = document.getElementById('subtitles-enabled');
            const subPosition = document.getElementById('subtitle-position');
            if (subEnabled) subEnabled.checked = subs.enabled !== false;
            if (subPosition && subs.position) subPosition.value = subs.position;
            if (subs.color) {
                selectedSubtitleColor = subs.color;
                document.querySelectorAll('.sub-color-btn').forEach(btn => {
                    btn.style.border = btn.dataset.color === subs.color ? '2px solid var(--primary)' : '2px solid transparent';
                });
            }

            // 4. Set global voice to first character's voice
            const firstVoice = Object.values(charMap)[0];
            const globalVoiceSel = document.getElementById('global-voice-select');
            if (globalVoiceSel && firstVoice) {
                globalVoiceSel.value = firstVoice;
                localStorage.setItem('globalVoiceName', firstVoice);
            }

            // 5. Render scene cards and enable process button
            renderFilesList();
            updateProcessButton();

            // 6. Visual feedback
            masterApplyBtn.textContent = '✅ Applied!';
            setTimeout(() => { masterApplyBtn.textContent = '✅ Apply to All Panels'; }, 2000);
            const filesListEl = document.getElementById('files-list');
            if (filesListEl) setTimeout(() => filesListEl.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
        });
    }

    const aiGenerateBtn = document.getElementById('ai-generate-btn');


    const aiIdeaInput = document.getElementById('ai-idea-input');
    const videoEngineSelect = document.getElementById('video-engine-select');
    const aspectRatioSelect = document.getElementById('aspect-ratio-select');
    
    // ─── IMAGE-TO-VIDEO: Start & End Image Upload ────────────────────────────────
    const aiStartImageInput = document.getElementById('ai-start-image');
    const aiStartPreview = document.getElementById('ai-start-preview');
    const aiStartPlaceholder = document.getElementById('ai-start-placeholder');
    const aiStartClear = document.getElementById('ai-start-clear');

    const aiEndImageInput = document.getElementById('ai-end-image');
    const aiEndPreview = document.getElementById('ai-end-preview');
    const aiEndPlaceholder = document.getElementById('ai-end-placeholder');
    const aiEndClear = document.getElementById('ai-end-clear');

    const aiGenStatus = document.getElementById('ai-gen-status');

    let currentStartFile = null;
    let currentEndFile = null;

    function setupImageUpload(input, preview, placeholder, clearBtn, storeFn) {
        if (!input) return;
        input.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            storeFn(file);
            preview.src = URL.createObjectURL(file);
            preview.style.display = 'block';
            placeholder.style.display = 'none';
            clearBtn.style.display = 'inline-block';
        });
        clearBtn.addEventListener('click', () => {
            storeFn(null);
            input.value = '';
            preview.src = '';
            preview.style.display = 'none';
            placeholder.style.display = 'flex';
            clearBtn.style.display = 'none';
        });
    }

    setupImageUpload(aiStartImageInput, aiStartPreview, aiStartPlaceholder, aiStartClear, (f) => { currentStartFile = f; });
    setupImageUpload(aiEndImageInput, aiEndPreview, aiEndPlaceholder, aiEndClear, (f) => { currentEndFile = f; });

    // ─── GENERATE SCENE BUTTON ────────────────────────────────────────────────────
    aiGenerateBtn.addEventListener('click', async () => {
        if (!currentStartFile) {
            showToast('Please upload a Start Image first.');
            return;
        }

        const prompt = aiIdeaInput.value.trim();
        const durationSec = parseInt(document.getElementById('ai-duration-input')?.value || '5');

        const originalText = aiGenerateBtn.textContent;
        aiGenerateBtn.textContent = 'Generating...';
        aiGenerateBtn.disabled = true;
        if (aiGenStatus) { aiGenStatus.style.display = 'block'; aiGenStatus.textContent = '⏳ Generating scene clip...'; }

        try {
            // Build the group files array — start image required, end image optional
            const files = [currentStartFile];
            if (currentEndFile) files.push(currentEndFile);

            // Build a rich prompt that includes the end-frame target and timing
            let fullPrompt = prompt || 'Smooth cinematic animation';
            if (currentEndFile) fullPrompt += ` | Transition to end frame`;
            fullPrompt += ` | Duration: ${durationSec} seconds`;

            // Add as a new scene group
            selectedGroups.push({
                id: 'group_' + Date.now(),
                files,
                prompt: fullPrompt,
                script: prompt, // Use the user's prompt as voiceover basis too
                speed: 1.0,
                voiceName: '',
                duration: durationSec
            });

            // Reset the form
            currentStartFile = null;
            currentEndFile = null;
            if (aiStartImageInput) aiStartImageInput.value = '';
            if (aiEndImageInput) aiEndImageInput.value = '';
            if (aiStartPreview) { aiStartPreview.src = ''; aiStartPreview.style.display = 'none'; }
            if (aiEndPreview) { aiEndPreview.src = ''; aiEndPreview.style.display = 'none'; }
            if (aiStartPlaceholder) aiStartPlaceholder.style.display = 'flex';
            if (aiEndPlaceholder) aiEndPlaceholder.style.display = 'flex';
            if (aiStartClear) aiStartClear.style.display = 'none';
            if (aiEndClear) aiEndClear.style.display = 'none';
            aiIdeaInput.value = '';
            if (document.getElementById('ai-duration-input')) document.getElementById('ai-duration-input').value = '5';

            renderFilesList();
            updateProcessButton();

            if (aiGenStatus) { aiGenStatus.textContent = `✅ Scene ${selectedGroups.length} added! You can add more scenes or click Generate Masterpiece.`; }

        } catch (err) {
            showToast('Scene creation failed: ' + err.message);
            if (aiGenStatus) aiGenStatus.style.display = 'none';
        } finally {
            aiGenerateBtn.textContent = originalText;
            aiGenerateBtn.disabled = false;
        }
    });

    // ─── GLOBAL VOICEOVER ────────────────────────────────────────────────────────
    const aiMusicPrompt = document.getElementById('ai-music-prompt');
    const aiMusicBtn = document.getElementById('ai-music-btn');
    const aiMusicPlayerContainer = document.getElementById('ai-music-player-container');
    const aiMusicAudio = document.getElementById('ai-music-audio');
    const aiMusicClear = document.getElementById('ai-music-clear');
    let currentMusicUrl = null;

    const globalVoiceSelect = document.getElementById('global-voice-select');
    const aiVoiceTestInput = document.getElementById('ai-voice-test-input');
    const aiVoiceTestBtn = document.getElementById('ai-voice-test-btn');
    const aiVoicePlayerContainer = document.getElementById('ai-voice-player-container');
    const aiVoiceAudio = document.getElementById('ai-voice-audio');

    if (localStorage.getItem('globalVoiceName') && globalVoiceSelect) {
        globalVoiceSelect.value = localStorage.getItem('globalVoiceName');
    }
    if (globalVoiceSelect) globalVoiceSelect.addEventListener('change', () => { localStorage.setItem('globalVoiceName', globalVoiceSelect.value); });

    if (aiVoiceTestBtn) {
        aiVoiceTestBtn.addEventListener('click', async () => {
            const text = aiVoiceTestInput?.value?.trim();
            if (!text) { showToast('Please type a dialog to test the voice.'); return; }
            const voiceName = globalVoiceSelect?.value;
            const orig = aiVoiceTestBtn.textContent;
            aiVoiceTestBtn.textContent = 'Testing...'; aiVoiceTestBtn.disabled = true;
            try {
                const res = await fetch('/api/test-voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voiceName }) });
                const data = await res.json();
                if (data.error) throw new Error(data.error);
                if (aiVoiceAudio) aiVoiceAudio.src = data.audioUrl;
                if (aiVoicePlayerContainer) aiVoicePlayerContainer.style.display = 'flex';
                if (aiVoiceAudio) aiVoiceAudio.play().catch(() => {});
            } catch (err) { showToast('Voice Testing Error: ' + err.message); }
            finally { aiVoiceTestBtn.textContent = orig; aiVoiceTestBtn.disabled = false; }
        });
    }

    if (aiMusicBtn) {
        aiMusicBtn.addEventListener('click', async () => {
            const prompt = aiMusicPrompt?.value?.trim();
            if (!prompt) { showToast('Please describe the soundtrack.'); return; }
            const orig = aiMusicBtn.textContent;
            aiMusicBtn.textContent = 'Searching...'; aiMusicBtn.disabled = true;
            try {
                const res = await fetch('/api/generate-music', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
                const data = await res.json();
                if (data.error) throw new Error(data.error);
                currentMusicUrl = data.musicUrl;
                if (aiMusicAudio) { aiMusicAudio.src = currentMusicUrl; }
                if (aiMusicPlayerContainer) aiMusicPlayerContainer.style.display = 'flex';
                const trackInfo = document.getElementById('ai-music-track-info');
                if (trackInfo) trackInfo.textContent = data.trackName ? `🎵 "${data.trackName}" by ${data.artistName}` : 'Soundtrack Preview:';
                if (aiMusicAudio) aiMusicAudio.play().catch(() => {});
            } catch (err) { showToast('Music Error: ' + err.message); }
            finally { aiMusicBtn.textContent = orig; aiMusicBtn.disabled = false; }
        });
    }
    if (aiMusicClear) {
        aiMusicClear.addEventListener('click', () => {
            currentMusicUrl = null;
            if (aiMusicAudio) aiMusicAudio.src = '';
            if (aiMusicPlayerContainer) aiMusicPlayerContainer.style.display = 'none';
            if (aiMusicPrompt) aiMusicPrompt.value = '';
        });
    }

    videoEngineSelect.value = localStorage.getItem('videoEngine') || 'runwayml';
    aspectRatioSelect.value = localStorage.getItem('aspectRatio') || '16:9';

    processBtn.addEventListener('click', async () => {

        if (selectedGroups.length === 0) return;

        processBtn.disabled = true;
        progressSection.style.display = 'block';
        resultSection.style.display = 'none';
        progressBar.style.width = '0%';
        statusText.textContent = 'Uploading files...';
        statusPercentage.textContent = '0%';

        const formData = new FormData();
        
        localStorage.setItem('videoEngine', videoEngineSelect.value);
        localStorage.setItem('aspectRatio', aspectRatioSelect.value);
        
        formData.append('videoEngine', videoEngineSelect.value);
        formData.append('aspectRatio', aspectRatioSelect.value);
        formData.append('voiceName', globalVoiceSelect.value);

        // Subtitle style settings
        const subtitlesEnabled = document.getElementById('subtitles-enabled');
        const subtitleSize = document.getElementById('subtitle-size');
        const subtitlePosition = document.getElementById('subtitle-position');
        const musicVolumeSlider = document.getElementById('music-volume-slider');
        formData.append('subtitlesEnabled', subtitlesEnabled ? subtitlesEnabled.checked : true);
        formData.append('subtitleSize', subtitleSize ? subtitleSize.value : '24');
        formData.append('subtitlePosition', subtitlePosition ? subtitlePosition.value : 'bottom');
        formData.append('subtitleColor', selectedSubtitleColor || 'white');
        formData.append('musicVolume', musicVolumeSlider ? (musicVolumeSlider.value / 100).toFixed(2) : '0.5');

        if (currentMusicUrl) {
            formData.append('backgroundMusicUrl', currentMusicUrl);
        }

        const groupMapping = [];
        let globalFileIndex = 0;

        selectedGroups.forEach((group) => {
            const groupData = {
                id: group.id,
                prompt: group.prompt,
                script: group.script || '',
                voiceName: group.voiceName || '',   // per-scene voice (empty = use global)
                speed: group.speed || 1.0,           // per-scene speed multiplier
                duration: group.duration || 5,       // scene duration in seconds
                fileIndices: []
            };
            
            group.files.forEach(file => {
                formData.append('videos', file);
                groupData.fileIndices.push(globalFileIndex);
                globalFileIndex++;
            });
            
            groupMapping.push(groupData);
        });


        formData.append('groupMapping', JSON.stringify(groupMapping));

        try {
            const res = await fetch('/api/process', {
                method: 'POST',
                body: formData
            });

            const data = await res.json();
            if (data.error) {
                throw new Error(data.error);
            }

            const jobId = data.jobId;
            pollStatus(jobId);
        } catch (err) {
            statusText.textContent = 'Upload failed';
            showToast('Upload failed: ' + err.message);
            processBtn.disabled = false;
        }
    });

    function pollStatus(jobId) {
        currentJobId = jobId;
        const queueBanner = document.getElementById('queue-banner');
        const queuePositionText = document.getElementById('queue-position-text');

        const pollInterval = setInterval(async () => {
            try {
                const statusRes = await fetch(`/api/status/${jobId}`);
                const statusData = await statusRes.json();

                // --- Cancelled ---
                if (statusData.status === 'cancelled') {
                    clearInterval(pollInterval);
                    progressSection.style.display = 'none';
                    statusText.textContent = 'Job cancelled.';
                    processBtn.disabled = false;
                    currentJobId = null;
                    return;
                }

                // --- Queue state ---
                const isQueued = statusData.queuePosition && statusData.queuePosition > 0 && statusData.progress === 0 && !statusData.status.startsWith('Error');
                if (isQueued) {
                    queueBanner.style.display = 'flex';
                    const pos = statusData.queuePosition;
                    queuePositionText.textContent = `Your job is #${pos} in the queue`;
                    statusText.textContent = `Waiting in queue (position #${pos})`;
                    if (sceneDetail) sceneDetail.textContent = 'Will start automatically when current job finishes...';
                    progressBar.style.width = '0%';
                    statusPercentage.textContent = 'Queued';
                    return;
                }
                queueBanner.style.display = 'none';

                // --- Error state ---
                if (statusData.status && statusData.status.startsWith('Error:')) {
                    clearInterval(pollInterval);
                    progressSection.style.display = 'none';
                    processBtn.disabled = false;
                    currentJobId = null;
                    showToast(`❌ Processing failed:\n\n${statusData.status.replace('Error: ', '')}`);
                    return;
                }

                // --- Normal progress ---
                progressBar.style.width = `${statusData.progress}%`;
                statusPercentage.textContent = `${statusData.progress}%`;
                const p1 = document.getElementById('step-pill-1');
                const p2 = document.getElementById('step-pill-2');
                const p3 = document.getElementById('step-pill-3');
                if (p1 && p2 && p3) {
                    const pct = statusData.progress || 0;
                    p1.className = pct >= 25 ? 'step-pill done' : 'step-pill active';
                    p2.className = pct >= 55 ? 'step-pill done' : (pct >= 25 ? 'step-pill active' : 'step-pill');
                    p3.className = pct >= 100 ? 'step-pill done' : (pct >= 55 ? 'step-pill active' : 'step-pill');
                }
                statusText.textContent = statusData.status;
                if (sceneDetail && statusData.sceneDetail && statusData.sceneDetail !== statusData.status) {
                    sceneDetail.textContent = statusData.sceneDetail;
                }

                // --- Completed ---
                if (statusData.status === 'completed' || statusData.progress === 100) {
                    clearInterval(pollInterval);
                    currentJobId = null;
                    queueBanner.style.display = 'none';
                    
                    resultVideo.src = statusData.videoUrl;
                    downloadBtn.href = statusData.videoUrl;
                    downloadBtn.download = statusData.videoUrl.split('/').pop();
                    
                    progressSection.style.display = 'none';
                    resultSection.style.display = 'block';
                    processBtn.disabled = false;

                    // Refresh history panel to show new video
                    loadHistory();
                }
            } catch (err) {
                console.warn('Poll error:', err);
            }
        }, 2000);
    }

    // --- CANCEL JOB ---
    if (cancelJobBtn) {
        cancelJobBtn.addEventListener('click', async () => {
            if (!currentJobId) return;
            if (!confirm('Cancel the current job? This will stop processing.')) return;
            try {
                await fetch(`/api/cancel/${currentJobId}`, { method: 'POST' });
                progressSection.style.display = 'none';
                processBtn.disabled = false;
                currentJobId = null;
            } catch (e) {
                showToast('Failed to cancel: ' + e.message);
            }
        });
    }

    // --- MY VIDEOS HISTORY ---
    async function loadHistory() {
        if (!historyList) return;
        try {
            const res = await fetch('/api/history');
            const videos = await res.json();
            if (!videos || videos.length === 0) {
                historyList.innerHTML = '<p style="color: var(--text-muted); font-size: 0.9rem;">No videos generated yet. Your finished videos will appear here.</p>';
                return;
            }
            historyList.innerHTML = videos.map(v => {
                const date = new Date(v.createdAt).toLocaleString();
                const dur = v.duration ? `${Math.floor(v.duration/60)}m ${v.duration%60}s` : '—';
                return `
                <div style="display: flex; align-items: center; gap: 1rem; background: rgba(0,0,0,0.3); padding: 0.85rem 1rem; border-radius: 10px; border: 1px solid rgba(255,255,255,0.07);">
                    <video src="${v.videoUrl}" style="width: 100px; height: 60px; object-fit: cover; border-radius: 6px; flex-shrink:0; background:#000;"></video>
                    <div style="flex:1; min-width:0;">
                        <div style="font-weight: 500; font-size: 0.88rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${v.filename}</div>
                        <div style="font-size: 0.77rem; color: var(--text-muted); margin-top: 3px;">${date} &nbsp;·&nbsp; ${dur} &nbsp;·&nbsp; ${v.sceneCount || '?'} scenes &nbsp;·&nbsp; ${v.aspectRatio || ''}</div>
                    </div>
                    <div style="display:flex; gap:0.5rem; flex-shrink:0;">
                        <a href="${v.videoUrl}" download style="background: var(--primary); color: white; border: none; padding: 0.4rem 0.8rem; border-radius: 7px; cursor: pointer; text-decoration: none; font-size: 0.82rem;">⬇️ Download</a>
                        <button class="delete-video-btn" data-filename="${v.filename.replace(/"/g, '&quot;').replace(/'/g, '&#39;')}" style="background: rgba(239,68,68,0.15); border: 1px solid rgba(239,68,68,0.3); color: #ef4444; padding: 0.4rem 0.7rem; border-radius: 7px; cursor: pointer; font-size: 0.82rem;">🗑️</button>
                    </div>
                </div>`;
            }).join('');
        } catch (e) {
            historyList.innerHTML = `<p style="color: #ef4444; font-size: 0.85rem;">Failed to load history: ${e.message}</p>`;
        }

        // Wire delete buttons via event delegation (avoids XSS from inline onclick)
        historyList.querySelectorAll('.delete-video-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const filename = btn.dataset.filename;
                if (!confirm(`Delete "${filename}"? This cannot be undone.`)) return;
                btn.textContent = '...';
                btn.disabled = true;
                try {
                    await fetch(`/api/history/${encodeURIComponent(filename)}`, { method: 'DELETE' });
                    loadHistory();
                } catch (e) {
                    showToast('Delete failed: ' + e.message);
                    btn.textContent = '🗑️';
                    btn.disabled = false;
                }
            });
        });
    }

    if (refreshHistoryBtn) refreshHistoryBtn.addEventListener('click', loadHistory);
    loadHistory(); // Load on page start



    // --- DIRECTOR MODE LOGIC ---
    const directorAnalyzeBtn = document.getElementById('director-analyze-btn');
    const directorScript = document.getElementById('director-script');
    const directorScenesContainer = document.getElementById('director-scenes-container');
    const directorScenesList = document.getElementById('director-scenes-list');
    const directorRenderBtn = document.getElementById('director-render-btn');
    
    let directorDraftedScenes = [];

    directorAnalyzeBtn.addEventListener('click', async () => {
        const text = directorScript.value.trim();
        if (!text) return showToast("Please paste a script or topic.");
        
        directorAnalyzeBtn.textContent = 'Analyzing... This might take a moment...';
        directorAnalyzeBtn.disabled = true;

        try {
            const res = await fetch('/api/autopilot-breakdown', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ script: text })
            });
            const data = await res.json();
            if (data.error) throw new Error(data.error);

            directorDraftedScenes = data.scenes || [];
            
            // Render the scenes to the UI
            directorScenesList.innerHTML = '';
            directorDraftedScenes.forEach((scene, index) => {
                const el = document.createElement('div');
                el.style.background = 'rgba(255,255,255,0.05)';
                el.style.padding = '1rem';
                el.style.borderRadius = '8px';
                el.innerHTML = `
                    <h4 style="margin-bottom: 0.5rem; color: var(--primary);">Scene ${index + 1}</h4>
                    <p style="font-size: 0.9rem; margin-bottom: 0.5rem;"><strong>Voiceover:</strong> ${scene.voiceoverScript}</p>
                    <p style="font-size: 0.9rem; color: var(--text-muted);"><strong>Visual:</strong> ${scene.visualPrompt}</p>
                `;
                directorScenesList.appendChild(el);
            });

            directorScenesContainer.style.display = 'block';
            
        } catch (err) {
            showToast('Analysis failed: ' + err.message);
        } finally {
            directorAnalyzeBtn.textContent = '1. Analyze & Breakdown Script';
            directorAnalyzeBtn.disabled = false;
        }
    });

    directorRenderBtn.addEventListener('click', async () => {
        if (directorDraftedScenes.length === 0) return;

        directorRenderBtn.disabled = true;
        progressSection.style.display = 'block';
        resultSection.style.display = 'none';
        progressBar.style.width = '0%';
        statusText.textContent = 'Starting Auto-Pilot Render...';
        statusPercentage.textContent = '0%';

        const formData = new FormData();
        
        formData.append('videoEngine', videoEngineSelect.value);
        formData.append('aspectRatio', aspectRatioSelect.value);
        formData.append('voiceName', globalVoiceSelect.value);

        // Include subtitle and music settings (same as Manual tab)
        const subtitlesEnabled = document.getElementById('subtitles-enabled');
        const subtitleSize = document.getElementById('subtitle-size');
        const subtitlePosition = document.getElementById('subtitle-position');
        const musicVolumeSlider = document.getElementById('music-volume-slider');
        formData.append('subtitlesEnabled', subtitlesEnabled ? subtitlesEnabled.checked : true);
        formData.append('subtitleSize', subtitleSize ? subtitleSize.value : '24');
        formData.append('subtitlePosition', subtitlePosition ? subtitlePosition.value : 'bottom');
        formData.append('subtitleColor', selectedSubtitleColor || 'white');
        formData.append('musicVolume', musicVolumeSlider ? (musicVolumeSlider.value / 100).toFixed(2) : '0.5');

        if (currentMusicUrl) {
            formData.append('backgroundMusicUrl', currentMusicUrl);
        }

        const groupMapping = directorDraftedScenes.map((scene, i) => ({
            id: 'auto_group_' + i,
            prompt: scene.visualPrompt,
            script: scene.voiceoverScript,
            fileIndices: [] // Auto-Pilot doesn't use uploaded images initially
        }));

        formData.append('groupMapping', JSON.stringify(groupMapping));
        // Add a flag to indicate autopilot long-form execution
        formData.append('isAutoPilot', 'true');

        try {
            const res = await fetch('/api/process', {
                method: 'POST',
                body: formData
            });

            const data = await res.json();
            if (data.error) throw new Error(data.error);

            pollStatus(data.jobId);
        } catch (err) {
            statusText.textContent = 'Render start failed';
            showToast('Failed to start rendering: ' + err.message);
            directorRenderBtn.disabled = false;
        }
    });

    // ─── THUMBNAIL GENERATOR ────────────────────────────────────────────────────
    const thumbGenerateBtn = document.getElementById('thumb-generate-btn');
    const thumbResult = document.getElementById('thumb-result');
    const thumbImg = document.getElementById('thumb-img');
    const thumbDownload = document.getElementById('thumb-download');

    if (thumbGenerateBtn) {
        thumbGenerateBtn.addEventListener('click', async () => {
            const title = document.getElementById('thumb-title')?.value?.trim();
            if (!title) { showToast('Please enter a video title.'); return; }
            const style = document.getElementById('thumb-style')?.value || 'youtube';

            thumbGenerateBtn.disabled = true;
            thumbGenerateBtn.textContent = '⏳ Generating...';
            if (thumbResult) thumbResult.style.display = 'none';

            try {
                const res = await fetch('/api/generate-thumbnail', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title, style })
                });
                const data = await res.json();
                if (data.error) throw new Error(data.error);

                if (thumbImg) { thumbImg.src = data.thumbnailUrl; thumbImg.style.display = 'block'; }
                if (thumbDownload) { thumbDownload.href = data.thumbnailUrl; thumbDownload.download = `thumbnail_${Date.now()}.jpg`; }
                if (thumbResult) thumbResult.style.display = 'block';
            } catch (err) {
                showToast('Thumbnail generation failed: ' + err.message);
            } finally {
                thumbGenerateBtn.disabled = false;
                thumbGenerateBtn.textContent = '✨ Generate';
            }
        });
    }

    // ─── ANDROID MOBILE BRIDGE ─────────────────────────────────────────────────
    // Detects when running inside the Android WebView and adds native features
    (function initMobileBridge() {
        const isAndroid = typeof AndroidBridge !== 'undefined';
        if (!isAndroid) return;
        
        console.log('[Mobile] Android bridge detected, enabling mobile features');
        
        // 1. Add "Save to Device" and "Share" buttons when video is ready
        const resultContainer = document.getElementById('result-container');
        if (resultContainer && !document.getElementById('mobile-actions')) {
            const mobileActions = document.createElement('div');
            mobileActions.id = 'mobile-actions';
            mobileActions.style.cssText = 'display:flex; gap:0.5rem; margin-top:0.75rem; flex-wrap:wrap;';
            mobileActions.innerHTML = `
                <button id="mobile-save-btn" onclick="mobileSaveVideo()" style="flex:1; min-width:140px; padding:0.75rem 1rem; border-radius:8px; border:none; background:linear-gradient(135deg,#8B5CF6,#6366F1); color:white; font-size:0.9rem; cursor:pointer; font-weight:500;">
                    📥 Save to Device
                </button>
                <button id="mobile-share-btn" onclick="mobileShareVideo()" style="flex:1; min-width:140px; padding:0.75rem 1rem; border-radius:8px; border:none; background:linear-gradient(135deg,#3B82F6,#2563EB); color:white; font-size:0.9rem; cursor:pointer; font-weight:500;">
                    📤 Share
                </button>
            `;
            resultContainer.appendChild(mobileActions);
        }
        
        // 2. Override download links to use native Android download
        document.addEventListener('click', function(e) {
            const link = e.target.closest('a[download]');
            if (link && link.href) {
                e.preventDefault();
                const url = new URL(link.href, window.location.origin);
                AndroidBridge.downloadVideo(url.pathname);
                AndroidBridge.showToast('📥 Saving to Movies/AIVideoAgent/');
                AndroidBridge.vibrate(50);
            }
        }, true);
        
        // 3. Notify Android about processing status changes for foreground service
        const origFetch = window.fetch;
        window.fetch = async function(...args) {
            const response = await origFetch.apply(this, args);
            // Clone response to read body without consuming it
            try {
                const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
                if (url && url.includes('/api/process') && args[1]?.method === 'POST') {
                    AndroidBridge.showToast('🎬 Video generation started');
                }
            } catch(e) { /* ignore */ }
            return response;
        };
        
        // 4. Add server config button in settings for mobile users
        const settingsPanel = document.getElementById('settings-panel');
        if (settingsPanel) {
            const serverSection = document.createElement('div');
            serverSection.style.cssText = 'background:rgba(255,255,255,0.04);border-radius:12px;padding:1.25rem;border:1px solid rgba(255,255,255,0.07);margin-top:1rem;';
            const currentServer = AndroidBridge.getServerUrl ? AndroidBridge.getServerUrl() : '';
            serverSection.innerHTML = `
                <h4 style="margin:0 0 0.75rem;font-size:0.9rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.08em;">📱 Mobile (${AndroidBridge.isStandalone && AndroidBridge.isStandalone() ? 'Standalone' : 'Remote'})</h4>
                <div style="display:flex;flex-direction:column;gap:0.5rem;">
                    <label style="font-size:0.8rem;color:var(--text-muted);">Remote Server URL (optional — leave empty for Standalone)</label>
                    <input id="mobile-server-url" type="url" value="${currentServer}" placeholder="Standalone Mode (No Server Needed)" 
                        style="width:100%;padding:0.5rem;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.5);color:white;font-size:0.85rem;outline:none;box-sizing:border-box;">
                    <button onclick="updateMobileServer()" style="padding:0.5rem;border-radius:8px;border:none;background:#8B5CF6;color:white;cursor:pointer;font-size:0.85rem;">Apply Mode</button>
                    <p style="font-size:0.7rem;color:var(--text-muted);margin:0;">App v${AndroidBridge.getAppVersion()} • ${AndroidBridge.getDeviceInfo ? JSON.parse(AndroidBridge.getDeviceInfo()).model : 'Android'}</p>
                </div>
            `;
            settingsPanel.querySelector('div[style*="flex-direction:column"]')?.appendChild(serverSection);
        }
        
        console.log('[Mobile] Android bridge initialized');
    })();

});

// ─── GLOBAL MOBILE HELPER FUNCTIONS ──────────────────────────────────────────
// (must be global for onclick handlers in dynamically injected HTML)

function mobileSaveVideo() {
    const resultVideo = document.getElementById('result-video');
    if (resultVideo && resultVideo.src && typeof AndroidBridge !== 'undefined') {
        const url = new URL(resultVideo.src, window.location.origin);
        AndroidBridge.downloadVideo(url.pathname);
        AndroidBridge.vibrate(50);
    }
}

function mobileShareVideo() {
    const resultVideo = document.getElementById('result-video');
    if (resultVideo && resultVideo.src && typeof AndroidBridge !== 'undefined') {
        const url = new URL(resultVideo.src, window.location.origin);
        AndroidBridge.shareVideo(url.pathname);
    }
}

function updateMobileServer() {
    const input = document.getElementById('mobile-server-url');
    if (input && typeof AndroidBridge !== 'undefined') {
        const clean = (input.value || '').trim().replace(/\/+$/, '');
        AndroidBridge.setServerUrl(clean);
        AndroidBridge.showToast(clean ? 'Connecting to remote server...' : 'Switching to Standalone Mode...');
        setTimeout(() => window.location.reload(), 800);
    }
}

function mobileNavTo(target) {
    const tabMap = { create: 'tab-manual', templates: 'tab-manual', script: 'tab-scriptwriter', videos: 'tab-manual' };
    const tabBtn = document.getElementById(tabMap[target]);
    if (tabBtn) tabBtn.click();
    setTimeout(() => {
        const elId = target === 'templates' ? 'templates-section'
            : (target === 'videos' ? 'my-videos-section'
            : (target === 'script' ? 'scriptwriter-mode' : 'master-prompt-section'));
        document.getElementById(elId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
}

