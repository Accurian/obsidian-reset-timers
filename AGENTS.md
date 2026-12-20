# AGENTS.md — Reset Timers (Obsidian plugin)

This repo packages **Reset Timers v1.3.0**, a small local Obsidian plugin that:

- automatically unchecks checkbox tasks when their daily / weekly / monthly / interval reset time passes;
- stamps freshly ticked tasks with a visible `✅ DD Mon` done date (e.g. `✅ 20 Dec`) so a tick from yesterday is obvious before its reset;
- shows today's date anywhere in a note via a `%% today %%` token.

Use this file both to **install/update the plugin in any Obsidian vault** and to **use it properly in notes**.

## Repo contents

| Path | Purpose |
|---|---|
| `reset-timers/main.js` | Plugin source (plain CommonJS, dependency-free beyond `require('obsidian')`, no build step) |
| `reset-timers/manifest.json` | Plugin manifest (`id: "reset-timers"`, version `1.3.0`) |
| `AGENTS.md` | This guide: automatic setup + complete usage rules for agents |
| `README.md` | Short human-facing overview |

## Automatic setup into an Obsidian vault

When the user asks to install or update Reset Timers in a vault:

### 1. Find the target vault

- Use the vault path the user gave.
- Otherwise, detect a vault directory containing `.obsidian/` (on Windows, Obsidian's `%APPDATA%\obsidian\obsidian.json` lists vault paths too).
- If several vaults match or none is clearly a vault, ask one concise question. Do not guess between multiple vaults.
- Only install into a directory that is an Obsidian vault (has `.obsidian/`). If it does not exist, confirm with the user before creating it.

### 2. Copy the plugin files

Create `<vault>/.obsidian/plugins/reset-timers/` and copy **only** `main.js` and `manifest.json` into it. Do **not** create, copy, overwrite, or delete `data.json` — that is the user's runtime state and must be preserved across updates.

PowerShell:

```powershell
$Vault = "C:\path\to\vault"
$Dest  = Join-Path $Vault ".obsidian\plugins\reset-timers"
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
Copy-Item -Force ".\reset-timers\main.js"     (Join-Path $Dest "main.js")
Copy-Item -Force ".\reset-timers\manifest.json" (Join-Path $Dest "manifest.json")
```

Bash:

```bash
VAULT=/path/to/vault
mkdir -p "$VAULT/.obsidian/plugins/reset-timers"
cp reset-timers/main.js reset-timers/manifest.json "$VAULT/.obsidian/plugins/reset-timers/"
```

### 3. Enable the plugin

Edit `<vault>/.obsidian/community-plugins.json`:

- If the file exists, parse it as a JSON array, keep every existing entry and its order, and append `"reset-timers"` only if it is not already there.
- If the file is missing, create it containing `["reset-timers"]`.
- Write valid JSON (UTF-8) and nothing else in that file.

Never remove other enabled plugins. Never touch `.obsidian/plugins/reset-timers/data.json`.

If Obsidian's Restricted Mode is enabled for the vault, the user must turn it off manually in **Settings → Community plugins**; an agent cannot bypass it. Once restricted mode is off, the plugin appears enabled in the community plugins list.

### 4. Reload Obsidian

Plugin code is loaded when Obsidian starts or the vault reloads.

- If Obsidian has the vault open, do not silently assume the plugin is running. Tell the user to reload/restart Obsidian (or toggle **Reset Timers** off/on in **Settings → Community plugins**).
- Do not terminate the Obsidian process on your own.
- If Obsidian is closed, the next launch picks everything up.

### 5. Verify the install

- Confirm `reset-timers/main.js` and `reset-timers/manifest.json` exist in the vault plugin folder.
- Confirm `manifest.json` parses as JSON and has `"id": "reset-timers"`.
- Confirm `.obsidian/community-plugins.json` parses as a JSON array containing `"reset-timers"`.
- After Obsidian loads the plugin, `.obsidian/plugins/reset-timers/data.json` is created/updated automatically — do not edit it.

Installation alone does **not** add timers to notes. Only edit the user's notes if they asked to add/change timers or date tokens.

---

## Using the plugin in notes

Normal work = **editing `%% reset: ... %%` markers and `%% today %%` tokens in notes**. Never hand-edit `data.json`.

### 1. Timer markers

A timer is an Obsidian comment marker at the end of a checkbox line or a heading line. It is hidden in reading view and visible in source view.

| Where the marker is | Example | What it does |
|---|---|---|
| Checkbox line | `- [ ] Blue Archive (3am) %% reset: daily 03:00 +08:00 %%` | Tracks only that checkbox |
| Heading line | `## Warframe Weeklies (Monday 8am Reset) %% reset: weekly mon 08:00 +08:00 %%` | Tracks every checkbox under that heading (including subheadings) until the next heading of the same or higher level |
| `none` | `%% reset: none %%` | Opt-out. On a checkbox: ignores any heading rule. On a heading: clears the inherited rule for that section |
| No marker | `- [ ] Event Raid` | Never touched |

Rules:

- Put markers at the end of the line, one marker per line.
- Only checkbox list lines (`- [ ]`, `* [ ]`, `+ [ ]`, `1. [ ]`, including indented and `>`-quoted ones) and ATX headings (`#` through `######`) are read.
- YAML frontmatter and fenced code blocks are ignored.
- A checkbox's own marker overrides its heading's rule.
- A heading without a marker inherits the closest ancestor heading's rule.
- An invalid marker is ignored (logged in the console). A checkbox with an invalid own marker is left untracked.
- A managed checked box can carry a plugin-owned done stamp at the very end of the line: `- [x] Warframe (8am) %% reset: daily 08:00 +08:00 %% ✅ 20 Dec`. Keep the reset marker before the stamp. Agents must never add, edit, or remove stamps by hand.
- Old `✅ YYYY-MM-DD` stamps (e.g. `✅ 2026-12-20`) are still recognised and removed at reset/untick; new stamps use `✅ DD Mon`.

### 2. Schedule syntax

`%% reset: <expr> %%`

| Frequency | Syntax | Notes |
|---|---|---|
| Daily | `daily HH:MM [offset]` | e.g. `daily 03:00 +08:00` |
| Weekly | `weekly <day> HH:MM [offset]` | day = `mon` `tue` `wed` `thu` `fri` `sat` `sun` (full names accepted, normalized to 3 letters) |
| Monthly | `monthly <1-31> HH:MM [offset]` | Days 29–31 are clamped to the last day of shorter months |
| Interval | `interval <1-3650> HH:MM [offset] <YYYY-MM-DD>` | Repeats every N days from the anchor date; first trigger is the anchor date at HH:MM |
| None | `none` | Opt out |

- Time is 24-hour `HH:MM`.
- `offset` is optional and is a fixed UTC offset: `+08:00`, `-05:30`, `UTC+8`, `Z`, etc. If omitted, the plugin's default offset setting is used (default `+08:00`).
- `interval` requires the anchor date (`YYYY-MM-DD`) as its last token: triggers fire at the anchor date's HH:MM and every N days after. For a game season that drifts off a fixed cycle, edit the anchor date — schedule changes re-register the item and never clear retroactively.
- **Write an explicit offset in every marker** (e.g. `+08:00` or `+09:00`) so timers do not silently depend on the plugin's default setting.
- If the user gives a reset time in another timezone (e.g. "04:00 JST"), either convert it to the offset used in the note or keep the source wall time with its own offset (`daily 04:00 +09:00`). Both are valid; double-check the math.
- Offsets are fixed (no daylight-saving adjustment). If a game's reset follows a DST-observing local time, adjust the marker when DST changes or use explicit offsets.
- Canonical forms (what the plugin modal writes):

```text
%% reset: daily 03:00 +08:00 %%
%% reset: weekly mon 08:00 +08:00 %%
%% reset: monthly 1 00:00 +08:00 %%
%% reset: interval 28 10:00 +08:00 2026-12-09 %%
%% reset: none %%
```

### 3. Showing today's date: `%% today %%`

Insert `%% today %%` in any markdown line (heading or body, outside frontmatter, fenced code, and inline code) to display today's date.

- The plugin writes the visible date immediately before the token: `%% today %%` becomes `20 Dec%% today %%`.
- In reading view `%% today %%` is hidden, so `## Dailies (20 Dec%% today %%)` reads as **Dailies (20 Dec)**. In source view both the date and token are visible. There is deliberately no space between the date and `%% today %%` so reading view has no stray space before punctuation.
- The date refreshes automatically when the logical day changes (see **Day starts at** below): on launch, at the top of each local hour, and shortly after edits.
- The plugin owns the date in front of the token. Never hand-edit it; agents only need to insert `%% today %%` and let the plugin fill in the date on its next sync (about 0.75 s after the edit). On later checks the plugin rewrites `<old date>%% today %%` to `<new date>%% today %%`.
- Users can also insert the resolved token at the cursor via command palette → **Reset Timers: Insert today's date token** or right-click → **Insert today's date token**.
- Multiple tokens per note are fine. Tokens inside YAML frontmatter, fenced code blocks, and inline `` `code` `` spans are ignored.
- No year is shown or stored. The plugin still uses full calendar years internally, so year rollover is safe: on Jan 1 the label changes from `31 Dec` to `01 Jan`, and reset schedules keep working across December/January.

### 4. Done stamps (telling yesterday from today)

- When the user ticks a tracked checkbox (unchecked → checked), the plugin appends a visible date after the reset marker: ` ✅ DD Mon`, e.g. ` ✅ 20 Dec`. A Warframe daily ticked at 20:00 on Dec 20 still shows `✅ 20 Dec` at 07:00 on Dec 21 until its 08:00 reset — the date shows it was yesterday's tick.
- The date is the tick's **logical day**, controlled by **Settings → Reset Timers → Day starts at** (default `06:00`, using the default UTC offset). Ticks between midnight and 05:59 are dated to the previous day (e.g. 02:00 on Dec 21 gets `✅ 20 Dec`). The same logical day drives `%% today %%`.
- The stamp is removed automatically when the box resets or when the user unticks it by hand. Ticking again adds a fresh stamp.
- Existing checks present when the plugin first tracks an item are **not** stamped retroactively; they get stamps from their next fresh tick onward.
- Reading view: `%% reset ... %%` is hidden, the `✅ date` stays visible. Source view: marker first, stamp at the end.
- Never add, edit, or remove stamps by hand.

### 5. When the plugin checks

No polling every few seconds. It scans markdown files for reset markers and `%% today %%` tokens at three moments:

1. **On launch** — immediately after the vault workspace is ready.
2. **At the top of every local hour** — aligned to the hour in the default UTC offset, about 0.5 s after `HH:00:00`, so on-the-hour resets and day-start rollovers apply right away. (A marker with minutes past the hour, e.g. `13:30`, is handled at the next hourly check.)
3. **Shortly after vault edits** (about 0.75 s debounce) — adds a `✅` stamp right after ticking, resolves newly inserted `%% today %%` tokens, and applies marker edits quickly.

### 6. Resets

- If a managed checkbox is checked and a reset boundary passed since it was last processed, the plugin rewrites `[x]` / `[X]` to `[ ]` and removes any done stamp using Obsidian's atomic `vault.process`. Everything else in the file (other lines, spacing, line endings) is preserved.
- **First contact never clears.** The first time a checkbox or a changed schedule is seen, it is registered at the current boundary without unchecking or stamping. Adding a timer to an already-ticked box will not clear it immediately; it clears at the next boundary.
- **Ticking after a boundary is safe.** It stays ticked until the following boundary.
- **Schedule changes never clear retroactively.** The item re-registers and clears at the next boundary of the new schedule.
- **Closed across a boundary:** if Obsidian was closed when a reset passed, the next launch scan clears due tracked boxes and refreshes `%% today %%` dates. Brand-new items still follow "first contact never clears".
- Manual ticking/unticking always works.

### 7. Settings

**Settings → Reset Timers**:

- **Default UTC offset** — used when a reset marker omits an offset, and for `%% today %%` and `✅` date labels. Default `+08:00`.
- **Day starts at** — times before this count as the previous day for stamps and today dates. Default `06:00`.

Change these through Obsidian's settings UI; do not hand-edit `data.json`.

### 8. State file (do not hand-edit)

`.obsidian/plugins/reset-timers/data.json`:

```json
{
  "settings": { "defaultOffset": "+08:00", "dayStart": "06:00" },
  "items": {
    "Personal/Logs/Daily & Weekly Checklist.md::Blue Archive (3am)::0": {
      "sig": "daily 03:00 +08:00",
      "at": 1797610800000,
      "checked": true
    }
  }
}
```

- Key = `<note path>::<checkbox text without its marker or stamp>::<duplicate index>`; duplicate index distinguishes identical lines in the same note.
- `sig` = canonical schedule; `at` = UTC milliseconds of the last reset boundary processed; `checked` = checkbox state last observed (drives stamps).
- `%% today %%` tokens live only in notes, including the resolved date in front of each token.
- State self-heals: renaming checkbox text, moving a line to another note, or changing its schedule starts a fresh tracking entry (no immediate untick/stamp). Removed items are pruned automatically. Deleting `data.json` is safe too (everything re-registers at the current boundary).
- Old `data.json` entries without `checked` are migrated automatically: current checkbox state becomes the baseline and no stamp is added on that first scan.

---

## Agent workflow for note edits

### Adding a new game reset

1. Open the target note and find the line.
2. Decide scope:
   - One game/item has its own time → append the marker to that **checkbox line**.
   - A whole section shares one reset (like weeklies) → put one marker on the **heading line** instead of repeating it on every item.
   - A fixed N-day cycle (seasonal rotations) → `interval <days> HH:MM [offset] <YYYY-MM-DD>` on the checkbox line, anchored to a known trigger date.
3. Write the time in 24-hour `HH:MM`. Use an explicit offset in the marker (e.g. `+08:00`).
4. If the user gives a reset in another timezone, convert carefully or keep its offset (e.g. `daily 04:00 +09:00`).
5. Preserve the existing wording, checkbox state, any `%% today %%` token (and its visible date untouched), and any `✅ DD Mon` done stamp. Append ` %% reset: <expr> %%` after a single space. If the line already ends with a stamp (`... ✅ 20 Dec`), insert the marker immediately before the stamp: `... %% reset: daily 05:00 +08:00 %% ✅ 20 Dec`. New untracked checkboxes use `- [ ]`.
6. Never put a marker or token inside frontmatter, code fences, or inline code.
7. Verify the marker has both `%%` delimiters, lowercase `reset:`, a valid frequency, a valid weekday/day (if weekly/monthly), a valid `HH:MM`, and a valid offset. Never add or change a `✅` stamp or the date in front of `%% today %%` by hand.
8. Do not edit `data.json` or `main.js` for a normal timer change. Obsidian picks up the note edit within about a second; scheduled checks run on launch, hourly on the hour, and after edits.

### Changing or removing timers

- Change a time: edit the marker text directly (e.g. `daily 03:00 +08:00` → `daily 04:00 +08:00`).
- Stop tracking one item inside a tracked heading: append ` %% reset: none %%` to that checkbox.
- Stop tracking a whole section: edit or remove the heading marker (removing it makes the section inherit any parent heading rule, if one exists).
- Keep stamps and `%% today %%` dates untouched; the plugin manages them.

### Examples

```markdown
- [ ] New Game (5am) %% reset: daily 05:00 +08:00 %%
- [ ] New Weekly Thing %% reset: weekly tue 04:00 +08:00 %%
- [ ] Monthly Shop %% reset: monthly 1 00:00 +08:00 %%
- [ ] Seasonal Raid %% reset: interval 28 10:00 +08:00 2026-12-09 %%

## New Game Weeklies %% reset: weekly mon 04:00 +08:00 %%
- [ ] Boss A
- [ ] Boss B
- [ ] Special Event (no reset) %% reset: none %%
```

Today token:

```text
Source:        ## Dailies (20 Dec%% today %%)
Reading view:  ## Dailies (20 Dec)
```

To create it, insert `%% today %%` (the plugin adds `20 Dec` in front of it).

### User-facing controls (for reference)

- Command palette: **Reset Timers: Set reset timer for checkbox at cursor**, **Reset Timers: Set reset timer for current heading**, **Reset Timers: Insert today's date token**.
- Editor right-click: **Set reset timer (checkbox)**, **Set reset timer (heading)**, **Insert today's date token**.
- The timer modal picks frequency, weekday/day of month or interval days + anchor date, time, UTC offset, and includes **Remove timer** when a marker exists. Saving/removing preserves or removes the done stamp correctly.
- Community plugins must be enabled (Restricted Mode off) for the plugin to run. After changing `main.js`, restart Obsidian or toggle the plugin off/on in **Settings → Community plugins**.

### Troubleshooting

- **Plugin doesn't act on notes:** confirm `.obsidian/community-plugins.json` contains `"reset-timers"`, Restricted Mode is off, and Obsidian was reloaded after copying files.
- **A checkbox with its own marker is ignored:** its marker is invalid (bad frequency/day/time/offset); check the developer console warning and fix the marker. Remove the own marker to fall back to its heading's rule.
- **Reset didn't apply at a non-hour time:** hourly checks run at the top of the hour; a reset with minutes past the hour applies at the next top-of-hour check. Editing the note or launching Obsidian also triggers a sync.
- **Date looks like yesterday before 06:00:** expected; **Day starts at** defaults to `06:00`, so early-morning ticks/dates belong to the previous day. Change it in **Settings → Reset Timers** if desired.
- **Stamps or dates are wrong after manual editing:** never edit stamps or the date before `%% today %%`; delete the bad stamp and re-tick, or leave the token and let the next sync rewrite it.
