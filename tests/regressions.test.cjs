const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const clone = value => JSON.parse(JSON.stringify(value));
const store = () => ({
    version: 1,
    tracks: { '/user/files/Music/track.mp3': { title: 'Kept', tags: ['joy'], folder: 'Music' } },
    folders: { Music: { addedAt: 'earlier' } },
    playlists: { Favorites: { type: 'manual', tracks: [] } },
    characterDefaults: { Alice: { playlist: 'Favorites' } },
});
const response = (status, body) => ({
    status, ok: status >= 200 && status < 300,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body),
});

// Load the real ES modules with ST imports, timers, media, and file HTTP mocked.
// No server, LLM, actual audio, settings file, or live user data is accessed.
async function harness(options = {}) {
    const disk = new Map(Object.entries(options.files ?? { 'dar_library.json': store() }));
    const uploads = [], requests = [], toasts = [], timers = new Map(), html = [], handlers = new Map(), hostEvents = new Map();
    const document = new EventTarget();
    document.visibilityState = 'visible';
    document.getElementById = () => null;
    const window = new EventTarget();
    const audio = options.audio || { src: '', play: async () => {}, pause() { this.paused = true; } };
    const settings = { audio: { enabled: true, mode: 'songs', bgm_volume: 50, shuffle: false,
        loop_single: false, emotion_detection: false, songs_emotion_filter: 'all',
        playlists: {}, ...options.settings } };
    const contextData = { name1: 'User', name2: 'Alice', ...(options.context || {}) };
    let nextTimer = 0;
    const selections = new Map();
    function query(value) {
        if (value === '#audio_bgm') return [audio];
        if (selections.has(value)) return selections.get(value);
        if (typeof value === 'string' && value.trim().startsWith('<')) html.push(value);
        const q = {
            0: {}, length: 1, value: '',
            on(event, ...args) { handlers.set(`${value}:${event}`, args.at(-1)); return q; },
            off() { return q; },
            append(item) { if (typeof item === 'string') html.push(item); return q; },
            find(selector) { return query(selector); },
            val(value) { if (arguments.length) { q.value = value; return q; } return q.value; },
            text() { return q; },
            html(value) { if (arguments.length) { html.push(value); return q; } return ''; },
            is() { return false; },
            each() { return q; },
            prop() { return q; }, attr() { return q; },
            show() { return q; }, hide() { return q; }, remove() { return q; },
            empty() { return q; }, focus() { return q; }, select() { return q; },
            addClass() { return q; }, removeClass() { return q; },
        };
        selections.set(value, q);
        return q;
    }
    const toast = (message, type) => toasts.push({ message, type });
    for (const type of ['info', 'error', 'warn', 'success']) toast[type] = message => toast(message, type);
    const sandbox = vm.createContext({
        console: { log() {}, warn() {}, error() {} },
        TextEncoder, TextDecoder, Uint8Array, btoa, atob, Blob, EventTarget, Event, CustomEvent,
        window, document, navigator: { sendBeacon() { throw new Error('Unexpected beacon write'); } },
        $: query,
        setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
        clearTimeout(id) { timers.delete(id); },
        fetch: async (url, init = {}) => {
            requests.push({ url, init });
            if (url === '/api/files/upload') {
                const payload = JSON.parse(init.body);
                const data = JSON.parse(Buffer.from(payload.data, 'base64').toString());
                const upload = { name: payload.name, data };
                uploads.push(upload);
                if (options.onUpload) await options.onUpload(upload, uploads.length);
                disk.set(payload.name, clone(data));
                return response(200, {});
            }
            const filename = url.split('/').pop();
            if (options.onGet) {
                const result = await options.onGet(filename);
                if (result) return result;
            }
            return disk.has(filename) ? response(200, disk.get(filename)) : response(404, 'missing');
        },
    });
    const modules = new Map();
    function synthetic(key, exports) {
        if (!modules.has(key)) {
            modules.set(key, new vm.SyntheticModule(Object.keys(exports), function () {
                for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
            }, { context: sandbox, identifier: key }));
        }
        return modules.get(key);
    }
    function load(filename) {
        filename = path.resolve(filename);
        if (!modules.has(filename)) {
            modules.set(filename, new vm.SourceTextModule(fs.readFileSync(filename, 'utf8'), {
                context: sandbox, identifier: filename,
            }));
        }
        return modules.get(filename);
    }
    async function link(specifier, referencing) {
        if (specifier.endsWith('/script.js')) return synthetic('ST-script', {
            getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
            saveSettingsDebounced() {}, generateRaw: async () => '[]', chat: [],
            eventSource: {
                on(name, handler) { hostEvents.set(name, handler); },
                removeListener(name) { hostEvents.delete(name); },
            }, event_types: { CHAT_CHANGED: 'chat_changed', CHARACTER_MESSAGE_RENDERED: 'character_rendered' },
        });
        if (specifier.endsWith('/extensions.js')) return synthetic('ST-extensions', {
            extension_settings: settings, getContext: () => contextData,
        });
        if (specifier === './ui.js') return synthetic('ui', { darToast: toast, darConfirm: async () => true });
        if (specifier === './miniplayer.js') return synthetic('miniplayer', {
            updateMiniplayerVisibility() {}, updateMiniplayerContent() {},
            updateMiniplayerPosition() {}, updateMiniplayerProgress() {},
        });
        if (specifier === './audioModal.js') return synthetic('audioModal', { openAudioModal() {} });
        return load(path.resolve(path.dirname(referencing.identifier), specifier));
    }
    const entry = new vm.SourceTextModule(`
        export * as state from './src/state.js';
        export * as data from './src/dataStore.js';
        export * as player from './src/player.js';
        export * as emotion from './src/emotionDetection.js';
        export * as scanner from './src/scanner.js';
        export * as ambience from './src/ambience.js';
        export * as scene from './src/ambienceScene.js';
        export * as effects from './src/effects.js';
        export * as rules from './src/keywordRules.js';
        export * as matching from './src/keywordMatching.js';
        export * as commands from './src/slashCommands.js';
        export * as editor from './src/trackList.js';
        export * as tagging from './src/autoTag.js';
        export * as playlists from './src/playlists.js';
        export * as chatPlaylist from './src/playlistFromChat.js';
    `, { context: sandbox, identifier: path.join(ROOT, 'test-entry.js') });
    await entry.link(link);
    await entry.evaluate();
    return { ...entry.namespace, disk, uploads, requests, toasts, audio, settings, contextData,
        html, handlers, query, window, document, hostEvents,
        async runTimers() {
            const callbacks = [...timers.values()]; timers.clear();
            for (const callback of callbacks) await callback();
        },
        random(value) { vm.runInContext(`Math.random = () => ${value}`, sandbox); },
    };
}

