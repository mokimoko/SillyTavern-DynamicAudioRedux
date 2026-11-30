import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { getAllTrackPaths, getAmbientPaths, trackLibrary, audioEvents } from './state.js';
import { isStoreWritable, markDirty } from './dataStore.js';
import { scanTracks } from './scanner.js';
import { openFolderUploadModal } from './folderUpload.js';
import { escapeHtml as esc } from './text.js';
import {
    ambientState, ambientTitle, getAmbientAudio, selectAmbience, setAmbienceEnabled,
    setAmbientVolume, toggleAmbientMute, reportAmbientSaveBlocked, notifyAmbience,
} from './ambience.js';
import { followAmbientBackground, linkAmbientBackground } from './ambienceScene.js';

export const ambiencePanel = `
    <div class="dar-ambient-player">
        <div class="dar-ambient-emblem"><i class="fa-solid fa-cloud-rain" aria-hidden="true"></i></div>
        <div class="dar-ambient-readout">
            <div class="dar-section-title">Scene ambience <span class="dar-ambient-loop">LOOP</span></div>
            <div class="dar-ambient-title" data-sound="title">No ambience selected</div>
            <div class="dar-field-hint" data-sound="status" role="status"></div>
        </div>
        <button class="dar-icon-btn dar-ambient-transport" data-sound="transport" type="button" title="Play ambience" aria-label="Play ambience"><i class="fa-solid fa-play"></i></button>
        <div class="dar-ambient-volume">
            <button class="dar-icon-btn" data-sound="mute" type="button" aria-label="Mute ambience" title="Mute ambience"><i class="fa-solid fa-volume-high"></i></button>
            <input type="range" min="0" max="100" data-sound="volume" aria-label="Ambience volume">
            <output data-sound="volume-label"></output>
        </div>
    </div>
    <div class="dar-section dar-ambient-scene">
        <div class="dar-field">
            <div class="dar-field-label">
                <div class="dar-field-name" id="dar-ambient-follow-label">Follow the scene background</div>
                <div class="dar-field-hint" id="dar-ambient-follow-hint">Switch loops when your background changes. An unmatched scene stays quiet.</div>
            </div>
            <div class="dar-toggle" data-sound="follow" role="switch" tabindex="0" aria-checked="false" aria-labelledby="dar-ambient-follow-label" aria-describedby="dar-ambient-follow-hint"></div>
        </div>
        <div class="dar-ambient-background"><i class="fa-regular fa-image" aria-hidden="true"></i> <span data-sound="background"></span></div>
        <div class="dar-ambient-link-actions">
            <button class="dar-text-btn" data-sound="link" type="button"><i class="fa-solid fa-link"></i> Use selected sound here</button>
            <button class="dar-text-btn" data-sound="unlink" type="button">Clear saved link</button>
        </div>
        <div class="dar-field-hint" data-sound="match"></div>
    </div>
    <div class="dar-ambient-toolbar">
        <input class="dar-search-input" type="search" data-sound="search" placeholder="Find a sound…" aria-label="Search ambience">
        <button class="dar-text-btn" data-sound="upload" type="button"><i class="fa-solid fa-upload"></i> Upload ambience</button>
        <button class="dar-text-btn" data-sound="scan" type="button"><i class="fa-solid fa-rotate"></i> Scan</button>
    </div>
    <div class="dar-ambient-list" data-sound="list"></div>
    <div class="dar-ambient-import">
        <label class="dar-field-name" for="dar-ambient-existing">Use audio already in your music library</label>
        <div class="dar-ambient-add-row">
            <select class="dar-select-field" id="dar-ambient-existing" data-sound="existing" aria-label="Audio to move to ambience"></select>
            <button class="dar-text-btn" data-sound="add" type="button">Move to Sounds</button>
        </div>
        <div class="dar-field-hint">Sounds stay out of music shuffle, playlists and AI music tagging. You can move uploaded sounds back later.</div>
    </div>`;

