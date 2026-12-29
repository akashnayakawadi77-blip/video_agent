document.addEventListener('DOMContentLoaded', () => {
    // ─── STATE & DEMO CATALOG ───────────────────────────────────────────────
    const DEMO_SERIES = [
        {
            id: 'demo_pune_heir',
            title: 'The Hidden Heir of Pune',
            genre: 'Billionaire',
            gradient: 'linear-gradient(135deg, #4c0519, #1e1b4b)',
            description: 'Fired by his arrogant boss, Aarav reveals he secretly owns the entire tech empire.',
            isAI: false,
            episodes: [
                { id: 'ep1', num: 1, title: 'Fired in the Rain', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4', locked: false, likes: 1420 },
                { id: 'ep2', num: 2, title: 'The Boardroom Shock', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4', locked: false, likes: 980 },
                { id: 'ep3', num: 3, title: 'Chairman Returns', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4', locked: true, cost: 20, likes: 2150 }
            ]
        },
        {
            id: 'demo_mumbai_nights',
            title: 'Contract Bride of Mumbai',
            genre: 'Romance',
            gradient: 'linear-gradient(135deg, #831843, #311042)',
            description: 'A one-year marriage contract turns into a dangerous love triangle at Marine Drive.',
            isAI: false,
            episodes: [
                { id: 'm1', num: 1, title: 'Midnight Contract', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4', locked: false, likes: 890 },
                { id: 'm2', num: 2, title: 'The Secret Ring', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4', locked: true, cost: 20, likes: 1120 }
            ]
        },
        {
            id: 'demo_sahyadri',
            title: 'Shadow Over Sahyadri',
            genre: 'Thriller',
            gradient: 'linear-gradient(135deg, #064e3b, #0f172a)',
            description: 'An investigative journalist uncovers a high-stakes conspiracy in the hills.',
            isAI: false,
            episodes: [
                { id: 's1', num: 1, title: 'The Missing File', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4', locked: false, likes: 640 },
                { id: 's2', num: 2, title: 'Midnight Call', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackOnStreetAndDirt.mp4', locked: true, cost: 20, likes: 770 }
            ]
        }
    ];

    let coins = parseInt(localStorage.getItem('rs_coins') || '120', 10);
    let unlockedEps = JSON.parse(localStorage.getItem('rs_unlocked') || '[]');
    let myList = JSON.parse(localStorage.getItem('rs_mylist') || '[]');
    let likedEps = JSON.parse(localStorage.getItem('rs_liked') || '[]');
    let aiSeries = JSON.parse(localStorage.getItem('rs_ai_series') || '[]');

    let activeGenre = 'all';
    let searchQuery = '';
    let activeSeriesId = DEMO_SERIES[0].id;
    let activeEpIndex = 0;

    // AI Studio state
    let selectedGroups = [];
    let pendingFiles = [];
    let characterVoiceMap = {};
    let currentJobId = null;
    let pollTimer = null;
    let lastParsedPrompt = '';
    let studioShowingScenes = false;

    const VOICE_OPTIONS = [
        { value: '', label: '— Default Voice —' },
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

    const DRAMA_TEMPLATES = {
        billionaire: {
            title: 'Secret Chairman of Mumbai',
            genre: 'Billionaire',
            ratio: '9:16',
            voice: 'gemini-mr-aditya',
            prompt: 'Scene 1 (5s): Rainy night outside a luxury glass corporate tower in Mumbai. Aarav says coldly: "You mocked my torn suit yesterday. Today I own your entire company."\nScene 2 (5s): Shocked manager drops his coffee cup in the marble lobby. Priya gasps: "Wait... you are the hidden chairman?!"'
        },
        marathi: {
            title: 'Puneri Wada Secret',
            genre: 'Marathi',
            ratio: '9:16',
            voice: 'gemini-mr-siddharth',
            prompt: 'Scene 1 (5s): Traditional Pune wada courtyard in golden morning light. Siddharth says deeply: "He ghar fakt vita-maticha nahi, tar amchya swabhimanacha prateek ahe!"\nScene 2 (5s): Dramatic close-up at the wooden doorway. Aarav replies firmly: "Aata satya saglyansamor yenar!"'
        },
        thriller: {
            title: 'The 12 AM Call',
            genre: 'Thriller',
            ratio: '9:16',
            voice: 'gemini-mr-omkar',
            prompt: 'Scene 1 (5s): Dark empty highway lit by flickering streetlights. Omkar whispers tensely: "Do not look behind you. They already know we have the drive."\nScene 2 (5s): Glowing phone screen ringing in a dark room. Priya says urgently: "Pick up! We only have thirty seconds."'
        },
        romance: {
            title: 'Coffee Shop Encounter',
            genre: 'Romance',
            ratio: '9:16',
            voice: 'gemini-mr-rohan',
            prompt: 'Scene 1 (5s): Warm cozy cafe with rain on the window. Rohan says softly: "I thought I would never see you again after college."\nScene 2 (5s): Smiling close-up with warm bokeh lights. Priya replies warmly: "Some stories never really end, Rohan."'
        }
    };

    // ─── HELPERS ─────────────────────────────────────────────────────────────
    function showToast(message, type = 'info', durationMs = 3200) {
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

    function getAllSeries() {
        return [...aiSeries, ...DEMO_SERIES];
    }

    function saveState() {
        localStorage.setItem('rs_coins', String(coins));
        localStorage.setItem('rs_unlocked', JSON.stringify(unlockedEps));
        localStorage.setItem('rs_mylist', JSON.stringify(myList));
        localStorage.setItem('rs_liked', JSON.stringify(likedEps));
        localStorage.setItem('rs_ai_series', JSON.stringify(aiSeries));
        const cb = document.getElementById('coin-balance');
        const pc = document.getElementById('profile-coins');
        if (cb) cb.textContent = String(coins);
        if (pc) pc.textContent = String(coins);
    }

    // ─── NAVIGATION ──────────────────────────────────────────────────────────
    function switchView(viewName) {
        document.querySelectorAll('.view-panel').forEach(p => p.classList.remove('active'));
        document.getElementById(`view-${viewName}`)?.classList.add('active');
        document.querySelectorAll('.bottom-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === viewName));

        // Pause videos when leaving player
        if (viewName !== 'player') {
            document.querySelectorAll('.feed-video').forEach(v => v.pause());
        } else {
            renderVerticalPlayer(activeSeriesId, activeEpIndex);
        }
        if (viewName === 'home') renderHome();
        if (viewName === 'profile') {
            renderMyList();
            loadHistory();
        }
        if (viewName === 'studio') populateSeriesDropdown();
    }
    window.rsSwitchView = switchView;

    document.querySelectorAll('.bottom-nav-btn').forEach(b => {
        b.addEventListener('click', () => switchView(b.dataset.view));
    });

    document.getElementById('coin-pill-btn')?.addEventListener('click', () => switchView('profile'));

    // ─── HOME FEED ───────────────────────────────────────────────────────────
    function renderHome() {
        const all = getAllSeries();
        const filtered = all.filter(s => {
            const matchGenre = activeGenre === 'all'
                || (activeGenre === 'AI Originals' && s.isAI)
                || s.genre.toLowerCase() === activeGenre.toLowerCase();
            const matchSearch = !searchQuery
                || s.title.toLowerCase().includes(searchQuery)
                || s.genre.toLowerCase().includes(searchQuery);
            return matchGenre && matchSearch;
        });

        // Hero banner
        const hero = filtered[0] || all[0];
        const heroEl = document.getElementById('hero-banner');
        if (heroEl && hero) {
            const saved = myList.includes(hero.id);
            heroEl.style.background = hero.gradient;
            heroEl.innerHTML = `
                <span class="hero-tag">${hero.isAI ? '✨ YOUR AI SHOW' : '🔥 #1 TRENDING'} • ${hero.genre}</span>
                <h2>${hero.title}</h2>
                <p>${hero.description}</p>
                <div class="inline-row">
                    <button type="button" class="btn-primary" style="flex:0 0 auto; padding:0.65rem 1.25rem; min-height:40px;" onclick="window.rsOpenSeries('${hero.id}', 0)">▶ Watch Ep 1</button>
                    <button type="button" class="pill-btn" onclick="window.rsToggleMyList('${hero.id}')">${saved ? '✓ In My List' : '+ My List'}</button>
                </div>
            `;
        }

        const trendingGrid = document.getElementById('trending-grid');
        const trendingItems = filtered.filter(s => !s.isAI);
        if (trendingGrid) {
            trendingGrid.innerHTML = trendingItems.length
                ? trendingItems.map(renderDramaCard).join('')
                : '<p class="hint">No matching dramas.</p>';
        }

        const aiGrid = document.getElementById('my-series-grid');
        const aiItems = filtered.filter(s => s.isAI);
        if (aiGrid) {
            aiGrid.innerHTML = aiItems.length
                ? aiItems.map(renderDramaCard).join('')
                : '<p class="hint">No AI episodes created yet. Tap <strong>+ Create New</strong> to make your first drama!</p>';
        }
    }

    function renderDramaCard(s) {
        return `
            <div class="drama-card" onclick="window.rsOpenSeries('${s.id}', 0)">
                <div class="drama-poster" style="background:${s.gradient};">
                    <span class="drama-ep-badge">${s.episodes.length} Ep</span>
                    <div style="font-weight:800; font-size:0.95rem; text-shadow:0 2px 6px rgba(0,0,0,0.8);">${s.title}</div>
                </div>
                <div class="drama-info">
                    <h4>${s.title}</h4>
                    <span>${s.genre} • ${s.isAI ? 'AI Studio' : 'HD 9:16'}</span>
                </div>
            </div>
        `;
    }

    window.rsOpenSeries = function (seriesId, epIdx = 0) {
        activeSeriesId = seriesId;
        activeEpIndex = epIdx;
        switchView('player');
    };

    window.rsToggleMyList = function (seriesId) {
        if (myList.includes(seriesId)) {
            myList = myList.filter(id => id !== seriesId);
            showToast('Removed from My List');
        } else {
            myList.push(seriesId);
            showToast('Saved to My List', 'success');
        }
        saveState();
        renderHome();
        renderMyList();
    };

    document.querySelectorAll('.genre-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            activeGenre = btn.dataset.genre;
            document.querySelectorAll('.genre-chip').forEach(b => b.classList.toggle('active', b === btn));
            renderHome();
        });
    });

    document.getElementById('home-search-input')?.addEventListener('input', (e) => {
        searchQuery = e.target.value.trim().toLowerCase();
        renderHome();
    });

    // ─── VERTICAL SWIPE PLAYER (FOR YOU) ─────────────────────────────────────
    function renderVerticalPlayer(seriesId, startEpIdx = 0) {
        const series = getAllSeries().find(s => s.id === seriesId) || getAllSeries()[0];
        if (!series) return;
        const feed = document.getElementById('vertical-feed');
        if (!feed) return;

        feed.innerHTML = series.episodes.map((ep, idx) => {
            const isLocked = ep.locked && !unlockedEps.includes(ep.id);
            const isLiked = likedEps.includes(ep.id);
            const isSaved = myList.includes(series.id);
            return `
                <div class="feed-slide" data-ep-index="${idx}" data-ep-id="${ep.id}">
                    <video class="feed-video" src="${isLocked ? '' : ep.url}" loop playsinline controls preload="metadata"></video>
                    ${isLocked ? `
                        <div class="lock-overlay">
                            <div style="font-size:2.5rem;">🔒</div>
                            <h3>Episode ${ep.num}: ${ep.title}</h3>
                            <p class="hint">Unlock with Coins or watch a quick free ad</p>
                            <button type="button" class="btn-primary" style="flex:0 0 auto; padding:0.75rem 1.4rem;" onclick="window.rsUnlockEpisode('${series.id}', '${ep.id}', ${ep.cost || 20})">🪙 Unlock (${ep.cost || 20} Coins)</button>
                            <button type="button" class="pill-btn" onclick="window.rsUnlockFreeAd('${series.id}', '${ep.id}')">📺 Watch Free Ad to Unlock</button>
                        </div>
                    ` : ''}
                    <div class="feed-overlay-bottom">
                        <h3>${series.title} • Ep ${ep.num}/${series.episodes.length}</h3>
                        <p>${ep.title} — ${series.description}</p>
                    </div>
                    <div class="feed-rail">
                        <button type="button" class="rail-btn" onclick="window.rsToggleLike('${ep.id}', this)">${isLiked ? '❤️' : '🤍'}<span>${(ep.likes || 0) + (isLiked ? 1 : 0)}</span></button>
                        <button type="button" class="rail-btn" onclick="window.rsToggleMyList('${series.id}'); window.rsRefreshPlayer();">${isSaved ? '🔖' : '➕'}<span>List</span></button>
                        <button type="button" class="rail-btn" onclick="window.rsOpenEpDrawer('${series.id}')">📑<span>Eps</span></button>
                        <button type="button" class="rail-btn" onclick="window.rsCycleSpeed(this)">⚡<span>1.0x</span></button>
                    </div>
                </div>
            `;
        }).join('');

        // Scroll to requested episode & auto-play visible slide
        const targetSlide = feed.children[startEpIdx];
        if (targetSlide) targetSlide.scrollIntoView();

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const vid = entry.target.querySelector('.feed-video');
                if (!vid) return;
                if (entry.isIntersecting && vid.src) {
                    activeEpIndex = parseInt(entry.target.dataset.epIndex || '0', 10);
                    vid.play().catch(() => {});
                } else {
                    vid.pause();
                }
            });
        }, { threshold: 0.65 });

        Array.from(feed.children).forEach(slide => observer.observe(slide));
    }

    window.rsRefreshPlayer = () => renderVerticalPlayer(activeSeriesId, activeEpIndex);

    window.rsUnlockEpisode = function (seriesId, epId, cost) {
        if (coins < cost) {
            showToast('Not enough coins! Tap Watch Free Ad or visit Profile.', 'error');
            return;
        }
        coins -= cost;
        unlockedEps.push(epId);
        saveState();
        showToast(`Unlocked with ${cost} coins!`, 'success');
        renderVerticalPlayer(seriesId, activeEpIndex);
    };

    window.rsUnlockFreeAd = function (seriesId, epId) {
        showToast('Playing short sponsor clip...', 'info', 1500);
        setTimeout(() => {
            unlockedEps.push(epId);
            saveState();
            showToast('Episode unlocked for free!', 'success');
            renderVerticalPlayer(seriesId, activeEpIndex);
        }, 1200);
    };

    window.rsToggleLike = function (epId, btn) {
        if (likedEps.includes(epId)) likedEps = likedEps.filter(id => id !== epId);
        else likedEps.push(epId);
        saveState();
        renderVerticalPlayer(activeSeriesId, activeEpIndex);
    };

    window.rsCycleSpeed = function (btn) {
        const slide = btn.closest('.feed-slide');
        const vid = slide?.querySelector('.feed-video');
        if (!vid) return;
        const speeds = [1.0, 1.25, 1.5, 2.0];
        const next = speeds[(speeds.indexOf(vid.playbackRate) + 1) % speeds.length] || 1.0;
        vid.playbackRate = next;
        btn.querySelector('span').textContent = `${next}x`;
    };

    window.rsOpenEpDrawer = function (seriesId) {
        const series = getAllSeries().find(s => s.id === seriesId);
        if (!series) return;
        document.getElementById('drawer-series-title').textContent = series.title;
        document.getElementById('drawer-series-desc').textContent = series.description;
        const grid = document.getElementById('drawer-episodes-grid');
        grid.innerHTML = series.episodes.map((ep, idx) => {
            const locked = ep.locked && !unlockedEps.includes(ep.id);
            return `<button type="button" class="ep-btn ${idx === activeEpIndex ? 'active' : ''}" onclick="document.getElementById('episode-drawer').style.display='none'; window.rsOpenSeries('${series.id}', ${idx});">Ep ${ep.num} ${locked ? '🔒' : ''}</button>`;
        }).join('');
        document.getElementById('episode-drawer').style.display = 'flex';
    };

    // ─── PROFILE & WALLET ────────────────────────────────────────────────────
    document.getElementById('daily-checkin-btn')?.addEventListener('click', () => {
        const today = new Date().toDateString();
        if (localStorage.getItem('rs_last_checkin') === today) {
            showToast('Already claimed today! Come back tomorrow.');
            return;
        }
        localStorage.setItem('rs_last_checkin', today);
        coins += 50;
        saveState();
        showToast('+50 Coins claimed!', 'success');
    });

    document.getElementById('watch-ad-btn')?.addEventListener('click', () => {
        showToast('Watching demo reward ad...', 'info', 1200);
        setTimeout(() => {
            coins += 30;
            saveState();
            showToast('+30 Coins earned!', 'success');
        }, 1200);
    });

    document.getElementById('vip-preview-btn')?.addEventListener('click', () => {
        showToast('VIP Demo Mode: All AI Studio episodes you create are 100% free & unlocked!', 'success');
    });

    function renderMyList() {
        const grid = document.getElementById('mylist-grid');
        if (!grid) return;
        const saved = getAllSeries().filter(s => myList.includes(s.id));
        grid.innerHTML = saved.length
            ? saved.map(renderDramaCard).join('')
            : '<p class="hint">No saved shows yet. Tap + My List on any drama.</p>';
    }

    // ─── THEME & SETTINGS ────────────────────────────────────────────────────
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
    document.getElementById('settings-btn')?.addEventListener('click', () => { if (settingsPanel) settingsPanel.style.display = 'block'; });
    document.getElementById('settings-close')?.addEventListener('click', () => { if (settingsPanel) settingsPanel.style.display = 'none'; });

    // ─── AI STUDIO: SERIES & SCENES ──────────────────────────────────────────
    const studioCreatePane = document.getElementById('studio-create-pane');
    const studioScenesPane = document.getElementById('studio-scenes-pane');
    const studioScenesToggle = document.getElementById('studio-scenes-toggle');
    const studioSeriesSelect = document.getElementById('studio-series-select');
    const studioNewSeriesInput = document.getElementById('studio-new-series-input');
    const masterPromptInput = document.getElementById('master-prompt-input');
    const aspectRatioSelect = document.getElementById('aspect-ratio-select');
    const globalVoiceSelect = document.getElementById('global-voice-select');
    const fileInput = document.getElementById('file-input');
    const attachedMediaInfo = document.getElementById('attached-media-info');
    const voiceAudio = document.getElementById('ai-voice-audio');
    const voiceTestBtn = document.getElementById('ai-voice-test-btn');
    const prepareScenesBtn = document.getElementById('prepare-scenes-btn');
    const generateNowBtn = document.getElementById('generate-now-btn');
    const progressSection = document.getElementById('progress-section');
    const progressBar = document.getElementById('progress-bar');
    const statusText = document.getElementById('status-text');
    const statusPercentage = document.getElementById('percentage');
    const resultContainer = document.getElementById('result-container');
    const resultVideo = document.getElementById('result-video');
    const downloadLink = document.getElementById('download-link');
    const filesList = document.getElementById('files-list');
    const scenesEmpty = document.getElementById('scenes-empty');
    const scenesBadge = document.getElementById('scenes-badge');
    const renderScenesBtn = document.getElementById('render-scenes-btn');

    function populateSeriesDropdown() {
        if (!studioSeriesSelect) return;
        const opts = aiSeries.map(s => `<option value="${s.id}">${s.title} (${s.episodes.length} Ep)</option>`).join('');
        studioSeriesSelect.innerHTML = `<option value="__new__">+ Create New Series</option>${opts}`;
        if (aiSeries.length > 0) studioSeriesSelect.value = aiSeries[0].id;
    }

    studioScenesToggle?.addEventListener('click', () => {
        studioShowingScenes = !studioShowingScenes;
        studioCreatePane.style.display = studioShowingScenes ? 'none' : 'block';
        studioScenesPane.style.display = studioShowingScenes ? 'block' : 'none';
        studioScenesToggle.textContent = studioShowingScenes ? '← Back to Script' : `🎞️ Scenes (${selectedGroups.length})`;
    });

    document.querySelectorAll('.template-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const p = DRAMA_TEMPLATES[btn.dataset.template];
            if (!p) return;
            aspectRatioSelect.value = p.ratio;
            globalVoiceSelect.value = p.voice;
            masterPromptInput.value = p.prompt;
            if (studioNewSeriesInput) studioNewSeriesInput.value = p.title;
            showToast(`Loaded "${btn.textContent.trim()}" drama template`, 'success');
        });
    });

    document.getElementById('add-media-btn')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        pendingFiles.push(...files);
        attachedMediaInfo.style.display = 'block';
        attachedMediaInfo.textContent = `📎 ${pendingFiles.length} image(s) attached`;
        showToast(`Attached ${files.length} image(s)`, 'success');
        fileInput.value = '';
    });

    voiceTestBtn?.addEventListener('click', async () => {
        const orig = voiceTestBtn.textContent;
        voiceTestBtn.textContent = '...';
        voiceTestBtn.disabled = true;
        try {
            const res = await fetch('/api/test-voice', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: 'Namaskar! Welcome to ReelShort AI.', voiceName: globalVoiceSelect.value })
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

    async function parsePromptIntoScenes() {
        const prompt = masterPromptInput.value.trim();
        if (!prompt) throw new Error('Write an episode script/prompt first.');
        const res = await fetch('/api/parse-prompt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ masterPrompt: prompt })
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        if (!data.scenes?.length) throw new Error('Could not parse scenes.');

        const voiceMap = data.characterVoiceMap || {};
        characterVoiceMap = { ...voiceMap };
        selectedGroups = data.scenes.map((s, idx) => {
            const rawDialogues = Array.isArray(s.dialogues) && s.dialogues.length > 0
                ? s.dialogues.map(d => ({ character: d.character || 'Narrator', line: d.line || '', voiceName: voiceMap[d.character] || globalVoiceSelect.value || '' }))
                : (s.voiceoverScript ? [{ character: s.character || 'Narrator', line: s.voiceoverScript, voiceName: voiceMap[s.character] || globalVoiceSelect.value || '' }] : []);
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
            showToast(`Prepared ${selectedGroups.length} scene(s)!`, 'success');
            if (!studioShowingScenes) studioScenesToggle.click();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            prepareScenesBtn.textContent = orig;
            prepareScenesBtn.disabled = false;
        }
    });

    function renderCharacterVoices() {
        const card = document.getElementById('character-voices-card');
        const list = document.getElementById('character-voices-list');
        if (!card || !list) return;
        const chars = Object.keys(characterVoiceMap);
        if (!chars.length) { card.style.display = 'none'; list.innerHTML = ''; return; }
        card.style.display = 'block';
        list.innerHTML = '';
        chars.forEach(charName => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex; gap:0.5rem; align-items:center;';
            const opts = VOICE_OPTIONS.filter(v => v.value !== '').map(v =>
                `<option value="${v.value}" ${characterVoiceMap[charName] === v.value ? 'selected' : ''}>${v.label}</option>`
            ).join('');
            row.innerHTML = `<span style="min-width:90px; font-weight:700; font-size:0.84rem; color:#fda4af;">🎭 ${charName}</span><select class="cast-voice-sel" style="flex:1;">${opts}</select>`;
            row.querySelector('.cast-voice-sel').addEventListener('change', (e) => {
                characterVoiceMap[charName] = e.target.value;
                selectedGroups.forEach(g => g.dialogues?.forEach(d => { if (d.character === charName) d.voiceName = e.target.value; }));
                renderScenes();
                showToast(`Updated ${charName}'s voice`, 'success');
            });
            list.appendChild(row);
        });
    }

    function renderScenes() {
        if (scenesBadge) scenesBadge.textContent = String(selectedGroups.length);
        if (scenesEmpty) scenesEmpty.style.display = selectedGroups.length ? 'none' : 'block';
        if (renderScenesBtn) renderScenesBtn.style.display = selectedGroups.length ? 'block' : 'none';
        filesList.innerHTML = '';

        selectedGroups.forEach((group, idx) => {
            if (!Array.isArray(group.dialogues)) group.dialogues = [];
            const card = document.createElement('div');
            card.className = 'scene-card';
            const file = group.files[0];
            const thumb = file && file.type.startsWith('image/')
                ? `<img src="${URL.createObjectURL(file)}" class="scene-thumb">`
                : `<div class="scene-thumb" style="display:flex;align-items:center;justify-content:center;font-size:1.3rem;">🎬</div>`;

            card.innerHTML = `
                <div style="display:flex; gap:0.65rem; align-items:center;">
                    ${thumb}
                    <div style="flex:1; min-width:0;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.3rem;">
                            <strong>Scene ${idx + 1}</strong>
                            <div style="display:flex; gap:0.3rem; align-items:center;">
                                <input type="number" min="2" max="60" value="${group.duration}" class="sc-dur" style="width:58px; padding:0.25rem; text-align:center;">
                                <span class="hint">s</span>
                                <button type="button" class="pill-btn danger sc-del" style="padding:0.2rem 0.5rem;">✕</button>
                            </div>
                        </div>
                        <input type="text" class="sc-prompt" value="${(group.prompt || '').replace(/"/g, '&quot;')}" placeholder="Visual description...">
                    </div>
                </div>
                <div class="sc-dialogues" style="display:flex; flex-direction:column; gap:0.4rem;"></div>
                <div class="grid-2">
                    <button type="button" class="pill-btn sc-add-line">+ Add Dialogue</button>
                    <select class="sc-motion">
                        <option value="cinematic" ${group.motion === 'cinematic' ? 'selected' : ''}>🎬 Cinematic</option>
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
                lineBox.style.cssText = 'background:rgba(255,255,255,0.04); border:1px solid var(--border-color); border-radius:8px; padding:0.45rem; display:flex; flex-direction:column; gap:0.3rem;';
                const voiceOpts = VOICE_OPTIONS.map(v => `<option value="${v.value}" ${(d.voiceName || '') === v.value ? 'selected' : ''}>${v.label}</option>`).join('');
                lineBox.innerHTML = `
                    <div style="display:flex; gap:0.3rem; align-items:center;">
                        <input type="text" class="dl-char" value="${(d.character || 'Narrator').replace(/"/g, '&quot;')}" style="width:90px; padding:0.25rem 0.45rem; font-size:0.78rem; font-weight:700;">
                        <select class="dl-voice" style="flex:1; padding:0.25rem; font-size:0.78rem;">${voiceOpts}</select>
                        <button type="button" class="pill-btn danger dl-del" style="padding:0.15rem 0.4rem;">✕</button>
                    </div>
                    <textarea rows="2" class="dl-line" style="padding:0.4rem; font-size:0.82rem;">${d.line || ''}</textarea>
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
            card.querySelector('.sc-del').addEventListener('click', () => { selectedGroups.splice(idx, 1); renderScenes(); });
            filesList.appendChild(card);
        });
    }

    document.getElementById('add-scene-btn')?.addEventListener('click', () => {
        selectedGroups.push({ id: Date.now(), files: [], prompt: '', script: '', dialogues: [{ character: 'Narrator', line: '', voiceName: '' }], duration: 5, voiceName: '', motion: 'cinematic', speed: 1.0 });
        renderScenes();
    });
    document.getElementById('clear-all-scenes-btn')?.addEventListener('click', () => {
        selectedGroups = []; pendingFiles = []; characterVoiceMap = {};
        if (attachedMediaInfo) attachedMediaInfo.style.display = 'none';
        renderCharacterVoices(); renderScenes();
    });

    async function startVideoGeneration(fromScenes = false) {
        const currentPrompt = masterPromptInput.value.trim();
        const promptChanged = !fromScenes && currentPrompt && currentPrompt !== lastParsedPrompt;
        if (selectedGroups.length === 0 || promptChanged) {
            if (!currentPrompt) { showToast('Write a script/prompt first', 'error'); return; }
            progressSection.style.display = 'block';
            resultContainer.style.display = 'none';
            statusText.textContent = 'Writing scenes & casting voices...';
            await parsePromptIntoScenes();
        }

        const formData = new FormData();
        formData.append('videoEngine', document.getElementById('video-engine-select')?.value || 'cinematic');
        formData.append('aspectRatio', aspectRatioSelect.value);
        formData.append('voiceName', globalVoiceSelect.value);
        formData.append('subtitlesEnabled', 'true');

        let fileIdx = 0;
        const groupMapping = selectedGroups.map(g => {
            const indices = [];
            g.files.forEach(f => { formData.append('videos', f); indices.push(fileIdx++); });
            return { id: g.id, prompt: g.prompt, script: g.script || '', dialogues: g.dialogues || [], voiceName: g.voiceName || '', duration: g.duration || 5, motion: g.motion || 'cinematic', fileIndices: indices };
        });
        formData.append('groupMapping', JSON.stringify(groupMapping));

        progressSection.style.display = 'block';
        resultContainer.style.display = 'none';
        generateNowBtn.disabled = true;
        if (renderScenesBtn) renderScenesBtn.disabled = true;
        progressBar.style.width = '5%';
        statusPercentage.textContent = '5%';
        statusText.textContent = 'Starting episode render...';

        try {
            const res = await fetch('/api/process', { method: 'POST', body: formData });
            const data = await res.json();
            if (!res.ok || data.error) throw new Error(data.error || 'Failed to start render');
            currentJobId = data.jobId;
            pollJobStatus(data.jobId);
        } catch (err) {
            progressSection.style.display = 'none';
            generateNowBtn.disabled = false;
            if (renderScenesBtn) renderScenesBtn.disabled = false;
            showToast(err.message, 'error');
        }
    }

    function publishEpisodeToSeries(videoUrl) {
        const newTitle = studioNewSeriesInput?.value.trim();
        let targetId = studioSeriesSelect?.value;
        let targetSeries = aiSeries.find(s => s.id === targetId);

        if (!targetSeries || targetId === '__new__' || newTitle) {
            const title = newTitle || `AI Drama #${aiSeries.length + 1}`;
            const existing = aiSeries.find(s => s.title.toLowerCase() === title.toLowerCase());
            if (existing) {
                targetSeries = existing;
            } else {
                targetSeries = {
                    id: 'ai_' + Date.now(),
                    title,
                    genre: 'AI Originals',
                    gradient: 'linear-gradient(135deg, #701a75, #1e1b4b)',
                    description: (masterPromptInput.value.trim() || 'AI generated vertical micro-drama').slice(0, 90),
                    isAI: true,
                    episodes: []
                };
                aiSeries.unshift(targetSeries);
            }
        }
        const epNum = targetSeries.episodes.length + 1;
        targetSeries.episodes.push({
            id: 'aiep_' + Date.now(),
            num: epNum,
            title: `Episode ${epNum}`,
            url: videoUrl,
            locked: false,
            likes: 1
        });
        saveState();
        populateSeriesDropdown();
        activeSeriesId = targetSeries.id;
        activeEpIndex = targetSeries.episodes.length - 1;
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
                    publishEpisodeToSeries(data.videoUrl);
                    showToast('Episode published to ReelShort Feed!', 'success');
                }
            } catch (err) {
                console.warn('Poll error:', err);
            }
        }, 1500);
    }

    generateNowBtn?.addEventListener('click', () => startVideoGeneration(false));
    renderScenesBtn?.addEventListener('click', () => {
        if (studioShowingScenes) studioScenesToggle.click();
        startVideoGeneration(true);
    });
    document.getElementById('watch-in-feed-btn')?.addEventListener('click', () => switchView('player'));
    document.getElementById('cancel-job-btn')?.addEventListener('click', async () => {
        if (pollTimer) clearInterval(pollTimer);
        if (currentJobId) try { await fetch(`/api/cancel/${currentJobId}`, { method: 'POST' }); } catch (_) {}
        currentJobId = null;
        progressSection.style.display = 'none';
        generateNowBtn.disabled = false;
        if (renderScenesBtn) renderScenesBtn.disabled = false;
        showToast('Cancelled');
    });

    // ─── GENERATED FILES HISTORY ─────────────────────────────────────────────
    async function loadHistory() {
        const list = document.getElementById('history-list');
        if (!list) return;
        try {
            const res = await fetch('/api/history');
            const videos = await res.json();
            if (!videos.length) { list.innerHTML = '<p class="hint">No rendered MP4 files yet.</p>'; return; }
            list.innerHTML = videos.map(v => `
                <div class="history-card">
                    <video src="${v.videoUrl}" controls playsinline style="width:100%; border-radius:8px; max-height:160px; background:#000;"></video>
                    <div style="display:flex; gap:0.4rem;">
                        <a href="${v.videoUrl}" download class="pill-btn" style="flex:1; text-align:center; text-decoration:none;">⬇️ Save</a>
                        ${typeof AndroidBridge !== 'undefined' ? `<button type="button" class="pill-btn share-vid-btn" data-url="${v.videoUrl}">📤</button>` : ''}
                        <button type="button" class="pill-btn danger del-vid-btn" data-filename="${encodeURIComponent(v.filename)}">🗑️</button>
                    </div>
                </div>
            `).join('');
            list.querySelectorAll('.share-vid-btn').forEach(b => b.addEventListener('click', () => AndroidBridge.shareVideo(b.dataset.url)));
            list.querySelectorAll('.del-vid-btn').forEach(b => b.addEventListener('click', async () => {
                await fetch(`/api/history/${b.dataset.filename}`, { method: 'DELETE' });
                loadHistory();
            }));
        } catch {
            list.innerHTML = '<p class="hint">Failed to load files.</p>';
        }
    }
    document.getElementById('refresh-history-btn')?.addEventListener('click', loadHistory);

    // ─── ANDROID BRIDGE ──────────────────────────────────────────────────────
    if (typeof AndroidBridge !== 'undefined') {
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
                    <input id="mobile-server-url" type="url" value="${currentServer}" placeholder="Leave empty for Standalone">
                    <button type="button" onclick="updateMobileServer()" class="pill-btn" style="margin-top:0.5rem; width:100%;">Apply Mode</button>
                    <p class="hint" style="margin-top:0.5rem;">ReelShort AI v${AndroidBridge.getAppVersion()}</p>
                </div>
            `;
        }
    }

    saveState();
    renderHome();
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
