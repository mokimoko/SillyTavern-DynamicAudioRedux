import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { getAllTrackPaths, getSoundPaths, isEffectTrack, trackLibrary, audioEvents, playbackState } from './state.js';
import { isStoreWritable, markDirty } from './dataStore.js';
import { scanTracks } from './scanner.js';
import { openFolderUploadModal } from './folderUpload.js';
import { escapeHtml as esc } from './text.js';
import {
    ambientState, ambientTitle, getAmbientAudio, selectAmbience, setAmbienceEnabled, stopAmbience,
    setAmbientVolume, toggleAmbientMute, reportAmbientSaveBlocked, notifyAmbience,
} from './ambience.js';
import { followAmbientBackground, linkAmbientBackground } from './ambienceScene.js';
import { effectState, playEffect, stopEffects, setEffectsVolume, toggleEffectsMute } from './effects.js';
import { pauseMusic } from './player.js';

export const ambiencePanel = `
    <section class="dar-section">
        <div class="dar-lib-toolbar dar-sound-toolbar">
            <div class="dar-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" data-sound="search" placeholder="Search sounds…" aria-label="Search sounds"></div>
            <button type="button" class="dar-text-btn" data-sound="scan"><i class="fa-solid fa-arrows-rotate"></i> Scan</button>
            <button type="button" class="dar-text-btn" data-sound="open-add" aria-controls="dar-sound-import" aria-expanded="false"><i class="fa-solid fa-plus"></i> Add sounds</button>
        </div>
        <div class="dar-sound-import" id="dar-sound-import" hidden>
            <div class="dar-section-title">Add sounds</div>
            <div class="dar-field"><label for="dar-sound-mode" class="dar-field-name">Playback type</label>
                <select id="dar-sound-mode" class="dar-select-field" data-sound="new-mode"><option value="loop">Loop</option><option value="once">Play once</option></select></div>
            <div class="dar-field"><span class="dar-field-name">From your device</span><button type="button" class="dar-text-btn" data-sound="upload"><i class="fa-solid fa-upload"></i> Upload files</button></div>
            <div class="dar-field dar-sound-from-music"><label for="dar-ambient-existing" class="dar-field-name">From music library</label><div class="dar-rule-actions">
                <select id="dar-ambient-existing" class="dar-select-field" data-sound="existing"></select>
                <button type="button" class="dar-text-btn" data-sound="add">Move to Sounds</button></div></div>
        </div>
        <div class="dar-filter-row" role="group" aria-label="Filter sounds by playback type">
            <button class="dar-filter active" type="button" data-sound-filter="all" aria-pressed="true">All</button>
            <button class="dar-filter" type="button" data-sound-filter="loop" aria-pressed="false">Loops</button>
            <button class="dar-filter" type="button" data-sound-filter="once" aria-pressed="false">One-shots</button>
        </div>
        <div class="dar-track-list" data-sound="list"></div>
    </section>
    <section class="dar-section">
        <div class="dar-section-title">Sound playback</div>
        <div class="dar-field dar-sound-mixer">
            <div class="dar-field-label"><span class="dar-field-name">Looping ambience</span><span class="dar-field-hint" data-sound="title" role="status"></span></div>
            <div class="dar-sound-mix-controls"><button class="dar-icon-btn" data-sound="transport" type="button" aria-label="Play ambience"></button>
                <button class="dar-text-btn dar-stop-loop" data-sound="stop-loop" type="button" disabled>Stop loop</button>
                <button class="dar-icon-btn" data-sound="mute" type="button" aria-label="Mute ambience"></button>
                <input type="range" min="0" max="100" data-sound="volume" aria-label="Ambience volume"><output data-sound="volume-label"></output></div>
        </div>
        <div class="dar-field dar-sound-mixer">
            <div class="dar-field-label"><span class="dar-field-name">One-shot effects</span><span class="dar-field-hint" data-sound="effect-status" role="status"></span></div>
            <div class="dar-sound-mix-controls"><button class="dar-icon-btn" data-sound="effect-stop" type="button" title="Stop effect" aria-label="Stop effect"><i class="fa-solid fa-stop"></i></button>
                <button class="dar-icon-btn" data-sound="effect-mute" type="button" aria-label="Mute effects"></button>
                <input type="range" min="0" max="100" data-sound="effect-volume" aria-label="One-shot effects volume"><output data-sound="effect-volume-label"></output></div>
        </div>
    </section>
    <details class="dar-section dar-sound-scene"><summary class="dar-section-title">Background links</summary>
        <div class="dar-field"><div class="dar-field-label"><div class="dar-field-name" id="dar-ambient-follow-label">Follow scene background</div>
            <div class="dar-field-hint">Play the linked loop when the background changes.</div></div>
            <div class="dar-toggle" data-sound="follow" role="switch" tabindex="0" aria-checked="false" aria-labelledby="dar-ambient-follow-label"></div></div>
        <div class="dar-field"><div class="dar-field-label"><span class="dar-field-name" data-sound="background"></span><span class="dar-field-hint" data-sound="match"></span></div>
            <div class="dar-rule-actions"><button class="dar-text-btn" data-sound="link" type="button">Link selected loop</button><button class="dar-text-btn" data-sound="unlink" type="button">Unlink</button></div></div>
    </details>`;

