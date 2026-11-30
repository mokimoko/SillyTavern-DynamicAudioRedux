# Dynamic Audio Redux

**Version 1.1.0** · [Changelog](CHANGELOG.md)

An extension for [SillyTavern](https://github.com/SillyTavern/SillyTavern) and [TauriTavern](https://github.com/Darkatse/TauriTavern) with background music that reacts to your chat and optional looping scene ambience. Pick tracks by emotion, tag your library with AI, build playlists from your conversations, or just let it shuffle through whatever you've got.

Based on the original [Dynamic Audio](https://github.com/SillyTavern/Extension-Audio) extension by the SillyTavern team — rebuilt around a single tabbed modal, AI tagging, and smarter playlist tools.

<p align="center">
  <img src="https://files.catbox.moe/cpxnnr.png" width="200" alt="Dynamic Audio Redux preview 1" />
  <img src="https://files.catbox.moe/4gd79z.png" width="200" alt="Dynamic Audio Redux preview 2" />
</p>

## Features

**Three Playback Modes** — Instrumental (emotion-matched background music), Songs (any music, optionally filtered by emotion), or Playlist (smart tag-based or hand-picked manual playlists).

**AI Auto-Tagging** — Point it at your untagged tracks and let an LLM tag them with emotions and metadata. Bulk-tag 10/15/20 tracks at a time, or click the wand icon on any single row for a one-off tag. Preview and edit before saving.

**Playlist From Chat** — Generate a smart playlist based on the current scene. The AI reads recent messages and either picks tracks from your library or generates a tag-based playlist that pulls in whatever fits the mood.

**Draggable Miniplayer** — Compact floating widget you can drop anywhere on screen. Snap-to-edges optional. Stays out of the way of ST drawers and popups.

**Audio Library Modal** — The main UI. One tabbed modal with live now-playing controls, your full track library with search and filters, playlist management with a two-column drag-to-reorder editor, and a Settings tab for playback, miniplayer, and advanced options.

**Scene Ambience** — A dedicated Sounds tab for rain, forests, cafés, fireplaces, and other loops. Independent playback and volume, uploads, optional background links, and `/d-ambient` commands.

## Installation

Use the built-in extension installer in SillyTavern or TauriTavern:

1. Open **Extensions** → **Install Extension**
2. Paste this URL:
   ```
   https://github.com/mokimoko/SillyTavern-DynamicAudioRedux
   ```
3. Click **Install** and reload if prompted

### Compatibility

Basic music and ambience playback work without an AI connection. **Auto-Tag** and **Playlist From Chat** are optional and use your host's configured model.

The optional Nebula Loader server plugin adds folder discovery and direct folder/global-BGM uploads on SillyTavern. TauriTavern uses native uploads and does not require that plugin. See [Uploading music](#uploading-music) for the available upload options.

## Setup

1. Add music files to:
   - `data/<your-user>/assets/bgm/` — global tracks (available everywhere)
   - `data/<your-user>/characters/<name>/bgm/` — character-specific tracks
   - `data/<your-user>/user/files/<custom-folder>/` - any custom folder you want, nesting supported
2. Open the **Audio Library** from the extensions menu (🎧 icon) and click **Scan** (or use Folder Import for custom folders)
3. Tag your tracks — manually (pencil icon on any row) or hit **Auto-Tag** for bulk AI tagging
4. Pick a playback mode in **Settings** and press **Play**. Open **Sounds** to add optional scene ambience.

### Uploading music

On TauriTavern or SillyTavern without a server plugin, **Upload to Folder** saves each song as a file under `user/files/`. DAR keeps its display name and groups it into the library folder you choose. To add global music, place it in `assets/bgm/` and click **Scan**.

On SillyTavern with the Nebula Loader server plugin, **Upload to Folder** writes directly into real subfolders. **Upload** sends files to global BGM. **Add Folder** can also discover folders through the plugin. On either host, you can register an existing folder of music with **Add Folder**.

## Scene ambience

Open **Audio Library → Sounds** to play a looping scene sound, such as rain, a forest, a café or a fireplace. Ambience has its own play/pause, mute and volume controls, so it works with or without music. Music transport and emotion changes leave it alone.

- **Upload ambience** uses the same host-compatible upload flow as music. Uploads appear in Sounds and stay out of music shuffle, playlists and AI music tagging.
- **Scan** also discovers files in `assets/ambient/`, including assets downloaded for the original Dynamic Audio extension.
- To use audio already imported into DAR, choose it at the bottom of Sounds and click **Move to Sounds**. The music-note button moves it back into the music library without deleting the file.
- Turn on **Follow the scene background** to switch automatically. Select a sound and click **Use selected sound here** to link it to the current background. A sound can serve several backgrounds. Matching filenames also work (`bedroom-clean.mp3` for `bedroom clean.jpg`). An unmatched background stays quiet.
- Pause ambience to keep it quiet through background and chat changes. Press Play to resume. Background links and sound classification are saved with the library; playback preferences are saved with settings.

Use `/d-ambient library` to open Sounds, `/d-ambient "Rain"` to select a sound, `on` / `off` to play or pause, `auto` / `manual` to change selection, and `/d-ambient volume=30` to set its volume. `/d-audio off` stops both channels.

## Tagging Tracks

Click the edit icon on any track to set:

- **Title** — auto-cleans junk like "Official Music Video" from filenames
- **Instrumental** flag — separates vocal tracks from background-only
- **Emotions** — joy, sadness, anger, etc. (drives emotion-matched playback)
- **Custom tags** — anything you want, freeform. Used by smart playlists.

## Playlists

**Smart Playlists** — Tag-based. Add any combination of emotion tags, character names, arc tags (`arc:revenge`), or freeform descriptors. Tracks matching the tags get pulled in automatically.

**Manual Playlists** — Hand-picked. Two-column editor: available tracks on the left, your selections on the right. Click to move between columns, drag the grip handle to reorder.

**From Chat** — AI-generated based on the current conversation. Choose how many recent messages to include and let it pick tracks or generate fitting tags.

## Slash Commands

```
/d-audio on / off              # Enable or disable
/d-audio skip / prev           # Transport
/d-audio library               # Open the Audio Library modal
/d-audio scan                  # Rescan for new tracks
/d-audio migrate               # Re-link metadata after renaming files
/d-audio status                # Print all current settings
/d-audio nowplaying            # Print the current track name

/d-audio mode=instrumental     # Switch modes (instrumental / songs / playlist)
/d-audio playlist="Chill"      # Switch to a specific playlist
/d-audio autoswitch=on         # Auto-switch on emotion changes
/d-audio shuffle=on
/d-audio loop=on
/d-audio volume=75

/d-audio "track name" playlist="Favorites"   # Add a track to a manual playlist
```

Get the current value of any setting by leaving it empty: `/d-audio mode=`, `/d-audio volume=`, etc.

## Notes

- Smart playlists require all selected tags to match exactly. Playlist From Chat's tag search also recognizes partial tag matches.
- The `migrate` command is useful when you rename audio files outside SillyTavern — it re-links the old metadata to new filenames wherever it can.
- Debug mode (**Settings → Advanced**) logs detection info to the browser console.

## Library recovery

The library is stored in `user/files/dar_library.json`. Each save first copies the previous successful version to `dar_library.backup.json`. If that backup cannot be written, the library save stops too.

If loading fails, DAR blocks library saves and shows a persistent notice. It uses the backup for viewing and playback when available, without overwriting the unreadable file. Keep a copy of the affected files, restore a valid library (or copy the backup to `dar_library.json`), and reload. Changes made while saves are blocked will not persist to the library file.

Saves are debounced for two seconds. Allow them to finish before closing the app; page-exit saves are best effort.

## Regression checks

With Node.js 22 or newer, run:

```sh
node --experimental-vm-modules --test tests/regressions.test.cjs
```

These checks use mocked file requests, audio playback, and SillyTavern APIs. They do not access your library, play audio, or make AI requests. See `tests/README.md` for optional live checks.

## Credits

Original [Dynamic Audio](https://github.com/SillyTavern/Extension-Audio) extension by the SillyTavern team.

## Support

[Report a bug or request a feature](https://github.com/mokimoko/SillyTavern-DynamicAudioRedux/issues). For bugs, include your host (SillyTavern or TauriTavern), host and extension versions, steps to reproduce, and what you expected to happen.

## License

[GNU Affero General Public License v3.0](LICENSE).
