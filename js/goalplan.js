// ---------- Projection: what a studio still needs this month to hit its revenue goal ----------
// Month to date from the daily numbers (through yesterday), the studio's monthly revenue goal (Targets),
// and the membership invoices still coming due this month (Invoices Coming Due, from the last members upload).
// Needed from new sales = goal - net revenue so far - invoices still coming due. Then: sales needed, per open day,
// and the demos, bookings and leads that takes at the studio's current rates (which you can change to try ideas).
const GP = { studio: '', data: null, over: {}, loading: false };

const gpStudios = () => locs.filter(l => !(GP.closed && GP.closed.has(l.id)));
const gpMoney = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(+v || 0)).toLocaleString();
const gpPct = v => v === null || v === undefined || !isFinite(v) ? '–' : Math.round(v * 100) + '%';
const gpNum = (v, d = 1) => v === null || v === undefined || !isFinite(v) ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString();
const gpAdd = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };

async function loadGoalPlan() {
  $('pfBody').innerHTML = '<p class="lead loading">Loading…</p>';
  if (!GP.closed) { const c = await db.from('studio_info').select('location_id').eq('temp_closed', true); GP.closed = new Set((c.data || []).map(r => r.location_id)); }
  const L = gpStudios(), mine = ME.role !== 'owner' && ME.location_id && L.some(l => l.id === ME.location_id);
  if (mine && !netOk()) GP.studio = ME.location_id;
  if (!GP.studio || !L.some(l => l.id === GP.studio)) GP.studio = (L[0] || {}).id || '';
  if (!GP.studio) { $('pfBody').innerHTML = '<p class="lead">No studios to plan for.</p>'; return; }
  const td = todayStr(), ms = td.slice(0, 8) + '01', me = ymd(new Date(+td.slice(0, 4), +td.slice(5, 7), 0)), y = gpAdd(td, -1);
  const sid = GP.studio;
  const [d, t, m, i, h] = await Promise.all([
    db.from('daily_log').select('*').eq('studio_id', sid).gte('day', ms).lte('day', y),
    db.from('studio_targets').select('*').eq('studio_id', sid).maybeSingle(),
    db.from('member_snapshot').select('grp,next_due,amount,frozen').eq('studio_id', sid).eq('grp', 'member').gte('next_due', td).lte('next_due', me).limit(5000),
    db.from('studio_info').select('hours').eq('location_id', sid).maybeSingle(),
    // The 90 days before this month: used for rates and average sale until this month has enough of its own
    db.from('daily_log').select('day,revenue,leads,demos_booked,demos_held,demo_sales,agreements,reactivations,agreement_amount').eq('studio_id', sid).gte('day', gpAdd(ms, -90)).lt('day', ms)]);
  if (sid !== GP.studio) return;   // they clicked another studio while this was loading
  GP.data = { sid, td, ms, me, y, rows: d.data || [], hist: h && !h.error ? (h.data || []) : [], tgt: t.data || {}, inv: (m.data || []).filter(r => !r.frozen), hours: i.data && i.data.hours, err: d.error && d.error.message };
  GP.over = {};
  drawGoalPlan();
}

