'use strict';

const {
	Plugin,
	PluginSettingTab,
	Setting,
	Modal,
	Notice,
} = require('obsidian');

const DEFAULT_OFFSET = '+08:00';
const DEFAULT_DAY_START = '06:00';
const HOUR_MS = 3600000;
const HOURLY_CHECK_DELAY_MS = 500;
const SYNC_DEBOUNCE_MS = 750;

const CHECKBOX_RE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\].*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;
const MARKER_RE = /%%\s*reset\s*:\s*([^%]*?)\s*%%/i;
const MARKER_GLOBAL_RE = /\s*%%\s*reset\s*:\s*([^%]*?)\s*%%/gi;
const HAS_MARKER_RE = /%%\s*reset\s*:/i;
const HAS_TODAY_RE = /%%\s*today\s*%%/i;
const TODAY_REPLACE_RE = /(?:\b\d{1,2}[ \t]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[ \t]*)?%%[ \t]*today[ \t]*%%/gi;
const STAMP_RE = /\s*✅\s*(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|\d{4}-\d{2}-\d{2})(?=\s|$)/;
const STAMP_GLOBAL_RE = /\s*✅\s*(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|\d{4}-\d{2}-\d{2})(?=\s|$)/g;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const WEEKDAYS = {
	mon: 0, monday: 0,
	tue: 1, tues: 1, tuesday: 1,
	wed: 2, weds: 2, wednesday: 2,
	thu: 3, thur: 3, thurs: 3, thursday: 3,
	fri: 4, friday: 4,
	sat: 5, saturday: 5,
	sun: 6, sunday: 6,
};
const WEEKDAY_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_MS = 86400000;

/* ------------------------------------------------------------------ */
/* Pure helpers: parsing, time math, note scanning                     */
/* ------------------------------------------------------------------ */

function parseOffset(text) {
	if (text === null || text === undefined) return null;
	const s = String(text).trim().toUpperCase();
	if (s === 'Z' || s === 'UTC' || s === 'GMT') return 0;
	const m = /^(?:(?:UTC|GMT)\s*)?([+-])\s*(\d{1,2})(?::?(\d{2}))?$/.exec(s);
	if (!m) return null;
	const hours = Number(m[2]);
	const minutes = m[3] ? Number(m[3]) : 0;
	if (hours > 14 || minutes > 59) return null;
	const total = hours * 60 + minutes;
	if (total > 14 * 60) return null;
	return (m[1] === '-' ? -1 : 1) * total;
}

function formatOffset(minutes) {
	const sign = minutes < 0 ? '-' : '+';
	const abs = Math.abs(minutes);
	return sign + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0');
}

function parseTime(token) {
	const m = /^(\d{1,2}):(\d{2})$/.exec(token || '');
	if (!m) return null;
	const h = Number(m[1]);
	const min = Number(m[2]);
	if (h > 23 || min > 59) return null;
	return { h, min };
}

function formatTime(h, min) {
	return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

// "daily 03:00 +08:00" | "weekly mon 08:00 +08:00" | "monthly 1 00:00 +08:00" | "none"
// Returns { none: true }, { schedule }, or null when invalid.
function parseSchedule(expr, defaultOffset) {
	const tokens = String(expr === null || expr === undefined ? '' : expr)
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean);
	if (!tokens.length) return null;
	if (tokens.length === 1 && tokens[0] === 'none') return { none: true };

	const type = tokens[0];
	let i = 1;
	const schedule = { type };
	if (type === 'daily') {
		// daily HH:MM [offset]
	} else if (type === 'weekly') {
		const weekday = WEEKDAYS[tokens[i++]];
		if (weekday === undefined) return null;
		schedule.weekday = weekday;
	} else if (type === 'monthly') {
		if (!/^\d{1,2}$/.test(tokens[i] || '')) return null;
		const day = Number(tokens[i++]);
		if (day < 1 || day > 31) return null;
		schedule.day = day;
	} else if (type === 'interval') {
		// interval <days> HH:MM [offset] YYYY-MM-DD
		if (!/^\d{1,4}$/.test(tokens[i] || '')) return null;
		const days = Number(tokens[i++]);
		if (days < 1 || days > 3650) return null;
		schedule.days = days;
	} else {
		return null;
	}

	const time = parseTime(tokens[i++]);
	if (!time) return null;
	schedule.h = time.h;
	schedule.min = time.min;

	let offsetMin;
	if (i < tokens.length && !DATE_RE.test(tokens[i])) {
		offsetMin = parseOffset(tokens[i++]);
		if (offsetMin === null) return null;
	} else {
		const fallback = parseOffset(defaultOffset === undefined ? DEFAULT_OFFSET : defaultOffset);
		offsetMin = fallback === null ? 0 : fallback;
	}

	if (type === 'interval') {
		const m = DATE_RE.exec(tokens[i++] || '');
		if (!m) return null;
		const y = Number(m[1]);
		const mo = Number(m[2]);
		const d = Number(m[3]);
		const dt = new Date(Date.UTC(y, mo - 1, d));
		if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
		schedule.anchor = m[0];
	}
	if (i !== tokens.length) return null;

	schedule.offsetMin = offsetMin;
	schedule.offset = formatOffset(offsetMin);
	return { schedule };
}