function mockAmbienceAudio() {
    const audio = new EventTarget();
    Object.assign(audio, { src: '', paused: true, volume: 1, muted: false, plays: [],
        getAttribute(name) { return this[name]; },
        removeAttribute(name) { this[name] = ''; },
        load() {},
        async play() { this.paused = false; this.plays.push(this.src); this.dispatchEvent(new Event('play')); },
        pause() { this.paused = true; this.dispatchEvent(new Event('pause')); },
    });
    return audio;
}

test('keyword matching supports literal OR/AND/NOT, sentence scope, Unicode and whole-word boundaries', async () => {
    const { matching: m } = await harness();
    const rule = { action: 'effect', groups: [['punch', 'kick'], ['missed', 'dodged']], exclude: ['imagined'] };
    const entry = m.compileRule(rule);
    const match = text => m.matchesRule(entry, m.prepareKeywordText(text));
    assert.equal(match('He threw a PUNCH, but she dodged.'), true);
    assert.equal(match('He kicked. She missed her bus.'), false);
    assert.equal(match('He threw a punch. Later she dodged.'), false);
    assert.equal(match('She imagined a punch, then dodged.'), false);
    assert.equal(match('He punched, but missed.'), false);
    assert.equal(m.matchesRule(m.compileRule({ ...rule, wholeWords: false }), m.prepareKeywordText('He punched but missed.')), true);
    assert.equal(m.matchesRule(m.compileRule({ ...rule, matchScope: 'message' }), m.prepareKeywordText('He threw a punch. Later she dodged.')), true);
    for (const word of ['café', '[slam]', 'a+b', '雨']) {
        assert.equal(m.matchesRule(m.compileRule({ action: 'ambient', groups: [[word]] }), m.prepareKeywordText(`A ${word} appears.`)), true);
    }
    assert.equal(m.compileRule({ action: 'effect', groups: [[]] }), null);
    assert.equal(match('```punch missed```'), false);
});

const keywordRule = (id, action, target, words = ['rain']) => ({
    id, name: id, enabled: true, groups: [words], exclude: [], action, target, cooldown: 0, scope: 'all',
});

test('keyword channels play together, retain loops and tracks, skip incomplete replies, deduplicate and respect pause', async () => {
    const h = await harness({ context: { chatId: 'one', chat: [] } });
    await h.data.initDataStore();
    const loop = mockAmbienceAudio(), shot = mockAmbienceAudio();
    h.ambience.initAmbience(loop); h.effects.initEffects(shot);
    let musicPlays = 0;
    h.audio.play = async () => { h.audio.paused = false; musicPlays++; };
    h.state.trackLibrary.global = ['/music.mp3'];
    Object.assign(h.state.trackLibrary.metadata, {
        '/rain.mp3': { kind: 'ambient' }, '/slam.mp3': { kind: 'ambient', soundMode: 'once' },
    });
    h.data.getStore().keywordRules = [keywordRule('music', 'track', '/music.mp3'),
        keywordRule('loop', 'ambient', '/rain.mp3'), keywordRule('effect', 'effect', '/slam.mp3')];
    h.rules.initKeywordRules();
    assert(h.hostEvents.has('character_rendered'));
    for (const channel of ['music', 'ambient', 'effects']) h.rules.setKeywordChannel(channel, true);
    h.contextData.chat.push({ mes: 'The rain fell.', swipe_id: 0 });
    h.contextData.streamingProcessor = { isFinished: false };
    await h.rules.processKeywordMessage(0);
    assert.equal(musicPlays, 0);
    h.contextData.streamingProcessor = null;
    await h.rules.processKeywordMessage(0);
    assert.equal(musicPlays, 1); assert.equal(loop.plays.length, 1); assert.equal(shot.plays.length, 1);
    assert.equal(loop.loop, true); assert.equal(shot.loop, false);
    await h.rules.processKeywordMessage(0);
    h.contextData.chat.push({ mes: 'More rain fell.' });
    await h.rules.processKeywordMessage(1);
    assert.equal(musicPlays, 1); assert.equal(loop.plays.length, 1); assert.equal(shot.plays.length, 1);
    h.playback = h.state.playbackState;
    h.playback.userPaused = true; h.audio.pause();
    await h.ambience.setAmbienceEnabled(false); h.effects.setEffectsEnabled(false);
    h.contextData.chat.push({ mes: 'Rain again.' });
    await h.rules.processKeywordMessage(2);
    assert.equal(musicPlays, 1); assert.equal(loop.plays.length, 1);
    h.rules.resetKeywordChat();
    assert.equal(shot.paused, true); assert.equal(h.playback.ruleMusic, null);
});