function gpBase() {
  const D = GP.data, S = k => D.rows.reduce((n, r) => n + (+r[k] || 0), 0);
  const rev = S('revenue'), ref = S('refunds'), leads = S('leads'), booked = S('demos_booked'), held = S('demos_held'), dsales = S('demo_sales'), newS = S('agreements'), back = S('reactivations');
  const sales = newS + back;
  // Average sale from the Agreements Log: total sale amount ÷ number of agreements (new + back), add-ons left out.
  // Until every day this month has that total saved (sql/daily_agreement_amount.sql + the next import), fall back to revenue ÷ sales.
  const fromLog = D.rows.length > 0 && D.rows.every(r => r.agreement_amount !== null && r.agreement_amount !== undefined), agrAmt = fromLog ? S('agreement_amount') : null;
  // Open days left, today through the end of the month (days the studio's hours say it's closed don't count)
  const H = typeof parseHours === 'function' ? parseHours(D.hours) : null;
  let left = 0, closedDays = 0; for (let x = D.td; x <= D.me; x = gpAdd(x, 1)) { const h = H && H[SDAYS[new Date(x + 'T00:00').getDay()]]; if (h && h.closed) closedDays++; else left++; }
  // Rates and average sale: this month's once it has enough to go on, otherwise the last 90 days (this month included)
  const R = [...(D.hist || []), ...D.rows], H9 = k => R.reduce((n, r) => n + (+r[k] || 0), 0);
  const hSales = H9('agreements') + H9('reactivations'), withAmt = R.filter(r => r.agreement_amount !== null && r.agreement_amount !== undefined);
  const hAmtSales = withAmt.reduce((n, r) => n + (+r.agreements || 0) + (+r.reactivations || 0), 0);
  const hAvg = hAmtSales >= 3 ? withAmt.reduce((n, r) => n + (+r.agreement_amount || 0), 0) / hAmtSales : hSales ? H9('revenue') / hSales : null;
  const pick = (num, den, hNum, hDen, min) => den >= min ? { v: num / den, src: 'month' } : hDen ? { v: hNum / hDen, src: '90', n: hNum, d: hDen } : den ? { v: num / den, src: 'month' } : { v: null, src: 'none' };
  const L2D = pick(booked, leads, H9('demos_booked'), H9('leads'), 10), SHOW = pick(held, booked, H9('demos_held'), H9('demos_booked'), 5), CLOSE = pick(dsales, held, H9('demo_sales'), H9('demos_held'), 5);
  const AVG = sales >= 3 ? { v: (fromLog ? agrAmt : rev) / sales, src: 'month' } : hAvg ? { v: hAvg, src: '90', d: hAmtSales >= 3 ? hAmtSales : hSales } : sales ? { v: (fromLog ? agrAmt : rev) / sales, src: 'month' } : { v: null, src: 'none' };
  return { rev, ref, net: rev - ref, leads, booked, held, dsales, newS, back, sales, days: D.rows.length,
    goal: +D.tgt.revenue_goal || 0, inv: D.inv.reduce((n, r) => n + (+r.amount || 0), 0), invN: D.inv.length, left, closedDays,
    l2d: L2D.v, show: SHOW.v, close: CLOSE.v, agrAmt, fromLog, avg: AVG.v, src: { l2d: L2D, show: SHOW, close: CLOSE, avg: AVG } };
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
  const ok = need !== null;
  const pctOf = x => b.goal ? Math.max(0, Math.min(100, x / b.goal * 100)) : 0;
  const pEarn = pctOf(b.net), pInv = Math.min(100 - pEarn, pctOf(b.inv)), pNeed = needPos ? Math.min(100 - pEarn - pInv, pctOf(needPos)) : 0;
  const due = new Date(D.me + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const rate = (label, val, sub, k) => `<div class="gp2-rate"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}${k && O[k] !== undefined ? '<em>what-if</em>' : ''}</div>`;
  $('pfBody').innerHTML = `<div class="tabs gptabs" role="tablist" aria-label="Studio">${netOk() || ME.role === 'owner' ? pills : `<button class="on">${esc(nm)}</button>`}</div>` +
    (D.err ? `<p class="err">Could not load the daily numbers: ${esc(D.err)}</p>` : '') +
    `<p class="muted gpnote">${esc(nm)} • ${mLong} to date${thru ? ` (through ${thru}, ${b.days} day${b.days === 1 ? '' : 's'} of numbers)` : ' (no days in yet)'} • ${b.left} open day${b.left === 1 ? '' : 's'} left including today${b.closedDays ? ` (${b.closedDays} closed day${b.closedDays === 1 ? '' : 's'} not counted)` : ''}</p>` +
    (!ok ? '<section class="gp2-card"><p class="lead" style="margin:0">Set a monthly revenue goal for this studio (Daily tab → <b>Targets</b>) to see what it takes.</p></section>' :
    // 1. The headline: sales needed a day
    (need <= 0 ? `<section class="gp2-card gp2-hero done"><div class="gp2-big"><b>✓</b><div><strong>On track for the ${gpMoney(b.goal)} goal</strong><span>Revenue so far plus the invoices coming due already covers it, ${gpMoney(-need)} over. Every sale from here is extra.</span></div></div></section>`
    : `<section class="gp2-card gp2-hero">
      <div class="gp2-big"><b>${gpNum(salesDay)}</b><div><strong>sales a day to hit the goal</strong><span>${perDay !== null ? gpMoney(perDay) + ' in sales a day' : ''} • ${salesN !== null ? gpNum(salesN) + ' sales' : '–'} over the ${b.left} open day${b.left === 1 ? '' : 's'} left${avg ? ` at ${gpMoney(avg)} each` : ''}${Object.keys(O).length ? ' <em class="gp2-wi">what-if</em>' : ''}</span></div></div>
      <div class="gp2-chain" aria-label="What that takes each day">
        <div><b>${gpNum(day(leadN))}</b><span>leads a day</span></div><i aria-hidden="true">→</i>
        <div><b>${gpNum(day(bookN))}</b><span>bookings a day</span></div><i aria-hidden="true">→</i>
        <div><b>${gpNum(day(heldN))}</b><span>demos a day</span></div><i aria-hidden="true">→</i>
        <div class="end"><b>${gpNum(salesDay)}</b><span>sales a day</span></div>
      </div></section>`) +
    // 2. Revenue to goal: earned, invoices still coming, what sales have to make up
    `<section class="gp2-card"><div class="gp2-head"><h3>Revenue to goal</h3><span><b>${gpMoney(b.goal)}</b> goal</span></div>
      <div class="gp2-bar" role="img" aria-label="${gpMoney(b.net)} earned, ${gpMoney(b.inv)} in invoices still coming due, ${needPos ? gpMoney(needPos) + ' still needed from sales' : 'goal covered'}">
        <i class="earn" style="width:${pEarn.toFixed(1)}%"></i><i class="inv" style="width:${pInv.toFixed(1)}%"></i><i class="need" style="width:${pNeed.toFixed(1)}%"></i></div>
      <div class="gp2-legend">
        <div><i class="earn"></i><span>Earned so far</span><b>${gpMoney(b.net)}</b><small>${Math.round(b.net / b.goal * 100)}% of goal</small></div>
        <div><i class="inv"></i><span>Invoices still coming</span><b>${gpMoney(b.inv)}</b><small>${b.invN} membership invoice${b.invN === 1 ? '' : 's'} through ${due}</small></div>
        <div class="gp2-make"><i class="need"></i><span>To make up from sales</span><b>${need <= 0 ? '$0' : gpMoney(need)}</b><small>${need <= 0 ? 'covered' : Math.round(needPos / b.goal * 100) + '% of goal'}</small></div>
      </div></section>`) +
    // 3. The rates behind it (what-if lives here)
    `<section class="gp2-card"><div class="gp2-head"><h3>This month’s numbers</h3><span>${gpMoney(b.rev)} revenue${b.ref ? ` • ${gpMoney(b.ref)} refunds` : ''}</span></div>
      <div class="gp2-rates">
        ${rate('Average sale', avg ? gpMoney(avg) : '–', b.src.avg.src === '90' ? `last 90 days (${b.src.avg.d} agreements)` : `${b.sales} agreement${b.sales === 1 ? '' : 's'} (${b.newS} new, ${b.back} back)`, 'avg')}
        ${rate('Close', gpPct(close), b.src.close.src === '90' ? `last 90 days: ${b.src.close.n} of ${b.src.close.d}` : `${b.dsales} sold of ${b.held} demos`, 'close')}
        ${rate('Show', gpPct(show), b.src.show.src === '90' ? `last 90 days: ${b.src.show.n} of ${b.src.show.d}` : `${b.held} of ${b.booked} booked`, 'show')}
        ${rate('Lead → demo', gpPct(l2d), b.src.l2d.src === '90' ? `last 90 days: ${b.src.l2d.n} of ${b.src.l2d.d}` : `${b.booked} booked of ${b.leads} leads`, 'l2d')}
      </div>
      ${ok ? `<details class="gpwhat"${Object.keys(O).length ? ' open' : ''}><summary>Try different numbers</summary>
        <p class="muted" style="margin:.3rem 0 .6rem;font-size:.85rem">Change the average sale or a rate to see what it would take, for example “what if we closed 50%?”. This doesn’t change any saved numbers.</p>
        <div class="gpins"><label>Average sale $${inp('avg', avg)}</label><label>Close ${inp('close', close, 1)}</label><label>Show ${inp('show', show, 1)}</label><label>Lead → demo ${inp('l2d', l2d, 1)}</label>
          ${Object.keys(O).length ? '<button class="quiet sm" id="gpReset">Back to this month’s real numbers</button>' : ''}</div>
      </details>` : ''}</section>` +
    `<p class="muted gpnote">Revenue is ClubReady Gross Sales; average sale is the Agreements Log's total sale amount divided by the number of agreements (new plus reactivations, add-ons left out)${b.src.avg.src === 'month' && !b.fromLog ? ' (this month’s agreement totals aren’t in yet, so for now it’s revenue divided by agreements)' : ''}. Early in the month, average sale and the conversion rates use the last 90 days until this month has enough of its own (3 sales, 5 demos, 5 bookings, 10 leads). Invoices are from the latest Members &amp; prospects upload (frozen memberships left out).</p>`;
}

$('pfBody').addEventListener('click', e => {
  if (PF.tab !== 'projection') return;
  const s = e.target.closest('[data-gps]'); if (s) { GP.studio = s.dataset.gps; loadGoalPlan(); return; }
  if (e.target.id === 'gpReset') { GP.over = {}; drawGoalPlan(); }
});
$('pfBody').addEventListener('change', e => {
  if (PF.tab !== 'projection' || !e.target.dataset.gpk) return;
  const k = e.target.dataset.gpk, raw = e.target.value.trim(), n = +raw;
  if (raw === '' || !isFinite(n) || n <= 0) delete GP.over[k]; else GP.over[k] = k === 'avg' ? n : n / 100;
  drawGoalPlan();
});