function canonicalSchedule(s) {
	const hhmm = formatTime(s.h, s.min);
	if (s.type === 'daily') return `daily ${hhmm} ${s.offset}`;
	if (s.type === 'weekly') return `weekly ${WEEKDAY_NAMES[s.weekday]} ${hhmm} ${s.offset}`;
	if (s.type === 'monthly') return `monthly ${s.day} ${hhmm} ${s.offset}`;
	if (s.type === 'interval') return `interval ${s.days} ${hhmm} ${s.offset} ${s.anchor}`;
	return '';
}

function daysInMonth(year, month) {
	return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

// UTC timestamp (ms) of the latest reset boundary at or before nowMs.
function mostRecentReset(s, nowMs) {
	const local = nowMs + s.offsetMin * 60000;
	const d = new Date(local);
	const year = d.getUTCFullYear();
	const month = d.getUTCMonth();
	const date = d.getUTCDate();
	const timeMs = (s.h * 60 + s.min) * 60000;
	let boundaryLocal;

	if (s.type === 'daily') {
		boundaryLocal = Date.UTC(year, month, date) + timeMs;
		if (boundaryLocal > local) boundaryLocal -= DAY_MS;
	} else if (s.type === 'weekly') {
		const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
		const back = (dow - s.weekday + 7) % 7;
		boundaryLocal = Date.UTC(year, month, date - back) + timeMs;
		if (boundaryLocal > local) boundaryLocal -= 7 * DAY_MS;
	} else if (s.type === 'monthly') {
		// monthly: clamp to the last day of shorter months
		const day = Math.min(s.day, daysInMonth(year, month));
		boundaryLocal = Date.UTC(year, month, day) + timeMs;
		if (boundaryLocal > local) {
			const prevYear = month === 0 ? year - 1 : year;
			const prevMonth = month === 0 ? 11 : month - 1;
			const prevDay = Math.min(s.day, daysInMonth(prevYear, prevMonth));
			boundaryLocal = Date.UTC(prevYear, prevMonth, prevDay) + timeMs;
		}
	} else {
		// interval: anchor date at HH:MM in the schedule offset, then every N days
		const a = DATE_RE.exec(s.anchor || '');
		const anchorLocal = a ? Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3])) + timeMs : local;
		const stepMs = s.days * DAY_MS;
		const k = Math.max(0, Math.floor((local - anchorLocal) / stepMs));
		boundaryLocal = anchorLocal + k * stepMs;
	}
	return boundaryLocal - s.offsetMin * 60000;
}

// Day label ("20 Dec") of the user's "day" at nowMs. The day starts at cutoffMin
// minutes after local midnight, so a tick at 02:00 with a 06:00 cutoff belongs to the previous date.
// No year is included; calendar math still rolls over years correctly.
function logicalDate(nowMs, offsetMin, cutoffMin) {
	const d = new Date(nowMs + (offsetMin - cutoffMin) * 60000);
	return String(d.getUTCDate()).padStart(2, '0') + ' ' + MONTH_NAMES[d.getUTCMonth()];
}