test('keyword priority, chat scope and cooldown are applied separately from one-shot voice limits', async () => {
    const h = await harness({ context: { chatId: 'one', chat: [] } });
    await h.data.initDataStore();
    const shot = mockAmbienceAudio(); h.effects.initEffects(shot);
    Object.assign(h.state.trackLibrary.metadata, { '/high.mp3': { kind: 'ambient', soundMode: 'once' }, '/low.mp3': { kind: 'ambient', soundMode: 'once' } });
    const high = { ...keywordRule('high', 'effect', '/high.mp3'), cooldown: 3600, scope: 'chat', chatKey: h.rules.currentChatKey() };
    h.data.getStore().keywordRules = [
        { ...keywordRule('other-chat', 'effect', '/low.mp3'), scope: 'chat', chatKey: 'other' }, high,
        keywordRule('low', 'effect', '/low.mp3'),
    ];
    h.rules.setKeywordChannel('effects', true);
    h.contextData.chat.push({ mes: 'rain' }); await h.rules.processKeywordMessage(0);
    assert.equal(shot.src, '/high.mp3');
    shot.paused = true; shot.dispatchEvent(new Event('ended'));
    h.contextData.chat.push({ mes: 'rain' }); await h.rules.processKeywordMessage(1);
    assert.equal(shot.src, '/low.mp3');
    assert.equal(shot.plays.length, 2);
    h.contextData.chat.push({ mes: 'rain', is_user: true }); await h.rules.processKeywordMessage(2);
    h.contextData.chat.push({ mes: 'rain', is_system: true }); await h.rules.processKeywordMessage(3);
    h.contextData.chat.push({ mes: 'rain' }); await h.rules.processKeywordMessage(4, 'first_message');
    assert.equal(shot.plays.length, 2);
});

test('music rules support playlists and individual tracks, suppress emotion switching, stop, and yield to manual choice', async () => {
    const h = await harness({ settings: { emotion_detection: true }, context: { chatId: 'one', chat: [] } });
    await h.data.initDataStore();
    h.audio.play = async () => { h.audio.paused = false; };
    h.state.trackLibrary.global = ['/a.mp3', '/b.mp3'];
    h.settings.audio.playlists.Tavern = { type: 'manual', tracks: ['/a.mp3', '/b.mp3'] };
    h.data.getStore().keywordRules = [keywordRule('tavern', 'playlist', 'Tavern', ['tavern']),
        keywordRule('theme', 'track', '/a.mp3', ['stranger']), keywordRule('silence', 'stopMusic', '', ['silence'])];
    h.rules.setKeywordChannel('music', true);
    h.contextData.chat.push({ mes: 'Inside the tavern.' }); await h.rules.processKeywordMessage(0);
    assert.equal(h.settings.audio.mode, 'playlist'); assert.equal(h.audio.src, '/a.mp3');
    h.player.advanceToNextTrack(); await Promise.resolve();
    assert.equal(h.audio.src, '/b.mp3'); assert.equal(h.settings.audio.keyword_music_enabled, true);
    h.contextData.chat.push({ mes: 'A stranger arrived.' }); await h.rules.processKeywordMessage(1);
    assert.equal(h.audio.src, '/a.mp3'); assert.equal(h.player.selectTrack(), '/a.mp3');
    h.state.playbackState.currentEmotion = 'joy'; await h.emotion.moduleWorker();
    assert.equal(h.audio.src, '/a.mp3');
    h.contextData.chat.push({ mes: 'Silence followed.' }); await h.rules.processKeywordMessage(2);
    assert.equal(h.audio.paused, true); assert.equal(h.player.selectTrack(), null);
    await h.player.playTrack('/b.mp3');
    assert.equal(h.settings.audio.keyword_music_enabled, false); assert.equal(h.state.playbackState.ruleMusic, null);
});

test('keyword rules and sound playback types use backed-up library persistence', async () => {
    const h = await harness(); await h.data.initDataStore();
    const rule = keywordRule('rain-rule', 'ambient', '/rain.mp3');
    h.data.getStore().keywordRules = [rule];
    h.data.getStore().customExtension = { preserved: true };
    h.state.trackLibrary.metadata['/shot.mp3'] = { kind: 'ambient', soundMode: 'once' };
    h.data.markDirty(); await h.data.flushStore();
    assert.deepEqual(clone(h.disk.get('dar_library.json').keywordRules), [rule]);
    assert.equal(h.disk.get('dar_library.json').tracks['/shot.mp3'].soundMode, 'once');
    assert.equal(h.disk.get('dar_library.json').customExtension.preserved, true);
    assert.equal(h.uploads[0].name, 'dar_library.backup.json');
    const broken = await harness({ files: { 'dar_library.json': { ...store(), keywordRules: [{ id: 'bad', groups: ['invalid'] }] } } });
    await broken.data.initDataStore();
    assert.equal(broken.data.isStoreWritable(), false); assert.equal(broken.uploads.length, 0);
});

