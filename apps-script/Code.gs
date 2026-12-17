/**
 * HHBC Christmas Leaderboard: Google Apps Script backend.
 *
 * Run it as its OWN Apps Script project (script.google.com → New project), so it
 * can't clash with any script already attached to the club sheet:
 *   1. Project Settings → Script properties → add SHEET_URL = the club sheet's URL
 *      (so you can paste in a new version of this file without re-editing it).
 *   2. Run setupLeaderboard() once (creates the two tabs, asks for permission).
 *   3. Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 *   4. Copy the /exec URL into the site's config.js.
 *
 * It only ever reads/writes the two tabs named below; nothing else in the
 * spreadsheet is touched.
 */

// Optional: the club sheet URL. Better: set it as the SHEET_URL Script property (see above),
// so pasting in a new version of this file doesn't need editing.
const SHEET_URL = '';

const ROSTER_TAB = 'Xmas Roster';
const LOG_TAB = 'Xmas Log';
const TZ = 'Europe/London';

const CHALLENGE = {
  title: 'HHBC Christmas Leaderboard',
  start: '2026-12-06', // after Christmas Head
  end: '2027-01-16',   // start of the Lent trial period
  earliest: '2026-12-06', // sessions can be backdated to this date, but no earlier
};

const SQUADS = ['Novice Men', 'Senior Men', 'Novice Women', 'Senior Women'];

// Score = erg-equivalent metres. Club UT2 conversion: running ×2, cycling ÷2.
// unit 'm' → amount is metres; unit 'min' → amount is minutes.
const ACTIVITIES = [
  { id: 'water', label: 'Water (on the river)', emoji: '🛶', unit: 'm',   factor: 1 },
  { id: 'erg',   label: 'Erg',                  emoji: '🚣', unit: 'm',   factor: 1 },
  { id: 'run',   label: 'Run',                  emoji: '🏃', unit: 'm',   factor: 2 },
  { id: 'bike',  label: 'Bike / Watt bike',     emoji: '🚴', unit: 'm',   factor: 0.5 },
  { id: 'swim',  label: 'Swim',                 emoji: '🏊', unit: 'm',   factor: 4 },
  { id: 'gym',   label: 'Gym / Circuits / HIIT', emoji: '🏋️', unit: 'min', factor: 150 },
  { id: 'mobility', label: 'Yoga / Pilates / Mobility', emoji: '🧘', unit: 'min', factor: 50 },
  // Time on the slopes, lifts and queues included: half the gym rate (2 h ≈ 9 erg km).
  { id: 'ski',   label: 'Skiing / Snowboarding', emoji: '⛷️', unit: 'min', factor: 75 },
];

const CACHE_KEY = 'xmas-data-v1';
const CACHE_SECONDS = 300; // rebuilt on every add/delete; captains' direct sheet edits show within 5 min

const LIMITS = { m: 100000, min: 600 }; // max per single session
const LOG_HEADERS = ['ID', 'Logged at', 'Date', 'Name', 'Squad', 'Activity', 'Amount', 'Unit', 'Minutes', 'Points (erg m)', 'Note', 'Token'];

/** Run once from the editor: creates the two tabs (if missing) and authorises the script. */
function setupLeaderboard() {
  const ss = ss_();
  let roster = ss.getSheetByName(ROSTER_TAB);
  if (!roster) {
    roster = ss.insertSheet(ROSTER_TAB);
    roster.getRange(1, 1, 1, 2).setValues([['Name', 'Squad']]).setFontWeight('bold');
    roster.setFrozenRows(1);
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(SQUADS, true).build();
    roster.getRange('B2:B500').setDataValidation(rule);
    roster.setColumnWidth(1, 220);
  }
  let log = ss.getSheetByName(LOG_TAB);
  if (!log) {
    log = ss.insertSheet(LOG_TAB);
    log.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]).setFontWeight('bold');
    log.setFrozenRows(1);
    log.getRange('C:C').setNumberFormat('@'); // keep dates as plain yyyy-mm-dd text
    log.hideColumns(LOG_HEADERS.length);       // hide Token column
  }
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'data';
    if (action !== 'data') return json_({ ok: false, error: 'Unknown action' });
    return ContentService.createTextOutput(cachedData_()).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'The leaderboard is busy. Please try again in a moment.' });
  }
}

function doPost(e) {
  try {
    let body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (err) {
      return json_({ ok: false, error: 'Bad request' });
    }
    const code = clubCode_();
    if (code && String(body.code || '').trim().toLowerCase() !== code.toLowerCase()) {
      return json_({ ok: false, error: 'Wrong club code', badCode: true });
    }
    // appendRow is atomic, so adding needs no lock (a lock here jammed under load).
    if (body.action === 'add') return json_(addEntry_(body));
    if (body.action === 'delete') return json_(deleteEntry_(body));
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'The leaderboard is busy. Please try again in a moment.' });
  }
}

