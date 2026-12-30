// ---------- Members > Sales pipeline (PREVIEW, with My members: see sql/sales_pipeline.sql) ----------
// Everyone sales should be working: open leads, plus win-backs (members gone past the practitioner's 30 days).
// Stages come from ClubReady and move on their own. Sales adds an owner, a next step with a date, and labels (sales_book).
// Bought and DNR leave the pipeline. Work today is a short daily list per person (SP_SEC), not everyone who could use a call.
const SP = { by: {}, who: 'all', stage: '', label: '', sel: new Set(), more: false, missing: false, err: '', assign: false, view: (() => { try { return localStorage.getItem('spView') || 'board'; } catch (_) { return 'board'; } })(), open: new Set(), last: [], list: [] };
SUBS.sales = [['st', 'All studios'], ['today', 'Work today'], ['all', 'Pipeline'], ['back', 'Win-back'], ['flow', 'Lead flow']];   // st: people with more than one studio; flow: new portal view
const SP_COL = { open: 'Not booked', conf: 'Confirm demo', up: 'Upcoming demos', miss: 'No-show / cancelled', nobuy: 'Missed sale', old: 'Older leads', back: 'Win-back' };   // columns on the board (x.col)
const SP_CONF = [['first', 'Booking'], ['bef', 'Day before'], ['day', 'Day of']];
const SP_OLD = 60;   // open leads older than this move to Older leads, unless sales set a next step or label
// Work today: [key, title, which stages, how many a day (0 = all of them)]
const SP_SEC = [['own', 'Follow-ups you planned', [], 0], ['demo', 'Demos', ['book'], 0], ['new', 'New leads', ['new'], 10], ['miss', 'Almost had them', ['miss', 'nobuy'], 6], ['cont', 'Keep it going', ['cont'], 6], ['old', 'Worth another try', ['back', 'old'], 3]];
const SP_HINT = { own: 'The date you picked is here', demo: 'Confirm what’s coming, find out how the last ones went', new: 'Newest first', miss: 'No-shows, cancelled demos and missed sales', cont: 'Talked to us but haven’t booked', old: 'Win-backs and older leads' };
const spTeam = () => { const s = MB.staff.filter(p => p.pos === 'sales'); return [...s, ...MB.staff.filter(p => p.pos && p.pos !== 'sales' && p.pos !== 'practitioner')]; };   // sales first, then managers
// With nobody picked, leads belong to the studio's only salesperson, or its only manager if there's no sales yet
const spDefault = () => { const s = MB.staff.filter(p => p.pos === 'sales'), L = s.length ? s : spTeam(); return L.length === 1 ? L[0].id : null; };

