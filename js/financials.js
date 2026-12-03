// ---------- Financials ----------
// Monthly Profit & Loss from QuickBooks: one upload per QuickBooks account per month (6 studio LLCs, Payroll LLC, Parent).
// Only the people in finance_viewers (Lennon and Kevin) can open it; the database enforces that (sql/financials.sql).
// Totals are consolidated so nothing is counted twice:
//   revenue = the studio LLCs' income; net income = every account's net added up; expenses = revenue - net income.
//   Payroll LLC and Parent costs (their net loss) can be spread to the studios: payroll by hours clocked, Parent evenly.
let FIN = { acc: [], pl: [], month: null, tab: 'all', spread: true, hours: {}, up: null };
const finUsd = n => n === null || n === undefined || isNaN(n) ? '–' : (n < 0 ? '−$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US');
const finPct = n => n === null || !isFinite(n) ? '–' : (n * 100).toFixed(1) + '%';
const finMon = m => new Date(m + 'T00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const finMonS = m => new Date(m + 'T00:00').toLocaleDateString('en-US', { month: 'short' });
const finShift = (m, n) => { const d = new Date(m + 'T00:00'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 8) + '01'; };
const SECT = { income: 'Income', cogs: 'Cost of goods sold', expenses: 'Expenses', other_income: 'Other income', other_expenses: 'Other expenses' };
const isCost = s => s === 'cogs' || s === 'expenses' || s === 'other_expenses';

async function loadFin() {
  if (!ME.fin) { location.hash = '#home'; return; }
  const [a, p] = await Promise.all([db.from('finance_accounts').select('*').order('sort'), db.from('finance_pl').select('*')]);
  if (a.error) { $('finBody').innerHTML = `<p class="lead">The Financials database isn’t set up yet. Run <b>sql/financials.sql</b> in Supabase. (${esc(a.error.message)})</p>`; return; }
  FIN.acc = a.data || []; FIN.pl = p.data || [];
  const months = [...new Set(FIN.pl.map(x => x.month))].sort();
  if (!FIN.month || (months.length && !months.includes(FIN.month))) FIN.month = months[months.length - 1] || finShift(todayStr().slice(0, 8) + '01', -1);
  await finHours(FIN.month); drawFin();
}

// Minutes clocked per studio in a month (staff_daily, from Time Clock Payroll): used to split the Payroll LLC
async function finHours(m) {
  if (FIN.hours[m]) return;
  const to = finShift(m, 1); let rows = [], from = 0;
  for (;;) {
    const { data, error } = await db.from('staff_daily').select('studio_id,clock_minutes').gte('day', m).lt('day', to).not('clock_minutes', 'is', null).range(from, from + 999);
    if (error) break;
    rows = rows.concat(data || []); if (!data || data.length < 1000) break; from += 1000;
  }
  const h = {}; rows.forEach(r => { h[r.studio_id] = (h[r.studio_id] || 0) + (+r.clock_minutes || 0); });
  FIN.hours[m] = h;
}

// Money moving between the LLCs (studios send payroll money to the Payroll LLC as "Due to Payroll"; Payroll LLC records it
// coming in) isn't real income or cost, so it's taken out wherever it shows on a P&L. Payroll is then counted once:
// the Payroll LLC's actual payroll costs, split to studios by hours. Every bit of Payroll LLC income is money from the studios.
const isIC = l => /\bdue (to|from)\b|inter-?company|transfer/i.test(l.category + ' ' + l.account);
const isInc = s => s === 'income' || s === 'other_income';
const finAccOf = r => FIN.acc.find(a => a.id === r.account_id) || {};
function finAdj(r) {
  if (!r) return null;
  if (r._adj) return r._adj;
  const pay = finAccOf(r).kind === 'payroll', L = r.lines || [];
  const icInc = L.filter(l => isInc(l.section) && (pay || isIC(l))).reduce((n, l) => n + (+l.amount || 0), 0);
  const icExp = L.filter(l => isCost(l.section) && isIC(l)).reduce((n, l) => n + (+l.amount || 0), 0);
  const rev = (+r.revenue || 0) - L.filter(l => l.section === 'income' && (pay || isIC(l))).reduce((n, l) => n + (+l.amount || 0), 0);
  const net = (+r.net || 0) - icInc + icExp;
  return (r._adj = { rev, net, cost: rev - net, icInc, icExp });
}
const finRow = (aid, m) => FIN.pl.find(x => x.account_id === aid && x.month === m);
const finCost = r => r ? finAdj(r).cost : 0;   // everything that isn't profit: COGS, expenses, other (between-LLC money left out)
const finRev = r => r ? finAdj(r).rev : 0, finNet = r => r ? finAdj(r).net : 0;

// One month, everything worked out
function finCalc(m) {
  const studios = FIN.acc.filter(a => a.kind === 'studio'), pay = FIN.acc.find(a => a.kind === 'payroll'), par = FIN.acc.find(a => a.kind === 'parent');
  const pr = pay && finRow(pay.id, m), ar = par && finRow(par.id, m);
  const S = studios.map(a => ({ a, r: finRow(a.id, m) })).filter(x => x.r);
  // The studios book their own payroll (Salary & Wages, Payroll Taxes...) most months. When they do, the Payroll LLC's
  // payroll for that month is the same money, so it is NOT added again (no spreading, not in the totals).
  const studioPay = S.reduce((n, x) => n + finPayLines(x.r), 0), dup = studioPay > 0 && !!pr;
  const payDup = dup ? finPayLines(pr) : 0;
  const payCost = pr ? -finNet(pr) - payDup : 0, parCost = ar ? -finNet(ar) : 0;
  const rev = S.reduce((n, x) => n + finRev(x.r), 0);
  const net = FIN.acc.reduce((n, a) => { const r = finRow(a.id, m); return n + finNet(r); }, 0) + payDup;
  const hrs = FIN.hours[m] || {}, hTot = S.reduce((n, x) => n + (hrs[x.a.studio_id] || 0), 0), byHours = hTot > 0;
  S.forEach(x => {
    x.rev = finRev(x.r); x.own = finCost(x.r);
    x.payShare = payCost * (byHours ? (hrs[x.a.studio_id] || 0) / hTot : (rev ? x.rev / rev : 1 / S.length));
    x.parShare = S.length ? parCost / S.length : 0;
    x.net = finNet(x.r); x.netAfter = x.net - x.payShare - x.parShare;
  });
  const loaded = FIN.acc.filter(a => finRow(a.id, m)).length;
  return { S, rev, net, exp: rev - net, payCost, parCost, pr, ar, byHours, loaded, any: loaded > 0, studioPay, payDup, prPay: pr ? finPayLines(pr) : 0 };
}

// Payroll lines on a P&L (the "Payroll" group, or wages/salary/payroll tax lines)
const isPay = l => isCost(l.section) && !isIC(l) && /payroll|salar|wage/i.test(l.category + ' ' + l.account);
const finPayLines = r => (r && r.lines || []).filter(isPay).reduce((n, l) => n + (+l.amount || 0), 0);
// Expense categories (top level of each P&L) for some accounts in a month
function finCats(m, ids) {
  const pay = FIN.acc.find(a => a.kind === 'payroll'), skipPay = ids.length > 1 && pay && finCalc(m).payDup > 0;   // all-accounts view: the Payroll LLC's payroll isn't counted twice
  const c = {}, label = {};   // same category typed differently in each company ("Fees" / "fees") counts as one
  FIN.pl.filter(r => r.month === m && ids.includes(r.account_id)).forEach(r => (r.lines || []).forEach(l => { if (!isCost(l.section) || isIC(l) || (skipPay && r.account_id === pay.id && isPay(l))) return;
    const k = String(l.category).toLowerCase().replace(/\s+/g, ' ').trim(); label[k] = label[k] || l.category; c[label[k]] = (c[label[k]] || 0) + (+l.amount || 0); }));
  return c;
}

function drawFin() {
  const m = FIN.month, acc = FIN.acc, one = FIN.tab !== 'all' && acc.find(a => a.id === FIN.tab);
  if (FIN.tab !== 'all' && !one) FIN.tab = 'all';
  const months = [...new Set(FIN.pl.map(x => x.month).concat([m]))].sort().reverse();
  $('finBar').innerHTML = `<label class="fin-mon">Month <select id="finMonth">${months.map(x => `<option value="${x}" ${x === m ? 'selected' : ''}>${finMon(x)}</option>`).join('')}</select></label>` +
    `<span class="tabs" id="finTabs"><button data-ft="all" class="${FIN.tab === 'all' ? 'on' : ''}">All studios</button>${acc.map(a => `<button data-ft="${a.id}" class="${FIN.tab === a.id ? 'on' : ''}">${esc(a.name.replace(/\s+LLC$/i, ''))}</button>`).join('')}</span>`;
  const C = finCalc(m), P = finCalc(finShift(m, -1));
  let h = '';
  if (!C.any) h += `<div class="pcard fin-empty"><b>Nothing uploaded for ${finMon(m)} yet.</b><p>In QuickBooks, run a <b>Profit and Loss</b> report for each account for the month (one month with Total only, or a whole year with Display columns by Months), export it to Excel, then click <b>Upload P&amp;L</b>. You can drop all 8 files in at once.</p></div>`;
  if (one) h += finOne(one, m, C);
  else if (C.any) h += finAll(m, C, P);
  if (C.any || one) h += finTrend(one, m);
  h += finChecklist(m);
  $('finBody').innerHTML = h;
}

const finTile = (label, value, sub, cls) => `<div class="pcard fin-tile"><span>${label}</span><b>${value}</b>${sub ? `<small class="${cls || ''}">${sub}</small>` : ''}</div>`;
const finChg = (a, b, goodUp) => { if (!b) return ''; const c = (a - b) / Math.abs(b); if (!isFinite(c)) return ''; const up = c >= 0;
  return `<span class="${up === goodUp ? 'fin-good' : 'fin-bad'}">${up ? '▲' : '▼'} ${Math.abs(c * 100).toFixed(1)}%</span> vs ${finMonS(finShift(FIN.month, -1))}`; };

function finAll(m, C, P) {
  let h = `<div class="fin-tiles">${finTile('Revenue', finUsd(C.rev), finChg(C.rev, P.rev, true))}${finTile('Expenses', finUsd(C.exp), finChg(C.exp, P.exp, false))}` +
    finTile('Net income', finUsd(C.net), C.rev ? finPct(C.net / C.rev) + ' margin' : '', C.net < 0 ? 'fin-bad' : '') +
    (C.studioPay ? finTile('Payroll', finUsd(C.studioPay + (C.payDup ? 0 : C.payCost)), (C.rev ? finPct((C.studioPay + (C.payDup ? 0 : C.payCost)) / C.rev) + ' of revenue' : '') + (C.payDup ? ` \u2022 Payroll LLC\u2019s ${finUsd(C.payDup)} not added again` : ''))
      : finTile('Payroll LLC cost', C.pr ? finUsd(C.payCost) : '–', C.pr && C.rev ? finPct(C.payCost / C.rev) + ' of revenue' : 'Not uploaded')) + '</div>';
  const sp = FIN.spread, row = x => { const n = sp ? x.netAfter : x.net, mg = x.rev ? n / x.rev : null, cls = n < 0 ? 'bad' : mg !== null && mg < 0.1 ? 'warn' : 'good';
    return `<tr><td class="fin-l">${esc(x.a.name)}</td><td>${finUsd(x.rev)}</td><td>${finUsd(x.own)}</td>${sp ? `<td>${finUsd(x.payShare)}</td><td>${finUsd(x.parShare)}</td>` : ''}<td class="fin-n ${cls}">${finUsd(n)}</td><td><span class="fin-pill ${cls}">${finPct(mg)}</span></td></tr>`; };
  const tot = { rev: C.S.reduce((n, x) => n + x.rev, 0), own: C.S.reduce((n, x) => n + x.own, 0), pay: C.S.reduce((n, x) => n + x.payShare, 0), par: C.S.reduce((n, x) => n + x.parShare, 0), net: C.S.reduce((n, x) => n + (sp ? x.netAfter : x.net), 0) };
  h += `<section class="pcard fin-sec"><div class="fin-sechead"><h3>By studio</h3><label class="fin-switch"><input type="checkbox" id="finSpread" ${sp ? 'checked' : ''}> Spread Payroll LLC and Parent costs to studios</label></div>
    <div class="table-wrap fin-tw"><table class="fin-t"><thead><tr><th class="fin-l">Studio LLC</th><th>Revenue</th><th>Own expenses</th>${sp ? '<th>Payroll share</th><th>Parent share</th>' : ''}<th>Net</th><th>Margin</th></tr></thead><tbody>
    ${C.S.map(row).join('')}<tr class="fin-tot"><td class="fin-l">All studios</td><td>${finUsd(tot.rev)}</td><td>${finUsd(tot.own)}</td>${sp ? `<td>${finUsd(tot.pay)}</td><td>${finUsd(tot.par)}</td>` : ''}<td class="fin-n">${finUsd(tot.net)}</td><td>${tot.rev ? finPct(tot.net / tot.rev) : '–'}</td></tr></tbody></table></div>
    <p class="fin-note">${sp ? `Payroll LLC is split by ${C.byHours ? 'hours each studio’s staff clocked this month' : 'revenue (no clocked hours loaded for this month)'}; Parent is split evenly. ` : 'Each LLC on its own. '}Money sent between the LLCs (like Due to Payroll) is left out. ${C.payDup ? `<b>The studios already book their own payroll this month, so the Payroll LLC\u2019s ${finUsd(C.payDup)} of payroll isn\u2019t added again</b> (it\u2019s on its own tab)${Math.abs(C.payCost) >= 1 ? '; its other costs are spread' : ''}. ` : 'Payroll counts once. '}${!C.pr || !C.ar ? `<b>${[!C.pr && 'Payroll LLC', !C.ar && 'Parent'].filter(Boolean).join(' and ')} not uploaded yet</b>, so ${sp ? 'shares and ' : ''}net income will change once ${!C.pr && !C.ar ? 'they are' : 'it is'}.` : ''}</p></section>`;
  return h + `<div class="fin-two">${finCatCard(m, FIN.acc.map(a => a.id))}</div>`;
}

function finOne(a, m, C) {
  const r = finRow(a.id, m), pr = finRow(a.id, finShift(m, -1));
  if (!r) return `<div class="pcard fin-empty"><b>${esc(a.name)}: nothing uploaded for ${finMon(m)}.</b></div>`;
  const s = C.S.find(x => x.a.id === a.id), cost = finCost(r);
  let h = `<div class="fin-tiles">${finTile('Revenue', finUsd(finRev(r)), finChg(finRev(r), pr && finRev(pr), true))}${finTile('Expenses', finUsd(cost), finChg(cost, pr && finCost(pr), false))}` +
    finTile('Net income', finUsd(finNet(r)), finRev(r) ? finPct(finNet(r) / finRev(r)) + ' margin' : '', finNet(r) < 0 ? 'fin-bad' : '') +
    (s ? finTile('After Payroll &amp; Parent share', finUsd(s.netAfter), `${finUsd(s.payShare)} payroll • ${finUsd(s.parShare)} parent`, s.netAfter < 0 ? 'fin-bad' : '') : finTile('Spread to studios', a.kind === 'payroll' || a.kind === 'parent' ? finUsd(-finNet(r)) : '–', 'its net cost')) + '</div>';
  h += `<div class="fin-two">${finCatCard(m, [a.id])}</div>`;
  // The whole P&L, as uploaded
  const by = {}; (r.lines || []).forEach(l => (by[l.section] = by[l.section] || []).push(l));
  h += `<details class="pcard fin-sec fin-full"><summary>Full P&amp;L as uploaded <span class="muted">${esc(r.file_name || '')}</span></summary>` +
    Object.keys(SECT).filter(k => by[k]).map(k => `<h4>${SECT[k]}</h4><table class="fin-t"><tbody>${by[k].map(l => `<tr><td class="fin-l">${l.category !== l.account ? `<span class="muted">${esc(l.category)} › </span>` : ''}${esc(l.account)}${isIC(l) || (a.kind === 'payroll' && isInc(l.section)) ? ' <span class="fin-ic">between LLCs, left out</span>' : ''}</td><td>${finUsd(+l.amount)}</td></tr>`).join('')}</tbody></table>`).join('') + '</details>';
  return h;
}

function finCatCard(m, ids) {
  const c = finCats(m, ids), p = finCats(finShift(m, -1), ids), list = Object.entries(c).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  if (!list.length) return '';
  const tot = list.reduce((n, [, v]) => n + v, 0), max = list[0][1];
  return `<section class="pcard fin-sec"><h3>Where the money goes</h3><p class="fin-sub">Expenses by category, ${finMon(m)}${ids.length > 1 ? ', all accounts' : ''}</p><div class="fin-cats">` +
    list.map(([k, v]) => { const pv = p[k], ch = pv ? (v - pv) / Math.abs(pv) : null;
      return `<div><div class="fin-catl"><span>${esc(k)}</span><span><b>${finUsd(v)}</b> <span class="muted">· ${finPct(v / tot)}</span>${ch !== null && isFinite(ch) ? ` <small class="${Math.abs(ch) < 0.0005 ? 'muted' : ch > 0 ? 'fin-bad' : 'fin-good'}">${Math.abs(ch) < 0.0005 ? 'same' : (ch > 0 ? '▲ ' : '▼ ') + Math.abs(ch * 100).toFixed(1) + '%'}</small>` : ''}</span></div><div class="fin-bar"><i style="width:${Math.max(1, v / max * 100).toFixed(1)}%"></i></div></div>`; }).join('') + '</div></section>';
}

function finTrend(one, m) {
  const ms = Array.from({ length: 6 }, (_, i) => finShift(m, i - 5));
  const pts = ms.map(x => { if (one) { const r = finRow(one.id, x); return { m: x, r: r ? finRev(r) : null, e: r ? finCost(r) : null }; }
    const C = finCalc(x); return { m: x, r: C.any ? C.rev : null, e: C.any ? C.exp : null }; });
  if (pts.filter(p => p.r !== null).length < 2) return '';
  const max = Math.max(1, ...pts.map(p => Math.max(p.r || 0, p.e || 0)));
  return `<section class="pcard fin-sec"><h3>Last 6 months${one ? ' • ' + esc(one.name) : ''}</h3><div class="fin-legend"><span><i class="r"></i>Revenue</span><span><i class="e"></i>Expenses</span></div>
    <div class="fin-chart" role="img" aria-label="Revenue and expenses by month">${pts.map(p => `<div class="fin-col"><div class="fin-bars">${p.r === null ? '' : `<i class="r" style="height:${(p.r / max * 100).toFixed(1)}%" title="Revenue ${finUsd(p.r)}"></i><i class="e" style="height:${(p.e / max * 100).toFixed(1)}%" title="Expenses ${finUsd(p.e)}"></i>`}</div><b>${finMonS(p.m)}</b><small class="${p.r !== null && p.r - p.e < 0 ? 'fin-bad' : ''}">${p.r === null ? 'No data' : finUsd(p.r - p.e)}</small></div>`).join('')}</div>
    <p class="fin-note">The number under each month is net income.</p></section>`;
}

function finChecklist(m) {
  const n = FIN.acc.filter(a => finRow(a.id, m)).length;
  return `<section class="fin-check"><div class="fin-sechead"><h3>QuickBooks accounts for ${finMon(m)}</h3><span class="muted">${n} of ${FIN.acc.length} uploaded</span></div><div class="fin-chips">` +
    FIN.acc.map(a => { const r = finRow(a.id, m); return `<span class="fin-chip ${r ? 'ok' : 'miss'}" title="${r ? 'Uploaded ' + esc(new Date(r.uploaded_at).toLocaleDateString()) : 'Not uploaded'}">${r ? '✓' : '!'} ${esc(a.name)}</span>`; }).join('') + '</div></section>';
}

// ---------- Reading a QuickBooks Profit and Loss export ----------
const finNum = v => { if (typeof v === 'number') return v; const s = String(v ?? '').trim(); if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s), n = parseFloat(s.replace(/[()$,\s-]/g, '')); return isNaN(n) ? null : neg ? -n : n; };
// A report with a column per month (Display columns by: Months) becomes one P&L per month; the Total column is ignored
const FIN_MN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function finMonthCols(a) {
  for (const r of a.slice(0, 12)) {
    const cols = (r || []).map((x, i) => { const t = String(x ?? '').trim().toLowerCase().match(/^([a-z]{3})[a-z]*\.?\s+(\d{4})$/);
      return t && FIN_MN.includes(t[1]) && i > 0 ? { col: i, month: `${t[2]}-${String(FIN_MN.indexOf(t[1]) + 1).padStart(2, '0')}-01` } : null; }).filter(Boolean);
    if (cols.length) return cols;
  }
  return [];
}
function finParseAll(a) {
  const mc = finMonthCols(a);
  return mc.length ? mc.map(c => Object.assign(finParse(a, c.col), { month: c.month, spans: false, multi: false })).filter(p => p.lines.some(l => l.amount) || p.net) : [finParse(a)];   // empty months skipped
}
function finParse(a, force) {
  const text = r => (r || []).filter(x => x !== null && x !== '').map(String).join(' ').trim();
  const head = a.slice(0, 8).map(text).filter(Boolean);
  let col = force || -1;
  if (!force) for (const r of a.slice(0, 12)) { const i = (r || []).findIndex(x => /^total$/i.test(String(x ?? '').trim())); if (i > 0) { col = i; break; } }
  const multi = !force && col < 0 && a.slice(0, 12).some(r => (r || []).filter(x => /^[A-Z][a-z]{2}\.?\s+\d{4}$|^[A-Z][a-z]+ \d{4}$/.test(String(x ?? '').trim())).length > 1);
  if (col < 0) { let best = 1; a.forEach(r => (r || []).forEach((x, i) => { if (i > 0 && typeof x === 'number') best = Math.max(best, i); })); col = best; }
  const SEC = { 'income': 'income', 'revenue': 'income', 'cost of goods sold': 'cogs', 'cost of sales': 'cogs', 'expenses': 'expenses', 'expense': 'expenses', 'other income': 'other_income', 'other expenses': 'other_expenses', 'other expense': 'other_expenses' };
  const TOT = { 'total income': 'income', 'total revenue': 'income', 'total cost of goods sold': 'cogs', 'total cost of sales': 'cogs', 'total expenses': 'expenses', 'total other income': 'other_income', 'total other expenses': 'other_expenses' };
  let sec = null, stack = []; const lines = [], tot = {}; let net = null;
  for (const r of a) {
    if (!r) continue;
    const ni = r.findIndex((x, i) => i < col && x !== null && String(x).trim() !== ''); if (ni < 0) continue;
    const name = String(r[ni]).trim(), low = name.toLowerCase().replace(/\s+/g, ' '), amt = finNum(r[col]);
    const blank = r.slice(ni + 1).every(x => x === null || String(x).trim() === '');   // a heading has no amount in any column (a blank month on a real account isn't a heading)
    if (SEC[low] !== undefined && blank) { sec = SEC[low]; stack = []; continue; }
    if (TOT[low]) { tot[TOT[low]] = amt || 0; stack = []; continue; }
    if (low === 'net income' || low === 'net profit') { net = amt; continue; }
    if (/^(gross profit|net operating income|net other income|net revenue)$/.test(low) || !sec) continue;
    if (blank && !/^total /.test(low)) { stack.push(name); continue; }
    if (amt === null && !/^total /.test(low)) continue;   // nothing this month
    if (/^total (for )?/.test(low)) { const g = name.replace(/^total (for )?/i, '').trim(); const i = stack.lastIndexOf(g); if (i >= 0) stack = stack.slice(0, i); continue; }   // QuickBooks writes "Total X" or "Total for X"
    lines.push({ section: sec, category: stack[0] || name, account: name, amount: amt });
  }
  const sum = s => lines.filter(l => l.section === s).reduce((n, l) => n + l.amount, 0);
  ['income', 'cogs', 'expenses', 'other_income', 'other_expenses'].forEach(s => { if (tot[s] === undefined) tot[s] = sum(s); });
  const calc = tot.income - tot.cogs - tot.expenses + tot.other_income - tot.other_expenses;
  // Month and company from the report's title lines
  const MN = 'january|february|march|april|may|june|july|august|september|october|november|december';
  const per = head.find(x => new RegExp('(' + MN + ')', 'i').test(x) && /\d{4}/.test(x)) || '';
  const names = per.toLowerCase().match(new RegExp(MN, 'g')) || [], yr = (per.match(/\d{4}/) || [])[0];
  const month = names.length && yr && new Set(names).size === 1 ? `${yr}-${String(MN.split('|').indexOf(names[0]) + 1).padStart(2, '0')}-01` : null;
  return { company: head[0] || '', period: per, month, spans: new Set(names).size > 1, multi, lines, revenue: tot.income, cogs: tot.cogs, expenses: tot.expenses,
    other_net: tot.other_income - tot.other_expenses, net: net ?? calc, check: net === null || Math.abs(net - calc) < 1 };
}
function finGuess(company) {
  const norm = x => String(x).toLowerCase().replace(/\b(llc|inc|stretch zone|stretchzone|kkw|sz|tx)\b/g, '').replace(/[^a-z0-9]/g, '');
  const c = String(company).toLowerCase(), cn = norm(company), kind = k => (FIN.acc.find(a => a.kind === k) || {}).id || '';
  const hit = FIN.acc.filter(a => a.kind === 'studio').find(a => { const w = norm(a.name); return w && cn.includes(w); });
  if (hit) return hit.id;
  if (/payroll|premier services/.test(c)) return kind('payroll');
  if (/parent|holding|enterprises|group|management/.test(c)) return kind('parent');
  return '';
}

