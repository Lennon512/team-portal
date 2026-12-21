// ---------- Daily numbers filled in from ClubReady ----------
// When ClubReady reports are imported on the Members page (by hand or by the morning bot), count
// each day's leads, contacts, demos, sales, cancels and stretches and save them to the Daily log,
// so the Daily, Weekly, Month-to-date and Last-30-days reviews fill themselves in.
// Only the numbers ClubReady can answer are written. Payroll and available slots stay as managers typed them. A column is only touched when its report came with the upload.
const AUTO_DAYS = 45;
// Demos are ClubReady's "Stretching Assessment" bookings (older ones are "Stretching Consultation"; follow-up visits don't count).
const isDemo = d => /assessment|consultation/i.test(String(d || '')) && !/follow/i.test(String(d || ''));
// Close % counts a new sale (no previous agreements) on the day
// they bought, from anyone who has had a completed assessment before or on that day (e.g. demo in September, bought in November).   // how far back each import refreshes (covers this week, this month and the last 30 days)
const AUTO_DL = new Set(['revenue', 'refunds', 'leads', 'contacts', 'demos_booked', 'demos_held', 'agreements', 'reactivations', 'demo_sales', 'new_eft', 'agreement_amount', 'cancellations', 'freezes', 'active_members', 'stretches_completed', 'staff_util']);

// Show % per person: a demo that didn't happen (no-show or cancel) is forgiven when the same client completes a demo
// within SHOW_WINDOW days of it, before or after. If the completed demo came after the miss it is a "rebooked save".
// A client who misses more than once without coming in is counted once per SHOW_WINDOW days.
// Demos still open (upcoming, or not logged off yet) aren't counted until ClubReady marks them.
// demos: [{ id, day, st }] (one per Booking ID). Returns { day: { booked, held, saves } } through `last`.
const SHOW_WINDOW = 30;
function showPeople(demos, last) {
  const out = {}, put = (d, k) => { if (d > last) return; const o = out[d] = out[d] || { booked: 0, held: 0, saves: 0 }; o[k]++; };
  const gap = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / DAY);
  const byPerson = {};
  demos.forEach(b => { const st = String(b.st || '').trim();
    const kind = /^completed/i.test(st) ? 'done' : /no ?show|cancel/i.test(st) ? 'miss' : 'open';   // anything else (Open Booking, checked in) isn't settled yet
    if (kind !== 'open') (byPerson[b.id] = byPerson[b.id] || []).push({ day: b.day, kind }); });
  Object.values(byPerson).forEach(L => {
    L.sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0);
    const shows = L.filter(x => x.kind === 'done').map(x => x.day), saved = new Set();
    let lastMiss = null;
    L.forEach(x => {
      if (x.kind === 'done') { put(x.day, 'held'); put(x.day, 'booked'); return; }
      const after = shows.find(d => d >= x.day && gap(x.day, d) <= SHOW_WINDOW);
      if (after) { if (!saved.has(after)) { saved.add(after); put(after, 'saves'); } return; }
      if (shows.some(d => d < x.day && gap(d, x.day) <= SHOW_WINDOW)) return;   // already came in: a second demo they skipped isn't a no-show
      if (lastMiss && gap(lastMiss, x.day) <= SHOW_WINDOW) return;            // same person missing again: counted once
      lastMiss = x.day; put(x.day, 'booked');
    });
  });
  return out;
}
// A daily_log row with Booked / Held taken from the per-person counts when that day has them (ClubReady's counts otherwise)
const showEff = r => !r || r.show_booked === null || r.show_booked === undefined ? r : { ...r, cr_booked: r.demos_booked, cr_held: r.demos_held, demos_booked: +r.show_booked || 0, demos_held: +r.show_held || 0 };