// Demo confirmations: when they book, the day before, and the day of only if they didn't answer the day before.
// ClubReady showing we reached them the day before or the day of counts too. A new demo date starts over.
function spConfirm(l, b) {
  const d = l.next_booking, left = -daysAgo(d), today = todayStr(), c = b.conf && b.conf.d === d ? b.conf : { d }, yes = k => /^y/.test(c[k] || '');
  const reached = (LD.cs[l.club_id] || []).some(x => x.made && dayOf(x.contacted_at) >= addDays(d, -1) && dayOf(x.contacted_at) <= d);
  const fin = yes('bef') || yes('day') || reached, need = left <= 1 ? !fin : !yes('first'), tried = SP_CONF.some(([k]) => c[k] === 'n:' + today), when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : fmt(d);
  const step = tried && need ? (left === 0 ? 'No answer. Might not show' : 'No answer. Try again tomorrow') : !need ? `Demo ${when}` : left <= 1 ? `Confirm ${when}’s demo` : `Confirm the booking for ${when}`;
  const note = need ? '' : left > 1 ? `Confirm again ${fmt(addDays(d, -1))}` : 'Confirmed';
  // One mark per step: y = confirmed, n = no answer, skip = not needed, '' = still to do
  const pips = SP_CONF.map(([k]) => yes(k) || (reached && k === 'bef') ? 'y' : c[k] ? 'n' : fin || (k === 'first' && left <= 1) || (k === 'bef' && left === 0) ? 'skip' : '');
  return { d, left, c, need, due: need && !tried, key: left > 1 ? 'first' : left === 1 ? 'bef' : 'day', step, note, pips };
}
function spStage(l, touched) {
  const today = todayStr(), bs = String(l.booking_status || '').toLowerCase(), g = leadGrp(l.stage);
  if (l.next_booking && l.next_booking >= today) return 'book';
  if (g === 'missed' || /complete|showed|attend|check|arriv|^done/.test(bs)) return 'nobuy';
  if (g === 'noshow' || /no ?show|cancel/.test(bs)) return 'miss';
  if (l.booking_date && daysAgo(l.booking_date) <= 14) return 'book';   // demo just passed and ClubReady has no result yet
  return (LD.cs[l.club_id] || []).length || touched ? 'cont' : 'new';
}
function spAll() {
  const today = todayStr(), def = spDefault(), ok = new Set(spTeam().map(p => p.id)), book = mbAll(), client = new Set(book.filter(x => !x.off).map(x => String(x.id))), gone = new Set(book.filter(x => x.off).map(x => String(x.id)));
  const wrap = (id, name, o) => {
    const b = SP.by[id] || {}; if (!['book', 'back'].includes(o.st) && o.age > SP_OLD && !b.next_on && !b.next_step && !(b.labels || []).length) Object.assign(o, { st: 'old', was: o.was || o.st, every: 30, step: 'Check in one more time', p: 1e5 - o.age });
    const td = b.touched_on ? daysAgo(b.touched_on) : null, dc = [o.dc, td].filter(n => n !== null && n !== undefined).sort((x, y) => x - y)[0] ?? null;
    const x = { id, name: name || 'Unknown', b, owner: ok.has(b.owner_id) ? b.owner_id : def, dc, labels: b.labels || [], ...o, dc2: dc };
    const set = b.next_on || b.next_step, wait = b.next_on ? -daysAgo(b.next_on) : null;   // days until the next step they picked
    x.step = (o.cf && o.cf.need ? o.step : '') || b.next_step || (b.next_on ? 'Follow up' : o.step); x.own = !!set; x.on = b.next_on || null;
    // Due: the date they picked, otherwise the usual follow-up rhythm. Pressing Contacted today clears it for the day.
    x.due = td === 0 ? false : wait !== null ? wait <= 0 : o.every !== null && (dc === null || dc >= Math.max(1, o.every));
    if (o.cf) x.due = o.cf.due || (wait !== null && wait <= 0 && td !== 0);
    x.col = x.cf ? (x.cf.need ? 'conf' : 'up') : { new: 'open', cont: 'open', book: 'conf' }[x.st] || x.st;
    x.done = td === 0 && !x.due; x.sec = wait !== null && wait <= 0 ? 'own' : (SP_SEC.find(z => z[2].includes(x.st === 'cont' && x.done ? x.was || x.st : x.st)) || [])[0];
    x.late = wait !== null && wait < 0 ? -wait : 0;
    x.p = !x.due ? -1e6 - (wait || 0) : wait !== null ? 5e6 + x.late : o.p;
    return x;
  };
  const leads = LD.rows.filter(l => !isDnr(l) && !client.has(String(l.club_id)) && !gone.has(String(l.club_id))).map(l => {
    const c = leadCalc(l), st = spStage(l, (SP.by[l.club_id] || {}).touched_on), was = spStage(l, null), nb = l.next_booking ? -daysAgo(l.next_booking) : null, age = c.age || 0;
    let every = c.every, step = c.step, p = leadPri(l, c).s;
    const cf = l.next_booking && l.next_booking >= today ? spConfirm(l, SP.by[l.club_id] || {}) : null;
    if (cf) { step = cf.step; every = null; p = 4e6 - cf.left; }
    else if (st === 'book') { every = nb !== null && nb >= 0 && nb <= 1 ? 1 : nb === null ? 1 : null; step = nb === null ? 'Demo date passed: see how it went' : nb === 0 ? 'Demo is today: make sure they’re coming' : nb === 1 ? 'Confirm tomorrow’s demo' : 'Demo booked ' + fmt(l.next_booking); p = 4e6; }
    else if (st === 'new') { step = 'First contact'; p = 3e6 - age; every = 0; }
    else if (st === 'cont' && !c.n) { step = 'Follow up to get them booked'; every = age <= 7 ? 1 : 3; p = 1.5e6 - age; }   // contacted here, not logged in ClubReady yet
    else if (st === 'miss') { step = 'Get them rebooked'; every = age <= 30 ? 1 : 7; p = 2e6 - age; }
    else if (st === 'nobuy') { step = 'Follow up on the offer'; every = age <= 30 ? 3 : 7; p = 1.8e6 - age; }
    return wrap(l.club_id, l.name, { st, was, age, l, cf, dc: c.dc, n: c.n, every, step, p, sub: [l.source, l.added_on ? 'added ' + ago(c.age) : ''].filter(Boolean).join(' • '), phone: l.phone, email: l.email, since: l.added_on });
  });
  const back = book.filter(x => x.off).map(x => wrap(x.id, x.name, { st: 'back', dc: x.dc, n: null, every: 30, step: 'Win-back call or offer', p: 1e5 - (x.base ? daysAgo(x.base) : 9999), since: x.base,
    sub: (x.b.cancelled_on && x.b.cancelled_on === x.base ? 'cancelled ' : 'last with us ') + (x.base ? ago(daysAgo(x.base)) : 'a while ago') + (x.b.owner_id && mbWho(x.b.owner_id) ? ' • was ' + mbWho(x.b.owner_id).split(' ')[0] + '’s' : '') }));
  return leads.concat(back);
}

// Each person's short list for today. What they've already contacted today counts toward the daily number, so the list
// gets shorter as they work instead of filling back up.
function spToday(pool) {
  const out = Object.fromEntries(SP_SEC.map(z => [z[0], []])), people = [...new Set(pool.map(x => x.owner))];
  people.forEach(w => SP_SEC.forEach(([k, , , max]) => {
    const L = pool.filter(x => x.owner === w && x.sec === k), left = max ? Math.max(0, max - L.filter(x => x.done).length) : Infinity;
    out[k].push(...L.filter(x => x.due).sort((a, b) => b.p - a.p).slice(0, left));
  }));
  return out;
}
// Demos to confirm get Confirmed / No answer; everyone else gets Contacted
const spBtns = (x, cls) => x.cf && x.cf.due ? `<span class="sp-cf"><button type="button" class="${cls}" data-spy="${x.id}">✓ Confirmed</button><button type="button" class="${cls} alt" data-spn="${x.id}">No answer</button></span>`
  : x.cf ? '' : x.done ? '<span class="muted sp-ok">✓ Today</span>' : `<button type="button" class="${cls}" data-spt="${x.id}">${cls === 'sm' ? '' : '✓ '}Contacted</button>`;