test('one-shot previews have independent volume, allow manual playback while rules are off, and reject stale failures', async () => {
    const h = await harness();
    const shot = mockAmbienceAudio(); h.effects.initEffects(shot);
    let rejectFirst;
    shot.play = function () {
        this.paused = false;
        if (!rejectFirst) return new Promise((_, reject) => { rejectFirst = reject; });
        return Promise.resolve();
    };
    const first = h.effects.playEffect('/first.mp3', { preview: true });
    await h.effects.playEffect('/second.mp3', { preview: true });
    rejectFirst(new Error('old failure')); await first;
    assert.equal(shot.src, '/second.mp3'); assert.equal(h.effects.effectState.error, '');
    h.effects.setEffectsVolume(23); assert.equal(shot.volume, .23);
    assert.equal(h.settings.audio.bgm_volume, 50);
    h.commands.handleAudioCommand({}, 'off');
    assert.equal(shot.paused, true); assert.equal(h.effects.effectState.currentTrack, null);
});

test('ambience transport and volume stay independent of music; stale play failures cannot replace a newer choice', async () => {
    const h = await harness({ settings: { enabled: false, ambient_volume: 30, ambient_muted: false } });
    const loop = mockAmbienceAudio();
    h.ambience.initAmbience(loop);
    let rejectFirst;
    loop.play = function () {
        this.paused = false;
        if (!rejectFirst) return new Promise((_, reject) => rejectFirst = reject);
        return Promise.resolve();
    };
    const first = h.ambience.selectAmbience('/rain.mp3');
    await h.ambience.selectAmbience('/fire.mp3');
    rejectFirst(new Error('old file failed'));
    await first;
    assert.equal(loop.loop, true);
    assert.equal(loop.src, '/fire.mp3');
    assert.equal(h.ambience.ambientState.error, '');
    h.ambience.setAmbientVolume(27);
    assert.equal(loop.volume, .27);
    assert.equal(h.settings.audio.enabled, false);
    assert.equal(h.audio.src, '');
    await h.ambience.setAmbienceEnabled(false);
    assert.equal(loop.paused, true);
    assert.equal(h.settings.audio.ambient_selected, '/fire.mp3');
});

test('scene links persist in the library; automatic changes honor pause and silence unmatched backgrounds', async () => {
    const h = await harness({ settings: { ambient_volume: 30 }, context: {
        chatMetadata: { custom_background: 'url("/backgrounds/Forest%20Night.jpg")' },
    } });
    await h.data.initDataStore();
    h.state.trackLibrary.ambient = ['/assets/ambient/forest-night.mp3', '/assets/ambient/rain.mp3'];
    const loop = mockAmbienceAudio();
    h.ambience.initAmbience(loop);
    h.scene.refreshAmbientScene();
    assert.equal(h.ambience.ambientState.sceneTrack, '/assets/ambient/forest-night.mp3');
    h.scene.linkAmbientBackground('/assets/ambient/rain.mp3');
    h.scene.followAmbientBackground(true);
    await h.ambience.setAmbienceEnabled(true);
    assert.equal(loop.src, '/assets/ambient/rain.mp3');
    await h.data.flushStore();
    assert.deepEqual(h.disk.get('dar_library.json').tracks['/assets/ambient/rain.mp3'].ambientBackgrounds, ['backgrounds/Forest Night.jpg']);
    await h.ambience.setAmbienceEnabled(false);
    h.contextData.chatMetadata.custom_background = '/backgrounds/forest-night.jpg';
    h.scene.refreshAmbientScene();
    assert.equal(loop.paused, true);
    await h.ambience.setAmbienceEnabled(true);
    assert.equal(loop.src, '/assets/ambient/forest-night.mp3');
    h.contextData.chatMetadata.custom_background = '/backgrounds/unknown.jpg';
    h.scene.refreshAmbientScene();
    assert.equal(loop.paused, true);
    assert.equal(h.ambience.ambientState.currentTrack, null);
});

test('scanned and imported ambience stay out of music and AI pools while metadata remains recoverable', async () => {
    const h = await harness();
    await h.data.initDataStore();
    h.state.trackLibrary.global = ['/music.mp3'];
    h.state.trackLibrary.ambient = ['/assets/ambient/rain.mp3'];
    h.data.addFolder('Ambience');
    h.data.registerImportedTracks([{ url: '/user/files/fire.mp3', originalName: 'Fire.mp3', folder: 'Ambience', kind: 'ambient' }]);
    await h.scanner.scanTracks();
    h.state.trackLibrary.global = ['/music.mp3'];
    h.state.trackLibrary.ambient = ['/assets/ambient/rain.mp3'];
    assert.equal(h.state.getAllTrackPaths().includes('/user/files/fire.mp3'), false);
    assert.equal(h.state.getSourceTrackPaths().includes('/user/files/fire.mp3'), false);
    assert.equal(h.state.getAllAudioPaths().includes('/user/files/fire.mp3'), true);
    assert.equal(h.state.getAmbientPaths().includes('/user/files/fire.mp3'), true);
    h.state.playbackState.currentTrack = '/music.mp3';
    assert.ok(h.state.getAllTrackPaths().includes(h.player.selectTrack()));
    assert.equal(await h.player.playTrack('/user/files/fire.mp3'), false);
    h.player.addToQueue(['/music.mp3', '/user/files/fire.mp3']);
    assert.deepEqual([...h.state.playbackState.playQueue], ['/music.mp3']);
    await h.data.flushStore();
    assert.equal(h.disk.get('dar_library.json').tracks['/user/files/fire.mp3'].kind, 'ambient');
});

