# Dynamic Audio Redux

**Version 1.2.1** · [Changelog](CHANGELOG.md)

An extension for [SillyTavern](https://github.com/SillyTavern/SillyTavern) and [TauriTavern](https://github.com/Darkatse/TauriTavern) with background music that reacts to your chat and optional looping scene ambience. Pick tracks by emotion, tag your library with AI, build playlists from your conversations, or just let it shuffle through whatever you've got.

Based on the original [Dynamic Audio](https://github.com/SillyTavern/Extension-Audio) extension by the SillyTavern team — rebuilt around a single tabbed modal, AI tagging, and smarter playlist tools.

<p align="center">
  <img src="https://files.catbox.moe/cpxnnr.png" width="200" alt="Dynamic Audio Redux preview 1" />
  <img src="https://files.catbox.moe/4gd79z.png" width="200" alt="Dynamic Audio Redux preview 2" />
</p>

## Features

**Three Playback Modes** — Instrumental (emotion-matched background music), Songs (any music, optionally filtered by emotion), or Playlist (smart tag-based or hand-picked manual playlists).

**AI Auto-Tagging** — Point it at your untagged tracks and let an LLM tag them with emotions and metadata. Bulk-tag 10/15/20 tracks at a time, or click the wand icon on any single row for a one-off tag. Select rows to limit Auto-Tag to those tracks, or clear the selection to use the whole library. Preview and edit before saving.

**Playlist From Chat** — Generate a smart playlist based on the current scene. The AI reads recent messages and either picks tracks from your library or generates a tag-based playlist that pulls in whatever fits the mood.

**Draggable Miniplayer** — Compact floating widget you can drop anywhere on screen. Snap-to-edges optional. Stays out of the way of ST drawers and popups.

**Audio Library Modal** — The main UI. One tabbed modal with live now-playing controls, your full track library with search and filters, playlist management with a two-column drag-to-reorder editor, and a Settings tab for playback, miniplayer, and advanced options.

**Scene Ambience** — A dedicated Sounds tab for rain, forests, cafés, fireplaces, and other loops. Independent playback and volume, uploads, optional background links, and `/d-ambient` commands.

**Keyword Audio Rules** — Use your own AND / OR / NOT conditions to select a music track, a playlist, looping ambience, or a one-shot effect. Music, ambience and effects have independent automation controls.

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

- **Add sounds → Upload files** uses the same host-compatible upload flow as music. Uploads appear in Sounds and stay out of music shuffle, playlists and AI music tagging.
- **Scan** also discovers files in `assets/ambient/`, including assets downloaded for the original Dynamic Audio extension.
- To use audio already imported into DAR, choose it under **Add sounds → From music library** and click **Move to Sounds**. The music-note button moves it back into the music library without deleting the file.
- Under **Background links**, select **Link selected loop** to pair the selected loop with the current background. Turn on **Follow scene background** to switch automatically. A sound can serve several backgrounds. Matching filenames also work (`bedroom-clean.mp3` for `bedroom clean.jpg`). An unmatched background stays quiet.
- Click **Stop** beside the playing loop, or **Stop loop** under **Sound playback**, to end it. The loop stays selected and starts from the beginning the next time you play it. Use Pause to resume from the same position. Background links and sound classification are saved with the library; playback preferences are saved with settings.

Use `/d-ambient library` to open Sounds, `/d-ambient "Rain"` to select a sound, `on` / `off` to play or pause, `auto` / `manual` to change selection, and `/d-ambient volume=30` to set its volume. `/d-audio off` stops music, ambience, and effects.

### One-shot effects

In **Sounds → Add sounds**, set **Playback type** to **Play once** before uploading or moving audio from your music library. Each sound also has a **Loop / Play once** selector, so you can change its type later. Use **All**, **Loops**, or **One-shots** to filter the list. Press the play button beside a sound to hear it. Manual previews work with one-shot rules turned off. Effects have their own volume, mute and Stop controls and play over music and ambience. They stay out of music playlists and background-linked loops.

## Keyword audio rules

Open **Audio Library → Rules → New rule**. Name the rule, enter its keywords, and choose an action: **Play music track**, **Play playlist**, **Play looping ambience**, **Play one-shot effect**, **Stop music**, or **Stop ambience**.

- **Contains any** matches alternative words or phrases (OR). Separate them with commas or new lines.
- **Add AND condition** adds another group that must also match. Each group can contain its own alternatives.
- **Unless it contains any** excludes a match (NOT).
- Matching ignores capitalization and uses whole words by default. Conditions apply within the same sentence or line; **Matching options** can use the entire reply or allow partial words instead.
- Choose **All chats** or **This chat**, and set a cooldown to limit repeated triggers. **Match preview** checks the conditions as you type a sample reply.

For example, `punch, kick` in the first group and `missed, dodged` in an AND group can play a whoosh. A separate rule for `entered the tavern` can select a tavern playlist or a specific music track. Keywords are literal text patterns; add the phrases and exclusions that fit your writing.

Enable **Music rules**, **Ambience rules**, and/or **One-shot rules** under **Settings → Rule automation**. Enabling music or ambience rules arms that channel for the next matching reply. Music rules take precedence over expression switching; ambience rules take precedence over background following. Manually choosing music or a loop turns that channel's rules off. Pausing keeps its rules quiet until you resume or re-enable the channel.

Rules check newly completed character replies, including newly generated swipes and continuations. Opening a chat or re-rendering the same reply does not replay effects. Each reply can trigger the first eligible rule in each channel; reorder rules with the arrows to set priority. Music and loops keep playing when no new rule matches, and repeated matches do not restart their playback. A specific-track rule keeps that track selected until another rule or manual selection changes it. A playlist follows its normal order or shuffle setting. One-shot effects play one at a time; a trigger during an active effect is skipped rather than queued. `/d-audio off` stops all three channels and disables one-shot rules.

Rules and sound types are saved with the backed-up audio library. Matching runs locally on the new reply with no additional AI calls, prompt instructions, or polling.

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
