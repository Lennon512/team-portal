// ---------- Projection: what a studio still needs this month to hit its revenue goal ----------
// Month to date from the daily numbers (through yesterday), the studio's monthly revenue goal (Targets),
// and the membership invoices still coming due this month (Invoices Coming Due, from the last members upload).
// Needed from new sales = goal - net revenue so far - invoices still coming due. Then: sales needed, per open day,
// and the demos, bookings and leads that takes at the studio's current rates (which you can change to try ideas).
const GP = { studio: '', data: null, over: {}, loading: false };

const gpStudios = () => locs.filter(l => !(GP.closed && GP.closed.has(l.id)) && (!NP.on || myLoc(l.id)));   // new portal view: only the studios they work at
const gpMoney = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(+v || 0)).toLocaleString();
const gpPct = v => v === null || v === undefined || !isFinite(v) ? '–' : Math.round(v * 100) + '%';
const gpNum = (v, d = 1) => v === null || v === undefined || !isFinite(v) ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString();
const gpAdd = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };

// One studio's month so far, goal, invoices still coming due and the last 30 days
async function gpFetch(sid) {
  const td = todayStr(), ms = td.slice(0, 8) + '01', me = ymd(new Date(+td.slice(0, 4), +td.slice(5, 7), 0)), y = gpAdd(td, -1);
  const nms = gpAdd(me, 1), nme = ymd(new Date(+nms.slice(0, 4), +nms.slice(5, 7), 0));
  const [d, t, m, i, h] = await Promise.all([
    db.from('daily_log').select('*').eq('studio_id', sid).gte('day', ms).lte('day', y),
    db.from('studio_targets').select('*').eq('studio_id', sid).maybeSingle(),
    dbAll(() => db.from('member_snapshot').select('grp,next_due,amount,frozen,club_id').eq('studio_id', sid).eq('grp', 'member').gte('next_due', td).lte('next_due', nme).order('club_id')),
    db.from('studio_info').select('hours').eq('location_id', sid).maybeSingle(),
    // The rest of the last 30 days (before this month): rates and average sale always use the last 30 days, so the first days of a month don't swing them
    db.from('daily_log').select('*').eq('studio_id', sid).gte('day', gpAdd(td, -30)).lt('day', ms)]);
  return { sid, td, ms, me, y, rows: d.data || [], hist: h && !h.error ? (h.data || []) : [], tgt: t.data || {}, nms, nme, inv: (m.data || []).filter(r => !r.frozen && r.next_due <= me), invNext: (m.data || []).filter(r => !r.frozen && r.next_due > me), hours: i.data && i.data.hours, err: d.error && d.error.message };
}
// Where the month should finish: earned so far (after refunds) + invoices still due + sales at the last 30 days' pace.
// Studio numbers uses this too (js/daily.js), so both pages say the same thing.
function gpProj(D) {
  const b = gpBase(D), R = [...D.hist, ...D.rows].map(showEff), sold = R.reduce((n, r) => n + (+r.agreements || 0) + (+r.reactivations || 0), 0), days = Math.round((new Date(D.me + 'T00:00') - new Date(D.td + 'T00:00')) / DAY) + 1;
  const sales = R.length ? sold / R.length * (b.avg || 0) * days : 0, need = Math.max(0, b.goal - b.net - b.inv);
  return { net: b.net, ref: b.ref, inv: b.inv, invN: b.invN, sales, goal: b.goal, left: b.left, proj: b.net + b.inv + sales, need, perDay: b.left ? need / b.left : null, salesDay: sales / Math.max(1, b.left) };
}

async function loadGoalPlan() {
  $('pfBody').innerHTML = '<p class="lead loading">Loading…</p>';
  if (!GP.closed) { const c = await db.from('studio_info').select('location_id').eq('temp_closed', true); GP.closed = new Set((c.data || []).map(r => r.location_id)); }
  const L = gpStudios(), mine = ME.role !== 'owner' && ME.location_id && L.some(l => l.id === ME.location_id);
  if (mine && !netOk()) GP.studio = ME.location_id;
  if (NP.on) GP.studio = DL.mine ? (L.find(l => String(l.id) === String(DL.mine)) || {}).id : GP.studio || (mine ? ME.location_id : '');   // same studio as Studio numbers
  if (!GP.studio || !L.some(l => l.id === GP.studio)) GP.studio = (L[0] || {}).id || '';
  if (!GP.studio) { $('pfBody').innerHTML = '<p class="lead">No studios to plan for.</p>'; return; }
  const sid = GP.studio, D = await gpFetch(sid);
  if (sid !== GP.studio) return;   // they clicked another studio while this was loading
  GP.data = D; GP.next = false;
  GP.over = {};
  drawGoalPlan();
}