function buildDailyAuto() {
  const { leads, contacts, bookings, agreements, cancels, invoices } = imp.data;
  const last = dAdd(todayStr(), -1), first = dAdd(last, -(AUTO_DAYS - 1)), inRange = d => d && d >= first && d <= last;
  const days = {}; for (let d = first; d <= last; d = dAdd(d, 1)) days[d] = {};
  const cols = new Set(), add = (d, k, n = 1) => { if (inRange(d)) days[d][k] = (days[d][k] || 0) + n; };
  const want = (...ks) => ks.forEach(k => cols.add(k));
  const asmt = {};   // person -> days of their completed Stretching Assessments (demos)

  // Leads, booked and held demos come from the Sales Process report (loaded each morning by the bot), not from here.

  // Contacts: every call, text, email or visit logged in ClubReady
  if (contacts) { want('contacts'); contacts.forEach(r => add(toDay(r['Contact Date']), 'contacts')); }

  if (bookings) {
    // The log lists each booking once per event (booked, moved, completed), so keep one row per Booking ID
    const seen = new Map();
    bookings.forEach(r => { const id = +r['User ID'], t = toDT(r['Booking Date']); if (!id || !t) return;
      const key = r['Booking ID'] ? 'b' + r['Booking ID'] : id + '|' + t.getTime() + '|' + (r['Booking Start'] || '');
      seen.set(key, { id, t, day: ymd(t), st: String(r['Current Status'] || ''), demo: isDemo(r['Booking Detail']) }); });
    const B = [...seen.values()], done = b => /^completed/i.test(b.st), dropped = b => /cancel/i.test(b.st) && !/late/i.test(b.st);
    // Stretches completed: every finished session that day
    want('stretches_completed'); B.forEach(b => { if (done(b)) add(b.day, 'stretches_completed'); });
    // Who has had a completed Stretching Assessment / Consultation (a demo), and when: used for Close % below
    B.forEach(b => { if (b.demo && done(b)) (asmt[b.id] = asmt[b.id] || []).push(b.day); });
    // Show %, counted per person (sql/daily_show_people.sql)
    want('show_booked', 'show_held', 'show_saves');
    const sp = showPeople(B.filter(b => b.demo), last);
    Object.entries(sp).forEach(([d, v]) => { add(d, 'show_booked', v.booked); add(d, 'show_held', v.held); add(d, 'show_saves', v.saves); });
  }

  // Agreements (add-ons don't count). The Agreements Log's last column, Previous Agreements, decides:
  // 0 previous = a new sale (Sales); more than 0 = a reactivation (React.).
  // Close %: a new sale from someone who has had a completed assessment on or before the day they bought, counted on the day they bought.
  if (agreements) {
    want('agreements', 'new_eft');
    const pk = agreements.length ? Object.keys(agreements[0]).find(k => /prev/i.test(k) && /agree/i.test(k)) : null;
    if (pk) want('reactivations');
    // The sale amount of each agreement (the Invoice column, same one payroll uses for commission), for Average sale
    const ak = agreements.length ? (Object.keys(agreements[0]).find(k => /^invoice$/i.test(k.trim())) || Object.keys(agreements[0]).find(k => /total|amount/i.test(k) && !/prev|#|id|eft/i.test(k))) : null;
    if (ak) want('agreement_amount');
    if (bookings) want('demo_sales');
    const ds = new Set();
    agreements.forEach(r => { const id = +r['User ID']; if (!id) return; const item = String(r['Description'] || '').split('\n')[0]; if (/add-on/i.test(item)) return;
      const t = toDT(r['Date']); if (!t) return; const d = ymd(t), prev = pk ? (parseFloat(r[pk]) || 0) : 0;
      add(d, prev > 0 ? 'reactivations' : 'agreements'); add(d, 'new_eft', +r['New EFT'] || 0);
      if (ak) add(d, 'agreement_amount', parseFloat(String(r[ak] ?? '').replace(/[$,]/g, '')) || 0);
      if (!prev && (asmt[id] || []).some(a => a <= d) && !ds.has(id)) { ds.add(id); add(d, 'demo_sales'); } });
  }

  // Cancellations: people whose membership is now cancelled, on the day they cancelled (plan changes don't count).
  // Freezes: the first freeze event in a stretch of freezing, so a monthly pushed-out invoice isn't counted again.
  if (cancels) {
    want('cancellations', 'freezes');
    buildCx().rows.forEach(r => { if (r.kind === 'cancelled') add(r.event_on, 'cancellations'); });
    let cur = 0; const fz = {};
    cancels.forEach(x => { if (x['User Id']) cur = +x['User Id']; const t = toDT(x['Change Date']), type = String(x['Change Type'] || '');
      if (cur && t && /membership/i.test(String(x['Description'] || '')) && /freeze|frozen|pushed out/i.test(type) && !/un-?frozen/i.test(type)) (fz[cur] = fz[cur] || []).push(ymd(t)); });
    Object.values(fz).forEach(L => { L.sort(); let prev = null; L.forEach(d => { if (!prev || (new Date(d + 'T00:00') - new Date(prev + 'T00:00')) / DAY > 25) add(d, 'freezes'); prev = d; }); });
  }

  // Active members: people with a monthly invoice due in the next 30 days, as of the latest day
  if (invoices) {
    want('active_members');
    const to = dAdd(todayStr(), 30), ids = new Set();
    invoices.forEach(r => { const id = +r['User ID'], d = toDay(r['Due Date']); if (id && d && d <= to && r['Invoice Type'] !== 'Monthly Freeze Fee') ids.add(id); });
    if (ids.size) days[last].active_members = ids.size;
  }

  if (!cols.size) return [];
  const now = new Date().toISOString();
  return Object.entries(days).map(([day, v]) => {
    const row = { studio_id: mem.studio, day, updated_by: ME.id, updated_at: now };
    cols.forEach(k => { row[k] = k === 'active_members' ? (v[k] ?? null) : k === 'new_eft' || k === 'agreement_amount' ? Math.round((v[k] || 0) * 100) / 100 : (v[k] || 0); });
    return row;
  }).map(r => { if ('active_members' in r && r.active_members === null) delete r.active_members; return r; });
}

// Save in batches. Rows without an active-members count go separately so the count already saved for that day is kept.
// Sessions not logged off: past bookings still "Open Booking" (or checked in) in ClubReady, so never marked completed,
// no-show or cancelled. Saved per studio and day for the last 14 days the upload covers, for the Studio Lead task
// "Ensure all sessions from yesterday were properly logged off". Needs sql/task_shared.sql.
async function saveOpenSessions() {
  const bookings = imp.data.bookings; if (!bookings || !bookings.length || !mem.studio) return null;
  const seen = new Map(); let min = null;
  const last = dAdd(todayStr(), -1);
  bookings.forEach(r => { const t = toDT(r['Booking Date']); if (!t) return; const day = ymd(t); if (!min || day < min) min = day;
    const key = r['Booking ID'] ? 'b' + r['Booking ID'] : (r['User ID'] || '') + '|' + t.getTime() + '|' + (r['Booking Start'] || '');
    seen.set(key, { day, t, st: String(r['Current Status'] || '').trim(), start: r['Booking Start'],
      who: `${r['First Name'] || ''} ${r['Last Name'] || ''}`.trim(), what: String(r['Booking Detail'] || '').split('\n')[0].trim() }); });
  if (!min) return null;
  const first = [dAdd(last, -13), min].sort()[1];   // only days the report actually covers
  const rows = [], byDay = {}, now = new Date().toISOString();
  for (let d = first; d <= last; d = dAdd(d, 1)) rows.push(byDay[d] = { studio_id: mem.studio, day: d, n: 0, list: [], updated_at: now });
  const timeOf = b => { const s = toDT(b.start) || b.t; return s && (s.getHours() || s.getMinutes()) ? s.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''; };
  [...seen.values()].sort((a, b) => a.t - b.t).forEach(b => { const r = byDay[b.day]; if (!r || !/^open|checked.?in/i.test(b.st)) return;
    r.n++; if (r.list.length < 40) r.list.push({ who: b.who, at: timeOf(b), what: b.what }); });
  if (!rows.length) return null;
  const { error } = await db.from('session_open').upsert(rows, { onConflict: 'studio_id,day' });
  return error;
}

async function saveDailyAuto() {
  const rows = buildDailyAuto(); if (!rows.length) return null;
  const groups = [rows.filter(r => 'active_members' in r), rows.filter(r => !('active_members' in r))].filter(g => g.length);
  for (const g of groups) for (let i = 0; i < g.length; i += 200) {
    // Columns added by later SQL files (sql/daily_demo_sales.sql, sql/daily_agreement_amount.sql): if one hasn't been run yet, save everything else
    let batch = g.slice(i, i + 200), { error } = await db.from('daily_log').upsert(batch, { onConflict: 'studio_id,day' });
    for (const k of ['demo_sales', 'agreement_amount', 'show_booked', 'show_held', 'show_saves']) if (error && error.message.includes(k)) {
      batch = batch.map(({ [k]: _, ...r }) => r); ({ error } = await db.from('daily_log').upsert(batch, { onConflict: 'studio_id,day' }));
    }
    if (error) return error;
  }
  DL.from = ''; DL.to = '';   // the Daily page reloads fresh next time it opens
  return null;
}