for (const [label, fault] of [
    ['HTTP 500', () => response(500, 'unavailable')],
    ['network error', () => { throw new Error('offline'); }],
    ['malformed JSON', () => response(200, '{broken')],
    ['null', () => response(200, 'null')],
    ['array', () => response(200, '[]')],
    ['wrong field shape', () => response(200, { version: 1, tracks: [] })],
    ['unsupported schema', () => response(200, { version: 2, tracks: {} })],
]) {
    test(`unreadable library (${label}) never writes over disk, including scan and exit`, async () => {
        const legacy = { '/legacy.mp3': { title: 'Legacy', tags: [] } };
        const h = await harness({ settings: { track_metadata: legacy }, onGet: name =>
            name === 'dar_library.json' ? fault() : null });
        await h.data.initDataStore();
        assert.equal(h.data.isStoreWritable(), false);
        assert.equal(h.state.trackLibrary.metadata['/legacy.mp3'].title, 'Legacy');
        h.state.audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
        h.state.audioEvents.dispatchEvent(new CustomEvent('playlistsChanged'));
        await h.scanner.scanTracks();
        assert.throws(() => h.data.addFolder('Do not write'), /blocked/);
        await assert.rejects(h.data.flushStore(), /blocked/);
        h.window.dispatchEvent(new Event('beforeunload'));
        h.window.dispatchEvent(new Event('pagehide'));
        h.document.visibilityState = 'hidden';
        h.document.dispatchEvent(new Event('visibilitychange'));
        await h.runTimers();
        assert.equal(h.uploads.length, 0);
        assert.deepEqual(h.disk.get('dar_library.json'), store());
        assert.ok(h.toasts.some(t => /blocked/.test(t.message)));
    });
}

test('valid backup recovers an unreadable or missing primary without overwriting either file', async () => {
    for (const primary of ['{broken', undefined]) {
        const files = { 'dar_library.backup.json': store() };
        if (primary !== undefined) files['dar_library.json'] = primary;
        const h = await harness({ files });
        await h.data.initDataStore();
        assert.equal(h.state.trackLibrary.metadata['/user/files/Music/track.mp3'].title, 'Kept');
        assert.equal(h.data.isStoreWritable(), false);
        h.data.markDirty();
        await h.runTimers();
        assert.equal(h.uploads.length, 0);
        assert.equal(h.disk.get('dar_library.json'), primary);
    }
});

test('only confirmed absence of primary AND backup seeds legacy data', async () => {
    const h = await harness({ files: {}, settings: {
        track_metadata: { '/legacy.mp3': { title: 'Legacy', tags: [] } },
        playlists: { Old: { type: 'manual', tracks: ['/legacy.mp3'] } },
    } });
    await h.data.initDataStore();
    assert.equal(h.data.isStoreWritable(), true);
    assert.deepEqual(h.uploads.map(u => u.name), ['dar_library.backup.json', 'dar_library.json']);
    assert.equal(h.disk.get('dar_library.json').tracks['/legacy.mp3'].title, 'Legacy');
    assert.equal(h.disk.get('dar_library.json').playlists.Old.tracks[0], '/legacy.mp3');
});

test('base64 and older v1 files load while preserving unrecognized fields', async () => {
    const original = { ...store(), extra: { keep: true } };
    delete original.folders;
    const h = await harness({ files: {
        'dar_library.json': Buffer.from(JSON.stringify(original)).toString('base64'),
    } });
    await h.data.initDataStore();
    assert.equal(h.uploads.length, 0);
    h.state.trackLibrary.metadata['/user/files/Music/track.mp3'].title = 'Edited';
    h.data.markDirty(); await h.data.flushStore();
    assert.equal(h.disk.get('dar_library.backup.json').tracks['/user/files/Music/track.mp3'].title, 'Kept');
    assert.equal(h.disk.get('dar_library.json').extra.keep, true);
});

test('backup failure blocks primary overwrite; a later successful flush retries pending data', async () => {
    let fail = true;
    const h = await harness({ onUpload(upload) {
        if (fail && upload.name.endsWith('.backup.json')) throw new Error('backup failed');
    } });
    await h.data.initDataStore();
    h.state.trackLibrary.metadata['/user/files/Music/track.mp3'].title = 'Edited';
    h.data.markDirty();
    await assert.rejects(h.data.flushStore(), /backup failed/);
    assert.equal(h.disk.get('dar_library.json').tracks['/user/files/Music/track.mp3'].title, 'Kept');
    assert.equal(h.uploads.filter(u => u.name === 'dar_library.json').length, 0);
    fail = false;
    await h.data.flushStore();
    assert.equal(h.disk.get('dar_library.json').tracks['/user/files/Music/track.mp3'].title, 'Edited');
});

test('a failed primary upload leaves the preceding good library in the recovery backup', async () => {
    const h = await harness({ onUpload(upload) {
        if (upload.name === 'dar_library.json') throw new Error('primary failed');
    } });
    await h.data.initDataStore();
    h.state.trackLibrary.metadata['/user/files/Music/track.mp3'].title = 'Edited';
    h.data.markDirty();
    await assert.rejects(h.data.flushStore(), /primary failed/);
    assert.equal(h.disk.get('dar_library.backup.json').tracks['/user/files/Music/track.mp3'].title, 'Kept');
});