function finUpload() {
  FIN.up = [];
  $('dlgBody').innerHTML = `<h2>Upload P&amp;L</h2><p class="lead" style="margin:.25rem 0 1rem">In QuickBooks: Reports › <b>Profit and Loss</b>, then Export › Excel, for each account. One month with <b>Total only</b> works, or a whole year with Display columns by <b>Months</b>: each month is saved on its own. Drop all the files here at once.</p>
    <label>Files <input id="finFiles" type="file" accept=".xlsx,.xls,.csv" multiple></label><div id="finUpList"></div><div class="err" id="finErr" role="alert"></div>
    <div class="acts"><button id="finSave" type="button" disabled>Save</button><button class="quiet" id="finCancel" type="button">Cancel</button></div>`;
  $('dlg').showModal();
}
function finUpDraw() {
  const opt = sel => `<option value="">Which account?</option>` + FIN.acc.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  const ms = Array.from({ length: 18 }, (_, i) => finShift(todayStr().slice(0, 8) + '01', -i));
  $('finUpList').innerHTML = FIN.up.map((u, i) => `<div class="fin-up${u.bad ? ' bad' : ''}"><b>${esc(u.file)}</b>${u.bad ? `<span class="fin-bad">${esc(u.bad)}</span>` : `
    <small>${esc(u.p.company || 'Unknown company')}${u.p.period ? ' • ' + esc(u.p.period) : ''}</small>
    <span class="fin-upn">Income <b>${finUsd(u.p.revenue)}</b> • Expenses <b>${finUsd(u.p.revenue - u.p.net)}</b> • Net <b>${finUsd(u.p.net)}</b>${u.p.check ? '' : ' <span class="fin-bad">(doesn’t add up to the report’s Net Income; check the export)</span>'}</span>
    ${u.p.spans || u.p.multi ? '<span class="fin-bad">This report covers more than one month. Export one month with Total only.</span>' : ''}
    <span class="fin-upsel"><select data-upa="${i}" aria-label="Account">${opt(u.acc)}</select><select data-upm="${i}" aria-label="Month">${ms.map(x => `<option value="${x}" ${x === u.month ? 'selected' : ''}>${finMon(x)}</option>`).join('')}</select></span>
    ${u.acc && finRow(u.acc, u.month) ? '<small class="muted">Replaces the one already uploaded for this month.</small>' : ''}`}</div>`).join('');
  const good = FIN.up.filter(u => !u.bad);
  $('finSave').disabled = !good.length || good.some(u => !u.acc) || new Set(good.map(u => u.acc + u.month)).size < good.length;
  $('finErr').textContent = good.some(u => !u.acc) ? 'Pick the account for each file.' : new Set(good.map(u => u.acc + u.month)).size < good.length ? 'Two files are set to the same account and month.' : '';
}
$('dlgBody').addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'finFiles') {
    FIN.up = [];
    for (const f of t.files) {
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true }), a = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, raw: true });
        const ps = finParseAll(a), many = ps.length > 1;
        if (!ps.some(p => p.lines.length || p.revenue || p.net)) FIN.up.push({ file: f.name, bad: 'This doesn\u2019t look like a QuickBooks Profit and Loss report.' });
        else if (!many && (ps[0].spans || ps[0].multi)) FIN.up.push({ file: f.name, bad: `This covers ${ps[0].period || 'more than one month'} in one Total column, so it can\u2019t be split into months. In QuickBooks set Display columns by to Months and export it again.` });
        else ps.forEach(p => FIN.up.push({ file: many ? `${f.name} \u2022 ${finMon(p.month)}` : f.name, p, acc: finGuess(p.company), month: p.month || finShift(todayStr().slice(0, 8) + '01', -1) }));
      } catch (err) { FIN.up.push({ file: f.name, bad: 'Could not read this file. ' + (err.message || '') }); }
    }
    finUpDraw();
  } else if (t.dataset.upa !== undefined) { FIN.up[+t.dataset.upa].acc = t.value; finUpDraw(); }
  else if (t.dataset.upm !== undefined) { FIN.up[+t.dataset.upm].month = t.value; finUpDraw(); }
});
$('dlgBody').addEventListener('click', async e => {
  if (e.target.id === 'finCancel') { $('dlg').close(); return; }
  if (e.target.id !== 'finSave') return;
  const b = e.target; b.disabled = true; b.textContent = 'Saving...';
  const rows = FIN.up.filter(u => !u.bad).map(u => ({ account_id: u.acc, month: u.month, revenue: u.p.revenue, cogs: u.p.cogs, expenses: u.p.expenses, other_net: u.p.other_net, net: u.p.net,
    lines: u.p.lines, file_name: u.file, uploaded_by: ME.id, uploaded_at: new Date().toISOString() }));
  const { error } = await db.from('finance_pl').upsert(rows, { onConflict: 'account_id,month' });
  if (error) { b.disabled = false; b.textContent = 'Save'; $('finErr').textContent = 'Could not save. ' + error.message; return; }
  $('dlg').close(); toast(`Saved ${rows.length} P&L${rows.length === 1 ? '' : 's'}`);
  FIN.month = rows.map(r => r.month).sort().pop(); FIN.tab = 'all'; loadFin();
});

$('finUp').onclick = () => finUpload();
$('finBar').onchange = async e => { if (e.target.id === 'finMonth') { FIN.month = e.target.value; await finHours(FIN.month); drawFin(); } };
$('finBar').onclick = e => { const b = e.target.closest('[data-ft]'); if (b) { FIN.tab = b.dataset.ft; drawFin(); } };
$('finBody').onchange = e => { if (e.target.id === 'finSpread') { FIN.spread = e.target.checked; drawFin(); } };