function gpBase(D = GP.data) {
  const rows = D.rows.map(showEff), S = k => rows.reduce((n, r) => n + (+r[k] || 0), 0);
  const rev = S('revenue'), ref = S('refunds'), leads = S('leads'), booked = S('demos_booked'), held = S('demos_held'), dsales = S('demo_sales'), newS = S('agreements'), back = S('reactivations');
  const sales = newS + back;
  // Average sale from the Agreements Log: total sale amount ÷ number of agreements (new + back), add-ons left out.
  // Until every day this month has that total saved (sql/daily_agreement_amount.sql + the next import), fall back to revenue ÷ sales.
  const fromLog = D.rows.length > 0 && D.rows.every(r => r.agreement_amount !== null && r.agreement_amount !== undefined), agrAmt = fromLog ? S('agreement_amount') : null;
  // Open days left, today through the end of the month (days the studio's hours say it's closed don't count)
  const H = typeof parseHours === 'function' ? parseHours(D.hours) : null;
  const shut = x => { const h = H && H[SDAYS[new Date(x + 'T00:00').getDay()]]; return !!(h && h.closed); };
  let left = 0, closedDays = 0, nextOpen = 0; for (let x = D.td; x <= D.me; x = gpAdd(x, 1)) { if (shut(x)) closedDays++; else left++; }
  for (let x = D.nms; x <= D.nme; x = gpAdd(x, 1)) if (!shut(x)) nextOpen++;
  // Rates and average sale: the last 30 days (through yesterday), this month's days included
  const R = [...(D.hist || []), ...D.rows].map(showEff), H9 = k => R.reduce((n, r) => n + (+r[k] || 0), 0);
  const hSales = H9('agreements') + H9('reactivations'), withAmt = R.filter(r => r.agreement_amount !== null && r.agreement_amount !== undefined);
  const hAmtSales = withAmt.reduce((n, r) => n + (+r.agreements || 0) + (+r.reactivations || 0), 0);
  const rate = (n, d) => ({ v: d ? n / d : null, src: '30', n, d });
  const L2D = rate(H9('demos_booked'), H9('leads')), SHOW = rate(H9('demos_held'), H9('demos_booked')), CLOSE = rate(H9('demo_sales'), H9('demos_held'));
  const AVG = hAmtSales ? { v: withAmt.reduce((n, r) => n + (+r.agreement_amount || 0), 0) / hAmtSales, src: '30', d: hAmtSales } : hSales ? { v: H9('revenue') / hSales, src: '30', d: hSales } : { v: null, src: 'none' };
  return { rev, ref, net: rev - ref, leads, booked, held, dsales, newS, back, sales, days: D.rows.length,
    goal: +D.tgt.revenue_goal || 0, inv: D.inv.reduce((n, r) => n + (+r.amount || 0), 0), invN: D.inv.length, left, closedDays, nextOpen, invNext: D.invNext.reduce((n, r) => n + (+r.amount || 0), 0),
    l2d: L2D.v, show: SHOW.v, close: CLOSE.v, agrAmt, fromLog, avg: AVG.v, src: { l2d: L2D, show: SHOW, close: CLOSE, avg: AVG } };
}

