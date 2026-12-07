// ---------- Supplies ----------
let sp = { items: [], reqs: [], counts: [], thr: [], people: [], studio: '', tab: '', draft: {} };
const okUrl = u => /^https?:\/\//i.test(u || '');
// Which studios carry an item: none chosen means every studio
const spCarries = (sid, it) => !Array.isArray(it.studios) || !it.studios.length || it.studios.includes(String(sid));
// Minimums and automatic requests are off for now: staff count, and tap Request when they need more.
// Flip to true to bring back minimums, "Low" and auto-requests (saved minimums are kept in the database).
const SP_MINS = false;
const spNum = v => v === null || v === undefined || v === '' ? null : +v;

function spState(sid, it, X) {
  X = X || sp;
  const t = X.thr.find(x => x.studio_id === sid && x.item_id === it.id), c = X.counts.find(x => x.studio_id === sid && x.item_id === it.id);
  const min = !SP_MINS ? null : t && spNum(t.min_qty) !== null ? spNum(t.min_qty) : spNum(it.min_qty), tgt = SP_MINS ? spNum(it.target_qty) : null, have = c ? +c.on_hand : null;
  const days = c ? Math.floor((Date.now() - new Date(c.counted_at)) / DAY) : null;
  return { min, tgt, have, days, at: c ? c.counted_at : null, low: min !== null && have !== null && have <= min, stale: days !== null && days > 14, sug: tgt !== null && have !== null && tgt > have ? tgt - have : null };
}

// Status of one item at a studio: ok / low / out / unset (no minimum) / none (never counted)
const spStatus = st => st.have === null ? 'none' : st.have <= 0 ? 'out' : st.min === null ? 'unset' : st.low ? 'low' : 'ok';
const SP_LBL = { ok: 'In stock', low: 'Low', out: 'Out', unset: 'Counted', none: 'Not counted' };
// Text saved on an automatic request; starts with "Have" so it can be cleared if a recount comes back up
const spAutoQty = (it, have, st) => `Have ${have}` + (st.tgt !== null && st.tgt > have ? ` • order ${st.tgt - have}${it.unit ? ' ' + it.unit : ''}` : '');
const spWho = id => { const p = (sp.people || []).find(x => x.id === id); return p ? p.full_name.split(' ')[0] : ''; };

async function suppliesBadge() {
  if (!ME || ME.role !== 'owner') return;
  const { data } = await db.from('supply_requests').select('item_id').eq('status', 'needed');
  const n = (data || []).length;
  setNavBadge('navSup', n);
}

