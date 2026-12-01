/*
 * Auto-Tag - AI-powered automatic track tagging
 * Part of Dynamic Audio Redux extension
 */

import { getContext, extension_settings } from '../../../../extensions.js';
import { generateRaw } from '../../../../../script.js';
import { trackLibrary, EMOTION_TAGS, getAllTrackPaths } from './state.js';
import { saveMetadata } from './scanner.js';
import { darToast } from './ui.js';

const DEBUG_PREFIX = '<Audio-AutoTag>';

// Debug-gated error logging. The user already sees these failures via a toast,
// so keep them out of the console unless debug_mode is on.
const debugError = (...args) => {
    if (extension_settings?.audio?.debug_mode) console.error(DEBUG_PREFIX, ...args);
};

function trackTitle(path, library) {
    const meta = library.metadata[path] || {};
    if (meta.title) return meta.title;
    let filename = meta.originalName;
    if (!filename) {
        filename = path.split('/').pop();
        try { filename = decodeURIComponent(filename); } catch { /* Keep filenames containing a literal percent. */ }
    }
    return filename.replace(/\.(mp3|wav|ogg|flac|m4a|aac|opus|mp4|webm)$/i, '');
}

function normalizeTitle(value) {
    return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseTagSuggestions(response, names) {
    const withoutNumber = value => value.replace(/^\d+[.)]\s*/, '');
    const titles = new Set(names.map(normalizeTitle));
    function resolve(label) {
        const literal = normalizeTitle(label);
        if (titles.has(literal)) return literal;
        const name = literal.replace(/^[•*-]\s*/, '').replace(/^\*+|\*+$/g, '').trim();
        if (titles.has(name)) return name;
        const bare = withoutNumber(name);
        if (titles.has(bare)) return bare;
        // Models sometimes drop a filename's track number. Only accept a unique match.
        const matches = [...titles].filter(title => withoutNumber(title) === bare);
        return matches.length === 1 ? matches[0] : null;
    }

    const suggestions = new Map();
    const lines = response.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let title = resolve(line);
        let tagText;
        if (title && i + 1 < lines.length) {
            tagText = lines[++i].replace(/^(?:tags?\s*:|[-•*]\s+)\s*/i, '');
        } else {
            // Try the longest title first so a colon inside a track name survives.
            for (let end = line.lastIndexOf(':'); end > 0; end = line.lastIndexOf(':', end - 1)) {
                title = resolve(line.slice(0, end));
                if (title) { tagText = line.slice(end + 1); break; }
            }
        }
        if (!tagText) continue;
        const tags = tagText.split(',').map(tag => tag.trim()).filter(Boolean);
        if (tags.length) suggestions.set(title, tags);
    }
    return suggestions;
}

export class AutoTag {
    constructor(trackLibrary, extension_settings, saveMetadata, EMOTION_TAGS, generateRaw) {
        this.trackLibrary = trackLibrary;
        this.extension_settings = extension_settings;
        this.saveMetadata = saveMetadata;
        this.EMOTION_TAGS = EMOTION_TAGS;
        this.generateRaw = generateRaw;
    }
    
    debugLog(msg) {
        if (this.extension_settings?.audio?.debug_mode) {
            console.log(DEBUG_PREFIX, msg);
        }
    }
    
    /**
     * Get all untagged tracks
     */
    getUntaggedTracks() {
        const allTracks = getAllTrackPaths(this.trackLibrary);

        return allTracks.filter(path => {
            const metadata = this.trackLibrary.metadata[path];
            return !metadata || !metadata.tags || metadata.tags.length === 0;
        });
    }
    
