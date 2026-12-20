# Reset Timers for Obsidian

A small local Obsidian plugin that automatically unchecks game daily / weekly / monthly / fixed-interval tasks when their reset time passes, with a visible done-date stamp and a today-date token.

## Features

- **Automatic resets** — mark a checkbox or a whole section heading with a hidden `%% reset: ... %%` marker; due ticked boxes uncheck themselves when the reset passes.
- **Done-date stamps** — ticking a tracked box adds a visible date such as `✅ 20 Dec` (removed on reset/manual untick). With the default `06:00` day-start cutoff, a tick from last night stays clearly dated as yesterday until its reset.
- **Today's date token** — insert `%% today %%` anywhere in a note; the plugin writes the current date in front of it (e.g. `20 Dec%% today %%`, which reads as `20 Dec` in reading view) and refreshes it when the day changes.
- **Lightweight checks** — scans on launch, at the top of each local hour, and about 0.75 s after vault edits. No polling loop.
- **Safe edits** — uses Obsidian's atomic `vault.process`; preserves line endings and everything else in the note.
- **Self-healing state** — no manual state management; timers and tokens live in the notes themselves.

## Repo layout

```text
obsidian-reset-timers/
├── README.md
├── AGENTS.md                  # complete setup + usage instructions for agents
└── reset-timers/
    ├── main.js                # plugin source (no build step)
    └── manifest.json          # plugin manifest
```

## Install

### Let an agent do it

Ask an agent that has this repo:

> Read `AGENTS.md` and install Reset Timers into `<vault path>`, then add these timers: ...

The agent copies the plugin into `<vault>/.obsidian/plugins/reset-timers/`, adds `reset-timers` to `<vault>/.obsidian/community-plugins.json`, and verifies the install.

### Manual install

1. Copy `reset-timers/` into `<vault>/.obsidian/plugins/reset-timers/` (so it contains `main.js` and `manifest.json`).
2. Add `"reset-timers"` to the JSON array in `<vault>/.obsidian/community-plugins.json` (create it as `["reset-timers"]` if missing). Keep any existing entries.
3. Make sure Restricted Mode is off in Obsidian (**Settings → Community plugins**).
4. Reload/restart Obsidian (or toggle **Reset Timers** off and on).

Updating the plugin only requires replacing `main.js` and `manifest.json`; keep `data.json` (runtime state) untouched.

## Quick syntax

```markdown
## Dailies (%% today %%)

- [ ] Blue Archive (3am) %% reset: daily 03:00 +08:00 %%
- [ ] Warframe (8am) %% reset: daily 08:00 +08:00 %%

## Warframe Weeklies %% reset: weekly mon 08:00 +08:00 %%
- [ ] Archon Hunt
- [ ] The Circuit
- [ ] Special Event (no reset) %% reset: none %%

- [ ] Monthly Shop %% reset: monthly 1 00:00 +08:00 %%
- [ ] Seasonal Raid %% reset: interval 28 10:00 +08:00 2026-12-09 %%
```

- **Checkbox marker** tracks that checkbox. **Heading marker** tracks every checkbox below it (including subheadings) until the next heading of the same or higher level. A checkbox marker overrides its heading; `%% reset: none %%` opts out.
- Syntax: `daily HH:MM [offset]`, `weekly mon HH:MM [offset]`, `monthly 1 HH:MM [offset]`, `interval 28 HH:MM [offset] YYYY-MM-DD` (every N days from an anchor date), `none`. Offsets are fixed UTC offsets like `+08:00`, `+09:00`, `-05:00`, or `Z`; if omitted the plugin's default offset is used.
- `interval` fires at the anchor date's HH:MM and every N days after (e.g. a 28-day game season); if the real schedule drifts off the fixed cycle, update the anchor date.
- The plugin writes done stamps (`✅ 20 Dec`) and the date before `%% today %%` itself — don't edit those by hand.

## Commands, menu, and settings

- Command palette: **Reset Timers: Set reset timer for checkbox at cursor**, **Set reset timer for current heading**, **Insert today's date token**.
- Editor right-click: **Set reset timer (checkbox)**, **Set reset timer (heading)**, **Insert today's date token**.
- **Settings → Reset Timers**: **Default UTC offset** (default `+08:00`; used for markers without an offset and for dates) and **Day starts at** (default `06:00`; earlier times count as the previous day for stamps and today dates).

See [`AGENTS.md`](AGENTS.md) for the full behavior, rules, and agent workflow.
