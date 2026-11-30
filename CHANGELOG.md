# Changelog

## 1.1.0 — 2026-11-30

### Added

- Looping scene ambience in a dedicated **Sounds** tab, with independent play/pause, mute, and volume controls. Ambience works with or without music.
- Ambience uploads, discovery of existing `assets/ambient/` files, and the option to move audio between the music library and Sounds.
- Optional background following with saved sound links and support for matching ambient filenames. Unmatched backgrounds stay quiet, and an explicit pause survives scene changes.
- `/d-ambient` commands for sound selection, play/pause, volume, automatic or manual selection, status, and opening Sounds. `/d-audio off` stops both music and ambience.
- Host-compatible folder uploads on TauriTavern and SillyTavern without a server plugin. DAR preserves display names and keeps folder organization in the library. Nebula Loader retains physical-folder uploads, folder discovery, and global BGM uploads.
- A library recovery backup, visible recovery notices, and isolated regression checks for library safety, playback, imports, escaping, and ambience.

### Changed

- Combined Playback and Preferences into one **Settings** tab with Playback, Miniplayer, and Advanced sections.
- The Sounds background-follow control uses the same switch style as the rest of the modal.

### Fixed

- Imported music now participates consistently in playback modes, tagging, playlist suggestions, and slash-command playlist additions.
- Shuffle is honored by Next, while explicit queues retain their chosen order. Failed-track recovery is bounded and does not let an older playback request replace a newer selection.
- Emotion switching respects an explicit music pause, retains the latest emotion during cooldown, and recognizes expression labels and active group sprites.
- Track scans preserve existing entries when host listings fail, ignore stale scan results, and avoid unnecessary library saves.
- Metadata migration rejects conflicting destinations and preserves unselected entries.
- Library writes are serialized and back up the preceding successful version. Unreadable libraries block saves and can use a valid backup for recovery without overwriting the affected files.
- User-provided titles, tags, filenames, and playlist text are escaped in editors and previews.
- Ambient sounds stay out of music selection, queues, and AI music tagging.
- Corrected the original Dynamic Audio repository link.

### Performance

- Render modal lists only while their tabs are visible, update playing-row highlights in place, and skip hidden progress updates.
- Reuse existing asset-list requests for ambience. Background following observes the background element instead of adding another polling loop.
- Upload in bounded batches, register successful native uploads as they finish, and avoid rebuilding lists for each file.
- Avoid saves for unchanged imports and folder synchronization. Searching Sounds leaves the music selection list intact.
