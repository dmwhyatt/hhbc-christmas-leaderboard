(() => {
  'use strict';

  const API = String((window.HHBC_CONFIG || {}).API_URL || '').trim();
  const params = new URLSearchParams(location.search);
  const DEMO = !API || params.has('demo');

  const SQUAD_KEY = { 'Novice Men': 'nm', 'Senior Men': 'sm', 'Novice Women': 'nw', 'Senior Women': 'sw' };
  const LS = { code: 'hhbc-xmas-code', mine: 'hhbc-xmas-mine', name: 'hhbc-xmas-name', cache: 'hhbc-xmas-cache-v1', about: 'hhbc-xmas-about-seen-v1' };

  const state = { data: null, filter: 'All', busy: false };
  const $ = (id) => document.getElementById(id);

  // ---------- helpers ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style') n.style.cssText = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : String(kid));
    return n;
  }
  const nf0 = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const km = (m) => nf1.format(m / 1000);
  const int = (n) => nf0.format(n);
  const todayLondon = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const asDate = (iso) => new Date(iso + 'T12:00:00Z');
  const fmtDay = (iso) => asDate(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const fmtShort = (iso) => asDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / 86400000);
  const sq = (s) => SQUAD_KEY[s] || '';
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
  const actById = (id) => (state.data.activities.find((a) => a.id === id) || { label: id, emoji: '🏅', unit: 'm', factor: 1 });
  const describe = (e) => {
    const a = actById(e.activity);
    return a.unit === 'm' ? `${int(e.amount)} m ${a.label.toLowerCase()}` : `${int(e.amount)} min ${a.label.toLowerCase()}`;
  };
  const mine = () => { try { return JSON.parse(localStorage.getItem(LS.mine) || '{}'); } catch { return {}; } };
  const saveMine = (m) => localStorage.setItem(LS.mine, JSON.stringify(m));

  // ---------- API ----------
  async function apiGet() {
    if (DEMO) return demo.get();
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(API + (API.includes('?') ? '&' : '?') + 'action=data&t=' + Date.now(), { signal: ctrl.signal, redirect: 'follow' });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Could not load leaderboard');
      return json;
    } finally { clearTimeout(t); }
  }
  async function apiPost(body) {
    if (DEMO) return demo.post(body);
    // No Content-Type header → sent as text/plain, which Apps Script accepts without a CORS preflight.
    const res = await fetch(API, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
    const text = await res.text();
    try { return JSON.parse(text); } catch { return { ok: false, error: 'The leaderboard had a problem saving that. Please try again in a moment.' }; }
  }

  // ---------- aggregate ----------
  function aggregate() {
    const d = state.data;
    const people = new Map();
    for (const r of d.roster) people.set(r.name, { name: r.name, squad: r.squad, points: 0, sessions: 0, minutes: 0, days: new Set(), acts: new Set(), byAct: {}, best: null });
    for (const e of d.entries) {
      let p = people.get(e.name);
      if (!p) { p = { name: e.name, squad: e.squad, points: 0, sessions: 0, minutes: 0, days: new Set(), acts: new Set(), byAct: {}, best: null }; people.set(e.name, p); }
      p.points += e.points; p.sessions += 1; p.minutes += e.minutes || 0;
      p.days.add(e.date); p.acts.add(e.activity);
      p.byAct[e.activity] = (p.byAct[e.activity] || 0) + e.amount;
      if (!p.best || e.points > p.best.points) p.best = e;
    }
    return [...people.values()];
  }
  function ranked(list, key) {
    const sorted = [...list].sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name));
    let rank = 0, prev = null;
    return sorted.map((x, i) => { const v = key(x); if (v !== prev) { rank = i + 1; prev = v; } return { ...x, rank }; });
  }

  // ---------- render ----------
  function render() {
    if (!state.data) return;
    const people = aggregate();
    renderHeader();
    renderTiles(people);
    renderBoard(people);
    renderSquads(people);
    renderAwards(people);
    renderFeed();
    renderRates();
    $('updated').textContent = (DEMO ? 'Demo data · ' : '') + 'Updated ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  function renderHeader() {
    const c = state.data.challenge;
    $('sub').textContent = `Erg-equivalent metres · ${fmtShort(c.start)} – ${fmtShort(c.end)} ${c.end.slice(0, 4)}`;
    $('about-start').textContent = fmtShort(c.start);
    document.querySelectorAll('.about-start-2').forEach((n) => { n.textContent = fmtShort(c.earliest || c.start); });
    $('about-end').textContent = fmtShort(c.end);
    const today = todayLondon();
    const chips = [];
    const xmas = today.slice(0, 4) + '-12-25';
    if (today < c.start) chips.push(['Starts in', `${daysBetween(today, c.start)} days`]);
    else if (today > c.end) chips.push(['Challenge over', 'final results 🏆']);
    else {
      const left = daysBetween(today, c.end) + 1;
      chips.push([`${left === 1 ? 'Last day' : left + ' days left'}`, `ends ${fmtShort(c.end)}`]);
      if (today < xmas) { const s = daysBetween(today, xmas); chips.push([`${s} sleep${s === 1 ? '' : 's'}`, 'till Christmas 🎁']); }
      else if (today === xmas) chips.push(['Merry Christmas!', '🎅']);
    }
    $('countdown').replaceChildren(...chips.map(([a, b]) => el('span', { class: 'chip' }, el('strong', { text: a }), ' ' + b)));
  }

  function renderTiles(people) {
    const d = state.data;
    const total = d.entries.reduce((s, e) => s + e.points, 0);
    const today = todayLondon();
    const todayPts = d.entries.filter((e) => e.date === today).reduce((s, e) => s + e.points, 0);
    const active = people.filter((p) => p.sessions > 0).length;
    const tile = (label, value, unit) => el('div', { class: 'tile' }, el('div', { class: 'label', text: label }), el('div', { class: 'value' }, value, unit ? el('small', { text: ' ' + unit }) : null));
    $('tiles').replaceChildren(
      tile('Club total', km(total), 'erg km'),
      tile('Sessions logged', int(d.entries.length)),
      tile('Rowers training', String(active), `/ ${d.roster.length}`),
      tile('Logged for today', km(todayPts), 'erg km'),
    );
  }

  function renderBoard(people) {
    const squads = ['All', ...state.data.squads];
    $('squad-filter').replaceChildren(...squads.map((s) => el('button', {
      type: 'button', class: 'filter', 'aria-pressed': String(state.filter === s),
      onclick: () => { state.filter = s; render(); },
    }, s)));
    const pool = people.filter((p) => state.filter === 'All' || p.squad === state.filter);
    const list = ranked(pool.filter((p) => p.points > 0), (p) => p.points);
    const max = list.length ? list[0].points : 1;
    const board = $('board');
    if (!list.length) {
      board.replaceChildren(el('li', { class: 'empty' }, 'No training logged yet. Be the first on the board! 🎄'));
      return;
    }
    const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : String(r));
    const rows = list.map((p) => el('li', { class: 'row' + (p.rank <= 3 ? ' top' + p.rank : '') },
      el('div', { class: 'rank', 'aria-label': 'Rank ' + p.rank }, medal(p.rank)),
      el('div', { class: 'who' },
        el('div', { class: 'name', text: p.name }),
        el('div', { class: 'meta' },
          state.filter === 'All' ? el('span', { class: 'tag ' + sq(p.squad), text: p.squad }) : null,
          el('span', { text: `${p.sessions} session${p.sessions === 1 ? '' : 's'}` }),
          p.minutes ? el('span', { text: dur(p.minutes) }) : null,
          el('span', { 'aria-hidden': 'true', text: [...p.acts].map((a) => actById(a).emoji).join('') }),
        ),
      ),
      el('div', { class: 'score' }, el('div', { class: 'km', text: km(p.points) }), el('div', { class: 'unit', text: 'erg km' })),
      el('div', { class: 'bar ' + sq(p.squad) }, el('span', { style: `width:${Math.max(2, (p.points / max) * 100)}%` })),
    ));
    const waiting = pool.filter((p) => p.points === 0 && state.data.roster.some((r) => r.name === p.name)).length;
    if (waiting) rows.push(el('li', { class: 'empty' }, `${waiting} more rower${waiting === 1 ? '' : 's'} yet to log a session. Get on the erg! 🦌`));
    board.replaceChildren(...rows);
  }

  function renderSquads(people) {
    const d = state.data;
    const rows = d.squads.map((s) => {
      const members = people.filter((p) => p.squad === s);
      const rosterCount = d.roster.filter((r) => r.squad === s).length || 1;
      const total = members.reduce((t, p) => t + p.points, 0);
      const active = members.filter((p) => p.points > 0).length;
      return { name: s, total, active, rosterCount, avg: total / rosterCount };
    });
    const list = ranked(rows, (r) => Math.round(r.avg));
    const max = Math.max(1, ...list.map((r) => r.avg));
    $('squad-board').replaceChildren(...list.map((r) => el('li', { class: 'row' + (r.rank <= 3 && r.total > 0 ? ' top' + r.rank : '') },
      el('div', { class: 'rank' }, r.total > 0 ? (r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : String(r.rank)) : '–'),
      el('div', { class: 'who' },
        el('div', { class: 'name' }, el('span', { class: 'tag ' + sq(r.name), text: r.name })),
        el('div', { class: 'meta' }, el('span', { text: `${r.active} of ${r.rosterCount} training` }), el('span', { text: `${km(r.total)} erg km in total` })),
      ),
      el('div', { class: 'score' }, el('div', { class: 'km', text: km(r.avg) }), el('div', { class: 'unit', text: 'erg km / rower' })),
      el('div', { class: 'bar ' + sq(r.name) }, el('span', { style: `width:${Math.max(2, (r.avg / max) * 100)}%` })),
    )));
  }

  function renderAwards(people) {
    const d = state.data;
    const today = todayLondon();
    const active = people.filter((p) => p.sessions > 0);
    const top = (arr, key) => { const s = [...arr].filter((x) => key(x) > 0).sort((a, b) => key(b) - key(a)); return s.length ? s[0] : null; };
    const award = (emoji, title, winner, detail, empty) => el('div', { class: 'award' },
      el('div', { class: 'emoji', 'aria-hidden': 'true', text: emoji }),
      el('h3', { text: title }),
      el('div', { class: 'winner', text: winner ? winner : '—' }),
      el('div', { class: 'detail', text: winner ? detail : empty }),
    );
    const cards = [];

    const todayBy = {};
    for (const e of d.entries) if (e.date === today) todayBy[e.name] = (todayBy[e.name] || 0) + e.points;
    const tName = Object.keys(todayBy).sort((a, b) => todayBy[b] - todayBy[a])[0];
    cards.push(award('🧝', 'Elf of the day', tName, tName ? `${km(todayBy[tName])} erg km today` : '', 'Nobody yet today. Claim it!'));

    const best = d.entries.reduce((b, e) => (!b || e.points > b.points ? e : b), null);
    cards.push(award('💥', 'Biggest single session', best && best.name, best ? `${describe(best)} = ${km(best.points)} erg km (${fmtShort(best.date)})` : '', 'Waiting for a monster session'));

    const cons = top(active, (p) => p.days.size);
    cards.push(award('📅', 'Most consistent', cons && cons.name, cons ? `trained on ${cons.days.size} different day${cons.days.size === 1 ? '' : 's'}` : '', 'Train on the most days to win'));

    const allr = top(active, (p) => p.acts.size);
    cards.push(award('🌈', 'All-rounder', allr && allr.name, allr ? `${allr.acts.size} different activit${allr.acts.size === 1 ? 'y' : 'ies'}` : '', 'Mix it up to win'));

    for (const [id, title, emoji] of [['water', 'Water baby', '🛶'], ['erg', 'Erg monster', '🚣'], ['run', 'Road runner', '🏃']]) {
      const w = top(active, (p) => p.byAct[id] || 0);
      cards.push(award(emoji, title, w && w.name, w ? `${km(w.byAct[id])} km of ${id === 'water' ? 'water' : id === 'erg' ? 'erging' : 'running'}` : '', 'Up for grabs'));
    }

    const mins = top(active, (p) => p.minutes);
    cards.push(award('⏱️', 'Most time trained', mins && mins.name, mins ? `${dur(mins.minutes)} logged` : '', 'Add your minutes when you log'));

    const xmasDay = d.challenge.start.slice(0, 4) + '-12-25';
    const heroes = [...new Set(d.entries.filter((e) => e.date === xmasDay).map((e) => e.name))];
    cards.push(award('🎅', 'Christmas Day heroes', heroes.length ? heroes.slice(0, 4).join(', ') + (heroes.length > 4 ? ` +${heroes.length - 4}` : '') : null,
      heroes.length ? `${heroes.length} trained on Christmas Day` : '', 'Train on 25 Dec to get your name here'));

    $('awards').replaceChildren(...cards);
  }

  function renderFeed() {
    const m = mine();
    const list = [...state.data.entries].sort((a, b) => (b.loggedAt || '').localeCompare(a.loggedAt || '') || b.date.localeCompare(a.date)).slice(0, 40);
    if (!list.length) { $('feed').replaceChildren(el('li', { class: 'empty' }, 'Nothing logged yet.')); return; }
    $('feed').replaceChildren(...list.map((e) => el('li', null,
      el('span', { class: 'emoji', 'aria-hidden': 'true', text: actById(e.activity).emoji }),
      el('div', { class: 'text' },
        el('div', null, el('strong', { text: e.name }), ' ', describe(e), e.unit === 'm' && e.minutes ? ` in ${e.minutes} min` : ''),
        el('div', { class: 'when', text: fmtDay(e.date) + ' · ' + e.squad }),
        e.note ? el('div', { class: 'note', text: '“' + e.note + '”' }) : null,
      ),
      el('div', { class: 'pts' }, '+' + km(e.points) + ' km',
        e.pending ? el('span', { class: 'when', text: 'Saving…' })
          : m[e.id] ? el('button', { type: 'button', class: 'linkish del', onclick: () => removeEntry(e) }, 'Delete') : null),
    )));
  }

  function renderRates() {
    $('rates').replaceChildren(...state.data.activities.map((a) => el('tr', null,
      el('td', null, a.emoji + ' ' + a.label),
      el('td', { text: a.unit === 'm'
        ? (a.factor === 1 ? '1 m = 1 erg m' : a.factor > 1 ? `1 m = ${a.factor} erg m (×${a.factor})` : `2 m = 1 erg m (÷${1 / a.factor})`)
        : `1 minute = ${a.factor} erg m` }),
    )));
  }

  // ---------- form ----------
  function setupForm() {
    const d = state.data;
    const nameSel = $('f-name');
    const current = nameSel.value || localStorage.getItem(LS.name) || '';
    const groups = d.squads.map((s) => el('optgroup', { label: s },
      ...d.roster.filter((r) => r.squad === s).sort((a, b) => a.name.localeCompare(b.name)).map((r) => el('option', { value: r.name, text: r.name }))));
    nameSel.replaceChildren(el('option', { value: '', text: d.roster.length ? 'Choose your name…' : 'Roster is empty: ask a captain' }), ...groups);
    if (d.roster.some((r) => r.name === current)) nameSel.value = current;

    const actSel = $('f-activity');
    const prevAct = actSel.value;
    actSel.replaceChildren(...d.activities.map((a) => el('option', { value: a.id, text: `${a.emoji} ${a.label}` })));
    if (prevAct) actSel.value = prevAct;

    const date = $('f-date');
    const today = todayLondon();
    const max = today < d.challenge.end ? today : d.challenge.end;
    // Backdating allowed back to challenge.earliest; no future dates.
    if (d.challenge.earliest) date.min = d.challenge.earliest; else date.removeAttribute('min');
    date.max = max;
    if (!date.value || date.value > max || (d.challenge.earliest && date.value < d.challenge.earliest)) date.value = max;

    $('f-code-wrap').hidden = !(d.needsCode && !localStorage.getItem(LS.code));
    updateUnit();
  }

  function updateUnit() {
    if (!state.data) return;
    const a = actById($('f-activity').value);
    const isMin = a.unit === 'min';
    $('f-amount-label').textContent = isMin ? 'Time (minutes)' : 'Distance (metres)';
    $('f-amount').placeholder = isMin ? 'e.g. 45' : 'e.g. 10000';
    $('f-minutes-wrap').hidden = isMin;
    updatePreview();
  }
  function updatePreview() {
    const a = actById($('f-activity').value);
    const amt = Number($('f-amount').value);
    $('preview').textContent = amt > 0 ? `= ${int(Math.round(amt * a.factor))} erg metres 🎯` : '';
  }

  async function submit(ev) {
    ev.preventDefault();
    if (state.busy || !state.data) return;
    const msg = $('form-msg');
    const name = $('f-name').value;
    const activity = $('f-activity').value;
    const a = actById(activity);
    const amount = Number($('f-amount').value);
    const date = $('f-date').value;
    const fail = (t) => { msg.className = 'form-msg err'; msg.textContent = t; };
    if (!name) return fail('Pick your name first.');
    if (!date) return fail('Pick a date.');
    if (!(amount > 0)) return fail(a.unit === 'm' ? 'Enter the distance in metres.' : 'Enter how many minutes.');
    if (a.unit === 'm' && amount < 100) return fail('That looks like kilometres. Enter metres (e.g. 5000 for 5 km).');
    if (a.unit === 'm' && amount > 100000) return fail('Max 100,000 m per session. Split it into two entries if it was really that long!');
    if (a.unit === 'min' && amount > 600) return fail('Max 600 minutes per session.');
    let code = localStorage.getItem(LS.code) || '';
    if (state.data.needsCode && !code) {
      code = $('f-code').value.trim();
      if (!code) { $('f-code-wrap').hidden = false; return fail('Enter the club code.'); }
    }

    // Show the session on the board straight away, then confirm with the sheet in the background.
    const minutes = Number($('f-minutes').value) || 0;
    const note = $('f-note').value.trim();
    const tempId = 'pending-' + Date.now();
    const squad = (state.data.roster.find((r) => r.name === name) || {}).squad || '';
    const pending = { id: tempId, pending: true, date, name, squad, activity, amount: Math.round(amount), unit: a.unit, minutes: a.unit === 'min' ? Math.round(amount) : minutes, points: Math.round(amount * a.factor), note, loggedAt: new Date().toISOString() };
    const typed = { amount: $('f-amount').value, minutes: $('f-minutes').value, note: $('f-note').value };
    const rankLine = () => { const me = ranked(aggregate().filter((p) => p.points > 0), (p) => p.points).find((p) => p.name === name); return me ? `You're #${me.rank} overall with ${km(me.points)} km.` : ''; };
    const undo = () => {
      state.data.entries = state.data.entries.filter((x) => x.id !== tempId);
      $('f-amount').value = typed.amount; $('f-minutes').value = typed.minutes; $('f-note').value = typed.note;
      render(); updatePreview();
    };

    state.busy = true;
    $('submit').disabled = true;
    state.data.entries.push(pending);
    $('f-amount').value = ''; $('f-minutes').value = ''; $('f-note').value = '';
    render(); updatePreview();
    msg.className = 'form-msg ok';
    msg.textContent = `⏳ Saving ${km(pending.points)} erg km… ${rankLine()}`;
    try {
      const res = await apiPost({ action: 'add', name, date, activity, amount, minutes, note, code });
      if (!res.ok) {
        undo();
        if (res.badCode) { localStorage.removeItem(LS.code); $('f-code-wrap').hidden = false; }
        return fail(res.error || 'Something went wrong.');
      }
      if (code) localStorage.setItem(LS.code, code);
      localStorage.setItem(LS.name, name);
      const m = mine(); m[res.entry.id] = res.token; saveMine(m);
      state.data.entries = state.data.entries.filter((x) => x.id !== tempId);
      state.data.entries.push({ ...res.entry, loggedAt: pending.loggedAt });
      saveCache();
      $('f-code-wrap').hidden = true;
      render();
      msg.className = 'form-msg ok';
      msg.textContent = `🎉 Added ${km(res.entry.points)} erg km! ${rankLine()}`;
    } catch (err) {
      undo();
      fail('Could not reach the leaderboard. Check your connection and try again.');
    } finally {
      state.busy = false;
      $('submit').disabled = false;
    }
  }

  async function removeEntry(e) {
    if (!confirm(`Delete ${describe(e)} on ${fmtDay(e.date)}?`)) return;
    const m = mine();
    try {
      const res = await apiPost({ action: 'delete', id: e.id, token: m[e.id], code: localStorage.getItem(LS.code) || '' });
      if (!res.ok) { alert(res.error || 'Could not delete'); return; }
      delete m[e.id]; saveMine(m);
      state.data.entries = state.data.entries.filter((x) => x.id !== e.id);
      saveCache();
      render();
    } catch { alert('Could not reach the leaderboard. Try again.'); }
  }

  // ---------- load ----------
  function saveCache() {
    if (DEMO || !state.data) return;
    try {
      const data = { ...state.data, entries: state.data.entries.filter((e) => !e.pending) };
      localStorage.setItem(LS.cache, JSON.stringify({ api: API, data }));
    } catch { /* storage full or blocked: fine */ }
  }
  function readCache() {
    try { const c = JSON.parse(localStorage.getItem(LS.cache) || 'null'); return c && c.api === API && c.data ? c.data : null; } catch { return null; }
  }

  async function load(first) {
    if (first) {
      // Show the last copy this phone saw instantly, then refresh from the sheet.
      const cached = !DEMO && readCache();
      if (cached) {
        state.data = cached;
        setupForm(); render();
        $('updated').textContent = 'Updating…';
      } else {
        $('board').replaceChildren(...Array.from({ length: 5 }, () => el('li', { class: 'skeleton' })));
      }
    }
    if (state.busy) return; // don't overwrite a session that's still saving
    try {
      const fresh = await apiGet();
      if (state.busy) return;
      state.data = fresh;
      saveCache();
      const b = $('banner');
      if (DEMO) { b.hidden = false; b.className = 'banner'; b.textContent = API ? 'Demo mode: showing made-up data. Nothing you log here is saved.' : 'Demo mode: no Google Sheet is connected yet (set API_URL in config.js). Nothing you log here is saved.'; }
      else b.hidden = true;
      setupForm();
      render();
    } catch (err) {
      if (state.data) {
        $('updated').textContent = 'Offline: showing the last copy this device saw';
      } else {
        const b = $('banner');
        b.hidden = false; b.className = 'banner error';
        b.replaceChildren('Couldn’t load the leaderboard. ', el('button', { type: 'button', class: 'linkish', onclick: () => load(true) }, 'Try again'));
        $('board').replaceChildren(el('li', { class: 'empty', text: 'Leaderboard unavailable right now.' }));
      }
    }
  }

  // ---------- tabs ----------
  function setupTabs() {
    const tabs = [...document.querySelectorAll('.tab')];
    tabs.forEach((t) => t.addEventListener('click', () => {
      tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
    }));
  }

  // ---------- snow ----------
  function snow() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = $('snow'); const ctx = c.getContext('2d');
    let w, h, flakes;
    const resize = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      w = c.clientWidth; h = c.clientHeight; c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flakes = Array.from({ length: Math.round(Math.min(90, w / 12)) }, () => ({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.4, s: 0.3 + Math.random() * 0.8, d: Math.random() * Math.PI * 2 }));
    };
    resize(); addEventListener('resize', resize);
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.shadowColor = 'rgba(15,61,46,.25)'; ctx.shadowBlur = 2;
      for (const f of flakes) {
        f.y += f.s; f.d += 0.01; f.x += Math.sin(f.d) * 0.4;
        if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; }
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // ---------- demo data ----------
  const demo = (() => {
    let data = null;
    function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296); }
    function build() {
      const r = rng(1225);
      const names = {
        'Novice Men': ['Dasher D', 'Comet C', 'Blitzen B', 'Cupid K', 'Frosty F', 'Jack F', 'Nick S'],
        'Senior Men': ['Rudolph R', 'Donner D', 'Prancer P', 'Kris K', 'Buddy E'],
        'Novice Women': ['Holly B', 'Ivy G', 'Noelle S', 'Carol K', 'Joy W', 'Merry C', 'Eve N', 'Star B'],
        'Senior Women': ['Vixen V', 'Dancer D', 'Clara N', 'Gloria A', 'Snow F'],
      };
      const roster = Object.entries(names).flatMap(([squad, ns]) => ns.map((name) => ({ name, squad })));
      const acts = window.__HHBC_DEFAULT_ACTIVITIES;
      const challenge = { title: 'HHBC Christmas Leaderboard', start: '2026-12-06', end: '2027-01-16', earliest: '2026-12-06' };
      const today = todayLondon();
      const last = today < challenge.end ? today : challenge.end;
      const entries = [];
      let id = 1;
      for (let dd = challenge.start; dd <= last; dd = new Date(asDate(dd).getTime() + 86400000).toISOString().slice(0, 10)) {
        for (const p of roster) {
          if (r() > 0.45) continue;
          const a = acts[Math.floor(r() * acts.length)];
          const amount = a.unit === 'm' ? Math.round((a.id === 'bike' ? 15000 + r() * 25000 : a.id === 'swim' ? 1000 + r() * 2000 : a.id === 'run' ? 4000 + r() * 8000 : 5000 + r() * 12000) / 10) * 10 : Math.round(30 + r() * 45);
          entries.push({ id: 'd' + id++, loggedAt: dd + 'T' + String(7 + Math.floor(r() * 12)).padStart(2, '0') + ':00:00Z', date: dd, name: p.name, squad: p.squad, activity: a.id, amount, unit: a.unit, minutes: a.unit === 'min' ? amount : Math.round(amount / 250), points: Math.round(amount * a.factor), note: r() > 0.85 ? 'In a Santa hat 🎅' : '' });
        }
      }
      return { ok: true, challenge, squads: Object.keys(names), activities: acts, needsCode: false, roster, entries };
    }
    return {
      async get() { if (!data) data = build(); return JSON.parse(JSON.stringify(data)); },
      async post(b) {
        await new Promise((r) => setTimeout(r, 300));
        if (!data) data = build();
        if (b.action === 'add') {
          const a = data.activities.find((x) => x.id === b.activity);
          const p = data.roster.find((x) => x.name === b.name);
          const entry = { id: 'n' + Date.now(), date: b.date, name: b.name, squad: p.squad, activity: a.id, amount: Math.round(b.amount), unit: a.unit, minutes: a.unit === 'min' ? Math.round(b.amount) : b.minutes, points: Math.round(b.amount * a.factor), note: b.note };
          data.entries.push({ ...entry, loggedAt: new Date().toISOString() });
          return { ok: true, entry, token: 'demo' };
        }
        if (b.action === 'delete') { data.entries = data.entries.filter((e) => e.id !== b.id); return { ok: true }; }
        return { ok: false, error: 'Unknown action' };
      },
    };
  })();

  // Matches ACTIVITIES in apps-script/Code.gs (used for demo mode only; the live site reads them from the sheet's script).
  window.__HHBC_DEFAULT_ACTIVITIES = [
    { id: 'water', label: 'Water (on the river)', emoji: '🛶', unit: 'm', factor: 1 },
    { id: 'erg', label: 'Erg', emoji: '🚣', unit: 'm', factor: 1 },
    { id: 'run', label: 'Run', emoji: '🏃', unit: 'm', factor: 2 },
    { id: 'bike', label: 'Bike / Watt bike', emoji: '🚴', unit: 'm', factor: 0.5 },
    { id: 'swim', label: 'Swim', emoji: '🏊', unit: 'm', factor: 4 },
    { id: 'gym', label: 'Gym / Circuits / HIIT', emoji: '🏋️', unit: 'min', factor: 150 },
    { id: 'mobility', label: 'Yoga / Pilates / Mobility', emoji: '🧘', unit: 'min', factor: 50 },
    { id: 'ski', label: 'Skiing / Snowboarding', emoji: '⛷️', unit: 'min', factor: 75 },
  ];

  // ---------- boot ----------
  $('log-form').addEventListener('submit', submit);
  $('f-activity').addEventListener('change', updateUnit);
  $('f-amount').addEventListener('input', updatePreview);
  $('refresh').addEventListener('click', () => { if (!state.busy) load(false); });
  $('toggle-form').addEventListener('click', (e) => {
    const f = $('log-form'); f.hidden = !f.hidden;
    e.currentTarget.textContent = f.hidden ? 'Show' : 'Hide';
    e.currentTarget.setAttribute('aria-expanded', String(!f.hidden));
  });
  const about = $('about');
  $('open-about').addEventListener('click', () => about.showModal());
  $('close-about').addEventListener('click', () => about.close());
  about.addEventListener('click', (e) => { if (e.target === about) about.close(); });
  about.addEventListener('close', () => localStorage.setItem(LS.about, '1'));
  if (!localStorage.getItem(LS.about) && typeof about.showModal === 'function') about.showModal();
  setupTabs();
  snow();
  load(true);
  setInterval(() => { if (document.visibilityState === 'visible' && !state.busy) load(false); }, 90000);
})();