test('a missing primary with an unreadable backup must not start migration', async () => {
    const h = await harness({ files: { 'dar_library.backup.json': '{broken' } });
    await h.data.initDataStore();
    assert.equal(h.data.isStoreWritable(), false);
    assert.equal(h.uploads.length, 0);
});

test('UTF-8 metadata survives the upload encoding and a fresh load', async () => {
    const h = await harness(); await h.data.initDataStore();
    const title = '雪の音楽 🎵';
    h.state.trackLibrary.metadata['/user/files/Music/track.mp3'].title = title;
    h.data.markDirty(); await h.data.flushStore();
    const fresh = await harness({ files: { 'dar_library.json': h.disk.get('dar_library.json') } });
    await fresh.data.initDataStore();
    assert.equal(fresh.state.trackLibrary.metadata['/user/files/Music/track.mp3'].title, title);
});

test('concurrent saves serialize frozen snapshots and retain the preceding good version', async () => {
    let unblock, started;
    const waiting = new Promise(resolve => { started = resolve; });
    const blocked = new Promise(resolve => { unblock = resolve; });
    let primaries = 0;
    const h = await harness({ async onUpload(upload) {
        if (upload.name === 'dar_library.json' && ++primaries === 1) { started(); await blocked; }
    } });
    await h.data.initDataStore();
    const meta = h.state.trackLibrary.metadata['/user/files/Music/track.mp3'];
    meta.title = 'First'; h.data.markDirty();
    const first = h.data.flushStore();
    await waiting;
    meta.title = 'Second'; h.data.markDirty();
    const second = h.data.flushStore();
    assert.equal(h.uploads.length, 2, 'second request must wait for first');
    unblock(); await Promise.all([first, second]);
    assert.deepEqual(h.uploads.map(u => u.name), [
        'dar_library.backup.json', 'dar_library.json', 'dar_library.backup.json', 'dar_library.json',
    ]);
    assert.equal(h.disk.get('dar_library.backup.json').tracks['/user/files/Music/track.mp3'].title, 'First');
    assert.equal(h.disk.get('dar_library.json').tracks['/user/files/Music/track.mp3'].title, 'Second');
});

test('imported tracks participate in all playback modes with global BGM disabled', async () => {
    const h = await harness(); await h.data.initDataStore();
    const imported = '/user/files/Music/track.mp3';
    h.state.trackLibrary.imported = [imported];
    h.state.trackLibrary.metadata[imported].tags = ['instrumental', 'joy'];
    h.settings.audio.songs_include_global = false;
    assert.equal(h.player.selectTrack(), imported);
    h.settings.audio.songs_emotion_filter = 'joy';
    assert.equal(h.player.selectTrack(), imported);
    h.settings.audio.mode = 'instrumental'; h.settings.audio.instrumental_include_global = false;
    assert.equal(h.player.selectTrack(), imported);
    h.settings.audio.mode = 'playlist'; h.settings.audio.active_playlist = 'Mood';
    h.settings.audio.playlists.Mood = { type: 'smart', tags: ['joy'], include_global: false };
    assert.equal(h.player.selectTrack(), imported);
    assert.deepEqual(clone(h.state.getAllTrackPaths()), [imported]);
});

test('Next honors shuffle while explicit queues retain their order', async () => {
    const h = await harness();
    h.state.trackLibrary.global = ['a.mp3', 'b.mp3', 'c.mp3'];
    h.state.playbackState.currentTrack = 'a.mp3';
    h.settings.audio.shuffle = true; h.random(0.99);
    assert.equal(h.player.selectTrack(true), 'c.mp3');
    assert.equal(h.player.advanceToNextTrack(), true);
    await Promise.resolve();
    assert.equal(h.state.playbackState.currentTrack, 'c.mp3');
    h.settings.audio.shuffle = false;
    assert.equal(h.player.selectTrack(true), 'a.mp3');
    h.player.addToQueue(['first.mp3', 'second.mp3']);
    h.settings.audio.shuffle = true;
    h.player.advanceToNextTrack(); await Promise.resolve();
    assert.equal(h.state.playbackState.currentTrack, 'second.mp3');
});

test('all-failed playback attempts each candidate at most once and stops', async () => {
    const attempts = [];
    const audio = { src: '', async play() { attempts.push(this.src); throw new Error('missing'); }, pause() {} };
    const h = await harness({ audio });
    h.state.trackLibrary.global = ['a.mp3', 'b.mp3'];
    assert.equal(await h.player.playTrack('a.mp3'), false);
    assert.deepEqual(attempts, ['a.mp3', 'b.mp3']);
    assert.equal(h.state.playbackState.currentTrack, null);
    await h.runTimers(); assert.equal(attempts.length, 2);
});

test('sequential recovery advances after the failed track instead of restarting the list', async () => {
    const attempts = [];
    const audio = { src: '', async play() { attempts.push(this.src); if (attempts.length === 1) throw new Error('missing'); }, pause() {} };
    const h = await harness({ audio });
    h.state.trackLibrary.global = ['a.mp3', 'b.mp3', 'c.mp3'];
    await h.player.playTrack('b.mp3');
    assert.deepEqual(attempts, ['b.mp3', 'c.mp3']);
});

test('automatic retries are capped even for a large unavailable library', async () => {
    const attempts = [];
    const audio = { src: '', async play() { attempts.push(this.src); throw new Error('missing'); }, pause() {} };
    const h = await harness({ audio });
    h.state.trackLibrary.global = Array.from({ length: 100 }, (_, i) => `${i}.mp3`);
    await h.player.playTrack('0.mp3');
    assert.equal(attempts.length, 10);
    assert.equal(new Set(attempts).size, 10);
});