function stripCR(line) {
	return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function extractMarker(text) {
	const m = MARKER_RE.exec(text);
	return m ? m[1].trim() : null;
}

function stripMarkers(text) {
	return String(text).replace(MARKER_GLOBAL_RE, '').replace(/\s+$/, '');
}

function extractStamp(text) {
	const m = STAMP_RE.exec(text);
	return m ? m[1] : null;
}

function stripStamps(text) {
	const s = String(text);
	const out = s.replace(STAMP_GLOBAL_RE, '');
	return out === s ? s : out.replace(/\s+$/, '');
}

function withStamp(text, date) {
	return `${stripStamps(text).replace(/\s+$/, '')} ✅ ${date}`;
}

// Replaces (or removes, when expr is null) the reset marker while keeping a done-stamp at the end.
function withMarker(text, expr) {
	if (expr === null) return stripStamps(stripMarkers(text));
	const stamp = extractStamp(text);
	const base = stripStamps(stripMarkers(text));
	return `${base} %% reset: ${expr} %%${stamp ? ` ✅ ${stamp}` : ''}`;
}

function replaceTodayInSegment(segment, label) {
	TODAY_REPLACE_RE.lastIndex = 0;
	return segment.replace(TODAY_REPLACE_RE, `${label}%% today %%`);
}

// Replaces today tokens on one line, leaving inline `code` spans untouched.
function updateTodayInLine(line, label) {
	if (!HAS_TODAY_RE.test(line)) return line;
	let out = '';
	let i = 0;
	let segStart = 0;
	let inCode = false;
	let tickLen = 0;
	while (i < line.length) {
		if (line[i] === '`') {
			let j = i;
			while (j < line.length && line[j] === '`') j++;
			const run = j - i;
			if (!inCode) {
				out += replaceTodayInSegment(line.slice(segStart, i), label);
				inCode = true;
				tickLen = run;
				segStart = i;
			} else if (run === tickLen) {
				out += line.slice(segStart, j);
				inCode = false;
				segStart = j;
			}
			i = j;
		} else {
			i++;
		}
	}
	out += inCode ? line.slice(segStart) : replaceTodayInSegment(line.slice(segStart), label);
	return out;
}

// Rewrites every %% today %% token outside frontmatter, fenced code and inline code to
// "<label>%% today %%". Files with nothing to change are returned as-is.
function applyTodayTokens(content, label) {
	if (!HAS_TODAY_RE.test(content)) return content;
	const lines = content.split('\n');
	let changed = false;

	let start = 0;
	if (lines.length && stripCR(lines[0]).replace(/^\uFEFF/, '').trim() === '---') {
		for (let j = 1; j < lines.length; j++) {
			const t = stripCR(lines[j]).trim();
			if (t === '---' || t === '...') {
				start = j + 1;
				break;
			}
		}
	}

	let inFence = false;
	let fenceChar = '';
	let fenceLen = 0;
	for (let i = start; i < lines.length; i++) {
		const raw = lines[i];
		const cr = raw.endsWith('\r') ? '\r' : '';
		const text = cr ? raw.slice(0, -1) : raw;
		const fm = FENCE_RE.exec(text);
		if (!inFence) {
			if (fm) {
				inFence = true;
				fenceChar = fm[1][0];
				fenceLen = fm[1].length;
				continue;
			}
		} else {
			if (fm && fm[1][0] === fenceChar) {
				const trimmed = text.trim();
				if (trimmed.length >= fenceLen && /^(`+|~+)$/.test(trimmed)) inFence = false;
			}
			continue;
		}
		const updated = updateTodayInLine(text, label);
		if (updated !== text) {
			lines[i] = updated + cr;
			changed = true;
		}
	}
	return changed ? lines.join('\n') : content;
}

// Scans one note and returns every managed checkbox with its effective schedule.
function analyzeFile(content, defaultOffset, warn) {
	const lines = content.split('\n');
	const items = [];
	const stack = []; // { level, rule }

	let start = 0;
	if (lines.length && stripCR(lines[0]).replace(/^\uFEFF/, '').trim() === '---') {
		for (let j = 1; j < lines.length; j++) {
			const t = stripCR(lines[j]).trim();
			if (t === '---' || t === '...') {
				start = j + 1;
				break;
			}
		}
	}

	let inFence = false;
	let fenceChar = '';
	let fenceLen = 0;

	for (let i = start; i < lines.length; i++) {
		const text = stripCR(lines[i]);
		const fm = FENCE_RE.exec(text);
		if (!inFence) {
			if (fm) {
				inFence = true;
				fenceChar = fm[1][0];
				fenceLen = fm[1].length;
				continue;
			}
		} else {
			if (fm && fm[1][0] === fenceChar) {
				const trimmed = text.trim();
				if (trimmed.length >= fenceLen && /^(`+|~+)$/.test(trimmed)) inFence = false;
			}
			continue;
		}

		const hm = HEADING_RE.exec(text);
		if (hm) {
			const level = hm[1].length;
			while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
			const inherited = stack.length ? stack[stack.length - 1].rule : null;
			const raw = extractMarker(hm[2]);
			let rule = inherited;
			if (raw !== null) {
				const parsed = parseSchedule(raw, defaultOffset);
				if (parsed && parsed.none) rule = null;
				else if (parsed && parsed.schedule) rule = parsed.schedule;
				else {
					if (warn) warn(`Invalid reset marker on heading line ${i + 1}: "${raw}"`);
					rule = inherited;
				}
			}
			stack.push({ level, rule });
			continue;
		}

		const cm = CHECKBOX_RE.exec(text);
		if (!cm) continue;

		const body = cm[3].slice(1); // everything after "]"
		const raw = extractMarker(body);
		let schedule = stack.length ? stack[stack.length - 1].rule : null;
		if (raw !== null) {
			const parsed = parseSchedule(raw, defaultOffset);
			if (parsed && parsed.none) schedule = null;
			else if (parsed && parsed.schedule) schedule = parsed.schedule;
			else {
				if (warn) warn(`Invalid reset marker on line ${i + 1}: "${raw}"`);
				schedule = null;
			}
		}
		if (!schedule) continue;

		items.push({
			line: i,
			checked: cm[2] !== ' ',
			text: stripStamps(stripMarkers(body)).replace(/\s+/g, ' ').trim(),
			stampDate: extractStamp(body),
			schedule,
		});
	}
	return { items };
}

// Applies line edits without touching anything else in the file.
// action: { line, uncheck?: boolean, stamp?: string | null }  (stamp null removes it, string sets it)
function modifyLines(content, actions) {
	const lines = content.split('\n');
	let changed = false;
	for (const action of actions) {
		const raw = lines[action.line];
		if (raw === undefined) continue;
		const cr = raw.endsWith('\r') ? '\r' : '';
		let text = cr ? raw.slice(0, -1) : raw;
		const before = text;

		if (action.uncheck) {
			const m = CHECKBOX_RE.exec(text);
			if (m && m[2] !== ' ') text = m[1] + ' ' + m[3];
		}
		if (action.stamp === null) text = stripStamps(text);
		else if (typeof action.stamp === 'string') text = withStamp(text, action.stamp);

		if (text !== before) {
			lines[action.line] = text + cr;
			changed = true;
		}
	}
	return changed ? lines.join('\n') : content;
}

// Convenience wrapper: unchecks the given 0-based line numbers and removes their done-stamps.
function uncheckLines(content, lineNumbers) {
	return modifyLines(
		content,
		lineNumbers.map((line) => ({ line, uncheck: true, stamp: null }))
	);
}

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

class ResetTimersPlugin extends Plugin {
	async onload() {
		const loaded = (await this.loadData()) || {};
		this.settings = Object.assign(
			{ defaultOffset: DEFAULT_OFFSET, dayStart: DEFAULT_DAY_START },
			loaded.settings || {}
		);
		if (parseOffset(this.settings.defaultOffset) === null) this.settings.defaultOffset = DEFAULT_OFFSET;
		if (parseTime(this.settings.dayStart) === null) this.settings.dayStart = DEFAULT_DAY_START;
		this.items = loaded.items && typeof loaded.items === 'object' ? loaded.items : {};

		this._syncing = false;
		this._again = false;
		this._timer = null;
		this._hourTimer = null;
		this._warned = new Set();

		this.addCommand({
			id: 'set-checkbox-reset',
			name: 'Set reset timer for checkbox at cursor',
			editorCallback: (editor, view) => this.openTimerModal(editor, view, 'line'),
		});
		this.addCommand({
			id: 'set-heading-reset',
			name: 'Set reset timer for current heading',
			editorCallback: (editor, view) => this.openTimerModal(editor, view, 'heading'),
		});
		this.addCommand({
			id: 'insert-today-token',
			name: "Insert today's date token",
			editorCallback: (editor) => this.insertTodayToken(editor),
		});
		this.addSettingTab(new ResetTimersSettingTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on('editor-menu', (menu, editor, view) => {
				menu.addItem((item) =>
					item
						.setTitle('Set reset timer (checkbox)')
						.setIcon('alarm-clock')
						.onClick(() => this.openTimerModal(editor, view, 'line'))
				);
				menu.addItem((item) =>
					item
						.setTitle('Set reset timer (heading)')
						.setIcon('calendar-clock')
						.onClick(() => this.openTimerModal(editor, view, 'heading'))
				);
				menu.addItem((item) =>
					item
						.setTitle("Insert today's date token")
						.setIcon('calendar')
						.onClick(() => this.insertTodayToken(editor))
				);
			})
		);

		const onChange = () => this.scheduleSync();
		this.registerEvent(this.app.vault.on('modify', onChange));
		this.registerEvent(this.app.vault.on('create', onChange));
		this.registerEvent(this.app.vault.on('delete', onChange));
		this.registerEvent(this.app.vault.on('rename', onChange));

		// Check on launch, then at the top of every local hour (resets are on the hour).
		this.app.workspace.onLayoutReady(() => this.sync());
		this.scheduleHourlyCheck();
	}

	onunload() {
		if (this._timer !== null) {
			window.clearTimeout(this._timer);
			this._timer = null;
		}
		if (this._hourTimer !== null) {
			window.clearTimeout(this._hourTimer);
			this._hourTimer = null;
		}
	}

	async saveSettings() {
		await this.saveData({ settings: this.settings, items: this.items });
	}

	// Checks at the first moment of each new hour in the default offset's local time.
	scheduleHourlyCheck() {
		if (this._hourTimer !== null) window.clearTimeout(this._hourTimer);
		const offsetMin = parseOffset(this.settings.defaultOffset);
		const offsetMs = (offsetMin === null ? 0 : offsetMin) * 60000;
		const local = Date.now() + offsetMs;
		const nextLocalHour = Math.floor(local / HOUR_MS) * HOUR_MS + HOUR_MS;
		const delay = Math.max(1000, nextLocalHour - local + HOURLY_CHECK_DELAY_MS);
		this._hourTimer = window.setTimeout(() => {
			this._hourTimer = null;
			this.sync();
			this.scheduleHourlyCheck();
		}, delay);
	}

	scheduleSync() {
		if (this._timer !== null) window.clearTimeout(this._timer);
		this._timer = window.setTimeout(() => {
			this._timer = null;
			this.sync();
		}, SYNC_DEBOUNCE_MS);
	}

	warnOnce(message) {
		if (this._warned.has(message)) return;
		this._warned.add(message);
		console.warn('[reset-timers] ' + message);
	}

	todayLabel(nowMs) {
		const offsetMin = parseOffset(this.settings.defaultOffset);
		const cutoff = parseTime(this.settings.dayStart) || { h: 6, min: 0 };
		return logicalDate(nowMs, offsetMin === null ? 0 : offsetMin, cutoff.h * 60 + cutoff.min);
	}

	insertTodayToken(editor) {
		editor.replaceSelection(`${this.todayLabel(Date.now())}%% today %%`);
		this.scheduleSync();
	}

	async sync() {
		if (this._syncing) {
			this._again = true;
			return;
		}
		this._syncing = true;
		let changed = false;
		try {
			const now = Date.now();
			const today = this.todayLabel(now);
			const files = this.app.vault.getMarkdownFiles();
			const seen = new Set();

			for (const file of files) {
				const content = await this.app.vault.cachedRead(file);
				const hasMarkers = HAS_MARKER_RE.test(content);
				const hasToday = HAS_TODAY_RE.test(content);
				if (!hasMarkers && !hasToday) continue;

				const actions = [];
				const counts = new Map();
				const pending = [];

				if (hasMarkers) {
					const analysis = analyzeFile(content, this.settings.defaultOffset, (msg) =>
						this.warnOnce(`${file.path}: ${msg}`)
					);

					for (const item of analysis.items) {
						const n = counts.get(item.text) || 0;
						counts.set(item.text, n + 1);
						const key = `${file.path}::${item.text}::${n}`;
						seen.add(key);

						const sig = canonicalSchedule(item.schedule);
						const boundary = mostRecentReset(item.schedule, now);
						const state = Object.prototype.hasOwnProperty.call(this.items, key) ? this.items[key] : null;

						if (!state || state.sig !== sig) {
							// New item or changed schedule: start tracking from now, never clear or stamp retroactively.
							pending.push({ key, sig, at: boundary, checked: item.checked });
							continue;
						}

						// Older state entries had no "checked" flag: treat the current checkbox state as baseline.
						const hasCheckedFlag = typeof state.checked === 'boolean';
						const wasChecked = hasCheckedFlag ? state.checked : item.checked;
						const willReset = item.checked && boundary > state.at;

						if (willReset) {
							actions.push({ line: item.line, uncheck: true, stamp: null });
						} else if (item.checked && !wasChecked) {
							// Freshly ticked: add a done date unless one is already there.
							if (!item.stampDate) actions.push({ line: item.line, stamp: today });
						} else if (!item.checked && item.stampDate) {
							// Unticked by hand: clear the leftover done date.
							actions.push({ line: item.line, stamp: null });
						}

						const nextChecked = willReset ? false : item.checked;
						if (state.at !== boundary || !hasCheckedFlag || state.checked !== nextChecked) {
							pending.push({ key, sig, at: boundary, checked: nextChecked });
						}
					}
				}

				const todayChanged = hasToday && applyTodayTokens(content, today) !== content;
				if (actions.length || todayChanged) {
					try {
						await this.app.vault.process(file, (data) => {
							const next = actions.length ? modifyLines(data, actions) : data;
							return applyTodayTokens(next, today);
						});
					} catch (err) {
						console.error(`[reset-timers] Could not update ${file.path}`, err);
						continue;
					}
				}

				for (const u of pending) {
					const prev = this.items[u.key];
					if (
						!prev ||
						prev.sig !== u.sig ||
						prev.at !== u.at ||
						prev.checked !== u.checked
					) {
						this.items[u.key] = { sig: u.sig, at: u.at, checked: u.checked };
						changed = true;
					}
				}
			}

			for (const key of Object.keys(this.items)) {
				if (!seen.has(key)) {
					delete this.items[key];
					changed = true;
				}
			}

			if (changed) await this.saveSettings();
		} catch (err) {
			console.error('[reset-timers] Sync failed', err);
		} finally {
			this._syncing = false;
		}
		if (this._again) {
			this._again = false;
			this.scheduleSync();
		}
	}

	openTimerModal(editor, view, scope) {
		const file = view && view.file;
		if (!file) return;
		const cursor = editor.getCursor();
		let lineNo;

		if (scope === 'line') {
			lineNo = cursor.line;
			if (!CHECKBOX_RE.test(stripCR(editor.getLine(lineNo)))) {
				new Notice('Reset Timers: put the cursor on a checkbox line first.');
				return;
			}
		} else {
			const cache = this.app.metadataCache.getFileCache(file);
			const headings = (cache && cache.headings) || [];
			let best = null;
			for (const h of headings) {
				const startLine = h.position.start.line;
				if (startLine <= cursor.line && (!best || startLine > best.position.start.line)) best = h;
			}
			if (!best) {
				new Notice('Reset Timers: no heading above the cursor.');
				return;
			}
			lineNo = best.position.start.line;
		}

		const current = stripCR(editor.getLine(lineNo));
		const existingRaw = extractMarker(current);
		let initial = null;
		if (existingRaw !== null) {
			const parsed = parseSchedule(existingRaw, this.settings.defaultOffset);
			if (parsed && parsed.schedule) initial = parsed.schedule;
		}

		new ResetTimerModal(this.app, {
			defaultOffset: this.settings.defaultOffset,
			initial,
			hasMarker: existingRaw !== null,
			onSubmit: (expr) => {
				const line = editor.getLine(lineNo);
				editor.setLine(lineNo, withMarker(stripCR(line), expr));
				this.scheduleSync();
			},
		}).open();
	}
}

/* ------------------------------------------------------------------ */
/* Modal: insert / edit / remove a timer                               */
/* ------------------------------------------------------------------ */

class ResetTimerModal extends Modal {
	constructor(app, opts) {
		super(app);
		this.opts = opts;
		this.freq = 'daily';
		this.day = '';
		this.days = '28';
		this.anchor = '';
		this.time = '03:00';
		this.offset = opts.defaultOffset;

		const s = opts.initial;
		if (s) {
			this.freq = s.type;
			if (s.type === 'weekly') this.day = WEEKDAY_NAMES[s.weekday];
			else if (s.type === 'monthly') this.day = String(s.day);
			else if (s.type === 'interval') {
				this.days = String(s.days);
				this.anchor = s.anchor;
			}
			this.time = formatTime(s.h, s.min);
			this.offset = s.offset;
		}
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		this.titleEl.setText('Reset timer');
		contentEl.createEl('p', {
			text: 'The checkbox is unchecked automatically the next time this reset passes.',
			cls: 'setting-item-description',
		});

		new Setting(contentEl).setName('Frequency').addDropdown((dd) => {
			dd.addOptions({ daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', interval: 'Interval (every N days)' });
			dd.setValue(this.freq);
			dd.onChange((value) => {
				this.freq = value;
				if (value === 'weekly' && !/^[a-z]{3}$/.test(this.day)) this.day = 'mon';
				if (value === 'monthly' && !/^\d{1,2}$/.test(this.day)) this.day = '1';
				this.renderDay();
			});
		});

		this.daySetting = new Setting(contentEl).setName('Day');

		this.daysSetting = new Setting(contentEl)
			.setName('Interval')
			.setDesc('Repeat every N days, counted from the anchor date.')
			.addText((text) => {
				text.inputEl.type = 'number';
				text.inputEl.min = '1';
				text.inputEl.max = '3650';
				text.setValue(this.days);
				text.onChange((value) => {
					this.days = value;
				});
			});

		this.anchorSetting = new Setting(contentEl)
			.setName('Anchor date')
			.setDesc('First trigger: the anchor date at the time above.')
			.addText((text) => {
				this.anchorInput = text;
				text.inputEl.type = 'date';
				text.setValue(this.anchor);
				text.onChange((value) => {
					this.anchor = value;
				});
			});

		new Setting(contentEl).setName('Time').setDesc('24-hour clock (HH:MM).').addText((text) => {
			text.inputEl.type = 'time';
			text.setValue(this.time);
			text.onChange((value) => {
				this.time = value;
			});
		});

		new Setting(contentEl)
			.setName('UTC offset')
			.setDesc('Fixed offset, e.g. +08:00.')
			.addText((text) => {
				text.setPlaceholder('+08:00');
				text.setValue(this.offset);
				text.onChange((value) => {
					this.offset = value;
				});
			});

		this.renderDay();

		const buttons = new Setting(contentEl);
		if (this.opts.hasMarker) {
			buttons.addButton((btn) =>
				btn
					.setButtonText('Remove timer')
					.setWarning()
					.onClick(() => {
						this.close();
						this.opts.onSubmit(null);
					})
			);
		}
		buttons.addButton((btn) => btn.setButtonText('Save').setCta().onClick(() => this.submit()));
		buttons.addButton((btn) => btn.setButtonText('Cancel').onClick(() => this.close()));
	}

	renderDay() {
		const isInterval = this.freq === 'interval';
		if (this.daysSetting) this.daysSetting.settingEl.style.display = isInterval ? '' : 'none';
		if (this.anchorSetting) this.anchorSetting.settingEl.style.display = isInterval ? '' : 'none';

		const setting = this.daySetting;
		if (!setting) return;
		setting.controlEl.empty();

		if (isInterval) {
			setting.settingEl.style.display = 'none';
			if (!this.anchor) {
				const offsetMin = parseOffset(this.offset);
				const d = new Date(Date.now() + (offsetMin === null ? 0 : offsetMin) * 60000);
				this.anchor = d.toISOString().slice(0, 10);
				if (this.anchorInput) this.anchorInput.setValue(this.anchor);
			}
			return;
		}

		if (this.freq === 'daily') {
			setting.settingEl.style.display = 'none';
			return;
		}
		setting.settingEl.style.display = '';
		setting.setName(this.freq === 'weekly' ? 'Weekday' : 'Day of month');

		const select = setting.controlEl.createEl('select', { cls: 'dropdown' });
		if (this.freq === 'weekly') {
			if (!/^[a-z]{3}$/.test(this.day)) this.day = 'mon';
			WEEKDAY_NAMES.forEach((value, index) => {
				const option = select.createEl('option', { text: WEEKDAY_LABELS[index], value });
				if (value === this.day) option.selected = true;
			});
		} else {
			if (!/^\d{1,2}$/.test(this.day)) this.day = '1';
			for (let d = 1; d <= 31; d++) {
				const option = select.createEl('option', {
					text: d === 31 ? '31 (or last day of shorter months)' : String(d),
					value: String(d),
				});
				if (String(d) === this.day) option.selected = true;
			}
		}
		select.addEventListener('change', () => {
			this.day = select.value;
		});
	}

	submit() {
		if (!parseTime(this.time)) {
			new Notice('Reset Timers: enter a valid time as HH:MM.');
			return;
		}
		const offsetMin = parseOffset(this.offset);
		if (offsetMin === null) {
			new Notice('Reset Timers: enter a valid UTC offset, e.g. +08:00.');
			return;
		}
		const parts = [this.freq];
		if (this.freq === 'weekly' || this.freq === 'monthly') parts.push(this.day);
		if (this.freq === 'interval') {
			const days = Number(this.days);
			if (!/^\d{1,4}$/.test(String(this.days).trim()) || days < 1 || days > 3650) {
				new Notice('Reset Timers: the interval must be 1-3650 days.');
				return;
			}
			if (!DATE_RE.test(this.anchor)) {
				new Notice('Reset Timers: pick an anchor date.');
				return;
			}
			parts.push(String(days), this.time, formatOffset(offsetMin), this.anchor);
		} else {
			parts.push(this.time, formatOffset(offsetMin));
		}
		const parsed = parseSchedule(parts.join(' '), this.opts.defaultOffset);
		if (!parsed || !parsed.schedule) {
			new Notice('Reset Timers: could not read that schedule.');
			return;
		}
		this.close();
		this.opts.onSubmit(canonicalSchedule(parsed.schedule));
	}

	onClose() {
		this.contentEl.empty();
	}
}

/* ------------------------------------------------------------------ */
/* Settings tab                                                        */
/* ------------------------------------------------------------------ */

class ResetTimersSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Default UTC offset')
			.setDesc('Used when a reset marker has no offset of its own, and for ✅ and today dates. Example: +08:00.')
			.addText((text) => {
				text
					.setPlaceholder(DEFAULT_OFFSET)
					.setValue(this.plugin.settings.defaultOffset)
					.onChange(async (value) => {
						const minutes = parseOffset(value);
						if (minutes === null) return;
						const formatted = formatOffset(minutes);
						if (formatted === this.plugin.settings.defaultOffset) return;
						this.plugin.settings.defaultOffset = formatted;
						await this.plugin.saveSettings();
						this.plugin.sync();
						this.plugin.scheduleHourlyCheck();
					});
			});

		new Setting(containerEl)
			.setName('Day starts at')
			.setDesc('Times before this count as the previous day for ✅ stamps and dates. Default: 06:00.')
			.addText((text) => {
				text.inputEl.type = 'time';
				text
					.setValue(this.plugin.settings.dayStart)
					.onChange(async (value) => {
						const parsed = parseTime(value);
						if (!parsed) return;
						const formatted = formatTime(parsed.h, parsed.min);
						if (formatted === this.plugin.settings.dayStart) return;
						this.plugin.settings.dayStart = formatted;
						await this.plugin.saveSettings();
					});
			});

		const help = containerEl.createEl('div', { cls: 'setting-item-description' });
		help.createEl('p', { text: 'Markers live in your notes and are hidden in reading view:' });
		help.createEl('pre').createEl('code', {
			text: [
				'%% reset: daily 03:00 +08:00 %%',
				'%% reset: weekly mon 08:00 +08:00 %%',
				'%% reset: monthly 1 00:00 +08:00 %%',
				'%% reset: interval 28 10:00 +08:00 2026-12-09 %%',
				'%% reset: none %%',
				'%% today %%',
			].join('\n'),
		});
		help.createEl('p', {
			text: 'Put %% today %% anywhere in a note (outside frontmatter, code blocks and inline code) to show today\'s date. The plugin writes the date in front of it, e.g. 20 Dec%% today %%, which reads as 20 Dec. It updates automatically when the day changes.',
		});
		help.createEl('p', {
			text: 'Ticking a tracked checkbox adds a visible ✅ 20 Dec date (the day it was ticked). It is removed automatically when the box unchecks or resets, so a date from before today tells you the tick is from yesterday.',
		});
	}
}

ResetTimersPlugin._internals = {
	parseOffset,
	formatOffset,
	parseTime,
	formatTime,
	parseSchedule,
	canonicalSchedule,
	mostRecentReset,
	logicalDate,
	extractMarker,
	stripMarkers,
	extractStamp,
	stripStamps,
	withStamp,
	withMarker,
	applyTodayTokens,
	analyzeFile,
	modifyLines,
	uncheckLines,
};

module.exports = ResetTimersPlugin;