// ----- New portal view only: out of reach, next month, and what would help most -----
const gpUp = v => v === null || v === undefined || !isFinite(v) ? '–' : Math.ceil(v - 1e-9).toLocaleString();   // whole people
const gpSales = v => v !== null && v !== undefined && v >= 10 ? gpUp(v) : gpNum(v);   // sales keep a decimal while they're small: 0.8 a day isn't 1 a day
const gpChain = (sales, close, show, l2d, open) => { const h = sales !== null && close ? sales / close : null, b = h !== null && show ? h / show : null, l = b !== null && l2d ? b / l2d : null, d = x => x !== null && open ? x / open : null;
  return `<div class="gp2-chain" aria-label="What that takes each day"><div><b>${gpUp(d(l))}</b><span>leads a day</span></div><i aria-hidden="true">→</i><div><b>${gpUp(d(b))}</b><span>bookings a day</span></div><i aria-hidden="true">→</i><div><b>${gpUp(d(h))}</b><span>demos a day</span></div><i aria-hidden="true">→</i><div class="end"><b>${gpSales(d(sales))}</b><span>sales a day</span></div></div>`; };
// Each rate that's below its goal (Targets): how many more sales the last 30 days would have had at the goal, and what they're worth
function gpLevers(D, b) {
  const T = k => D.tgt[k] === null || D.tgt[k] === undefined || D.tgt[k] === '' ? DEF_T[k] : +D.tgt[k], { l2d, show, close } = b.src, low = (v, g) => v !== null && Math.round(v * 100) < Math.round(g * 100);
  const L = [['close', 'Close rate', close.v, T('close_target'), close.d * T('close_target') - close.n, close.d], ['show', 'Show rate', show.v, T('show_target'), (show.d * T('show_target') - show.n) * (close.v || 0), show.d], ['l2d', 'Leads who booked', l2d.v, T('l2d_target'), (l2d.d * T('l2d_target') - l2d.n) * (show.v || 0) * (close.v || 0), l2d.d]];
  return L.filter(([, , v, g, n, d]) => d >= 3 && low(v, g) && n > 0).map(([k, t, v, g, n]) => ({ k, t, v, g, n, $: n * (b.avg || 0) })).sort((x, y) => y.n - x.n);
}
const GP_TIP = { close: 'You already have the people coming in. Ask for the sale every time and follow up the same day.', show: 'Text the day before, call the morning of, and rebook no-shows the same day.', l2d: 'Reach new leads within minutes and offer two set times.' };
function gpHelp(D, b) {
  const L = gpLevers(D, b), top = L[0], m = v => gpMoney(Math.round(v / 10) * 10);
  if (!top) return b.src.close.d >= 3 ? '<section class="gp2-card"><div class="gp2-head"><h3>What would help most</h3></div><p class="gphl">Every rate hit its goal over the last 30 days. More leads is what grows it from here.</p></section>' : '';
  return `<section class="gp2-card"><div class="gp2-head"><h3>What would help most</h3><span>if you had hit each goal over the last 30 days</span></div>
    <div class="gphelp">${L.map((x, i) => `<div class="gphr${i ? '' : ' top'}"><div><b>${x.t}</b><small>${gpPct(x.v)} now, goal ${gpPct(x.g)}</small></div><div class="gphb" aria-hidden="true"><i style="width:${Math.max(2, x.n / top.n * 100).toFixed(0)}%"></i></div><div class="gphn"><b>${x.n < .95 ? 'Less than 1' : '+' + Math.round(x.n)} sale${x.n < 1.5 ? '' : 's'}</b>${b.avg ? `<small>about ${m(x.$)}</small>` : ''}</div><div class="gphg">${dlLink(x.k)}</div></div>`).join('')}</div>
    <p class="gphl"><b>Start with ${{ close: 'closing', show: 'getting people to show up', l2d: 'booking leads' }[top.k]}.</b> ${GP_TIP[top.k]}</p></section>`;
}
function gpNext(D, b) {
  const mo = new Date(D.nms + 'T00:00').toLocaleDateString('en-US', { month: 'long' }), need = Math.max(0, b.goal - b.invNext), sales = b.avg ? need / b.avg : null;
  return `<section class="gp2-card gp2-hero"><div class="gp2-big"><b>${gpSales(sales !== null && b.nextOpen ? sales / b.nextOpen : null)}</b><div><strong>sales a day to hit ${mo}’s goal</strong><span>${gpMoney(b.goal)} goal • ${gpMoney(b.invNext)} in invoices due so far • ${gpMoney(need)} to make up over ${b.nextOpen} open days</span></div></div>${gpChain(sales, b.close, b.show, b.l2d, b.nextOpen)}</section>`;
}