    /**
     * Send tracks to AI for tagging suggestions
     */
    async getAITagSuggestions(tracks) {
        this.debugLog(`Requesting AI tags for ${tracks.length} tracks...`);
        
        // Build track list for AI
        const trackNames = tracks.map(path => trackTitle(path, this.trackLibrary));

        // Build prompt
        const messages = [];
        
        // System prompt
        messages.push({
            role: 'system',
            content: `You are tagging music tracks. For each track, suggest relevant tags based on the track name.

        Available EMOTION tags: ${this.EMOTION_TAGS.join(', ')}

        Tag Guidelines:
        - Use emotion tags when the mood is clear from the name
        - Add "instrumental" if you think the track has no vocals
        - Add descriptive tags like: battle, romance, ambient, intense, gentle, upbeat, slow, dramatic, epic, peaceful, dark, hopeful, mysterious, action, suspense, etc.
        - If you recognize a song title, use your knowledge to tag it appropriately
        - Skip tracks where you cannot determine appropriate tags with confidence

        CRITICAL: Format each track EXACTLY like this (use bullet points):
        - Track Name Here: tag1, tag2, tag3, tag4
        - Another Track: instrumental, calm, peaceful

        Use 2-5 tags per track. Only list tracks you can confidently tag.`
        });
        
        // User message with track list
        let trackListMessage = `Tag these tracks:\n\n`;
        trackListMessage += trackNames.map(name => `- ${name}`).join('\n') + '\n';
        trackListMessage += '\nCopy each title exactly, including any leading track number.';

        messages.push({
            role: 'user',
            content: trackListMessage
        });
        
        try {
            const result = await this.generateRaw({
                prompt: messages,
                trimNames: false
            });
            
            if (!result || !result.trim()) {
                throw new Error('Empty response from AI');
            }
            
            this.debugLog('AI response received');
            this.debugLog('Raw AI response:\n' + result); // Log full response for debugging
            
            const suggestions = parseTagSuggestions(result, trackNames);
            return tracks.flatMap((path, i) => {
                const trackName = trackNames[i];
                const tags = suggestions.get(normalizeTitle(trackName));
                return tags ? [{ path, trackName, tags }] : [];
            });
            
        } catch (error) {
            debugError('AI tagging failed:', error);
            throw error;
        }
    }
    
    /**
     * Show preview modal with suggested tags
     */
    showPreviewModal(taggedTracks, onApply) {
        const backdrop = $('<div class="dar-sub-backdrop"></div>');
        
        const modal = $(`
            <div class="dar-sub-modal dar-sub-modal--lg">
                <h3>Review AI Tag Suggestions</h3>
                <p>AI suggested tags for ${taggedTracks.length} tracks. Review and edit before applying.</p>
                
                <div id="tag_preview_list" class="dar-sub-list"></div>
                
                <div class="dar-sub-actions">
                    <button class="menu_button" id="apply_all_tags" style="background: rgba(81, 207, 102, 0.2);">
                        <i class="fa-solid fa-check"></i> Apply All Tags
                    </button>
                    <button class="menu_button" id="cancel_tag_preview">
                        <i class="fa-solid fa-times"></i> Cancel
                    </button>
                </div>
            </div>
        `);
        
        const list = modal.find('#tag_preview_list');
        
        // Build editable tag list
        taggedTracks.forEach((item, index) => {
            const trackItem = $(`
                <div class="dar-sub-item" data-index="${index}">
                    <div style="font-weight: 500; margin-bottom: 6px;">${_esc(item.trackName)}</div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <label>Tags:</label>
                        <input type="text" class="text_pole tag-input" value="${_esc(item.tags.join(', '))}" style="flex: 1;" data-index="${index}">
                    </div>
                </div>
            `);
            
            list.append(trackItem);
        });
        
        backdrop.append(modal);
        $('body').append(backdrop);
        
        // Apply tags handler
        $('#apply_all_tags').on('click', () => {
            // Collect edited tags
            const finalTags = [];
            
            $('.tag-input').each(function() {
                const index = $(this).data('index');
                const tagsString = $(this).val().trim();
                const tags = tagsString.split(',').map(t => t.trim()).filter(Boolean);
                
                if (tags.length > 0) {
                    finalTags.push({
                        path: taggedTracks[index].path,
                        tags: tags
                    });
                }
            });
            
            // Apply tags
            finalTags.forEach(({ path, tags }) => {
                this.trackLibrary.metadata[path] = {
                    ...(this.trackLibrary.metadata[path] || {}),
                    tags: tags
                };
            });
            
            this.saveMetadata();
            
            if (onApply) {
                onApply(finalTags.length);
            }
            
            backdrop.remove();
        });
        
        $('#cancel_tag_preview').on('click', () => {
            backdrop.remove();
        });
        
        backdrop.on('click', (e) => {
            if (e.target === backdrop[0]) {
                backdrop.remove();
            }
        });
        
        modal.on('click', (e) => {
            e.stopPropagation();
        });
    }

