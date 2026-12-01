// ---------- Compare locations (2 to 6) ----------
const CMP_LOWER = new Set(['attrition', 'at_risk']);

async function loadCmpIndex() {
  if (PF.cmpIndex) return PF.cmpIndex;
  const { data } = await db.from('kpi_network_all').select('store,name,franchise,tier,month').order('month', { ascending: false }).limit(3000);
  const seen = new Map();
  (data || []).forEach(r => { if (!seen.has(r.store)) seen.set(r.store, r); });
  PF.cmpIndex = [...seen.values()];
  return PF.cmpIndex;
}

async function selectCmpSlot(side, store) {
  const idx = (PF.cmpIndex || []).find(x => x.store === store);
  PF.cmp.find[side] = '';
  const { data } = await db.from('kpi_network_all').select('*').eq('store', store).order('month');
  PF.cmp[side] = { store, name: (idx && idx.name) || store, franchise: (idx && idx.franchise) || '', tier: (idx && idx.tier) || '', rows: data || [] };
  drawCompare();
}

// Up to 6 locations side by side. Slots are a, b, c, ... (PF.cmp.n of them showing)
const CMP_SIDES = ['a', 'b', 'c', 'd', 'e', 'f'], CMP_COLORS = ['#d9573f', '#2e6da4', '#1f9d6a', '#8a5cc2', '#d6a21e', '#5b6b7a'];
const cmpN = () => Math.max(2, Math.min(CMP_SIDES.length, PF.cmp.n || 2));
const cmpLocs = () => CMP_SIDES.slice(0, cmpN()).map((s, i) => PF.cmp[s] ? { ...PF.cmp[s], side: s, color: CMP_COLORS[i] } : null).filter(Boolean);

// Dropdown of every location: our studios first, then grouped by franchise
function cmpSelectHtml(side) {
  const cur = PF.cmp[side] ? PF.cmp[side].store : '', taken = new Set(CMP_SIDES.filter(s => s !== side && PF.cmp[s]).map(s => PF.cmp[s].store)), ours = new Set(locs.map(l => l.club_store_id).filter(Boolean));
  const byName = (x, y) => (x.name || x.store).localeCompare(y.name || y.store);
  const opt = r => `<option value="${esc(r.store)}" ${r.store === cur ? 'selected' : ''} ${taken.has(r.store) ? 'disabled' : ''}>${esc(r.name || r.store)}</option>`;
  const idx = PF.cmpIndex || [], mine = idx.filter(r => ours.has(r.store)).sort(byName), groups = new Map();
  idx.filter(r => !ours.has(r.store)).forEach(r => { const f = r.franchise || 'Other'; if (!groups.has(f)) groups.set(f, []); groups.get(f).push(r); });
  return `<select class="cmpsel" data-side="${side}" aria-label="Location ${CMP_SIDES.indexOf(side) + 1}"><option value="" ${cur ? '' : 'selected'} disabled>Choose a location (${idx.length})</option>` +
    (mine.length ? `<optgroup label="Our studios">${mine.map(opt).join('')}</optgroup>` : '') +
    [...groups.keys()].sort((x, y) => x === 'Other' ? 1 : y === 'Other' ? -1 : x.localeCompare(y)).map(f => `<optgroup label="${esc(f)}">${groups.get(f).sort(byName).map(opt).join('')}</optgroup>`).join('') + '</select>';
}

function cmpResultsHtml(side) {
  const q = (PF.cmp.find[side] || '').trim().toLowerCase();
  if (q.length < 2) return '';
  const results = (PF.cmpIndex || []).filter(x => (x.name || '').toLowerCase().includes(q) || (x.franchise || '').toLowerCase().includes(q)).slice(0, 8);
  return results.length ? `<div class="cmplist">${results.map(r => `<button type="button" class="cmpitem" data-side="${side}" data-store="${esc(r.store)}">${esc(r.name)} <span class="lead">${esc(r.franchise || '')}</span></button>`).join('')}</div>` : '<p class="lead" style="margin:.4rem 0 0">No match.</p>';
}