const spPips = x => x.cf ? `<span class="kb-pips" role="img" aria-label="${SP_CONF.map(([, t], i) => `${t}: ${{ y: 'confirmed', n: 'no answer', skip: 'not needed', '': 'to do' }[x.cf.pips[i]]}`).join(', ')}">${SP_CONF.map(([, t], i) => `<span><i class="${x.cf.pips[i] || 'todo'}">${{ y: '✓', n: '✕', skip: '–', '': '' }[x.cf.pips[i]]}</i><em>${t}</em></span>`).join('')}</span>` : '';
const spRow = (x, o) => `<div class="sp-row" data-sp="${x.id}">${o.pick ? `<label class="ck"><input type="checkbox" data-spc="${x.id}" ${SP.sel.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.name)}"></label>` : ''}
  <div class="sp-who"><button type="button" class="mb-name">${esc(x.name)}</button>${x.labels.map(l => `<span class="mb-t lbl">${esc(l)}</span>`).join('')}<small>${esc(x.sub)}${o.owner ? ` • ${esc(mbWho(x.owner).split(' ')[0]) || 'no owner'}` : ''}</small></div>
  <div class="sp-step"><span>${esc(x.step)}</span><small class="${x.late ? 'sp-late' : ''}">${x.late ? `overdue, was ${fmt(x.on)}` : x.on && x.on !== todayStr() ? fmt(x.on) : x.dc2 === null ? 'never contacted' : 'last contact ' + ago(x.dc2)}</small></div>
  ${spBtns(x, 'sm')}</div>`;

// ----- Board: a column per stage, a card per person -----
const SP_COLS = ['open', 'conf', 'up', 'miss', 'nobuy'];
const SP_CAP = 7;   // cards per column before "Show more"
const spIni = n => String(n || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
// Card color: green = on track, amber = due for a contact, red = never contacted or well overdue
const spHeat = x => x.cf && x.cf.need ? (x.cf.left === 0 ? 'hot' : 'due') : !x.due ? 'ok' : x.late || (x.dc2 === null && x.age >= 1) || (x.every && x.dc2 !== null && x.dc2 >= Math.max(3, x.every * 3)) ? 'hot' : 'due';
// Kept short: who, what to do, how long it's been. Everything else opens with a click. Contacted shows when you point at a card.
const spCardTile = (x, owners) => { const o = mbWho(x.owner), h = spHeat(x), btn = spBtns(x, 'kb-go'); return `<div class="kb-card ${h}" data-sp="${x.id}" title="${esc(x.sub)}">
  <div class="kb-top"><button type="button" class="mb-name">${esc(x.name)}</button>${owners ? (o ? `<span class="kb-av" title="Owner: ${esc(o)}">${esc(spIni(o))}</span>` : '<span class="kb-av none" title="No owner">?</span>') : ''}</div>
  <div class="kb-step">${esc(x.step)}</div>
  <div class="kb-foot${x.cf && x.cf.due ? '' : ' hov'}"><span class="kb-dot">${x.late ? `Overdue ${x.late} day${x.late === 1 ? '' : 's'}` : x.on && x.on > todayStr() ? `Next: ${fmt(x.on)}` : x.dc2 === null ? 'Never contacted' : x.cf && x.cf.note ? esc(x.cf.note) : x.dc2 === 0 ? 'Contacted today' : `Last contact ${x.dc2}d ago`}</span>${x.done && !x.cf ? '' : btn}</div></div>`; };
function spBoard(pool) {
  const owners = new Set(pool.map(x => x.owner)).size > 1;   // initials only help when it's more than one person's leads
  return `<div class="kb" tabindex="0" role="region" aria-label="Pipeline board">${SP_COLS.map(k => {
    const L = pool.filter(x => x.col === k).sort((a, b) => (k === 'up' ? a.cf.left - b.cf.left : (b.due - a.due) || b.p - a.p)), all = SP.open.has(k), due = L.filter(x => x.due).length, fresh = k === 'open' ? L.filter(x => x.st === 'new').length : 0;
    const sub = k === 'up' ? (L.length ? 'soonest first' : '') : k === 'conf' ? (due ? `${due} to confirm` : L.length ? 'waiting to hear back' : 'everyone’s confirmed') : fresh ? `<b>${fresh} never contacted</b>` : due ? `${due} to contact` : L.length ? 'all on track' : '';
    return `<section class="kb-col k-${k}"><div class="kb-hd"><h3>${SP_COL[k]} <span>${L.length}</span></h3><small>${sub}</small></div><div class="kb-list">${(all ? L : L.slice(0, SP_CAP)).map(x => spCardTile(x, owners)).join('') || '<p class="kb-none">Nobody here</p>'}${L.length > SP_CAP ? `<button type="button" class="quiet kb-more" data-spopen="${k}">${all ? 'Show fewer' : `Show ${L.length - SP_CAP} more`}</button>` : ''}</div></section>`;
  }).join('')}</div><p class="kb-key"><span class="ok">On track</span><span class="due">Due for a contact</span><span class="hot">Overdue or never contacted</span></p>`;
}
// Funnel: what happened to every lead added in the last 30 days (each step includes the ones after it)
function spFunnel() {
  const def = spDefault(), ok = new Set(spTeam().map(p => p.id)), own = l => { const o = (SP.by[l.club_id] || {}).owner_id; return ok.has(o) ? o : def; };
  const L = (LD.all || []).filter(l => l.added_on && daysAgo(l.added_on) >= 0 && daysAgo(l.added_on) <= 30 && (SP.who === 'all' || (SP.who === 'none' ? !own(l) : own(l) === SP.who)));
  if (!L.length) return '';
  const S = spSteps(L), W = ['new leads', 'contacted', 'booked', 'showed', 'joined'];   // one line, so the board stays the main thing
  return `<p class="fn-line"><span>Last 30 days:</span>${S.map(([, n], i) => `<span><b>${n}</b> ${W[i]}</span>`).join('<i aria-hidden="true">→</i>')}</p>`;
}
// How many leads made it to each step
function spSteps(L) {
  const won = l => leadBought(l), show = l => won(l) || leadGrp(l.stage) === 'missed' || /complete|showed|attend|check|arriv|^done/i.test(l.booking_status || ''), book = l => show(l) || !!(l.booking_date || l.next_booking), con = l => book(l) || (LD.cs[l.club_id] || []).length > 0 || !!(SP.by[l.club_id] || {}).touched_on;
  return [['Leads', L.length], ['Contacted', L.filter(con).length], ['Booked a demo', L.filter(book).length], ['Showed up', L.filter(show).length], ['Joined', L.filter(won).length]];
}
const spFunnelBox = (S, hint) => {
  return `<section class="mb-card sp-card fn"><div class="sp-hd"><h3>Last 30 days</h3><p>${hint}</p></div><div class="fn-row">${S.map(([t, n], i) => { const prev = i ? S[i - 1][1] : 0; return `<div class="fn-s"><span>${t}</span><b>${n}</b><em>${i ? (prev ? Math.round(n / prev * 100) + '%' : '–') : '&nbsp;'}</em><i style="height:${Math.max(4, Math.round(n / S[0][1] * 100))}%"></i></div>`; }).join('')}</div></section>`;
};

// ----- All studios: every studio's pipeline side by side. Same rules as one studio, worked out from each one's own lists -----
async function spOvFetch(sid) {
  const all = (t, c, o = 'club_id', asc = true) => dbAll(() => { const q = db.from(t).select(c).eq('studio_id', sid).order(o, { ascending: asc }); return o === 'club_id' ? q : q.order('club_id'); });
  const c = 'club_id,contacted_at,staff,kind,made,outcome';
  const [ls, lcs, ms, ns, mc, cx, cc, mb, sb, st] = await Promise.all([all('lead_snapshot', '*'), all('lead_contacts', c, 'contacted_at', false), all('member_snapshot', '*'), all('new_member_snapshot', '*'), all('member_contacts', 'club_id,contacted_on,method,note', 'contacted_on', false),
    all('cancel_snapshot', '*'), all('cancel_contacts', c, 'contacted_at', false), all('member_book', '*'), all('sales_book', '*'), db.rpc('member_staff', { sid: String(sid) })]);
  const bad = [ls, lcs, ms, mb, sb].find(x => x.error); if (bad) throw new Error(bad.error.message);
  const by = (r, k = 'club_id') => { const o = {}; (r.data || []).forEach(x => (o[x[k]] = o[x[k]] || []).push(x)); return o; };
  const keep = [mem.rows, mem.nrows, mem.contacts, LD.all, LD.rows, LD.cs, CX.rows, CX.cs, MB.rows, MB.staff, SP.by];
  try {   // borrow the page's own math for this studio, then put everything back (nothing else can run in between)
    mem.rows = ms.data || []; mem.nrows = ns.data || []; mem.contacts = by(mc); LD.all = ls.data || []; LD.rows = LD.all.filter(l => !leadBought(l)); LD.cs = by(lcs); CX.rows = cx.data || []; CX.cs = by(cc);
    MB.rows = mb.data || []; MB.staff = st.data || []; SP.by = Object.fromEntries((sb.data || []).map(x => [x.club_id, x]));
    const live = spAll().filter(x => !x.b.stopped), n = k => live.filter(x => x.col === k).length, today = Object.values(spToday(live)).reduce((t, L) => t + L.length, 0);
    return { id: sid, S: spSteps(LD.all.filter(l => l.added_on && daysAgo(l.added_on) >= 0 && daysAgo(l.added_on) <= 30)).map(x => x[1]), fresh: live.filter(x => x.st === 'new').length, today, done: live.filter(x => x.done).length, ...Object.fromEntries(SP_COLS.map(k => [k, n(k)])) };
  } finally { [mem.rows, mem.nrows, mem.contacts, LD.all, LD.rows, LD.cs, CX.rows, CX.cs, MB.rows, MB.staff, SP.by] = keep; }
}
async function spStudios() {
  const shut = DL.tclosed || new Set((((await db.from('studio_info').select('location_id').eq('temp_closed', true)).data) || []).map(x => x.location_id)), L = myLocs().filter(l => !shut.has(l.id)), here = () => mem.sec === 'sales' && mem.g === 'st';
  if (!SP.ov || Date.now() - SP.ov.at > 300000) {
    if (here()) $('memBody').innerHTML = '<p class="lead loading">Loading every studio…</p>';
    try { SP.ov = { at: Date.now(), rows: await Promise.all(L.map(l => spOvFetch(l.id))) }; } catch (e) { if (here()) $('memBody').innerHTML = `<p class="err">Could not load every studio: ${esc(e.message)}</p>`; return; }
  }
  if (!here()) return;   // they moved on while it was loading
  const R = SP.ov.rows, sum = f => R.reduce((n, r) => n + f(r), 0), names = ['Leads', 'Contacted', 'Booked a demo', 'Showed up', 'Joined'], T = { S: names.map((_, i) => sum(r => r.S[i])) }; ['fresh', 'today', 'done', ...SP_COLS].forEach(k => { T[k] = sum(r => r[k]); });
  const pc = (r, i, of) => `<td>${r.S[i]}${r.S[of] ? ` <small>${Math.round(r.S[i] / r.S[of] * 100)}%</small>` : ''}</td>`;
  const cells = r => `<td>${r.S[0]}</td>${pc(r, 2, 0)}${pc(r, 3, 2)}${pc(r, 4, 3)}<td class="spdv">${r.open}${r.fresh ? ` <small class="hot">${r.fresh} never contacted</small>` : ''}</td><td>${r.conf}</td><td>${r.up}</td><td>${r.miss}</td><td>${r.nobuy}</td><td class="spdv"><b>${r.today}</b>${r.done ? ` <small>${r.done} done</small>` : ''}</td>`;
  $('memBody').innerHTML = spFunnelBox(names.map((t, i) => [t, T.S[i]]), 'Every studio together. The small number is how many made it from the step before.') +
    `<section class="mb-card sp-card"><div class="sp-hd"><h3>By studio</h3><p>Click a studio to open its pipeline.</p></div><div class="table-wrap"><table class="mt spst"><thead><tr><th rowspan="2">Studio</th><th colspan="4">New leads, last 30 days</th><th colspan="5" class="spdv">In the pipeline now</th><th rowspan="2" class="spdv">To reach today</th></tr>
      <tr><th>Leads</th><th>Booked</th><th>Showed</th><th>Joined</th>${SP_COLS.map((k, i) => `<th class="${i ? '' : 'spdv'}">${SP_COL[k]}</th>`).join('')}</tr></thead>
      <tbody>${L.filter(l => R.some(r => r.id === l.id)).map(l => `<tr data-spst="${l.id}"><th scope="row"><button type="button" class="mb-name">${esc(l.name)}</button></th>${cells(R.find(r => r.id === l.id))}</tr>`).join('')}</tbody><tfoot><tr><th scope="row">All studios</th>${cells(T)}</tr></tfoot></table></div></section>`;
}

function drawSales() {
  $('memSum').innerHTML = ''; ['memWin', 'memBill', 'memSort'].forEach(k => $(k).hidden = true); $('memMine').closest('label').hidden = true;
  $('memFind').placeholder = 'Find a lead';
  if (SP.missing || MB.err) { $('memExtra').innerHTML = ''; $('memSubs').innerHTML = ''; $('memBody').innerHTML = /relation|does not exist|schema cache/i.test(SP.err) ? '<div class="pcard"><h3>One more setup step</h3><p>Run <b>sql/sales_pipeline.sql</b> in Supabase, then refresh this page.</p></div>' : `<p class="err">Could not load the pipeline: ${esc(SP.err || MB.err)}</p>`; return; }
  const many = ME.role !== 'staff' && myLocs().length > 1; if ((mem.g === 'st' && !many) || (mem.g === 'flow' && !NP.on)) mem.g = 'today';
  const mgr = mbMgr(), team = spTeam(), q = mem.find.toLowerCase().trim(), g = mem.g, all = SP.last = spAll();
  if (SP.who !== 'all' && SP.who !== 'none' && !team.some(p => p.id === SP.who)) SP.who = 'all';
  if (!mgr) { SP.assign = false; if (npStaff()) SP.who = team.some(p => p.id === ME.id) ? ME.id : 'all'; else if (SP.who === 'all' || SP.who === 'none') SP.who = (team[0] || {}).id || 'all'; }
  const live = all.filter(x => !x.b.stopped), own = w => live.filter(x => w === 'all' ? true : w === 'none' ? !x.owner : x.owner === w), pool = own(SP.who), T = spToday(pool);
  const todayN = Object.values(T).reduce((n, L) => n + L.length, 0), done = pool.filter(x => x.done).length, sets = { all: pool.filter(x => x.st !== 'back'), back: pool.filter(x => x.st === 'back') };
  $('memSubs').innerHTML = SUBS.sales.filter(([k]) => k === 'st' ? many : k !== 'flow' || NP.on).map(([k, l]) => `<button data-g="${k}" class="${g === k ? 'on' : ''}">${l}${k === 'st' || k === 'flow' ? '' : ` <small>${k === 'today' ? todayN : sets[k].length}</small>`}</button>`).join('');
  if (g === 'st' || g === 'flow') { $('memExtra').innerHTML = ''; $('memStudio').hidden = $('memFind').hidden = true; SP.list = []; if (g === 'st') return spStudios(); $('memBody').innerHTML = ''; $('memBody').hidden = true; $('repFlow').hidden = false; loadFlow(); return; }
  const none = own('none').length, owners = SP.who === 'all' && new Set(pool.map(x => x.owner)).size > 1;
  $('memExtra').innerHTML = `<select id="spWho" aria-label="Whose leads">${mgr ? `<option value="all">Everyone’s leads</option>${none ? `<option value="none" ${SP.who === 'none' ? 'selected' : ''}>No owner yet (${none})</option>` : ''}` : ''}${team.map(p => `<option value="${p.id}" ${p.id === SP.who ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>` +
    (ME.role !== 'staff' && !NP.on ? `<label class="mem-mine"><input type="checkbox" id="spAs" ${MB.asStaff ? 'checked' : ''}> See it as staff</label>` : '');
  const card = (title, n, hint, rows, act = '') => `<section class="mb-card sp-card"><div class="sp-hd"><h3>${title}${n === '' ? '' : ` <span>${n}</span>`}</h3>${hint ? `<p>${hint}</p>` : ''}${act}</div>${rows}</section>`;
  let h = '', list = [];
  if (q) {   // searching looks through everyone, whatever tab is open
    list = pool.filter(x => x.name.toLowerCase().includes(q) || (x.phone || '').includes(q)).slice(0, 60);
    h = card('Search results', list.length, '', list.map(x => spRow({ ...x, sub: SP_COL[x.col] + (x.sub ? ' • ' + x.sub : '') }, { owner: owners })).join('') || '<p class="muted">Nobody matches.</p>');
  } else if (g === 'today') {
    const goal = todayN + done;
    h = `<section class="mb-card sp-prog"><div><b>${todayN ? `${todayN} to reach out to today` : done ? 'All done for today 🎉' : 'Nobody to reach out to today'}</b><span>${done ? `${done} done` : 'Press Contacted after each one. Still log it in ClubReady.'}</span></div>${goal ? `<div class="mp3-bar"><i class="ok" style="width:${Math.round(done / goal * 100)}%"></i></div>` : ''}</section>` +
      SP_SEC.filter(z => T[z[0]].length).map(([k, t]) => card(t, T[k].length, SP_HINT[k], T[k].map(x => spRow(x, { owner: owners })).join(''))).join('');
  } else {
    const cur = sets[g], stages = Object.keys(SP_COL).filter(k => cur.some(x => x.col === k)); let labels = [];
    const board = g === 'all' && SP.view === 'board', older = sets.all.filter(x => x.st === 'old').length;
    if (g === 'all') h += `<div class="kb-bar"><span class="tabs" role="group" aria-label="View"><button type="button" data-spview="board" class="${board ? 'on' : ''}">Board</button><button type="button" data-spview="list" class="${board ? '' : 'on'}">List</button></span>${board && older ? `<button type="button" class="linkish" data-spold="1">${older} older lead${older === 1 ? '' : 's'} set aside</button>` : ''}${spFunnel()}</div>`;
    if (board) h += spBoard(cur);
    if (g === 'all' && !board) {
      if (!stages.includes(SP.stage)) SP.stage = stages[0] || '';
      h += `<div class="sp-stages">${stages.map(k => `<button type="button" data-sps="${k}" class="${SP.stage === k ? 'on' : ''}" aria-pressed="${SP.stage === k}"><b>${cur.filter(x => x.col === k).length}</b>${SP_COL[k]}</button>`).join('')}</div>`;
      list = cur.filter(x => x.col === SP.stage);
    } else if (!board) list = cur;
    labels = [...new Set(list.flatMap(x => x.labels))].sort(); if (!labels.includes(SP.label)) SP.label = '';
    const inStage = list; if (SP.label) list = list.filter(x => x.labels.includes(SP.label));
    list = [...list].sort((a, b) => (b.since || '').localeCompare(a.since || ''));
    const chips = labels.length ? `<div class="mb-chips">${labels.map(l => `<button type="button" data-spl="${esc(l)}" class="mb-chip${SP.label === l ? ' on' : ''}" aria-pressed="${SP.label === l}">${esc(l)} <small>${inStage.filter(x => x.labels.includes(l)).length}</small></button>`).join('')}</div>` : '';
    const act = mgr && list.length ? `<button type="button" class="linkish sp-as" id="spAssign">${SP.assign ? 'Done assigning' : 'Assign'}</button>` : '';
    const bulk = SP.assign && list.length ? `<div class="mb-bulk"><label><input type="checkbox" id="spAllBox"> Select all ${list.length}</label><select id="spTo" aria-label="Give to"><option value="">Give to…</option>${team.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select><button type="button" id="spGive" disabled>Give</button></div>` : '';
    const cap = SP.more ? list.length : 25;
    if (!board) h += card(g === 'back' ? 'Win-back' : SP_COL[SP.stage] || 'Pipeline', list.length, g === 'back' ? `Gone over ${MB_DAYS} days (${MB_CRED} if they had more than ${RN_LOW} credits, or cancelled with some left). Most recent first.` : SP.stage === 'old' ? `Added over ${SP_OLD} days ago. A few come up in Work today each day.` : 'Newest first.',
      chips + bulk + (list.slice(0, cap).map(x => spRow(x, { owner: owners, pick: SP.assign })).join('') || '<p class="muted">Nobody here right now.</p>') + (list.length > cap ? `<button type="button" class="quiet sp-more" id="spMore">Show all ${list.length}</button>` : ''), act);
    const stop = all.filter(x => x.b.stopped && (SP.who === 'all' || x.owner === SP.who));
    if (stop.length) h += `<details class="tk-donebox"><summary>Asked us not to contact them <span>${stop.length}</span></summary><p class="lead">${stop.map(x => `<button type="button" class="linkish" data-sp="${x.id}">${esc(x.name)}</button>`).join(', ')}</p></details>`;
  }
  SP.list = list;
  $('memBody').innerHTML = h + `<p class="sp-foot">Preview: only you can see this tab. Nothing here changes the other tabs or ClubReady.${mgr && !MB.staff.some(p => p.pos === 'sales') ? ' Nobody at this studio is set as Sales, so leads go to the studio lead.' : ''}</p>`; spCount();
  if (SP.focus && g === 'all') { const c = document.querySelector('.kb .k-' + SP.focus); SP.focus = ''; if (c) { c.classList.add('kb-focus'); requestAnimationFrame(() => c.scrollIntoView({ block: 'nearest', inline: 'center' })); } }   // opened from Performance (js/daily.js)
}
function spCount() { const b = $('spGive'); if (!b) return; const n = SP.sel.size; b.disabled = !n || !$('spTo').value; b.textContent = n ? `Give ${n}` : 'Give'; $('spAllBox').checked = !!n && SP.list.every(x => SP.sel.has(x.id)); }
// Redraw without losing the board's sideways position
const spKeep = f => { const k = document.querySelector('.kb'), x = k ? k.scrollLeft : 0; f(); const n = document.querySelector('.kb'); if (n) n.scrollLeft = x; };
async function spReload(msg) { SP.ov = null; await loadMine(); if (mem.sec === 'sales') spKeep(drawSales); if (msg) toast(msg); }
const spSave = (id, p) => db.rpc('sales_update', { sid: String(mem.studio), cid: +id, p });
async function spGive(ids, who) {
  const { data, error } = await db.rpc('sales_assign', { sid: String(mem.studio), cids: ids.map(Number), who });
  if (error) { alert(error.message); return false; }
  await spReload(`${data} lead${data === 1 ? '' : 's'} given to ${mbWho(who).split(' ')[0]}`); return true;
}
function spCard(id) {
  const x = SP.last.find(y => y.id == id); if (!x) return;
  const mgr = mbMgr(), note = (mem.notes[id] || {}).note, src = x.st === 'back' ? [...(CX.cs[id] || []), ...(LD.cs[id] || [])] : LD.cs[id] || [];
  const hist = [...new Map(src.map(c => [c.contacted_at + c.kind, c])).values()].sort((a, b) => a.contacted_at < b.contacted_at ? 1 : -1).slice(0, 15), sug = [...new Set(Object.values(SP.by).flatMap(b => b.labels || []))].sort();
  $('dlgBody').innerHTML = `<h2>${esc(x.name)}</h2><p class="lead" style="margin:.25rem 0 .6rem">${esc(SP_COL[x.col])}${x.sub ? ' • ' + esc(x.sub) : ''} ${crOpen(id)}</p>
    ${x.phone || x.email ? `<p style="margin:0 0 .8rem">${x.phone ? `<a href="tel:${esc(x.phone.replace(/[^\d+]/g, ''))}">${esc(x.phone)}</a>` : ''}${x.phone && x.email ? ' • ' : ''}${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ''}</p>` : ''}
    ${x.cf ? `<div class="sp-cfbox"><b>${esc(x.cf.step)}</b>${x.cf.note ? ` <span class="muted">${esc(x.cf.note)}</span>` : ''}${spPips(x)}</div>` : ''}
    <label>Next step <input id="spStep" maxlength="120" value="${esc(x.b.next_step || '')}" placeholder="${esc(x.own ? '' : x.step)}"></label>
    <label>When <input type="date" id="spOn" value="${x.on || ''}"></label>
    ${mgr ? `<label>Owner <select id="spOwn">${x.owner ? '' : '<option value="">Nobody yet</option>'}${spTeam().map(p => `<option value="${p.id}" ${p.id === x.owner ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>` : `<p><b>Owner:</b> ${esc(mbWho(x.owner)) || 'Nobody yet'}</p>`}
    <label>Labels <input id="spTags" maxlength="200" list="spSug" value="${esc(x.labels.join(', '))}" placeholder="e.g. hot, price, talk to spouse"><datalist id="spSug">${sug.map(l => `<option value="${esc(l)}">`).join('')}</datalist><small class="muted">Separate with commas. You can filter by them.</small></label>
    <label class="mem-mine"><input type="checkbox" id="spStop" ${x.b.stopped ? 'checked' : ''}> They asked us not to contact them</label>
    ${note ? `<p><b>Note:</b> ${esc(note)}</p>` : ''}<div id="mErr" style="color:var(--danger)" role="alert"></div>
    <div class="acts"><button data-spsave="${id}">Save</button><button class="quiet" data-act="close">Close</button></div>` +
    (hist.length ? `<h3 class="sub" style="margin-top:1.2rem">Contact history</h3><ul class="mhist">${hist.map(c => `<li><b>${fmt(dayOf(c.contacted_at))}</b> ${esc([howOf(c.kind), c.outcome, c.staff].filter(Boolean).join(' • '))}</li>`).join('')}</ul>` : '');
  if (!$('dlg').open) $('dlg').showModal();
}

const spReset = () => { SP.assign = false; SP.stage = SP.label = ''; SP.more = false; SP.sel.clear(); };
$('memExtra').addEventListener('change', e => { if (e.target.id === 'spWho') SP.who = e.target.value; else if (e.target.id === 'spAs') MB.asStaff = e.target.checked; else return; spReset(); drawSales(); });
$('memSubs').addEventListener('click', e => { if (mem.sec === 'sales' && e.target.closest('[data-g]')) { spReset(); drawSales(); } });
$('memBody').addEventListener('change', e => {
  const t = e.target; if (mem.sec !== 'sales') return;
  if (t.dataset.spc) { t.checked ? SP.sel.add(+t.dataset.spc) : SP.sel.delete(+t.dataset.spc); spCount(); }
  else if (t.id === 'spAllBox') { SP.sel = new Set(t.checked ? SP.list.map(x => x.id) : []); document.querySelectorAll('[data-spc]').forEach(c => { c.checked = t.checked; }); spCount(); }
  else if (t.id === 'spTo') spCount();
});
$('memBody').addEventListener('click', async e => {
  if (mem.sec !== 'sales') return; const at = s => e.target.closest(s); let b;
  if (at('.ck') || at('.mb-bulk label')) return;
  if ((b = at('[data-spt]'))) {   // the next step they picked is done, so clear it and go back to the usual rhythm
    b.disabled = true; const x = SP.last.find(y => y.id == b.dataset.spt), { error } = await spSave(x.id, x.on && x.on <= todayStr() ? { touched: true, next_step: '', next_on: '' } : { touched: true });
    if (error) alert(error.message); return spReload(error ? '' : `${x.name.split(' ')[0]} is done for today`);
  }
  if ((b = at('[data-spst]'))) { mem.studio = locs.find(l => String(l.id) === b.dataset.spst).id; mem.g = 'all'; spReset(); SP.who = 'all'; $('memBody').innerHTML = '<p class="lead loading">Loading…</p>'; return loadMem(); }
  if ((b = at('[data-spy]') || at('[data-spn]'))) {
    const ok = !!b.dataset.spy, x = SP.last.find(y => y.id == (b.dataset.spy || b.dataset.spn)), first = x.name.split(' ')[0]; b.parentNode.querySelectorAll('button').forEach(z => { z.disabled = true; });
    const { error } = await spSave(x.id, { touched: true, conf: { ...x.cf.c, d: x.cf.d, [x.cf.key]: (ok ? 'y:' : 'n:') + todayStr() } });
    if (error) { alert(error.message); return spReload(); }
    await spReload();
    if (!(SP.by[x.id] || {}).conf) return alert('Confirmations need one more setup step: run sql/demo_confirm.sql in Supabase, then refresh.');
    return toast(ok ? `${first} is confirmed` : `Marked no answer for ${first}`);
  }
  if ((b = at('[data-sps]'))) { SP.stage = b.dataset.sps; SP.label = ''; SP.more = false; SP.sel.clear(); return drawSales(); }
  if ((b = at('[data-spl]'))) { SP.label = SP.label === b.dataset.spl ? '' : b.dataset.spl; SP.sel.clear(); return drawSales(); }
  if ((b = at('[data-spview]'))) { SP.view = b.dataset.spview; try { localStorage.setItem('spView', SP.view); } catch (_) {} SP.assign = false; SP.sel.clear(); return drawSales(); }
  if (at('[data-spold]')) { SP.view = 'list'; SP.stage = 'old'; return drawSales(); }
  if ((b = at('[data-spopen]'))) { const k = b.dataset.spopen; SP.open.has(k) ? SP.open.delete(k) : SP.open.add(k); return spKeep(drawSales); }
  if (at('#spAssign')) { SP.assign = !SP.assign; SP.sel.clear(); return drawSales(); }
  if (at('#spMore')) { SP.more = true; return drawSales(); }
  if (at('#spGive')) { const to = $('spTo').value, n = SP.sel.size; if (n > 1 && !confirm(`Give ${mbWho(to)} ${n} leads?`)) return; at('#spGive').disabled = true; return spGive([...SP.sel], to); }
  if ((b = at('[data-sp]'))) spCard(b.dataset.sp);
});
$('dlgBody').addEventListener('click', async e => {
  const s = e.target.closest('[data-spsave]'); if (!s) return;
  const id = +s.dataset.spsave, x = SP.last.find(y => y.id === id), own = $('spOwn'), to = own && own.value && own.value !== x.owner ? own.value : null; s.disabled = true;
  const { error } = await spSave(id, { next_step: $('spStep').value, next_on: $('spOn').value, stopped: $('spStop').checked, labels: [...new Set($('spTags').value.split(',').map(t => t.trim()).filter(Boolean))].slice(0, 8) });
  if (error) { $('mErr').textContent = error.message; s.disabled = false; return; }
  if (to) { if (!await spGive([id], to)) { s.disabled = false; return; } } else await spReload('Saved');
  $('dlg').close();
});