    /**
     * Open the auto-tag modal
     */
    openModal(preselectedTracks = []) {
        const untaggedTracks = this.getUntaggedTracks();
        
        if (untaggedTracks.length === 0) {
            darToast.info('No untagged tracks found! All tracks already have tags.');
            return;
        }
        
        // Determine which tracks to offer
        let availableTracks;
        let sourceMessage;
        
        if (preselectedTracks.length > 0) {
            // Filter preselected to only untagged ones
            const eligible = new Set(untaggedTracks);
            availableTracks = preselectedTracks.filter(path => eligible.has(path));
            
            if (availableTracks.length === 0) {
                darToast.info('Selected tracks are already tagged!');
                return;
            }
            
            sourceMessage = `Found ${availableTracks.length} untagged tracks in your selection.`;
        } else {
            availableTracks = untaggedTracks;
            sourceMessage = `Found ${availableTracks.length} untagged tracks in your library.`;
        }
        
        const backdrop = $('<div class="dar-sub-backdrop"></div>');
        
        const modal = $(`
            <div class="dar-sub-modal">
                <h3>Auto-Tag Tracks</h3>
                <p>${sourceMessage}</p>
                <p>How many tracks would you like to tag in this batch?</p>
                
                <div class="dar-sub-actions" style="margin-bottom: 12px;">
                    <button class="menu_button batch-size-btn" data-size="10">
                        10 Tracks
                    </button>
                    <button class="menu_button batch-size-btn" data-size="15">
                        15 Tracks
                    </button>
                    <button class="menu_button batch-size-btn" data-size="20">
                        20 Tracks
                    </button>
                </div>
                
                <div class="dar-sub-note">
                    <strong>Note:</strong> The AI will analyze track names and suggest appropriate tags. You'll be able to review and edit before applying.
                </div>
                
                <button class="menu_button" id="cancel_auto_tag" style="width: 100%;">
                    <i class="fa-solid fa-times"></i> Cancel
                </button>
            </div>
        `);
        
        backdrop.append(modal);
        $('body').append(backdrop);
        
        // Batch size button handlers
        $('.batch-size-btn').on('click', async (e) => {
            const batchSize = parseInt($(e.currentTarget).data('size'));
            const tracksToProcess = availableTracks.slice(0, batchSize);
            
            // Update button to show loading
            const $allButtons = $('.batch-size-btn, #cancel_auto_tag');
            $allButtons.prop('disabled', true);
            $(e.currentTarget).html('<i class="fa-solid fa-spinner fa-spin"></i> Processing...');
            
            try {
                const taggedTracks = await this.getAITagSuggestions(tracksToProcess);
                
                if (taggedTracks.length === 0) {
                    darToast.warn('AI could not confidently tag any of the tracks. Try with different tracks or tag them manually.');
                    backdrop.remove();
                    return;
                }
                
                // Close this modal
                backdrop.remove();
                
                // Show preview modal
                this.showPreviewModal(taggedTracks, (count) => {
                    // saveMetadata() fires 'trackListChanged' which the
                    // modal's Library tab listens for, so no explicit
                    // re-render is needed here.
                    darToast.success(`Successfully tagged ${count} tracks!`);
                });
                
            } catch (error) {
                debugError('Error during auto-tagging:', error);
                darToast.error(`Failed to get AI tags: ${error.message}`);
                backdrop.remove();
            }
        });
        
        $('#cancel_auto_tag').on('click', () => {
            backdrop.remove();
        });
        
        backdrop.on('click', (e) => {
            if (e.target === backdrop[0]) {
                backdrop.remove();
            }
        });
        
        modal.on('click', (e) => {
            e.stopPropagation();
        });
    }
}