function addEntry_(b) {
  const rosterMap = {};
  readRoster_().forEach(r => { rosterMap[r.name] = r.squad; });
  const name = String(b.name || '').trim();
  if (!rosterMap[name]) return { ok: false, error: 'Pick your name from the list' };

  const act = ACTIVITIES.find(a => a.id === b.activity);
  if (!act) return { ok: false, error: 'Unknown activity' };

  const date = String(b.date || '');
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Bad date' };
  // Backdating is allowed back to CHALLENGE.earliest; future dates and dates after the end are rejected.
  if (date < CHALLENGE.earliest) return { ok: false, error: 'Sessions can only be backdated to ' + CHALLENGE.earliest };
  if (date > CHALLENGE.end) return { ok: false, error: 'The challenge ended on ' + CHALLENGE.end };
  if (date > today) return { ok: false, error: "You can't log training in the future!" };

  const amount = Math.round(Number(b.amount));
  if (!(amount > 0) || amount > LIMITS[act.unit]) {
    return { ok: false, error: act.unit === 'm' ? 'Distance must be 1–100,000 m' : 'Minutes must be 1–600' };
  }
  let minutes = act.unit === 'min' ? amount : Math.round(Number(b.minutes) || 0);
  if (minutes < 0 || minutes > 600) minutes = 0;

  const note = safeText_(String(b.note || '').slice(0, 140));
  const points = Math.round(amount * act.factor);
  const id = Utilities.getUuid().slice(0, 8);
  const token = Utilities.getUuid();

  const sheet = logSheet_();
  sheet.appendRow([id, new Date(), date, name, rosterMap[name], act.id, amount, act.unit, minutes, points, note, token]);
  rebuildCache_();
  return { ok: true, entry: { id, date, name, squad: rosterMap[name], activity: act.id, amount, unit: act.unit, minutes, points, note }, token };
}

function deleteEntry_(b) {
  // Deleting shifts rows, so take a short lock and re-check the row just before deleting.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'The leaderboard is busy. Please try again in a moment.' };
  try {
    const sheet = logSheet_();
    const ids = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();
    for (let i = ids.length - 1; i >= 1; i--) {
      if (String(ids[i][0]) !== String(b.id)) continue;
      const row = sheet.getRange(i + 1, 1, 1, LOG_HEADERS.length).getValues()[0];
      if (String(row[0]) !== String(b.id)) return { ok: false, error: 'The leaderboard is busy. Please try again in a moment.' };
      if (!b.token || String(row[11]) !== String(b.token)) return { ok: false, error: 'You can only delete entries made on this device' };
      sheet.deleteRow(i + 1);
      rebuildCache_();
      return { ok: true };
    }
    return { ok: false, error: 'Entry not found' };
  } finally {
    lock.releaseLock();
  }
}

function readRoster_() {
  const sheet = ss_().getSheetByName(ROSTER_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues()
    .map(r => ({ name: String(r[0]).trim(), squad: String(r[1]).trim() }))
    .filter(r => r.name && SQUADS.indexOf(r.squad) !== -1);
}

function readEntries_() {
  const sheet = ss_().getSheetByName(LOG_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, LOG_HEADERS.length).getValues()
    .filter(r => r[0] && r[3])
    .map(r => ({
      id: String(r[0]),
      loggedAt: r[1] instanceof Date ? r[1].toISOString() : String(r[1]),
      date: r[2] instanceof Date ? Utilities.formatDate(r[2], TZ, 'yyyy-MM-dd') : String(r[2]),
      name: String(r[3]),
      squad: String(r[4]),
      activity: String(r[5]),
      amount: Number(r[6]) || 0,
      unit: String(r[7]),
      minutes: Number(r[8]) || 0,
      points: Number(r[9]) || 0,
      note: String(r[10] || ''),
    }));
}

function logSheet_() {
  let sheet = ss_().getSheetByName(LOG_TAB);
  if (!sheet) { setupLeaderboard(); sheet = ss_().getSheetByName(LOG_TAB); }
  return sheet;
}

/** The club sheet: opened by URL in a standalone project, or the bound sheet if pasted into one. */
let ssCache_ = null;
function ss_() {
  if (ssCache_) return ssCache_; // open the (large) club sheet once per request
  const url = SHEET_URL || PropertiesService.getScriptProperties().getProperty('SHEET_URL');
  if (url) return (ssCache_ = SpreadsheetApp.openByUrl(url));
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('Set SHEET_URL at the top of the script to the club sheet URL');
  return (ssCache_ = active);
}

// ---------- cache: serves the leaderboard without opening the big club sheet ----------
function buildData_() {
  return JSON.stringify({
    ok: true,
    challenge: CHALLENGE,
    squads: SQUADS,
    activities: ACTIVITIES,
    needsCode: !!clubCode_(),
    roster: readRoster_(),
    entries: readEntries_(),
    generatedAt: new Date().toISOString(),
  });
}

function cachedData_() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(CACHE_KEY));
  if (n > 0) {
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(CACHE_KEY + '_' + i);
    const parts = cache.getAll(keys);
    if (keys.every(k => parts[k] != null)) return keys.map(k => parts[k]).join('');
  }
  return rebuildCache_();
}

/** Cache values are capped at 100 KB, so store the JSON in chunks. */
function rebuildCache_() {
  const text = buildData_();
  try {
    const cache = CacheService.getScriptCache();
    const size = 25000; // characters; ≤ 100 KB even if every character is 4 bytes
    const chunks = {};
    let n = 0;
    for (let i = 0; i < text.length; i += size) chunks[CACHE_KEY + '_' + (n++)] = text.slice(i, i + size);
    cache.putAll(chunks, CACHE_SECONDS);
    cache.put(CACHE_KEY, String(n), CACHE_SECONDS);
  } catch (err) {
    console.error(err); // caching is best-effort
  }
  return text;
}

/** Optional: set a Script Property CLUB_CODE (Project Settings → Script properties) to require a code. */
function clubCode_() {
  return String(PropertiesService.getScriptProperties().getProperty('CLUB_CODE') || '').trim();
}

/** Stop notes being interpreted as spreadsheet formulas. */
function safeText_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