for (const name of ['NotAllowedError', 'AbortError']) {
    test(`${name} does not advance or retry`, async () => {
        let attempts = 0;
        const audio = { src: '', async play() { attempts++; throw Object.assign(new Error(name), { name }); }, pause() {} };
        const h = await harness({ audio }); h.state.trackLibrary.global = ['a.mp3', 'b.mp3'];
        await h.player.playTrack('a.mp3'); await h.runTimers();
        assert.equal(attempts, 1);
        assert.equal(h.state.playbackState.currentTrack, 'a.mp3');
    });
}

test('an old failed play request cannot replace newer successful playback', async () => {
    let rejectOld, attempts = 0;
    const audio = { src: '', play() {
        attempts++;
        return attempts === 1 ? new Promise((resolve, reject) => { rejectOld = reject; }) : Promise.resolve();
    }, pause() { throw new Error('must not pause new track'); } };
    const h = await harness({ audio }); h.state.trackLibrary.global = ['old.mp3', 'new.mp3', 'other.mp3'];
    const old = h.player.playTrack('old.mp3');
    assert.equal(await h.player.playTrack('new.mp3'), true);
    rejectOld(new Error('late rejection')); await old;
    assert.equal(audio.src, 'new.mp3');
    assert.equal(h.state.playbackState.currentTrack, 'new.mp3');
    assert.equal(attempts, 2);
});

test('failed queued track advances inside the queue and preserves encoded imported URLs', async () => {
    const attempts = [];
    const audio = { src: '', async play() { attempts.push(this.src); if (attempts.length === 1) throw new Error('missing'); }, pause() {} };
    const h = await harness({ audio });
    h.state.trackLibrary.global = ['unrelated.mp3'];
    h.player.addToQueue(['missing.mp3', '/user/files/Music/My%20Song.mp3']);
    assert.equal(await h.player.playTrack('missing.mp3'), true);
    assert.deepEqual(attempts, ['missing.mp3', '/user/files/Music/My%20Song.mp3']);
    assert.equal(h.state.playbackState.queueIndex, 1);
});

test('imported tracks are offered for bulk tagging and are not orphaned by migration', async () => {
    const h = await harness(); await h.data.initDataStore();
    const imported = '/user/files/Music/track.mp3';
    h.state.trackLibrary.imported = [imported]; h.state.trackLibrary.metadata[imported].tags = [];
    const tagger = new h.tagging.AutoTag(h.state.trackLibrary, h.settings, () => {}, [], () => {});
    assert.deepEqual(clone(tagger.getUntaggedTracks()), [imported]);
    assert.match(h.editor.migrateMetadata(), /No orphaned metadata/);
    assert.equal(h.state.trackLibrary.metadata[imported].folder, 'Music');
});

test('auto-tag matches readable numbered imports and keeps ambiguous titles separate', async () => {
    const h = await harness();
    const paths = ['/music/10.%20Elven%20Dawn.mp3', '/music/2.%20Theme.mp3', '/music/3.%20Theme.mp3', '/user/files/dar_upload.ogg'];
    const library = { metadata: { [paths[3]]: { originalName: 'Finale: Home.ogg' } } };
    const tagger = new h.tagging.AutoTag(library, h.settings, () => {}, [], async ({ prompt }) => {
        assert.match(prompt.at(-1).content, /10\. Elven Dawn/);
        assert.doesNotMatch(prompt.at(-1).content, /%20|dar_upload/);
        return '1. 10. Elven Dawn: calm, gentle\n- Theme: ambiguous\n2. Theme: tense\nFinale: Home\nTags: joy';
    });
    const matches = await tagger.getAITagSuggestions(paths);
    assert.deepEqual(clone(matches.map(({ path, tags }) => [path, tags])), [
        [paths[0], ['calm', 'gentle']], [paths[1], ['tense']], [paths[3], ['joy']],
    ]);
});

test('playlist-from-chat tag search and AI suggestions include imported tracks', async () => {
    const h = await harness(); await h.data.initDataStore();
    const imported = '/user/files/Music/track.mp3';
    h.state.trackLibrary.imported = [imported];
    const creator = new h.chatPlaylist.PlaylistFromChat(h.state.trackLibrary, h.settings, () => {}, async ({ prompt }) => {
        assert.ok(prompt.some(message => message.content.includes('"Kept"')));
        return '["Kept"]';
    });
    assert.deepEqual(clone(creator.filterTracksByTags(['joy'], 'Alice', false)), [imported]);
    const result = await creator.getAISuggestions({ characterName: 'Alice', userName: 'User',
        topEmotions: [], detectedThemes: [], suggestedTags: [], recentMessages: [] });
    assert.deepEqual(clone(result.tracks), [imported]);
});

test('slash playlist addition finds imported tracks and survives a new load from saved JSON', async () => {
    const h = await harness(); await h.data.initDataStore();
    h.state.trackLibrary.imported = ['/user/files/Music/track.mp3'];
    assert.match(h.commands.handleAudioCommand({ playlist: 'Favorites' }, 'Kept'), /Added/);
    await h.data.flushStore();
    const saved = h.disk.get('dar_library.json');
    assert.deepEqual(saved.playlists.Favorites.tracks, ['/user/files/Music/track.mp3']);
    const reloaded = await harness({ files: { 'dar_library.json': saved } });
    await reloaded.data.initDataStore();
    assert.equal(reloaded.settings.audio.playlists.Favorites.tracks[0], '/user/files/Music/track.mp3');
    assert.match(h.commands.handleAudioCommand({ playlist: 'Favorites' }, 'Kept'), /already/);
});