// ============================================================================
// CONVENIENCE WRAPPERS
// ============================================================================
//
// Constructs a new AutoTag with module-imported deps and opens its modal.
// Lets callers (audioModal.js, index.js extensions-menu, etc.) trigger the
// auto-tag UI without manually wiring up dependencies.

export function openAutoTagModal(preselectedTracks = []) {
    const autoTag = new AutoTag(
        trackLibrary,
        extension_settings,
        saveMetadata,
        EMOTION_TAGS,
        generateRaw,
    );
    autoTag.openModal(preselectedTracks);
}


// ============================================================================
// SINGLE-TRACK AUTO-TAG
// ============================================================================

/**
 * Tag a single track via AI. Shows a compact confirmation modal with
 * editable tags. Triggered by the wand button on untagged track rows.
 */
export async function autoTagSingle(trackPath) {
    const autoTag = new AutoTag(
        trackLibrary,
        extension_settings,
        saveMetadata,
        EMOTION_TAGS,
        generateRaw,
    );

    const displayName = trackTitle(trackPath, trackLibrary);

    darToast.info(`Asking AI to tag "${displayName}"...`);

    try {
        const taggedTracks = await autoTag.getAITagSuggestions([trackPath]);

        if (taggedTracks.length === 0) {
            darToast.warn(`AI couldn't confidently tag "${displayName}". Try the manual editor instead.`);
            return;
        }

        showSingleTagConfirm(trackPath, displayName, taggedTracks[0].tags);

    } catch (error) {
        debugError('Single-track tagging failed:', error);
        darToast.error(`Failed to tag: ${error.message}`);
    }
}

/**
 * Compact confirmation modal for single-track AI tag results.
 */
function showSingleTagConfirm(trackPath, displayName, suggestedTags) {
    const backdrop = $('<div class="dar-sub-backdrop"></div>');

    const modal = $(`
        <div class="dar-sub-modal">
            <h3>AI Tag Suggestion</h3>
            <p style="font-style: italic; word-break: break-word;">${_esc(displayName)}</p>

            <div style="margin-bottom: 12px;">
                <label for="dar_single_tag_input" style="display: block; margin-bottom: 4px;">Suggested tags (edit before applying)</label>
                <input type="text" class="text_pole" id="dar_single_tag_input" value="${_esc(suggestedTags.join(', '))}">
            </div>

            <div class="dar-sub-actions">
                <button class="menu_button" id="dar_single_tag_apply" style="background: rgba(81, 207, 102, 0.2);">
                    <i class="fa-solid fa-check"></i> Apply Tags
                </button>
                <button class="menu_button" id="dar_single_tag_cancel">
                    <i class="fa-solid fa-times"></i> Cancel
                </button>
            </div>
        </div>
    `);

    backdrop.append(modal);
    $('body').append(backdrop);

    setTimeout(() => $('#dar_single_tag_input').focus().select(), 100);

    $('#dar_single_tag_apply').on('click', () => {
        const tags = $('#dar_single_tag_input').val().trim()
            .split(',').map(t => t.trim()).filter(Boolean);

        if (tags.length === 0) {
            darToast.warn('Enter at least one tag');
            return;
        }

        trackLibrary.metadata[trackPath] = {
            ...(trackLibrary.metadata[trackPath] || {}),
            tags,
        };
        saveMetadata();
        backdrop.remove();
        darToast.success(`Tagged "${displayName}"`);
    });

    $('#dar_single_tag_cancel').on('click', () => backdrop.remove());

    backdrop.on('click', (e) => {
        if (e.target === backdrop[0]) backdrop.remove();
    });
    modal.on('click', (e) => e.stopPropagation());

    $(document).on('keydown.darSingleTag', (e) => {
        if (e.key === 'Escape') {
            backdrop.remove();
            $(document).off('keydown.darSingleTag');
        }
    });
}

/** Minimal HTML escaper (local to this module). */
function _esc(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