async function drawCompare() {
  if (!PF.cmpIndex) { $('pfBody').innerHTML = '<p class="lead loading">Loading locations...</p>'; await loadCmpIndex(); }
  const n = cmpN();
  const slot = (side, i) => {
    const c = PF.cmp[side];
    return `<label class="cmpslot"><span class="cmplab"><i class="cmpdot" style="background:${CMP_COLORS[i]}"></i>Location ${i + 1}${i >= 2 ? ` <button type="button" class="cmprm" data-cmprm="${side}" aria-label="Remove location ${i + 1}">✕</button>` : ''}</span>${cmpSelectHtml(side)}${c ? `<small class="muted">${esc([c.franchise, c.tier].filter(Boolean).join(' \u2022 '))}${c.rows.length ? ' \u2022 ' + c.rows.length + ' month' + (c.rows.length === 1 ? '' : 's') + ' on file' : ' \u2022 no history yet'}</small>` : ''}</label>`;
  };
  const L = cmpLocs();
  let html = '', perSel = '';
  if (L.length >= 2) {
    const per = PF.cmp.per || 'latest';
    const months = [...new Set(L.flatMap(l => l.rows.map(r => r.month)))].sort().reverse();
    // Period: each location's latest month, one month for all, or an average of the last few months
    const nAvg = /^avg(\d+)$/.test(per) ? +per.slice(3) : 0, win = nAvg ? months.slice(0, nAvg) : [];
    const pick = loc => per === 'latest' ? loc.rows[loc.rows.length - 1] || null : nAvg ? null : loc.rows.find(r => r.month === per) || null;
    const val = (loc, k) => {
      if (!nAvg) { const r = pick(loc); return r ? (r.kpis[k] ?? null) : null; }
      const v = loc.rows.filter(r => win.includes(r.month)).map(r => r.kpis[k]).filter(x => x !== null && x !== undefined && !isNaN(x));
      return v.length ? v.reduce((a, b) => a + +b, 0) / v.length : null;
    };
    const have = loc => nAvg ? loc.rows.filter(r => win.includes(r.month)).length : pick(loc) ? 1 : 0;
    const opt = (v, l) => `<option value="${v}" ${per === v ? 'selected' : ''}>${l}</option>`;
    perSel = `<label class="cmpslot cmpperl">Time frame<select id="cmpPer" aria-label="Time frame" class="cmpper">${opt('latest', 'Most recent month')}${months.length >= 3 ? opt('avg3', 'Average of last 3 months') : ''}${months.length >= 6 ? opt('avg6', 'Average of last 6 months') : ''}${months.length >= 12 ? opt('avg12', 'Average of last 12 months') : ''}<optgroup label="Pick a month">${months.map(m => opt(m, mLbl(m, 1))).join('')}</optgroup></select></label>`;
    const rows = CORP.map(([k, nm, f]) => {
      const vs = L.map(l => val(l, k)), real = vs.filter(v => v !== null && v !== undefined);
      const best = real.length >= 2 && new Set(real).size > 1 ? (CMP_LOWER.has(k) ? Math.min(...real) : Math.max(...real)) : null;
      return `<tr data-k="${k}" class="cmprow ${PF.cmp.kpi === k ? 'on' : ''}"><td>${nm}</td>${vs.map(v => `<td class="${best !== null && v === best ? 'best' : ''}">${fmtNet(v, f)}</td>`).join('')}</tr>`;
    }).join('');
    const note = per === 'latest' ? (() => { const ms = L.map(l => pick(l)); const diff = new Set(ms.filter(Boolean).map(r => r.month)).size > 1;
        return L.map((l, i) => ms[i] ? `${esc(l.name)}: ${mLbl(ms[i].month)}` : `${esc(l.name)}: no history yet`).join(' \u2022 ') + (diff ? ' (different months, pick a month to line them up)' : '') + '.'; })()
      : nAvg ? `Average of ${mLbl(win[win.length - 1])} \u2013 ${mLbl(win[0])}. Months on file: ${L.map(l => esc(l.name) + ' ' + have(l)).join(', ')}.`
      : `${mLbl(per, 1)}.${L.filter(l => !have(l)).map(l => ' ' + esc(l.name) + ' has no scorecard for that month.').join('')}`;
    html += `<p class="muted cmpnote">${note} Best number highlighted. Click a row to chart it.</p>
      <div class="cmpgrid${L.length > 2 ? ' wide' : ''}"><div class="table-wrap"><table class="mt cmpt"><thead><tr><th>KPI</th>${L.map(l => `<th><i class="cmpdot" style="background:${l.color}"></i>${esc(l.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pcard cmpchart"><h3 id="cmpTitle"></h3><div style="position:relative;height:320px"><canvas id="cmpChart"></canvas></div></div></div>`;
  }
  html = `<div class="cmpbar">${CMP_SIDES.slice(0, n).map(slot).join('')}${n < CMP_SIDES.length ? '<button type="button" class="quiet sm cmpadd" data-cmpadd="1">+ Add a location</button>' : ''}${perSel}</div>` +
    (L.length >= 2 ? '' : '<p class="muted" style="margin:.2rem 0 0">Pick two or more Stretch Zone locations you\u2019ve uploaded a scorecard for, yours or anyone else\u2019s (up to 6).</p>') + html;
  $('pfBody').innerHTML = html;
  if (L.length >= 2) drawCmpChart();
}

function drawCmpChart() {
  const [k, n, f] = CORP.find(x => x[0] === PF.cmp.kpi);
  if (typeof Chart === 'undefined') { $('cmpTitle').textContent = n; return; }
  const L = cmpLocs();
  const months = [...new Set(L.flatMap(l => l.rows.map(r => r.month)))].sort();
  const seriesFor = loc => months.map(m => { const r = loc.rows.find(x => x.month === m); return r ? (r.kpis[k] ?? null) : null; });
  const ln = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color, tension: .25, pointRadius: 2, borderWidth: 2, spanGaps: false });
  $('cmpTitle').textContent = n;
  if (PF.cmpChart) PF.cmpChart.destroy();
  PF.cmpChart = new Chart($('cmpChart'), { type: 'line', data: { labels: months.map(m => mLbl(m)), datasets: L.map(l => ln(l.name, seriesFor(l), l.color)) },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#16202b' } }, tooltip: { callbacks: { label: c => c.dataset.label + ': ' + fmtNet(c.parsed.y, f) } } },
      scales: { x: { ticks: { color: '#6b7280' }, grid: { color: 'rgba(120,120,120,.18)' } }, y: { ticks: { color: '#6b7280', callback: v => fmtNet(v, f) }, grid: { color: 'rgba(120,120,120,.18)' } } } } });
}

// Add a location slot, or remove one (later slots move up)
$('pfBody').addEventListener('click', e => {
  if (e.target.closest('[data-cmpadd]')) { PF.cmp.n = Math.min(CMP_SIDES.length, cmpN() + 1); drawCompare(); return; }
  const rm = e.target.closest('[data-cmprm]'); if (!rm) return;
  e.preventDefault();
  const i = CMP_SIDES.indexOf(rm.dataset.cmprm), n = cmpN();
  for (let j = i; j < n - 1; j++) PF.cmp[CMP_SIDES[j]] = PF.cmp[CMP_SIDES[j + 1]];
  PF.cmp[CMP_SIDES[n - 1]] = null; PF.cmp.n = n - 1; drawCompare();
});
$('pfBody').addEventListener('change', e => { if (e.target.id === 'cmpPer') { PF.cmp.per = e.target.value; drawCompare(); } });