async function loadSupplies() {
  const own = ME.role === 'owner';
  if (own) { if (!sp.studio) sp.studio = (locs[0] || {}).id; if (!['order', 'grid', 'mins'].includes(sp.tab)) sp.tab = 'order'; } else { if (!sp.studio || !myLoc(sp.studio)) sp.studio = ME.location_id; sp.tab = 'count'; }
  $('spTabs').hidden = !own; $('spManage').hidden = !own;
  if (myLocs().length > 1) $('spStudio').innerHTML = myLocs().map(l => `<option value="${l.id}" ${l.id === sp.studio ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
  if (!sp.studio) { $('spBody').innerHTML = '<p class="lead">You have not been assigned to a studio yet. Ask the owner.</p>'; return; }
  const [i, r, c, t, pp] = await Promise.all([db.from('supply_items').select('*').eq('active', true).order('category').order('sort_order').order('name'), db.from('supply_requests').select('*'), db.from('supply_counts').select('*'), db.from('supply_thresholds').select('*'), db.from('team_directory').select('id,full_name')]);
  sp.items = i.data || []; sp.reqs = r.data || []; sp.counts = c.data || []; sp.thr = t.data || []; sp.people = pp.data || []; sp.draft = {};
  drawSupplies();
}

function drawSupplies() {
  const own = ME.role === 'owner';
  { const mt = document.querySelector('#spTabs [data-t="mins"]'); if (mt) mt.textContent = SP_MINS ? 'Minimums' : 'Studios'; }
  document.querySelectorAll('#spTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === sp.tab));
  $('spStudio').hidden = myLocs().length < 2 || sp.tab !== 'count';
  $('spLead').textContent = { order: 'What each studio needs, grouped so you can order once. Mark items ordered, and studios tap Arrived when they come in.', count: SP_MINS ? 'Set how many of each you have, then Save count. Anything at or below its minimum gets requested for you.' : 'Set how many of each you have, then Save count. When you need more of something, tap Request.', grid: SP_MINS ? 'Every item at every studio. Colors show stock against each minimum.' : 'Every item at every studio: the latest count at each one.', mins: '' }[sp.tab] || '';
  if (sp.tab === 'mins') return drawMins();
  if (sp.tab === 'grid') return spDrawGrid();
  if (sp.tab === 'order') return spDrawOrder();
  spDrawCount();
}

const reqStep = r => `<span class="spsteps"><span class="on">Requested</span><span class="${r.status === 'ordered' ? 'on' : ''}">Ordered</span><span>Arrived</span></span>`;
const orderLink = it => okUrl(it.order_url) ? `<a class="splink" href="${esc(it.order_url)}" target="_blank" rel="noopener">Order link ↗</a>` : '';
const arriveForm = (sid, iid) => `<span class="sparrive"><input type="number" min="0" step="any" inputmode="decimal" class="qty" placeholder="How many now?" aria-label="How many you have now (optional)"><button class="sm" data-sp="arrived" data-s="${sid}" data-i="${iid}">Arrived</button></span>`;

// ----- Count: the studio's list with steppers and one Save button -----
function spDrawCount() {
  const sid = sp.studio, items = sp.items.filter(it => spCarries(sid, it)), byItem = Object.fromEntries(sp.items.map(x => [x.id, x])), reqs = sp.reqs.filter(r => r.studio_id === sid && byItem[r.item_id]);
  const cats = [...new Set(items.map(x => x.category || 'Other'))];
  const row = it => {
    const st = spState(sid, it), d = sp.draft[it.id], have = d !== undefined ? d : st.have, live = spState(sid, it, { thr: sp.thr, counts: have === null ? [] : [{ studio_id: sid, item_id: it.id, on_hand: have, counted_at: st.at || new Date().toISOString() }] });
    const status = spStatus(live), r = reqs.find(x => x.item_id === it.id), unit = it.unit && isNaN(+it.unit) ? ' ' + esc(it.unit) : '';
    // Only what helps: the minimum, when it was last counted, and a pill only when something needs attention
    const cnt = sp.counts.find(c => c.studio_id === sid && c.item_id === it.id), who = cnt ? spWho(cnt.counted_by) : '';
    const meta = [st.min !== null ? `min ${st.min}${unit}` : '', st.at ? `counted ${fmt(st.at.slice(0, 10))}${who ? ' by ' + esc(who) : ''}` : ''].filter(Boolean).join(' • ');
    const pills = (status === 'low' || status === 'out' ? `<span class="sppill ${status}">${SP_LBL[status]}</span>` : '') + (r ? `<span class="sppill req">${r.status === 'ordered' ? 'Ordered' : 'Requested'}</span>` : '');
    return `<div class="spitem ${status}${d !== undefined ? ' dirty' : ''}" data-it="${it.id}">
      <div class="spitop"><b>${esc(it.name)}</b>${pills}</div>
      <div class="spibot"><div class="spimeta">${meta ? `<small>${meta}</small>` : ''}${st.stale ? `<small class="spstale">count is ${st.days} days old</small>` : ''}${r ? '' : `<button class="spneed" data-sp="need" data-i="${it.id}" title="Ask for more">Request</button>`}</div>
      <div class="spstep"><button class="quiet" data-step="-1" aria-label="One less">−</button><input type="number" min="0" step="any" inputmode="decimal" value="${have ?? ''}" placeholder="?" aria-label="On hand for ${esc(it.name)}" data-cnt="${it.id}"><button class="quiet" data-step="1" aria-label="One more">+</button></div></div></div>`;
  };
  // Quick summary so they know where they stand
  const sts = items.map(it => spStatus(spState(sid, it))), nNone = sts.filter(x => x === 'none').length, nLow = sts.filter(x => x === 'low' || x === 'out').length;
  const summary = items.length ? `<p class="spsum"><b>${items.length - nNone} of ${items.length}</b> counted${nLow ? ` • <span class="spsumlow">${nLow} low or out</span>` : ''}${nNone ? ' • tap + or type a number for each item, then Save count' : ''}</p>` : '';
  const n = Object.keys(sp.draft).length;
  $('spBody').innerHTML =
    (reqs.length ? `<h3 class="sub">Requests for ${esc(studio(sid))}</h3><p class="muted hsmall" style="margin:-.3rem 0 .6rem">When something comes in, tap Arrived. Add how many you have now if you know it.</p><div class="splist">` + reqs.map(r => { const it = byItem[r.item_id];
      return `<div class="spreq"><div><b>${esc(it.name)}</b> <span class="sppill req">${r.status === 'ordered' ? 'Ordered' : 'Requested'}</span>${r.qty ? ` <span class="muted">• ${esc(r.qty)}</span>` : ''}</div><div class="spreqact">${arriveForm(sid, it.id)}${r.status === 'ordered' ? '' : `<button class="quiet sm" data-sp="cancel" data-s="${sid}" data-i="${it.id}">Cancel</button>`}</div></div>`; }).join('') + '</div>' : '') +
    `<h3 class="sub" style="margin-top:${reqs.length ? '1.6rem' : '0'}">${esc(studio(sid))} inventory</h3>` + summary +
    (cats.map(c => `${cats.length > 1 ? `<h4 class="spcat">${esc(c)}</h4>` : ''}<div class="spcards">` + items.filter(x => (x.category || 'Other') === c).map(row).join('') + '</div>').join('') || '<p class="lead">No supplies on the list yet.' + (ME.role === 'owner' ? ' Click Manage supply list to add them.' : ' Ask the owner to add them.') + '</p>') +
    `<div class="spsave${n ? ' show' : ''}"><span>${n} change${n === 1 ? '' : 's'} not saved</span><button class="quiet sm" data-sp="discard">Undo</button><button data-sp="save">Save count</button></div>`;
}

// ----- Owner: order list grouped by item -----
function spDrawOrder() {
  const byItem = Object.fromEntries(sp.items.map(x => [x.id, x]));
  const group = st => { const g = {}; sp.reqs.filter(r => r.status === st && byItem[r.item_id]).forEach(r => (g[r.item_id] = g[r.item_id] || []).push(r)); return Object.entries(g); };
  const need = group('needed'), coming = group('ordered');
  const lows = []; locs.forEach(l => sp.items.forEach(it => { const st = spState(l.id, it); if (st.low && !sp.reqs.some(r => r.studio_id === l.id && r.item_id === it.id)) lows.push({ l, it, st }); }));
  // One plain line of context per request: who asked, or what they had when it was requested
  const note = r => { const q = String(r.qty || '').trim(), m = q.match(/^requested by (.+)$/i), h = q.match(/have\s*(\d+)/i);
    return m ? 'by ' + esc(m[1]) : h ? 'had ' + h[1] : q ? esc(q) : ''; };
  const when = r => r.updated_at ? fmt(String(r.updated_at).slice(0, 10)) : '';
  const tbl = (head, rows) => `<div class="table-wrap"><table class="mt sporder"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  $('spBody').innerHTML =
    `<h3 class="sub">To order <span class="hcount">${need.reduce((n, [, rs]) => n + rs.length, 0)}</span></h3>` +
    (need.length ? tbl(['Item', 'Studios that need it', ''], need.map(([iid, rs]) => { const it = byItem[iid];
      return `<tr style="cursor:default"><td><b>${esc(it.name)}</b>${orderLink(it) ? ' ' + orderLink(it) : ''}</td><td>${rs.map(r => `<span class="spchip">${esc(studio(r.studio_id))}${note(r) ? ` <span class="muted">${note(r)}</span>` : ''}</span>`).join('')}</td><td class="spact"><button class="sm" data-sp="orderall" data-i="${iid}">Mark ordered</button></td></tr>`; }).join(''))
      : '<p class="hclear">✓ Nothing to order right now.</p>') +
    (lows.length ? `<h3 class="sub" style="margin-top:1.6rem">Low, but not requested</h3><div class="splist">` + lows.map(({ l, it, st }) => `<div class="spreq"><div><b>${esc(it.name)}</b> <span class="muted">• ${esc(l.name)} • have ${st.have}, min ${st.min}</span></div><div class="spreqact"><button class="quiet sm" data-sp="need" data-s="${l.id}" data-i="${it.id}" data-q="${esc(spAutoQty(it, st.have, st))}">Add to order list</button></div></div>`).join('') + '</div>' : '') +
    `<h3 class="sub" style="margin-top:1.8rem">On the way <span class="hcount">${coming.reduce((n, [, rs]) => n + rs.length, 0)}</span></h3>` +
    (coming.length ? '<p class="muted hsmall" style="margin:-.3rem 0 .6rem">Studios tap Arrived when it comes in. You can mark it here too.</p>' + tbl(['Item', 'Studio', 'Ordered', ''], coming.flatMap(([iid, rs]) => rs.map(r =>
      `<tr style="cursor:default"><td><b>${esc(byItem[iid].name)}</b></td><td>${esc(studio(r.studio_id))}${note(r) ? ` <span class="muted">• ${note(r)}</span>` : ''}</td><td class="muted">${when(r)}</td><td class="spact"><button class="quiet sm" data-sp="gotit" data-s="${r.studio_id}" data-i="${iid}">Arrived</button> <button class="quiet sm" data-sp="unorder" data-s="${r.studio_id}" data-i="${iid}" title="Move back to To order">Undo</button></td></tr>`)).join(''))
      : '<p class="lead empty">Nothing on the way.</p>');
}

// ----- Owner: inventory grid, every item at every studio -----
function spDrawGrid() {
  const cell = (l, it) => { if (!spCarries(l.id, it)) return '<td><span class="muted" title="Not carried here">·</span></td>'; const st = spState(l.id, it), s = spStatus(st), r = sp.reqs.find(x => x.studio_id === l.id && x.item_id === it.id);
    return `<td><span class="spcell ${s}${st.stale ? ' stale' : ''}" title="${esc(SP_LBL[s])}${st.at ? ', counted ' + fmt(st.at.slice(0, 10)) : ''}${st.min !== null ? ', min ' + st.min : ''}">${st.have ?? '–'}</span>${r ? `<span class="spreqdot" title="${r.status === 'ordered' ? 'Ordered' : 'Requested'}">${r.status === 'ordered' ? '→' : '!'}</span>` : ''}</td>`; };
  $('spBody').innerHTML = `<div class="table-wrap"><table class="mt spgrid"><thead><tr><th>Item</th>${SP_MINS ? '<th>Min</th>' : ''}${locs.map(l => `<th>${esc(l.name)}</th>`).join('')}</tr></thead><tbody>` +
    sp.items.map(it => `<tr style="cursor:default"><td><b>${esc(it.name)}</b></td>${SP_MINS ? `<td class="muted">${it.min_qty ?? '–'}</td>` : ''}${locs.map(l => cell(l, it)).join('')}</tr>`).join('') + '</tbody></table></div>' +
    '<p class="legend nb-legend"><span><i class="spcell ok"></i>In stock</span>' + (SP_MINS ? '<span><i class="spcell low"></i>Low</span>' : '') + '<span><i class="spcell out"></i>Out</span><span><i class="spcell stale"></i>Count over 2 weeks old</span><span>! requested • → ordered</span></p>';
}

function drawMins() {
  if (!SP_MINS) {
    $('spBody').innerHTML = `<p class="lead">Uncheck a studio for items it doesn't carry (for example, coffee only at Georgetown); it won't show up on that studio's count. Minimums are off for now: staff count and tap Request when they need more.</p>
      <div class="table-wrap"><table class="mt"><thead><tr><th>Item</th>${locs.map(l => `<th>${esc(l.name)}</th>`).join('')}</tr></thead><tbody>` +
      sp.items.map(it => `<tr data-it="${it.id}" style="cursor:default"><td><b>${esc(it.name)}</b></td>` + locs.map(l => `<td><label class="spcarry" title="${esc(l.name)} carries this"><input type="checkbox" data-f="c:${l.id}" ${spCarries(l.id, it) ? 'checked' : ''}></label></td>`).join('') + '</tr>').join('') +
      `</tbody></table></div><div class="err" id="spErr" role="alert" style="margin-top:.5rem"></div><div class="acts"><button id="spSaveMins">Save</button></div>`;
    return;
  }
  const inp = (f, v, ph, w) => `<input class="qty" type="number" min="0" step="any" data-f="${f}" value="${v ?? ''}" placeholder="${ph ?? ''}" style="width:${w || '5rem'}">`;
  $('spBody').innerHTML = `<p class="lead">Uncheck a studio for items it doesn't carry (for example, coffee only at Georgetown); it won't show up there. Default minimum applies to every studio. Fill in a studio column only where that studio needs a different minimum. Order up to is the level a reorder should bring a studio back to.</p>
    <div class="table-wrap"><table class="mt"><thead><tr><th>Item</th><th>Unit</th><th>Default min</th><th>Order up to</th>${locs.map(l => `<th>${esc(l.name)}</th>`).join('')}</tr></thead><tbody>` +
    sp.items.map(it => `<tr data-it="${it.id}" style="cursor:default"><td><b>${esc(it.name)}</b></td><td><input class="qty" data-f="unit" value="${esc(it.unit)}" maxlength="20" style="width:6rem"></td><td>${inp('min', it.min_qty)}</td><td>${inp('tgt', it.target_qty)}</td>` +
      locs.map(l => { const t = sp.thr.find(x => x.studio_id === l.id && x.item_id === it.id); return `<td><label class="spcarry" title="${esc(l.name)} carries this"><input type="checkbox" data-f="c:${l.id}" ${spCarries(l.id, it) ? 'checked' : ''}>${inp('s:' + l.id, t ? t.min_qty : '', it.min_qty)}</label></td>`; }).join('') + '</tr>').join('') +
    `</tbody></table></div><div class="err" id="spErr" role="alert" style="margin-top:.5rem"></div><div class="acts"><button id="spSaveMins">Save minimums</button></div>`;
}

async function spSaveMins() {
  if (!SP_MINS) {   // only which studios carry each item
    const rows = []; let noCol = false;
    document.querySelectorAll('#spBody tr[data-it]').forEach(tr => {
      const it = sp.items.find(x => x.id === tr.dataset.it), on = locs.filter(l => tr.querySelector(`[data-f="c:${l.id}"]`).checked).map(l => String(l.id));
      if (!('studios' in it)) { if (on.length < locs.length) noCol = true; return; }
      rows.push({ ...it, studios: on.length === locs.length ? null : on });
    });
    if (noCol) { $('spErr').textContent = 'To choose studios per item, run sql/supply_studios.sql in Supabase once, then try again.'; return; }
    const e = rows.length ? (await db.from('supply_items').upsert(rows, { onConflict: 'id' })).error : null;
    if (e) { $('spErr').textContent = 'Could not save. ' + e.message; return; }
    await loadSupplies(); $('spBody').insertAdjacentHTML('afterbegin', '<p class="lead"><b>Saved.</b></p>'); return;
  }
  const num = v => { v = String(v).trim(); return v === '' || isNaN(+v) || +v < 0 ? null : +v; }, items = [], up = [], del = [];
  let noCol = false;
  document.querySelectorAll('#spBody tr[data-it]').forEach(tr => {
    const it = sp.items.find(x => x.id === tr.dataset.it), g = f => tr.querySelector(`[data-f="${f}"]`).value;
    const on = locs.filter(l => tr.querySelector(`[data-f="c:${l.id}"]`).checked).map(l => String(l.id));
    if (on.length < locs.length && !('studios' in it)) noCol = true;
    items.push({ ...it, unit: g('unit').trim() || null, min_qty: num(g('min')), target_qty: num(g('tgt')), ...('studios' in it ? { studios: on.length === locs.length ? null : on } : {}) });
    locs.forEach(l => { const v = num(g('s:' + l.id)), had = sp.thr.some(x => x.studio_id === l.id && x.item_id === it.id); if (v !== null) up.push({ studio_id: l.id, item_id: it.id, min_qty: v }); else if (had) del.push([l.id, it.id]); });
  });
  if (noCol) { $('spErr').textContent = 'To choose studios per item, run sql/supply_studios.sql in Supabase once, then try again.'; return; }
  const errs = [];
  if (items.length) errs.push((await db.from('supply_items').upsert(items, { onConflict: 'id' })).error);
  if (up.length) errs.push((await db.from('supply_thresholds').upsert(up, { onConflict: 'studio_id,item_id' })).error);
  for (const [sid, iid] of del) errs.push((await db.from('supply_thresholds').delete().eq('studio_id', sid).eq('item_id', iid)).error);
  const e = errs.find(Boolean); if (e) { $('spErr').textContent = 'Could not save. ' + e.message; return; }
  await loadSupplies(); $('spBody').insertAdjacentHTML('afterbegin', '<p class="lead"><b>Saved.</b></p>');
}

function spManage() {
  $('dlgBody').innerHTML = `<h2>Manage supply list</h2><p class="lead" style="margin:.25rem 0 1rem">Every studio uses this list. On the ${SP_MINS ? 'Minimums' : 'Studios'} tab you can uncheck studios that don't carry an item.</p>
    <label>Add supplies, one per line: Name | Category | Order link | Unit | Minimum | Order up to (everything after the name is optional)<textarea id="spNew" rows="5" placeholder="Massage oil | Treatment room | https://... | bottles | 4 | 10"></textarea></label>
    <div class="err" id="spErr" role="alert"></div><div class="acts"><button data-act="spAdd">Add to list</button></div>
    <h3 class="sub" style="margin-top:1.25rem">Current list</h3>` + (sp.items.map(x => `<div class="req"><div>${esc(x.name)} <span class="lead">${esc(x.category || 'Other')}</span></div><button class="quiet sm" data-act="spRm" data-id="${x.id}">Remove</button></div>`).join('') || '<p class="lead empty">Nothing yet.</p>') + '<div class="acts"><button class="quiet" data-act="close">Close</button></div>';
  if (!$('dlg').open) $('dlg').showModal();
}

$('spTabs').onclick = e => { const b = e.target.closest('button'); if (b) { sp.tab = b.dataset.t; drawSupplies(); } };
$('spStudio').onchange = e => { sp.studio = e.target.value; sp.draft = {}; drawSupplies(); };
$('spManage').onclick = spManage;
// Count edits are kept as a draft until Save count
$('spBody').addEventListener('input', e => {
  const id = e.target.dataset.cnt; if (!id) return;
  const v = e.target.value === '' ? undefined : Math.max(0, +e.target.value);
  const st = spState(sp.studio, sp.items.find(x => x.id === id));
  if (v === undefined || v === st.have) delete sp.draft[id]; else sp.draft[id] = v;
  const pos = e.target.selectionStart; spDrawCount();
  const el = document.querySelector(`[data-cnt="${id}"]`); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
});
$('spBody').onclick = async e => {
  if (e.target.id === 'spSaveMins') return spSaveMins();
  const stp = e.target.closest('[data-step]');
  if (stp) {
    const id = stp.closest('[data-it]').dataset.it, st = spState(sp.studio, sp.items.find(x => x.id === id));
    const cur = sp.draft[id] !== undefined ? sp.draft[id] : (st.have ?? 0), v = Math.max(0, cur + +stp.dataset.step);
    if (v === st.have) delete sp.draft[id]; else sp.draft[id] = v;
    spDrawCount(); return;
  }
  const b = e.target.closest('[data-sp]'); if (!b) return;
  const a = b.dataset.sp, iid = b.dataset.i, sid = b.dataset.s || sp.studio, now = new Date().toISOString(), ops = [];
  if (a === 'discard') { sp.draft = {}; spDrawCount(); return; }
  if (a === 'save') {
    const ids = Object.keys(sp.draft); if (!ids.length) return;
    let req = 0, clr = 0;
    ids.forEach(id => {
      const it = sp.items.find(x => x.id === id), v = sp.draft[id], st0 = spState(sid, it), r = sp.reqs.find(x => x.studio_id === sid && x.item_id === id);
      ops.push(db.from('supply_counts').upsert({ studio_id: sid, item_id: id, on_hand: v, counted_at: now, counted_by: ME.id }, { onConflict: 'studio_id,item_id' }));
      if (!SP_MINS) return;   // just save the count
      const low = st0.min !== null ? v <= st0.min : v <= 0;
      if (low && !r) { req++; ops.push(db.from('supply_requests').upsert({ studio_id: sid, item_id: id, status: 'needed', qty: spAutoQty(it, v, st0), requested_by: ME.id, updated_at: now }, { onConflict: 'studio_id,item_id' })); }
      else if (!low && r && r.status === 'needed' && /^have\b/i.test(r.qty || '')) { clr++; ops.push(db.from('supply_requests').delete().eq('studio_id', sid).eq('item_id', id)); }
      else if (low && r && r.status === 'needed' && /^have\b/i.test(r.qty || '')) ops.push(db.from('supply_requests').update({ qty: spAutoQty(it, v, st0), updated_at: now }).eq('studio_id', sid).eq('item_id', id));
    });
    b.disabled = true; b.textContent = 'Saving...';
    const err = (await Promise.all(ops)).map(x => x.error).find(Boolean); if (err) { b.disabled = false; b.textContent = 'Save count'; alert('That did not work: ' + err.message); return; }
    toast(`Saved ${ids.length} count${ids.length === 1 ? '' : 's'}` + (req ? ` • ${req} requested` : '') + (clr ? ` • ${clr} request${clr === 1 ? '' : 's'} cleared` : ''));
    await loadSupplies(); suppliesBadge(); return;
  }
  if (a === 'need') {
    const it = sp.items.find(x => x.id === iid), q = b.dataset.q !== undefined ? b.dataset.q : 'Requested by ' + (spWho(ME.id) || 'staff');
    ops.push(db.from('supply_requests').upsert({ studio_id: sid, item_id: iid, status: 'needed', qty: q || null, requested_by: ME.id, updated_at: now }, { onConflict: 'studio_id,item_id' }));
  } else if (a === 'orderall') ops.push(db.from('supply_requests').update({ status: 'ordered', updated_at: now }).eq('item_id', iid).eq('status', 'needed'));
  else if (a === 'unorder') ops.push(db.from('supply_requests').update({ status: 'needed', updated_at: now }).eq('studio_id', sid).eq('item_id', iid));
  else if (a === 'gotit') ops.push(db.from('supply_requests').delete().eq('studio_id', sid).eq('item_id', iid));
  else if (a === 'cancel') ops.push(db.from('supply_requests').delete().eq('studio_id', sid).eq('item_id', iid));
  else if (a === 'arrived') {
    const v = parseFloat(b.previousElementSibling.value);   // optional: if they enter how many they have now, it's saved as the count
    if (!isNaN(v) && v >= 0) ops.push(db.from('supply_counts').upsert({ studio_id: sid, item_id: iid, on_hand: v, counted_at: now, counted_by: ME.id }, { onConflict: 'studio_id,item_id' }));
    ops.push(db.from('supply_requests').delete().eq('studio_id', sid).eq('item_id', iid));
  }
  const err = (await Promise.all(ops)).map(x => x.error).find(Boolean); if (err) { alert('That did not work: ' + err.message); return; }
  toast({ need: 'Requested', orderall: 'Marked ordered', unorder: 'Moved back to To order', cancel: 'Request cancelled', gotit: 'Marked arrived', arrived: 'Arrived and counted' }[a] || 'Saved');
  loadSupplies(); suppliesBadge();
};
$('dlgBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'), a = b && b.dataset.act;
  if (a === 'spAdd') {
    const n = v => { v = String(v || '').trim(); return v === '' || isNaN(+v) ? null : +v; };
    const rows = $('spNew').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]).map((p, i) => ({ name: p[0], category: p[1] || null, order_url: okUrl(p[2]) ? p[2] : null, unit: p[3] || null, min_qty: n(p[4]), target_qty: n(p[5]), sort_order: sp.items.length + i }));
    if (!rows.length) { $('spErr').textContent = 'Type at least one supply.'; return; }
    const { error } = await db.from('supply_items').insert(rows);
    if (error) { $('spErr').textContent = 'Could not save. ' + error.message; return; }
    $('dlg').close(); loadSupplies();
  } else if (a === 'spRm') {
    const { error } = await db.from('supply_items').update({ active: false }).eq('id', b.dataset.id);
    if (error) { alert(error.message); return; }
    $('dlg').close(); loadSupplies();
  }
});
