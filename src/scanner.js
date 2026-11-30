/*
 * Scanner — discovers tracks on disk and manages metadata persistence.
 * Dispatches 'tracksScanned' after a successful scan.
 */

import { getContext } from '../../../../extensions.js';

import {
    trackLibrary,
    playbackState,
    audioEvents,
} from './state.js';
import { getImportedTrackUrls, markDirty } from './dataStore.js';
import { getAssetsLibrary, getCharacterBgm } from './hostAdapter.js';

export function cleanFilename(filename) {
    let cleaned = filename;

    // Remove file extension
    cleaned = cleaned.replace(/\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i, '');

    // Remove common junk patterns
    const patterns = [
        /\(from [^)]+\)/gi,
        /\[from [^\]]+\]/gi,
        /\(official[^)]*\)/gi,
        /\[official[^\]]*\]/gi,
        /\(hd\)/gi, /\[hd\]/gi,
        /\(4k\)/gi, /\[4k\]/gi,
        /\(lyrics?\)/gi, /\[lyrics?\]/gi,
        /\(audio\)/gi, /\[audio\]/gi,
        /\(music video\)/gi, /\[music video\]/gi,
        /\(full\)/gi, /\[full\]/gi,
        /\s+-\s+Topic$/,
        /\s+\d{4}$/,
    ];

    patterns.forEach(pattern => {
        cleaned = cleaned.replace(pattern, '');
    });

    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    return cleaned;
}

let scanGeneration = 0;
let characterGeneration = 0;

export async function scanCharacterTracks(name) {
    const generation = ++characterGeneration;
    playbackState.lastCharacterName = name;
    if (name) {
        const tracks = await getCharacterBgm(name);
        if (generation !== characterGeneration) return;
        if (tracks !== null) trackLibrary.character[name] = tracks;
    }
    audioEvents.dispatchEvent(new CustomEvent('tracksScanned'));
}

export async function scanTracks() {
    const generation = ++scanGeneration;
    const charGeneration = ++characterGeneration;
    const name = getContext().name2;
    playbackState.lastCharacterName = name;
    const [assets, tracks] = await Promise.all([getAssetsLibrary(), getCharacterBgm(name)]);
    if (generation !== scanGeneration) return;
    if (assets) {
        trackLibrary.global = (assets.bgm || []).filter(path => path !== '.placeholder');
        trackLibrary.ambient = (assets.ambient || []).filter(path => path !== '.placeholder');
    }
    if (name && tracks !== null && charGeneration === characterGeneration) {
        trackLibrary.character[name] = tracks;
    }
    trackLibrary.imported = getImportedTrackUrls();
    audioEvents.dispatchEvent(new CustomEvent('tracksScanned'));
}

export async function saveMetadata() {
    markDirty();
    audioEvents.dispatchEvent(new CustomEvent('trackListChanged'));
}