export function wireAmbienceTab(panel, visible) {
    const q = name => panel.querySelector(`[data-sound="${name}"]`);
    let dirty = true;
    let searchDirty = false;
    let paths = [];

    function renderSounds(refreshMusic) {
        const search = q('search').value.trim().toLowerCase();
        if (refreshMusic) paths = getAmbientPaths().sort((a, b) => ambientTitle(a).localeCompare(ambientTitle(b)));
        const shown = paths.filter(path => (ambientTitle(path) + ' ' + path).toLowerCase().includes(search));
        q('list').innerHTML = shown.length ? shown.map(path => `
            <div class="dar-ambient-row" data-sound-path="${esc(path)}">
                <button class="dar-ambient-pick" data-sound-play="${esc(path)}" type="button" title="Play ${esc(ambientTitle(path))}">
                    <i class="fa-solid fa-wave-square" aria-hidden="true"></i>
                    <span><span class="dar-ambient-row-title">${esc(ambientTitle(path))}</span>
                    <span class="dar-field-hint">${esc(trackLibrary.metadata[path]?.folder || 'Ambient assets')}</span></span>
                    <i class="fa-solid fa-play" aria-hidden="true"></i>
                </button>
                ${!trackLibrary.ambient.includes(path) ? `<button class="dar-icon-btn" data-sound-return="${esc(path)}" type="button" title="Move to music library" aria-label="Move ${esc(ambientTitle(path))} to music library"><i class="fa-solid fa-music"></i></button>` : ''}
            </div>`).join('') : `<div class="dar-ambient-empty"><i class="fa-solid fa-wind" aria-hidden="true"></i>
                <div>${search ? 'No sounds match your search.' : 'Give your scene a little atmosphere.'}</div>
                <div class="dar-field-hint">${search ? 'Try another name.' : 'Upload rain, forest, café or fireplace loops, or scan your existing ambient assets.'}</div></div>`;
        if (refreshMusic) {
            const selected = q('existing').value;
            const music = getAllTrackPaths().sort((a, b) => ambientTitle(a).localeCompare(ambientTitle(b)));
            q('existing').innerHTML = '<option value="">Choose audio…</option>' + music.map(path =>
                `<option value="${esc(path)}">${esc(ambientTitle(path))}</option>`).join('');
            q('existing').value = selected;
        }
        dirty = false;
        searchDirty = false;
    }

    function refresh() {
        if (!visible()) return;
        if (dirty || searchDirty) renderSounds(dirty);
        const s = extension_settings.audio;
        const audio = getAmbientAudio();
        const playing = !!audio && !audio.paused && !!ambientState.currentTrack;
        const selected = s.ambient_follow_background ? ambientState.sceneTrack : s.ambient_selected;
        q('title').textContent = ambientTitle(selected);
        q('status').textContent = ambientState.error || (ambientState.loading ? 'Loading sound…' : playing
            ? 'Looping · independent of music' : selected ? 'Paused · press Play to listen' : 'Choose a loop below');
        const transport = q('transport');
        transport.innerHTML = `<i class="fa-solid fa-${playing ? 'pause' : 'play'}"></i>`;
        transport.title = playing ? 'Pause ambience' : 'Play ambience';
        transport.setAttribute('aria-label', transport.title);
        transport.disabled = !selected;
        q('volume').value = s.ambient_volume;
        q('volume-label').textContent = `${s.ambient_volume}%`;
        q('mute').innerHTML = `<i class="fa-solid fa-volume-${s.ambient_muted || !s.ambient_volume ? 'xmark' : 'high'}"></i>`;
        q('mute').setAttribute('aria-pressed', String(!!s.ambient_muted));
        q('mute').title = s.ambient_muted ? 'Unmute ambience' : 'Mute ambience';
        q('mute').setAttribute('aria-label', q('mute').title);
        q('follow').classList.toggle('on', !!s.ambient_follow_background);
        q('follow').setAttribute('aria-checked', String(!!s.ambient_follow_background));
        q('background').textContent = ambientState.backgroundLabel || 'No background available';
        const linked = paths.find(path => trackLibrary.metadata[path]?.ambientBackgrounds?.includes(ambientState.background));
        q('link').disabled = !ambientState.background || !s.ambient_selected;
        q('unlink').disabled = !linked;
        q('match').textContent = ambientState.sceneTrack
            ? `${linked ? 'Saved link' : 'Filename match'}: ${ambientTitle(ambientState.sceneTrack)}`
            : 'No linked sound. Select a loop, then use it for this background.';
        for (const row of q('list').children) {
            row.classList.toggle('current', !!playing && row.dataset.soundPath === ambientState.currentTrack);
            row.classList.toggle('selected', row.dataset.soundPath === selected);
        }
        q('add').disabled = !q('existing').value;
    }

    q('transport').addEventListener('click', () => setAmbienceEnabled(!!getAmbientAudio()?.paused));
    q('volume').addEventListener('input', e => setAmbientVolume(e.target.value));
    q('mute').addEventListener('click', toggleAmbientMute);
    q('follow').addEventListener('click', () => followAmbientBackground(!extension_settings.audio.ambient_follow_background));
    q('follow').addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            q('follow').click();
        }
    });
    q('link').addEventListener('click', () => linkAmbientBackground(extension_settings.audio.ambient_selected));
    q('unlink').addEventListener('click', () => linkAmbientBackground(null));
    q('upload').addEventListener('click', () => openFolderUploadModal('Ambience', { kind: 'ambient' }));
    q('scan').addEventListener('click', async () => {
        q('scan').disabled = true;
        try { await scanTracks(); } finally { q('scan').disabled = false; }
    });
    q('search').addEventListener('input', () => { searchDirty = true; refresh(); });
    q('existing').addEventListener('change', refresh);
    q('add').addEventListener('click', () => {
        if (!isStoreWritable()) { reportAmbientSaveBlocked(); return; }
        const path = q('existing').value;
        if (!path) return;
        (trackLibrary.metadata[path] ||= {}).kind = 'ambient';
        extension_settings.audio.ambient_selected = path;
        saveSettingsDebounced();
        markDirty();
        audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
    });
    q('list').addEventListener('click', e => {
        const pick = e.target.closest('[data-sound-play]');
        if (pick) { selectAmbience(pick.dataset.soundPlay); return; }
        const back = e.target.closest('[data-sound-return]');
        if (!back) return;
        if (!isStoreWritable()) { reportAmbientSaveBlocked(); return; }
        const path = back.dataset.soundReturn;
        if (ambientState.currentTrack === path) setAmbienceEnabled(false);
        if (extension_settings.audio.ambient_selected === path) extension_settings.audio.ambient_selected = null;
        saveSettingsDebounced();
        delete trackLibrary.metadata[path].kind;
        delete trackLibrary.metadata[path].ambientBackgrounds;
        markDirty();
        audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
        notifyAmbience();
    });
    audioEvents.addEventListener('ambienceChanged', refresh);
    for (const event of ['tracksScanned', 'trackListChanged']) {
        audioEvents.addEventListener(event, () => { dirty = true; refresh(); });
    }
    return { refresh };
}