test('slash playlist search accepts decoded imported filenames without a custom title', async () => {
    const h = await harness(); await h.data.initDataStore();
    h.state.trackLibrary.imported = ['/user/files/Music/My%20Song.mp3'];
    h.state.trackLibrary.metadata['/user/files/Music/My%20Song.mp3'] = { folder: 'Music' };
    assert.match(h.commands.handleAudioCommand({ playlist: 'Favorites' }, 'My Song'), /Added/);
    await h.data.flushStore();
    assert.equal(h.disk.get('dar_library.json').playlists.Favorites.tracks[0], '/user/files/Music/My%20Song.mp3');
});

const injection = '\"><img src=x onerror="alert(1)"><input onfocus="alert(2)" value="';
function assertSafeHTML(html) {
    const rendered = html.join('\n');
    assert.ok(rendered.includes('&lt;img'), 'fixture must reach renderer');
    assert.ok(!rendered.includes('<img src=x'), 'metadata must not create an image');
    assert.ok(!rendered.includes('<input onfocus='), 'metadata must not create an input');
    assert.ok(!rendered.includes('value="' + injection), 'metadata must not break a quoted attribute');
}

test('track editor and migration render metadata and filenames as escaped text', async () => {
    const h = await harness();
    const file = `/files/${injection}.mp3`;
    h.state.trackLibrary.metadata[file] = { title: injection, tags: [injection] };
    h.editor.openTrackEditor(file);
    h.editor.showMigrationUI([{ oldFilename: injection, newFilename: injection, score: 0.8,
        metadata: { title: injection, tags: [injection] } }], {});
    assertSafeHTML(h.html);
});

test('bulk AI tag preview escapes titles and editable tag values', async () => {
    const h = await harness();
    const tagger = new h.tagging.AutoTag(h.state.trackLibrary, h.settings, () => {}, [], () => {});
    tagger.showPreviewModal([{ trackName: injection, tags: [injection] }]);
    assertSafeHTML(h.html);
});

test('smart playlist editing and previews escape names, tags, and track titles', async () => {
    const h = await harness();
    h.settings.audio.playlists[injection] = { type: 'smart', tags: [injection] };
    h.state.trackLibrary.imported = ['track.mp3'];
    h.state.trackLibrary.metadata['track.mp3'] = { title: injection, tags: [injection] };
    h.playlists.editPlaylist(injection);
    // Run the scheduled preview against the real tag filter.
    h.query('#edit_smart_playlist_tags').val(injection);
    await h.runTimers();
    assertSafeHTML(h.html);
});

test('playlist from chat escapes context, suggested names, and tags', async () => {
    const h = await harness();
    const creator = new h.chatPlaylist.PlaylistFromChat(h.state.trackLibrary, h.settings, () => {}, () => {});
    creator.analyzeChat = () => ({ suggestedName: injection, characterName: injection,
        topEmotions: [injection], detectedThemes: [injection], suggestedTags: [injection], messageCount: 1 });
    creator.openModal();
    assertSafeHTML(h.html);
});

test('full and character scans leave the primary and recovery files untouched', async () => {
    const h = await harness();
    await h.data.initDataStore();
    await h.scanner.scanTracks();
    await h.data.flushStore();
    assert.equal(h.uploads.length, 0);
    const row = { url: '/user/files/Music/theme.mp3', folder: 'Music', subfolder: '', originalName: 'theme.mp3' };
    h.data.registerImportedTracks([row]);
    await h.data.flushStore();
    const editedUploads = h.uploads.length;
    assert.equal(h.data.registerImportedTracks([row]), 0);
    const before = h.requests.length;
    await h.scanner.scanCharacterTracks('Bob');
    assert.equal(h.requests.length, before + 1);
    assert.match(h.requests.at(-1).url, /character\?name=Bob/);
    await h.data.flushStore();
    assert.equal(h.uploads.length, editedUploads);
    h.state.trackLibrary.metadata['new'] = { tags: ['joy'] };
    await h.scanner.saveMetadata();
    await h.data.flushStore();
    assert.deepEqual(h.disk.get('dar_library.json').tracks.new.tags, ['joy']);
});

test('sprite labels survive custom filenames, cooldown and an explicit pause', async () => {
    const h = await harness({ settings: { emotion_detection: true, cooldown: 30 } });
    const state = h.state.playbackState;
    state.lastCharacterName = 'Alice';
    state.cooldownTimer = 2000;
    h.state.trackLibrary.global = ['music.mp3', 'second.mp3'];
    let label = 'sadness';
    h.document.getElementById = () => ({
        getAttribute: key => key === 'data-expression' ? label : '/portraits/custom.png',
    });
    await h.emotion.moduleWorker();
    assert.equal(state.currentEmotion, 'sadness');
    assert.equal(state.currentTrack, null);
    await h.emotion.moduleWorker();
    assert.equal(state.currentTrack, 'music.mp3');
    state.userPaused = true;
    state.cooldownTimer = 0;
    label = 'joy';
    await h.emotion.moduleWorker();
    assert.equal(state.currentTrack, 'music.mp3');
});