function drawGoalPlan() {
  const D = GP.data, b = gpBase(), O = GP.over, nm = (locs.find(l => l.id === D.sid) || {}).name || '';
  const v = k => O[k] !== undefined ? O[k] : b[k];   // your what-if value, or the real month-to-date number
  const avg = v('avg'), close = v('close'), show = v('show'), l2d = v('l2d');
  const need = b.goal ? b.goal - b.net - b.inv : null, needPos = need !== null ? Math.max(0, need) : null;
  const salesN = needPos !== null && avg ? needPos / avg : null, perDay = b.left ? needPos / b.left : null, salesDay = salesN !== null && b.left ? salesN / b.left : null;
  const heldN = salesN !== null && close ? salesN / close : null, bookN = heldN !== null && show ? heldN / show : null, leadN = bookN !== null && l2d ? bookN / l2d : null;
  const day = x => x !== null && b.left ? x / b.left : null;
  const mLong = new Date(D.td + 'T00:00').toLocaleDateString('en-US', { month: 'long' }), thru = D.y >= D.ms ? new Date(D.y + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
  const pills = gpStudios().map(l => `<button class="${l.id === D.sid ? 'on' : ''}" data-gps="${l.id}">${esc(l.name)}</button>`).join('');
  const kc = (label, val, sub, k) => `<div class="gpk"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}${k && O[k] !== undefined ? '<em>what-if</em>' : ''}</div>`;
  const inp = (k, val, pct) => `<input class="gpin" type="number" inputmode="decimal" step="${pct ? 1 : 5}" min="0" data-gpk="${k}" value="${val === null || val === undefined ? '' : pct ? Math.round(val * 100) : Math.round(val)}" aria-label="${k}">${pct ? '%' : ''}`;
  const ok = need !== null, daysLeft = Math.round((new Date(D.me + 'T00:00') - new Date(D.td + 'T00:00')) / DAY) + 1;
  // New portal view: more than twice their usual sales pace is out of reach, so say where the month is heading instead
  const pj = NP.on && ok ? gpProj(D) : null, far = !!pj && need > 0 && !Object.keys(O).length && perDay > pj.salesDay * 2;
  const pctOf = x => b.goal ? Math.max(0, Math.min(100, x / b.goal * 100)) : 0;
  const pEarn = pctOf(b.net), pInv = Math.min(100 - pEarn, pctOf(b.inv)), pNeed = needPos ? Math.min(100 - pEarn - pInv, pctOf(needPos)) : 0;
  const due = new Date(D.me + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const fine = `Revenue is ClubReady Gross Sales; average sale is the Agreements Log's total sale amount divided by the number of agreements (new plus reactivations, add-ons left out). Average sale and the conversion rates are the last 30 days through yesterday, so a slow or busy first few days of the month don't swing the plan. Invoices are from the latest Members &amp; prospects upload (frozen memberships left out).`;
  const rate = (label, val, sub, k) => `<div class="gp2-rate"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}${k && O[k] !== undefined ? '<em>what-if</em>' : ''}</div>`;
  if (NP.on && $('npGp')) { const L = gpStudios(); $('npTitle').textContent = 'Performance • ' + nm; const mo = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'long' }), wk = daysLeft <= 7 && ok && b.avg; if (!wk) GP.next = false;
    $('npGp').innerHTML = (wk ? `<span class="tabs toseg" role="group" aria-label="Month">${[['', mo(D.ms)], ['1', mo(D.nms)]].map(([k, l]) => `<button type="button" data-gpm="${k}" class="${!!GP.next === !!k ? 'on' : ''}" aria-pressed="${!!GP.next === !!k}">${l}</button>`).join('')}</span>` : '') + (L.length > 1 ? `<select id="gpSel" aria-label="Studio">${L.map(l => `<option value="${l.id}" ${l.id === D.sid ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : ''); $('npGp').querySelectorAll('[data-gpm]').forEach(x => { x.onclick = () => { GP.next = !!x.dataset.gpm; drawGoalPlan(); }; }); $('gpSel') && ($('gpSel').onchange = e => { GP.studio = DL.mine = e.target.value; loadGoalPlan(); }); }
  const nx = NP.on && GP.next && ok;   // looking at next month
  $('pfBody').innerHTML = (NP.on ? '' : `<div class="tabs gptabs" role="tablist" aria-label="Studio">${netOk() || ME.role === 'owner' ? pills : `<button class="on">${esc(nm)}</button>`}</div>`) +
    (D.err ? `<p class="err">Could not load the daily numbers: ${esc(D.err)}</p>` : '') +
    (nx ? gpNext(D, { ...b, avg, close, show, l2d }) : `<p class="muted gpnote">${NP.on ? '' : esc(nm) + ' • '}${mLong} to date${thru ? ` (through ${thru}, ${b.days} day${b.days === 1 ? '' : 's'} of numbers)` : ' (no days in yet)'} • ${b.left} open day${b.left === 1 ? '' : 's'} left including today${b.closedDays ? ` (${b.closedDays} closed day${b.closedDays === 1 ? '' : 's'} not counted)` : ''}</p>` +
    (!ok ? '<section class="gp2-card"><p class="lead" style="margin:0">Set a monthly revenue goal for this studio (Daily tab → <b>Targets</b>) to see what it takes.</p></section>' :
    // 1. The headline: sales needed a day
    (far ? ''
    : need <= 0 ? `<section class="gp2-card gp2-hero done"><div class="gp2-big"><b>✓</b><div><strong>On track for the ${gpMoney(b.goal)} goal</strong><span>Revenue so far plus the invoices coming due already covers it, ${gpMoney(-need)} over. Every sale from here is extra.</span></div></div></section>`
    : `<section class="gp2-card gp2-hero">
      <div class="gp2-big"><b>${NP.on ? gpSales(salesDay) : gpNum(salesDay)}</b><div><strong>sales a day to hit the goal</strong><span>${perDay !== null ? gpMoney(perDay) + ' in sales a day' : ''} • ${salesN !== null ? gpNum(salesN) + ' sales' : '–'} over the ${b.left} open day${b.left === 1 ? '' : 's'} left${avg ? ` at ${gpMoney(avg)} each` : ''}${Object.keys(O).length ? ' <em class="gp2-wi">what-if</em>' : ''}</span></div></div>
      ${NP.on ? gpChain(salesN, close, show, l2d, b.left) : `<div class="gp2-chain" aria-label="What that takes each day">
        <div><b>${gpNum(day(leadN))}</b><span>leads a day</span></div><i aria-hidden="true">→</i>
        <div><b>${gpNum(day(bookN))}</b><span>bookings a day</span></div><i aria-hidden="true">→</i>
        <div><b>${gpNum(day(heldN))}</b><span>demos a day</span></div><i aria-hidden="true">→</i>
        <div class="end"><b>${gpNum(salesDay)}</b><span>sales a day</span></div>
      </div>`}</section>`) +

    // 2. Revenue to goal: earned, invoices still coming, what sales have to make up
    `<section class="gp2-card"><div class="gp2-head"><h3>Revenue to goal</h3><span><b>${gpMoney(b.goal)}</b> goal</span></div>${far ? `<div class="gpshort"><strong>Projected to finish about ${gpMoney(Math.round((b.goal - pj.proj) / 100) * 100)} short</strong><p>That’s near ${gpMoney(pj.proj)} of the ${gpMoney(b.goal)} goal. Hitting it would take ${gpUp(salesDay)} sales a day, so here’s one you can still get:</p>${(() => { const have = b.net + b.inv; let t = (Math.floor(have / 1000) + 1) * 1000, n = Math.ceil((t - have) / (b.avg || 1) - 1e-9); if (n < 2) t += 1000; t = Math.min(t, b.goal); n = Math.ceil((t - have) / (b.avg || 1) - 1e-9); return b.avg ? `<p class="gpwin"><b>${n} more sale${n === 1 ? '' : 's'}</b> gets you past <b>${gpMoney(t)}</b>.</p>` : ''; })()}</div>` : ''}
      <div class="gp2-bar" role="img" aria-label="${gpMoney(b.net)} earned, ${gpMoney(b.inv)} in invoices still coming due, ${needPos ? gpMoney(needPos) + ' still needed from sales' : 'goal covered'}">
        <i class="earn" style="width:${pEarn.toFixed(1)}%"></i><i class="inv" style="width:${pInv.toFixed(1)}%"></i><i class="need" style="width:${pNeed.toFixed(1)}%"></i></div>
      <div class="gp2-legend">
        <div><i class="earn"></i><span>Earned so far</span><b>${gpMoney(b.net)}</b><small>${Math.round(b.net / b.goal * 100)}% of goal</small></div>
        <div><i class="inv"></i><span>Invoices still coming</span><b>${gpMoney(b.inv)}</b><small>${b.invN} membership invoice${b.invN === 1 ? '' : 's'} through ${due}</small></div>
        <div class="gp2-make"><i class="need"></i><span>To make up from sales</span><b>${need <= 0 ? '$0' : gpMoney(need)}</b><small>${need <= 0 ? 'covered' : Math.round(needPos / b.goal * 100) + '% of goal'}</small></div>
      </div></section>`) ) +
    (NP.on && ok ? gpHelp(D, b) : '') +
    // 3. The rates behind it (what-if lives here)
    `<section class="gp2-card"><div class="gp2-head"><h3>Your rates, last 30 days${NP.on ? ` <details class="dlinfo"><summary aria-label="Where these numbers come from">ⓘ</summary><div>${fine}</div></details>` : ''}</h3><span>${mLong} so far: ${gpMoney(b.rev)} revenue${b.ref ? ` • ${gpMoney(b.ref)} refunds` : ''}</span></div>
      <div class="gp2-rates">
        ${rate('Average sale', avg ? gpMoney(avg) : '–', b.src.avg.d ? `${Math.round(b.src.avg.d)} agreement${Math.round(b.src.avg.d) === 1 ? '' : 's'}` : 'no sales yet', 'avg')}
        ${rate('Close', gpPct(close), `${Math.round(b.src.close.n)} sold of ${Math.round(b.src.close.d)} demos`, 'close')}
        ${rate('Show', gpPct(show), `${Math.round(b.src.show.n)} of ${Math.round(b.src.show.d)} booked showed`, 'show')}
        ${rate('Lead → demo', gpPct(l2d), `${Math.round(b.src.l2d.n)} booked of ${Math.round(b.src.l2d.d)} leads`, 'l2d')}
      </div>
      ${ok ? `<details class="gpwhat"${Object.keys(O).length ? ' open' : ''}><summary>Try different numbers</summary>
        <p class="muted" style="margin:.3rem 0 .6rem;font-size:.85rem">Change the average sale or a rate to see what it would take, for example “what if we closed 50%?”. This doesn’t change any saved numbers.</p>
        <div class="gpins"><label>Average sale $${inp('avg', avg)}</label><label>Close ${inp('close', close, 1)}</label><label>Show ${inp('show', show, 1)}</label><label>Lead → demo ${inp('l2d', l2d, 1)}</label>
          ${Object.keys(O).length ? '<button class="quiet sm" id="gpReset">Back to the real numbers</button>' : ''}</div>
      </details>` : ''}</section>` +
    (NP.on ? '' : `<p class="muted gpnote">${fine}</p>`);
}

$('pfBody').addEventListener('click', e => {
  if (PF.tab !== 'projection') return;
  const pp = e.target.closest('[data-dlppl]'); if (pp) { dlPeople(pp.dataset.dlppl, GP.data.sid); return; }
  const s = e.target.closest('[data-gps]'); if (s) { GP.studio = s.dataset.gps; loadGoalPlan(); return; }
  if (e.target.id === 'gpReset') { GP.over = {}; drawGoalPlan(); }
});
$('pfBody').addEventListener('change', e => {
  if (PF.tab !== 'projection' || !e.target.dataset.gpk) return;
  const k = e.target.dataset.gpk, raw = e.target.value.trim(), n = +raw;
  if (raw === '' || !isFinite(n) || n <= 0) delete GP.over[k]; else GP.over[k] = k === 'avg' ? n : n / 100;
  drawGoalPlan();
});
