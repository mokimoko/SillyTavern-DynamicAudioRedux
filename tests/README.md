# Dynamic Audio regression checks

Run from the extension directory with Node.js 22+:

```sh
node --experimental-vm-modules --test tests/regressions.test.cjs
```

The suite loads the actual extension modules in isolated VM contexts. File requests, settings, timers, the audio element, AI generation, and UI adapters are mocks. The VM-module experimental warning is expected. No dependencies need to be installed.

Covered behavior: failed or malformed library loads cannot save; backup recovery; first-run migration; base64 compatibility; backup-before-save ordering; concurrent snapshots; retry limits and playback races; shuffle versus explicit queues; imported-track selection, tagging, migration and slash playlist persistence; HTML escaping in editors and previews; scan/save separation; expression labels, cooldown and pause; independent ambience controls, saved background links, automatic scene changes and separation from music selection.

The UI adapter captures the real renderer output. These are escaping regressions, not full browser layout tests.

## Optional checks in TauriTavern

Reload only after saving your current work, then:

1. Confirm the library and playlists are present.
2. Play an imported track in Songs mode, including with global BGM disabled.
3. Enable Shuffle and use Next several times. An explicit queue should keep its chosen order.
4. Add a track with `/d-audio "track title" playlist="Favorites"`, allow at least two seconds for saving, and confirm it remains after a later reload.
5. Open the track editor and AI tag preview for titles containing punctuation. Text should display normally.
6. In **Sounds**, play an ambient loop, adjust its volume, and confirm music controls operate independently.
7. Link a loop to the current background and enable background following. Confirm a matching scene selects its sound, an unmatched scene stays quiet, and pausing prevents background changes from restarting ambience.
8. Upload ambience and confirm it appears in Sounds rather than music shuffle or AI tagging. Try `/d-ambient off`, `/d-ambient on`, and `/d-ambient volume=30`.

Playback skips distinct failed candidates at most ten times per request. Browser permission and interrupted-play errors stop immediately. A new user selection starts a fresh attempt.

Test corrupted-file recovery only in a disposable profile or on copies, never by corrupting your active library.