export function wireAmbienceTab(panel, visible) {
    const q = name => panel.querySelector(`[data-sound="${name}"]`);
    let dirty = true;
    let searchDirty = false;
    let paths = [];
    let typeFilter = 'all';
    let linkedBackground;
    let linkedTrack;
    let highlighted = null;

    function renderSounds(refreshMusic) {
        const search = q('search').value.trim().toLowerCase();
        if (refreshMusic) paths = getSoundPaths().sort((a, b) => ambientTitle(a).localeCompare(ambientTitle(b)));
        const shown = paths.filter(path => {
            const type = isEffectTrack(path) ? 'once' : 'loop';
            return (typeFilter === 'all' || typeFilter === type) && (ambientTitle(path) + ' ' + path).toLowerCase().includes(search);
        });
        q('list').innerHTML = shown.length ? shown.map(path => `
            <div class="dar-track-row dar-sound-entry" data-sound-path="${esc(path)}">
                <button class="dar-icon-btn" type="button" data-sound-play="${esc(path)}" title="Play ${esc(ambientTitle(path))}" aria-label="Play ${esc(ambientTitle(path))}"><i class="fa-solid fa-play" aria-hidden="true"></i><span class="dar-row-stop-label">Stop</span></button>
                <span class="dar-track-title">${esc(ambientTitle(path))}</span>
                <select class="dar-select-field dar-sound-type" data-sound-mode="${esc(path)}" aria-label="Playback type for ${esc(ambientTitle(path))}">
                    <option value="loop"${isEffectTrack(path) ? '' : ' selected'}>Loop</option><option value="once"${isEffectTrack(path) ? ' selected' : ''}>Play once</option>
                </select>
                ${!trackLibrary.ambient.includes(path) ? `<button class="dar-icon-btn" type="button" data-sound-return="${esc(path)}" title="Move to music library" aria-label="Move ${esc(ambientTitle(path))} to music library"><i class="fa-solid fa-music"></i></button>` : ''}
            </div>`).join('') : `
            <div class="dar-ambient-empty">
                <div>${search ? 'No sounds match your search.' : typeFilter === 'all' ? 'No sounds yet.' : 'No sounds of this type.'}</div>
                <div class="dar-field-hint">${search ? 'Try another name.' : typeFilter === 'all' ? 'Use Add sounds to import audio, or Scan to find existing assets.' : 'Choose All to see every sound.'}</div>
            </div>`;
        highlighted = null;
        if (refreshMusic) {
            linkedBackground = undefined;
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
        const loopStatus = ambientState.loading ? 'Loading' : playing ? 'Playing' : ambientState.currentTrack ? 'Paused' : 'Stopped';
        q('title').textContent = ambientState.error || (selected ? `${ambientTitle(selected)} · ${loopStatus}` : 'No loop selected');
        const transport = q('transport');
        transport.innerHTML = `<i class="fa-solid fa-${playing ? 'pause' : 'play'}"></i>`;
        transport.title = playing ? 'Pause ambience' : 'Play ambience';
        transport.setAttribute('aria-label', transport.title);
        transport.disabled = !selected;
        q('stop-loop').disabled = !ambientState.currentTrack;
        q('volume').value = s.ambient_volume;
        q('volume-label').textContent = `${s.ambient_volume}%`;
        q('effect-volume').value = s.effects_volume ?? 50;
        q('effect-volume-label').textContent = `${s.effects_volume ?? 50}%`;
        q('effect-mute').innerHTML = `<i class="fa-solid fa-volume-${s.effects_muted || s.effects_volume === 0 ? 'xmark' : 'high'}"></i>`;
        q('effect-mute').title = s.effects_muted ? 'Unmute effects' : 'Mute effects';
        q('effect-mute').setAttribute('aria-label', q('effect-mute').title);
        q('effect-mute').setAttribute('aria-pressed', String(!!s.effects_muted));
        q('effect-status').textContent = effectState.error || (effectState.currentTrack
            ? `${effectState.loading ? 'Loading' : 'Playing'}: ${ambientTitle(effectState.currentTrack)}` : 'No effect playing');
        q('effect-stop').disabled = !effectState.currentTrack;
        q('mute').innerHTML = `<i class="fa-solid fa-volume-${s.ambient_muted || !s.ambient_volume ? 'xmark' : 'high'}"></i>`;
        q('mute').setAttribute('aria-pressed', String(!!s.ambient_muted));
        q('mute').title = s.ambient_muted ? 'Unmute ambience' : 'Mute ambience';
        q('mute').setAttribute('aria-label', q('mute').title);
        q('follow').classList.toggle('on', !!s.ambient_follow_background);
        q('follow').setAttribute('aria-checked', String(!!s.ambient_follow_background));
        q('background').textContent = ambientState.backgroundLabel || 'No background available';
        if (linkedBackground !== ambientState.background) {
            linkedBackground = ambientState.background;
            linkedTrack = paths.find(path => trackLibrary.metadata[path]?.ambientBackgrounds?.includes(linkedBackground));
        }
        q('link').disabled = !ambientState.background || !s.ambient_selected;
        q('unlink').disabled = !linkedTrack;
        q('match').textContent = ambientState.sceneTrack
            ? `${linkedTrack ? 'Saved link' : 'Filename match'}: ${ambientTitle(ambientState.sceneTrack)}`
            : 'No linked sound. Select a loop, then use it for this background.';
        const loop = playing || ambientState.loading ? ambientState.currentTrack : null;
        const effect = effectState.currentTrack;
        if (!highlighted || loop !== highlighted.loop || effect !== highlighted.effect || selected !== highlighted.selected) {
            for (const row of q('list').querySelectorAll('[data-sound-path]')) {
                const path = row.dataset.soundPath;
                const canStop = path === loop && !isEffectTrack(path);
                if (row.classList.contains('dar-loop-active') !== canStop) {
                    row.classList.toggle('dar-loop-active', canStop);
                    const button = row.querySelector('[data-sound-play]');
                    const label = (canStop ? 'Stop ' : 'Play ') + ambientTitle(path);
                    button.title = label;
                    button.setAttribute('aria-label', label);
                }
                row.classList.toggle('current', path === loop || path === effect);
                row.classList.toggle('selected', path === selected);
            }
            highlighted = { loop, effect, selected };
        }
        q('add').disabled = !q('existing').value;
    }

    q('transport').addEventListener('click', () => setAmbienceEnabled(!!getAmbientAudio()?.paused));
    q('stop-loop').addEventListener('click', stopAmbience);
    q('volume').addEventListener('input', e => setAmbientVolume(e.target.value));
    q('mute').addEventListener('click', toggleAmbientMute);
    q('effect-volume').addEventListener('input', e => setEffectsVolume(e.target.value));
    q('effect-mute').addEventListener('click', toggleEffectsMute);
    q('effect-stop').addEventListener('click', stopEffects);
    q('follow').addEventListener('click', () => followAmbientBackground(!extension_settings.audio.ambient_follow_background));
    q('follow').addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            q('follow').click();
        }
    });
    q('link').addEventListener('click', () => linkAmbientBackground(extension_settings.audio.ambient_selected));
    q('unlink').addEventListener('click', () => linkAmbientBackground(null));
    q('upload').addEventListener('click', () => openFolderUploadModal(q('new-mode').value === 'once' ? 'Effects' : 'Ambience', { kind: 'ambient', soundMode: q('new-mode').value }));
    q('scan').addEventListener('click', async () => {
        q('scan').disabled = true;
        try { await scanTracks(); } finally { q('scan').disabled = false; }
    });
    q('open-add').addEventListener('click', () => {
        const form = panel.querySelector('#dar-sound-import');
        form.hidden = !form.hidden;
        q('open-add').setAttribute('aria-expanded', String(!form.hidden));
    });
    const filters = panel.querySelectorAll('[data-sound-filter]');
    for (const button of filters) {
        button.addEventListener('click', () => {
            if (typeFilter === button.dataset.soundFilter) return;
            typeFilter = button.dataset.soundFilter;
            for (const item of filters) {
                item.classList.toggle('active', item === button);
                item.setAttribute('aria-pressed', String(item === button));
            }
            searchDirty = true;
            refresh();
        });
    }
    q('search').addEventListener('input', () => { searchDirty = true; refresh(); });
    q('existing').addEventListener('change', refresh);
    q('add').addEventListener('click', () => {
        if (!isStoreWritable()) { reportAmbientSaveBlocked(); return; }
        const path = q('existing').value;
        if (!path) return;
        if (playbackState.currentTrack === path) {
            pauseMusic();
            playbackState.currentTrack = null;
            playbackState.ruleMusic = null;
            audioEvents.dispatchEvent(new CustomEvent('nowPlayingChanged'));
        }
        (trackLibrary.metadata[path] ||= {}).kind = 'ambient';
        trackLibrary.metadata[path].soundMode = q('new-mode').value;
        if (q('new-mode').value !== 'once') extension_settings.audio.ambient_selected = path;
        saveSettingsDebounced();
        markDirty();
        audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
    });
    q('list').addEventListener('click', e => {
        const pick = e.target.closest('[data-sound-play]');
        if (pick) {
            if (isEffectTrack(pick.dataset.soundPlay)) playEffect(pick.dataset.soundPlay, { preview: true });
            else if (pick.closest('.dar-loop-active')) stopAmbience();
            else selectAmbience(pick.dataset.soundPlay);
            return;
        }
        const back = e.target.closest('[data-sound-return]');
        if (!back) return;
        if (!isStoreWritable()) { reportAmbientSaveBlocked(); return; }
        const path = back.dataset.soundReturn;
        if (ambientState.currentTrack === path) setAmbienceEnabled(false);
        if (effectState.currentTrack === path) stopEffects();
        if (extension_settings.audio.ambient_selected === path) extension_settings.audio.ambient_selected = null;
        saveSettingsDebounced();
        delete trackLibrary.metadata[path].kind;
        delete trackLibrary.metadata[path].soundMode;
        delete trackLibrary.metadata[path].ambientBackgrounds;
        markDirty();
        audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
        notifyAmbience();
    });
    q('list').addEventListener('change', e => {
        const selector = e.target.closest('[data-sound-mode]');
        if (!selector) return;
        if (!isStoreWritable()) { reportAmbientSaveBlocked(); dirty = true; refresh(); return; }
        const path = selector.dataset.soundMode;
        (trackLibrary.metadata[path] ||= {}).soundMode = selector.value;
        if (selector.value === 'once') {
            if (ambientState.currentTrack === path) setAmbienceEnabled(false);
            if (extension_settings.audio.ambient_selected === path) extension_settings.audio.ambient_selected = null;
            delete trackLibrary.metadata[path].ambientBackgrounds;
        } else if (effectState.currentTrack === path) stopEffects();
        markDirty();
        saveSettingsDebounced();
        audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
    });
    audioEvents.addEventListener('ambienceChanged', refresh);
    audioEvents.addEventListener('effectsChanged', refresh);
    for (const event of ['tracksScanned', 'trackListChanged']) {
        audioEvents.addEventListener(event, () => { dirty = true; refresh(); });
    }
    return { refresh };
}
