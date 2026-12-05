# Kittycord feature coverage audit
Date: 2026-12-04

## Scope and method

This audit compares the local source snapshots in the user's Documents folder. Counts below are source-module directory counts: a candidate module is a directory containing an index.ts, index.tsx or index.js entry point. Helper folders (_api, _core and _shared) are excluded from module counts. A matching folder name is not treated as proof of identical behaviour; representative source was inspected for the main exceptions.

These are local snapshots, not claims about the latest upstream releases.

## Source snapshots

| Project | Branch | HEAD | Commit date | Summary |
|---|---|---|---|---|
| Kittycord QA source | main | 722ded3 | 2026-12-04 | Fix GifCollections, Declutter, profile badges and quick switcher plugins on Discord's newest build |
| Equicord | main | 15a157a7f | 2026-12-03 | Equibop isnt severely outdated |
| Vencord | main | 4a96887 | 2026-12-03 | improve Outdated Vesktop notification |

## Module inventory

| Source category | Kittycord | Equicord | Vencord |
|---|---:|---:|---:|
| Core plugins (src/plugins) | 166 | 165 | 168 |
| Equicord plugins (src/equicordplugins) | 206 | 207 | Not present |
| User plugins (src/userplugins) | Not present | 1 | 1 |
| Kittycord-only plugins (src/kittycordplugins) | 60 | Not present | Not present |
| Moggcord plugins (src/moggcordplugins) | 7 | Not present | Not present |

All counted module candidates had an index entry file. Kittycord's own plugin families therefore contribute 67 additional source modules beyond its shared core and Equicord plugin catalog.

## Directory-level differences

### Core plugins

- Kittycord and Equicord share 165 core plugin directories.
- Kittycord has one core directory not present in Equicord or Vencord: appleMusic.desktop.
- Vencord has three core directories not present in the Kittycord or Equicord snapshots: oneko, spotifyControls and vencordToolbox.
- The presence of a same-named plugin does not guarantee the same settings, patches or runtime behaviour; feature-level notes follow below.

### Equicord plugin catalog

- Kittycord and Equicord share 206 Equicord-plugin directories.
- Kittycord-only in this category: externalPlayer.desktop and spotifyActivityToggle.
- Equicord-only in this category: equicordToolbox, scheduledMessages and signature.
- Kittycord has Kittycord-specific implementations of scheduledMessages and signature under src/kittycordplugins. These provide overlapping functionality, but the source review found parity gaps.

### User GIF folders plugin

- Equicord and Vencord each have a userplugins/gifFolders source directory.
- Kittycord does not have a src/userplugins category in this snapshot. The Vesper GIF Folders port is currently delivered as an external .plugin.js file loaded by Kittycord's custom plugin loader, rather than as a first-class module in src/plugins.
- The external port has been exercised in the isolated Kittycord QA profile: manager, settings panel, English/PT-BR switching, saved language across restart, multi-selection, delete confirmation, cache cleanup and local GIF preview.

## Feature-level equivalence review

| Feature family | Kittycord implementation | Assessment |
|---|---|---|
| EquicordToolbox / VencordToolbox | KittycordMenu | Partial functional replacement. KittycordMenu supplies Kittycord settings, curated actions, plugin entries, theme actions and custom-plugin entries. Its menu structure and action catalogue are Kittycord-specific, not a drop-in copy of either toolbox. |
| ScheduledMessages | src/kittycordplugins/scheduledMessages | Partial. Kittycord supports one-off and repeating daily/weekly messages, personal reminders, a chat-bar entry, a local queue and notifications. The inspected Equicord implementation also handles attachments, phantom messages, reaction synchronisation, configurable polling and a per-channel send-rate limit. These are parity gaps in the Kittycord implementation. |
| Signature | src/kittycordplugins/signature | Partial. Kittycord appends a configurable text suffix and optionally formats it as muted -# subtext. Equicord additionally exposes a header string, chat-bar enable/disable button, context-menu toggle and slash command. |
| SpotifyControls | src/equicordplugins/musicControls | Functionally covered by a broader module. Kittycord's MusicControls contains a Spotify player, track/artist/album information, seek bar, play/pause, previous/next, shuffle, repeat and lyrics; it also supports Tidal. Vencord's standalone spotifyControls is not required as a second duplicate module for these core player controls. |
| oneko | KittyPet with followCursor | Partial behavioural overlap. KittyPet offers a cat that can follow the cursor, plus other pets, reactions, progression and accessories. It is not the same lightweight oneko sprite/script. |
| GIF folders | External Vesper GIF Folders custom plugin | Feature coverage exists in QA, but source/package integration remains separate from the built-in plugin registry. |

## Confirmed UI bug fix

The blank white control in the GIF Folders manager was the Select multiple button. Its inactive-state style passed background: undefined into buttonStyle(). Object.assign() replaced the helper's default background with undefined, so Chromium displayed the native white button while the text colour remained light.

The buttonStyle helper now applies only defined overrides. This preserves default styling for inactive controls while retaining explicit active-state colours. The change also protects other conditional button styles using undefined values.

Validation performed:
- JavaScript syntax check on both source and installed custom plugin: passed.
- Source and isolated QA plugin SHA-256 match: passed.
- Focused regression test of buttonStyle with undefined and active overrides: passed.
- Visual QA: the previously blank button now shows Selecionar vários with the standard dark button treatment.
- Interaction QA: clicking it shows Cancelar seleção and the selection action row.
- The GIF manager's settings and PT-BR persistence were previously validated in this QA profile.

## Prioritised parity work

1. ScheduledMessages: add attachment scheduling, phantom-message representation/reaction handling and configurable scheduler/rate-limit controls, while preserving the simpler local-only reminder workflow.
2. Signature: add the optional header, chat-bar toggle, context-menu toggle and command entry without breaking the existing suffix format.
3. Vesper GIF Folders packaging: decide whether this remains an external custom plugin or becomes a maintained first-class Kittycord source module with a repeatable install/build path.
4. oneko: decide whether KittyPet's cursor-following cat is sufficient, or whether the original lightweight sprite mode should be added as a separate option.

## Caveats

- This is a directory inventory plus a targeted source-level review of notable differences, not a proof that every plugin works identically in all three clients.
- The source snapshots are from different commits and dates.
- No upstream repositories were modified. No commit or GitHub publication was performed.
- Pre-existing edits in README.md and README-PT-BR.md were left untouched.