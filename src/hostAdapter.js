import { getRequestHeaders } from '../../../../../script.js';

// ---------------------------------------------------------------------------
// Host detection (once, cached)
// ---------------------------------------------------------------------------

function tauriInvoke() {
    // Both shapes seen in the wild: the internals object and the public core API.
    const w = (typeof window !== 'undefined') ? window : {};
    if (w.__TAURI_INTERNALS__ && typeof w.__TAURI_INTERNALS__.invoke === 'function') {
        return w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);
    }
    if (w.__TAURI__ && w.__TAURI__.core && typeof w.__TAURI__.core.invoke === 'function') {
        return w.__TAURI__.core.invoke.bind(w.__TAURI__.core);
    }
    return null;
}

function detectHost() {
    return tauriInvoke() || window.__TAURITAVERN__ ? 'tauri' : 'server';
}

let _host = null;
export function getHost() {
    if (_host === null) _host = detectHost();
    return _host;
}
export function isTauri() { return getHost() === 'tauri'; }

// ---------------------------------------------------------------------------
// Asset listing (replaces /api/assets/get and /api/assets/character)
// ---------------------------------------------------------------------------

// Use the compatible routes first. Older TT builds may need the native listing command.
async function listAssets(route, command, args) {
    try {
        const response = await fetch(route, { method: 'POST', headers: getRequestHeaders() });
        if (response.ok) return await response.json();
    } catch { /* Older TT hosts may not route this request. */ }
    const invoke = tauriInvoke();
    if (invoke) {
        try { return await invoke(command, args); } catch { /* Preserve the last scan. */ }
    }
    return null;
}

export function getAssetsLibrary() {
    return listAssets('/api/assets/get', 'get_assets_library', {});
}

export async function getCharacterBgm(name) {
    if (!name) return [];
    const result = await listAssets(`/api/assets/character?name=${encodeURIComponent(name)}&category=bgm`,
        'get_character_assets', { name, category: 'bgm' });
    return Array.isArray(result) ? result : result?.bgm ?? null;
}

// Both hosts accept one bare filename under user/files. TT's native command
// also works on older builds that lack the compatible upload route.
export async function uploadUserAudio(name, data) {
    const response = await fetch('/api/files/upload', {
        method: 'POST', headers: getRequestHeaders(), body: JSON.stringify({ name, data }),
    });
    let result;
    if (response.ok) {
        result = await response.json();
    } else {
        const invoke = tauriInvoke();
        if (!invoke || ![404, 405, 501].includes(response.status)) {
            throw new Error(`Upload failed (${response.status})`);
        }
        result = await invoke('upload_user_file', { name, dataBase64: data });
    }
    const path = '/' + String(result?.path || '').replace(/^\/+/, '');
    if (path !== '/user/files/' + name) throw new Error('Unexpected upload destination');
    return path;
}
