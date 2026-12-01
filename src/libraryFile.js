// File transport and validation. A missing file is different from unreadable data.
import { getRequestHeaders } from '../../../../../script.js';

export const LIBRARY_FILENAME = 'dar_library.json';
export const BACKUP_FILENAME = 'dar_library.backup.json';

export function encodeBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

function decodeBase64(text) {
    const binary = atob(text.trim());
    return new TextDecoder().decode(Uint8Array.from(binary, ch => ch.charCodeAt(0)));
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateLibrary(data) {
    if (!isRecord(data) || !isRecord(data.tracks)) {
        throw new Error('Library must contain a tracks object');
    }
    if (data.version !== undefined && data.version !== 1) {
        throw new Error(`Unsupported library version: ${data.version}`);
    }
    for (const field of ['folders', 'playlists', 'characterDefaults']) {
        if (data[field] !== undefined && !isRecord(data[field])) {
            throw new Error(`Invalid library ${field}`);
        }
    }
    for (const meta of Object.values(data.tracks)) {
        if (!isRecord(meta) || (meta.tags !== undefined &&
            (!Array.isArray(meta.tags) || meta.tags.some(tag => typeof tag !== 'string')))) {
            throw new Error('Invalid track metadata');
        }
    }
    if (data.keywordRules !== undefined && (!Array.isArray(data.keywordRules) ||
        data.keywordRules.some(rule => !isRecord(rule) || typeof rule.id !== 'string' ||
            !Array.isArray(rule.groups) || rule.groups.some(group => !Array.isArray(group) ||
                group.some(word => typeof word !== 'string')) ||
            (rule.exclude !== undefined && (!Array.isArray(rule.exclude) || rule.exclude.some(word => typeof word !== 'string')))))) {
        throw new Error('Invalid keyword rules');
    }
    return data;
}

export function parseLibraryText(text) {
    let data;
    try {
        data = JSON.parse(text);
    } catch (error) {
        try { data = JSON.parse(decodeBase64(text)); }
        catch { throw error; }
    }
    return validateLibrary(data);
}

export async function downloadLibrary(name = LIBRARY_FILENAME) {
    const response = await fetch(`/user/files/${name}`, {
        method: 'GET', headers: getRequestHeaders(), cache: 'no-store',
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Library download failed (${response.status})`);
    return parseLibraryText(await response.text());
}

export async function uploadLibrary(data, name = LIBRARY_FILENAME) {
    validateLibrary(data);
    const response = await fetch('/api/files/upload', {
        method: 'POST', headers: getRequestHeaders(),
        body: JSON.stringify({ name, data: encodeBase64(JSON.stringify(data, null, 2)) }),
    });
    if (!response.ok) throw new Error(`Library upload failed (${response.status})`);
    // Upload completion is sufficient; some hosts return no JSON response body.
}
