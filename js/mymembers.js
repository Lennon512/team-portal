// ---------- Members > My members (PREVIEW: only people in feature_preview see this tab, see sql/member_book.sql) ----------
// Every client has an owner. One page per person with all their members (at risk, renewals, new, frozen, cancelled) and filters.
// Managers and owners also get Needs an owner. After 30 days gone, people move to sales as win-backs (js/salespipe.js).
// Read-only toward the other tabs: it uses their lists but only writes to member_book.
const MB = { ok: null, rows: [], by: {}, staff: [], who: null, f: '', label: '', asStaff: false, sel: new Set(), more: false, err: '' };
SUBS.mine = [['my', 'My members'], ['need', 'Needs an owner']];
const MB_DAYS = 30, MB_CRED = 90;   // nothing for 30 days and sales takes over (90 if they still have credits to use)
const mbPrac = () => MB.staff.filter(p => p.pos !== 'sales');   // sales people don't own members
const mbMgr = () => ME.role !== 'staff' && !MB.asStaff;   // managers and owners can change owners ("See it as staff" hides that)

async function loadMine() {
  if (ME.role !== 'owner' && !NP.on) return;   // preview: skip the check for everyone else (the database blocks them too)
  if (MB.ok === null) { const { data, error } = await db.rpc('can_use_my_members'); MB.ok = !error && data === true; }
  $('mbTab').hidden = $('spTab').hidden = !MB.ok; if (!MB.ok) return;
  const [b, s, sb] = await Promise.all([dbAll(() => db.from('member_book').select('*').eq('studio_id', mem.studio).order('club_id')), db.rpc('member_staff', { sid: String(mem.studio) }),
    dbAll(() => db.from('sales_book').select('*').eq('studio_id', mem.studio).order('club_id'))]);
  SP.missing = !!sb.error; SP.err = (sb.error || {}).message || ''; SP.by = Object.fromEntries((sb.data || []).map(x => [x.club_id, x])); SP.sel.clear();
  MB.err = (b.error || s.error || {}).message || '';
  MB.rows = b.data || []; MB.staff = s.data || []; MB.sel.clear();
  if (!mbPrac().some(x => x.id === MB.who)) MB.who = mbPrac().some(x => x.id === ME.id) && (!NP.on || npStaff() || MB.rows.some(b => b.owner_id === ME.id)) ? ME.id : 'all';
}

// Everything known about one person: status, tags, why they need a call, and how urgent it is
function mbCalc(b, X) {
  const s = X.snap[b.club_id], n = X.nm[b.club_id], x = X.cx[b.club_id], today = todayStr(), max = (...d) => d.filter(Boolean).sort().pop() || null;
  const billing = !!s && (s.grp === 'member' || s.grp === 'check'), frozen = !!((s && s.frozen) || (x && x.kind === 'frozen'));
  const next = [s && s.next_booking, x && x.next_booking].filter(d => d && d >= today).sort()[0] || null, visit = max(b.last_visit, s && s.last_session, x && x.last_visit);
  const contact = max(s && lc(s), ((mem.contacts[b.club_id] || [])[0] || {}).contacted_on, ((CX.cs[b.club_id] || [])[0] || {}).contacted_at && dayOf(CX.cs[b.club_id][0].contacted_at));
  const dl = daysAgo(visit), dc = daysAgo(contact), cr = s ? s.credits || 0 : 0;
  const base = max(b.last_visit, visit, b.billing_on, b.cancelled_on, b.signed_on), keep = cr > 0 ? MB_CRED : MB_DAYS;
  const off = !billing && !frozen && !next && (!base || daysAgo(base) > keep), left = !billing && !frozen && !next && base ? keep - daysAgo(base) : null;   // left: days until sales takes over
  const owner = !off && mbPrac().some(p => p.id === b.owner_id) ? b.owner_id : null;
  const newer = !!n && !n.cancelled && daysAgo(n.signed_on) <= 30, h = newer ? nmHealth({ ...n, sessions_booked: next ? Math.max(1, n.sessions_booked || 0) : n.sessions_booked }, daysAgo(n.signed_on) + 1, dl, n.plan_sessions ? n.sessions_done / Math.max(n.plan_sessions * Math.min(daysAgo(n.signed_on) + 1, 30) / 30, 1) : null) : null;
  const cancelled = !billing && !frozen && !!b.cancelled_on && daysAgo(b.cancelled_on) <= MB_CRED;
  const shares = !billing && X.last.has(lastName(b.name));   // only the person who pays gets the invoice, so family on the same plan isn't a renewal
  const renew = !billing && !frozen && !off && !newer && !shares && (cancelled || cr <= RN_LOW || (s && renewCalc(s).st));
  const mp = s && s.grp === 'member' ? memPri(s, { ...calc(s), dl, dc, nb: !!next }) : null;
  const risk = !frozen && ((h && h.health === 'risk') || (billing && !next && (dl === null || dl > 30 || (mp && mp.lv === 2))));
  const tags = []; if (risk) tags.push('risk'); if (renew) tags.push('renew'); if (newer) tags.push('new'); if (frozen) tags.push('frozen'); if (cancelled) tags.push('cancel');
  if (!next && !frozen && !off) tags.push('nobook');
  // Urgency: one short reason, most important first. Someone contacted in the last 3 days can rest.
  const why = []; let p = 0;
  if (cancelled) { p += 4; why.push(`cancelled ${ago(daysAgo(b.cancelled_on))}`); if (cr > 0) { p += 2; why.push(`${cr} credit${cr === 1 ? '' : 's'} left to use`); } }
  else if (renew) { p += 3; why.push(cr === 0 ? 'out of credits' : `${cr} credit${cr === 1 ? '' : 's'} left`); }
  if (newer) { p += h.health === 'risk' ? 4 : h.health === 'watch' ? 2 : 0; why.push(`day ${Math.min(daysAgo(n.signed_on) + 1, 30)} of their first 30`); }
  if (off) { p += 1; why.push(base ? `last with us ${ago(daysAgo(base))}` : 'no visits on record'); }
  if (billing && s.next_due) { const k = -daysAgo(s.next_due); if (k >= 0 && k <= 14) { p += k <= 7 ? 2 : 1; why.push(k === 0 ? 'bills today' : `bills in ${k} day${k === 1 ? '' : 's'}`); } }
  if (!frozen && !off) { if (dl === null || dl > 14) { p += dl === null || dl > 30 ? 2 : 1; why.push(dl === null ? 'no visits yet' : `no visit in ${dl} days`); } if (!next) { p += 1; why.push('nothing booked'); } else p -= 3; }
  if (billing && cr >= 4) { p += 1; why.push(`${cr} unused credits`); }
  if (dc === null || dc > 14) p += 1;
  if (frozen) { p = dc === null || dc >= 30 ? 3 : 0; why.length = 0; why.push(dc === null || dc >= 30 ? 'frozen, due for a monthly check-in' : 'frozen'); }
  if (dc !== null && dc <= 3) p = 0;
  if (!off && left !== null && left <= 14) why.splice(1, 0, `goes to sales in ${left + 1} day${left ? 's' : ''}`);
  const status = frozen ? 'Frozen' : billing ? 'Active' : off ? 'Win-back' : cancelled ? (cr > 0 ? 'Cancelled, has credits' : 'Cancelled') : renew ? 'Up for renewal' : 'Active';
  return { b, s, id: b.club_id, name: b.name || 'Unknown', owner, off, billing, next, visit, contact, dl, dc, cr, tags, status, p, why: why.slice(0, 3).join(' • '), base };
}
function mbAll() {
  const idx = L => Object.fromEntries((L || []).map(r => [r.club_id, r]));
  const X = { snap: idx(mem.rows), nm: idx(mem.nrows), cx: idx(CX.rows), last: new Set(mem.rows.filter(r => r.grp === 'member').map(r => lastName(r.name)).filter(Boolean)) };
  return MB.rows.map(b => mbCalc(b, X)).sort((a, b) => b.p - a.p || a.name.localeCompare(b.name));
}
// ----- Board: each member sits in one column, the main reason to reach out. Frozen people are set aside -----
const MB_COL = { new: ['New members', 'first 30 days'], renew: ['Renewals', 'low on credits or cancelled'], risk: ['At risk', 'slipping away'], nobook: ['Not booked', 'nothing on the calendar'], ok: ['On track', 'booked and coming in'] };
const mbCol = x => x.tags.includes('frozen') ? '' : ['new', 'renew', 'risk', 'nobook'].find(k => x.tags.includes(k)) || (x.tags.includes('cancel') ? 'renew' : 'ok');
const MB_CAP = 7;
MB.view = (() => { try { return localStorage.getItem('mbView') || 'board'; } catch (_) { return 'board'; } })(); MB.open = new Set();
function mbTile(x, owners) {
  const k = mbCol(x), h = k === 'ok' ? 'ok' : x.p >= 4 ? 'hot' : x.p > 0 ? 'due' : 'ok', o = mbWho(x.owner);
  return `<div class="kb-card ${h}" data-mb="${x.id}"><div class="kb-top"><button type="button" class="mb-name">${esc(x.name)}</button>${owners && o ? `<span class="kb-av" title="Owner: ${esc(o)}">${esc(spIni(o))}</span>` : ''}</div>
    <div class="kb-step">${esc((w => w[0].toUpperCase() + w.slice(1))(k === 'ok' && x.next ? `Next visit ${fmt(x.next)}` : x.why.split(' • ').slice(0, 2).join(', ') || 'Say hi and see how they’re doing'))}</div><span class="kb-dot">${x.dc === null ? 'Never contacted' : x.dc === 0 ? 'Contacted today' : `Last contact ${x.dc}d ago`}</span></div>`;
}
const mbBoard = (list, owners) => `<div class="kb" tabindex="0" role="region" aria-label="Members board">${Object.entries(MB_COL).map(([k, [t, sub]]) => {
  const L = list.filter(x => mbCol(x) === k), all = MB.open.has(k), hot = k === 'ok' ? 0 : L.filter(x => x.p >= 4).length;
  return `<section class="kb-col m-${k}"><div class="kb-hd"><h3>${t} <span>${L.length}</span></h3><small>${hot ? `<b>${hot} to reach out to first</b>` : sub}</small></div><div class="kb-list">${(all ? L : L.slice(0, MB_CAP)).map(x => mbTile(x, owners)).join('') || '<p class="kb-none">Nobody here</p>'}${L.length > MB_CAP ? `<button type="button" class="quiet kb-more" data-mbopen="${k}">${all ? 'Show fewer' : `Show ${L.length - MB_CAP} more`}</button>` : ''}</div></section>`;
}).join('')}</div><p class="kb-key"><span class="ok">Doing fine</span><span class="due">Reach out soon</span><span class="hot">Reach out first</span></p>`;
const MB_TAG = { risk: 'At risk', renew: 'Renewal', new: 'New', nobook: 'Not booked', frozen: 'Frozen', cancel: 'Cancelled' };
const mbWho = id => (MB.staff.find(p => p.id === id) || {}).full_name || '';

function drawMine() {
  $('memSum').innerHTML = ''; ['memWin', 'memBill', 'memSort'].forEach(k => $(k).hidden = true); $('memMine').closest('label').hidden = true;
  $('memFind').placeholder = 'Find a member';
  if (MB.err) { $('memExtra').innerHTML = ''; $('memBody').innerHTML = `<p class="err">Could not load My members: ${esc(MB.err)}</p>`; return; }
  const all = MB.last = mbAll(), g = mem.g, q = mem.find.toLowerCase(), mgr = mbMgr();
  if (npStaff()) MB.who = ME.id; else if (!mgr && MB.who === 'all') MB.who = (mbPrac()[0] || {}).id || 'all';
  const need = all.filter(x => !x.owner && !x.off), mine = all.filter(x => x.owner && (MB.who === 'all' || x.owner === MB.who));
  const cnt = { my: mine.length, need: need.length };
  if (!mgr && g === 'need') { mem.g = 'my'; return drawMine(); }
  $('memSubs').innerHTML = SUBS.mine.filter(([k]) => mgr || k === 'my').map(([k, l]) => `<button data-g="${k}" class="${g === k ? 'on' : ''}">${k === 'my' ? (MB.who === 'all' ? 'All members' : MB.who === ME.id || MB.asStaff ? l : esc(mbWho(MB.who).split(' ')[0]) + '’s members') : l} <small>${cnt[k]}</small></button>`).join('');
  $('memExtra').innerHTML = `<select id="mbWho" aria-label="Whose members">${mgr ? `<option value="all">Everyone at the studio</option>` : ''}${mbPrac().map(p => `<option value="${p.id}" ${p.id === MB.who ? 'selected' : ''}>${esc(p.full_name)} (${all.filter(x => x.owner === p.id).length})</option>`).join('')}</select>` +
    (ME.role !== 'staff' && !NP.on ? `<label class="mem-mine"><input type="checkbox" id="mbAs" ${MB.asStaff ? 'checked' : ''}> See it as staff</label>` : '');
  const pool = g === 'my' ? mine : need;
  const labels = [...new Set(pool.flatMap(x => x.b.labels || []))].sort(); if (MB.label && !labels.includes(MB.label)) MB.label = '';
  const has = k => pool.filter(x => x.tags.includes(k)).length; if (MB.f && !has(MB.f)) MB.f = '';
  const list = pool.filter(x => (!MB.f || x.tags.includes(MB.f)) && (!MB.label || (x.b.labels || []).includes(MB.label)) && (!q || x.name.toLowerCase().includes(q)));
  const chip = (attr, k, l, n, on) => `<button type="button" ${attr}="${esc(k)}" class="mb-chip${on ? ' on' : ''}" aria-pressed="${on}">${esc(l)} <small>${n}</small></button>`;
  const chips = `<div class="mb-chips">${chip('data-mbf', '', 'All', pool.length, !MB.f && !MB.label)}${Object.keys(MB_TAG).filter(k => has(k)).map(k => chip('data-mbf', k, MB_TAG[k], has(k), MB.f === k)).join('')}${labels.map(l => chip('data-mbl', l, '# ' + l, pool.filter(x => (x.b.labels || []).includes(l)).length, MB.label === l)).join('')}</div>`;
  let h = '';
  const board = g === 'my' && MB.view === 'board' && !MB.f && mine.length > 0, act0 = mine.filter(x => !x.tags.includes('frozen')), fz = mine.length - act0.length;
  if (g === 'my' && mine.length) h += `<div class="kb-bar"><span class="tabs" role="group" aria-label="View"><button type="button" data-mbview="board" class="${board ? 'on' : ''}">Board</button><button type="button" data-mbview="list" class="${board ? '' : 'on'}">List</button></span>${board ? `<span class="kb-sum"><b>${act0.length ? Math.round(act0.filter(x => x.next).length / act0.length * 100) : 0}%</b> have a visit booked</span>${fz ? `<button type="button" class="linkish" data-mbf="frozen">${fz} frozen set aside</button>` : ''}${labels.map(l => chip('data-mbl', l, '# ' + l, pool.filter(x => (x.b.labels || []).includes(l)).length, MB.label === l)).join('')}` : ''}</div>`;
  if (board) { MB.list = []; $('memBody').innerHTML = '<p class="mb-prev">Preview: only you can see this tab. Nothing you do here changes the other tabs.</p>' + h + (list.length ? mbBoard(list, MB.who === 'all') : '<p class="lead empty">Nobody matches.</p>'); return; }
  if (g === 'my') {
    const n = mine.length, act = mine.filter(x => !x.tags.includes('frozen') ), bk = act.filter(x => x.next).length;
    h += `<div class="mb-nums">${[[n, 'Members'], [act.length ? Math.round(bk / act.length * 100) + '%' : '–', 'Booked'], [mine.filter(x => x.tags.includes('risk')).length, 'At risk'], [mine.filter(x => x.tags.includes('renew')).length, 'Up for renewal']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>`;
    const first = mine.filter(x => x.p >= 4).slice(0, 5);
    if (first.length && !MB.f && !MB.label && !q) h += `<section class="mb-card"><h3>Reach out first</h3>${first.map(x => `<button type="button" class="mb-first" data-mb="${x.id}"><b>${esc(x.name)}</b><span>${esc(x.why)}</span>${MB.who === 'all' ? `<small>${esc(mbWho(x.owner))}</small>` : ''}</button>`).join('')}</section>`;
  } else h += `<p class="lead mem-lead">${need.length ? 'Nobody owns these members yet. Check the ones you want and give them to someone.' : 'Every member has an owner.'}</p>`;
  const cap = MB.more ? list.length : 60, shown = list.slice(0, cap);
  if (mgr && list.length) h += `<div class="mb-bulk"><label><input type="checkbox" id="mbAllBox"> Select all ${list.length}</label><select id="mbTo" aria-label="Give to"><option value="">Give to…</option>${mbPrac().map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}${g === 'my' ? '<option value="none">Nobody (needs an owner)</option>' : ''}</select><button type="button" id="mbGive" disabled>Give</button></div>`;
  const owners = g === 'my' && MB.who === 'all';
  const row = x => `<tr data-mb="${x.id}">${mgr ? `<td class="ck"><input type="checkbox" data-mbs="${x.id}" ${MB.sel.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.name)}"></td>` : ''}
    <td><button type="button" class="mb-name">${esc(x.name)}</button><div class="mb-tags">${x.tags.filter(k => k !== 'nobook').map(k => `<span class="mb-t ${k}">${MB_TAG[k]}</span>`).join('')}${(x.b.labels || []).map(l => `<span class="mb-t lbl">${esc(l)}</span>`).join('')}</div>${x.why ? `<small class="nm-sub">${esc(x.why)}</small>` : ''}</td>
    <td>${x.visit ? dateChip(x.visit, x.dl, [7, 30, 60, 90], '') : '<span class="muted">None on record</span>'}</td><td>${x.next ? fmt(x.next) : '<span class="muted">Nothing booked</span>'}</td><td class="num">${x.s ? x.cr : '–'}</td>
    <td>${x.contact ? ago(x.dc) : '<span class="muted">Never</span>'}</td>${owners ? `<td>${esc(mbWho(x.owner))}</td>` : ''}</tr>`;
  h += chips + (list.length ? `<div class="table-wrap"><table class="mt mb-tbl"><thead><tr>${mgr ? '<th></th>' : ''}<th>Member</th><th>Last visit</th><th>Next booking</th><th>Credits</th><th>Last contact</th>${owners ? '<th>Owner</th>' : ''}</tr></thead><tbody>${shown.map(row).join('')}</tbody></table></div>${list.length > cap ? `<p class="lead"><button type="button" class="quiet" id="mbMore">Show all ${list.length}</button></p>` : ''}`
    : g === 'my' ? `<p class="lead empty">${pool.length ? 'Nobody matches.' : mgr ? 'No members yet. Give them some from <button class="linkish" data-mbgo="need">Needs an owner</button>.' : 'No members yet. Your manager can give you some.'}</p>` : pool.length ? '<p class="lead empty">Nobody matches.</p>' : '');
  MB.list = list; $('memBody').innerHTML = `<p class="mb-prev">Preview: only you can see this tab. Nothing you do here changes the other tabs.</p>` + h; mbCount();
}
function mbCount() { const b = $('mbGive'); if (!b) return; const n = MB.sel.size; b.disabled = !n || !$('mbTo').value; b.textContent = n ? `Give ${n}` : 'Give'; $('mbAllBox').checked = !!n && MB.list.every(x => MB.sel.has(x.id)); }

async function mbReload(msg) { await loadMine(); if (mem.sec === 'mine') drawMine(); if (msg) toast(msg); }
async function mbGive(ids, who) {
  const { data, error } = await db.rpc('assign_members', { sid: String(mem.studio), cids: ids.map(Number), who: who === 'none' ? null : who });
  if (error) { alert(error.message); return false; }
  await mbReload(`${data} member${data === 1 ? '' : 's'} ${who === 'none' ? 'moved to Needs an owner' : 'given to ' + mbWho(who).split(' ')[0]}`); return true;
}
function mbCard(id) {
  const x = (MB.last || []).find(y => y.id == id); if (!x) return;
  const mgr = mbMgr(), note = (mem.notes[id] || {}).note, canTag = mgr || (x.owner && x.owner === MB.who);
  const hist = [...(mem.contacts[id] || []).map(c => [c.contacted_on, [c.method, c.note].filter(Boolean).join(' • ')]), ...(CX.cs[id] || []).map(c => [dayOf(c.contacted_at), [howOf(c.kind), c.outcome, c.staff].filter(Boolean).join(' • ')])].sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 10);
  const sug = [...new Set(MB.rows.flatMap(b => b.labels || []))].sort();
  $('dlgBody').innerHTML = `<h2>${esc(x.name)}</h2><p class="lead" style="margin:.25rem 0 .8rem">${esc(x.status)}${x.why ? ' • ' + esc(x.why) : ''} ${crOpen(id)}</p>
    <div class="mb-facts"><div><small>Last visit</small><b>${x.visit ? fmt(x.visit) : 'None'}</b></div><div><small>Next booking</small><b>${x.next ? fmt(x.next) : 'None'}</b></div><div><small>Credits</small><b>${x.s ? x.cr : '–'}</b></div><div><small>Last contact</small><b>${x.contact ? fmt(x.contact) : 'Never'}</b></div></div>
    ${mgr ? `<label>Owner <select id="mbOwn"><option value="none">Nobody yet</option>${mbPrac().map(p => `<option value="${p.id}" ${p.id === x.owner ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></label>` : `<p><b>Owner:</b> ${x.owner ? esc(mbWho(x.owner)) + ' <span class="muted">• only a manager can change this</span>' : 'Nobody yet'}</p>`}
    ${canTag ? `<label>Labels <input id="mbTags" maxlength="200" list="mbSug" value="${esc((x.b.labels || []).join(', '))}" placeholder="e.g. mornings, back pain, golfer"><datalist id="mbSug">${sug.map(l => `<option value="${esc(l)}">`).join('')}</datalist><small class="muted">Separate with commas. You can filter by them.</small></label>` : ''}
    ${note ? `<p><b>Note:</b> ${esc(note)}</p>` : ''}
    <div id="mErr" style="color:var(--danger)" role="alert"></div>
    <div class="acts">${canTag || mgr ? `<button data-mbsave="${id}">Save</button>` : ''}<button class="quiet" data-act="close">Close</button></div>` +
    (hist.length ? `<h3 class="sub" style="margin-top:1.2rem">Contact history</h3><ul class="mhist">${hist.map(([d, t]) => `<li><b>${fmt(d)}</b> ${esc(t)}</li>`).join('')}</ul>` : '');
  if (!$('dlg').open) $('dlg').showModal();
}

$('memExtra').addEventListener('change', e => {
  if (e.target.id === 'mbWho') MB.who = e.target.value; else if (e.target.id === 'mbAs') MB.asStaff = e.target.checked; else return;
  MB.f = MB.label = ''; MB.more = false; MB.sel.clear(); drawMine();
});
$('memSubs').addEventListener('click', e => { if (mem.sec === 'mine' && e.target.closest('[data-g]')) { MB.f = MB.label = ''; MB.more = false; MB.sel.clear(); drawMine(); } });
$('memBody').addEventListener('change', e => {
  const t = e.target; if (mem.sec !== 'mine') return;
  if (t.dataset.mbs) { t.checked ? MB.sel.add(+t.dataset.mbs) : MB.sel.delete(+t.dataset.mbs); mbCount(); }
  else if (t.id === 'mbAllBox') { MB.sel = new Set(t.checked ? MB.list.map(x => x.id) : []); document.querySelectorAll('[data-mbs]').forEach(c => { c.checked = t.checked; }); mbCount(); }
  else if (t.id === 'mbTo') mbCount();
});
$('memBody').addEventListener('click', async e => {
  if (mem.sec !== 'mine') return; const at = s => e.target.closest(s); let b;
  if (at('.ck') || at('.mb-bulk label')) return;
  if ((b = at('[data-mbview]'))) { MB.view = b.dataset.mbview; MB.f = ''; try { localStorage.setItem('mbView', MB.view); } catch (_) {} MB.sel.clear(); return drawMine(); }
  if ((b = at('[data-mbopen]'))) { const k = b.dataset.mbopen; MB.open.has(k) ? MB.open.delete(k) : MB.open.add(k); return spKeep(drawMine); }
  if ((b = at('[data-mbf]'))) { MB.f = b.dataset.mbf; MB.label = ''; MB.sel.clear(); return drawMine(); }
  if ((b = at('[data-mbl]'))) { MB.label = MB.label === b.dataset.mbl ? '' : b.dataset.mbl; MB.f = ''; MB.sel.clear(); return drawMine(); }
  if ((b = at('[data-mbgo]'))) { mem.g = b.dataset.mbgo; return drawMine(); }
  if (at('#mbMore')) { MB.more = true; return drawMine(); }
  if (at('#mbGive')) { const to = $('mbTo').value, n = MB.sel.size; if (n > 1 && !confirm(`${to === 'none' ? 'Remove the owner from' : 'Give ' + mbWho(to)} ${n} members?`)) return; at('#mbGive').disabled = true; return mbGive([...MB.sel], to); }
  if ((b = at('[data-mb]'))) mbCard(b.dataset.mb);
});
$('dlgBody').addEventListener('click', async e => {
  const s = e.target.closest('[data-mbsave]');
  if (!s) return;
  const id = +s.dataset.mbsave, x = MB.last.find(y => y.id === id), own = $('mbOwn'), tags = $('mbTags'); s.disabled = true;
  if (tags) {
    const L = [...new Set(tags.value.split(',').map(t => t.trim().slice(0, 24)).filter(Boolean))].slice(0, 8);
    if (L.join() !== (x.b.labels || []).join()) { const { error } = await db.rpc('set_member_labels', { sid: String(mem.studio), cid: id, tags: L }); if (error) { $('mErr').textContent = error.message; s.disabled = false; return; } }
  }
  if (own && own.value !== (x.owner || 'none')) { if (!await mbGive([id], own.value)) { s.disabled = false; return; } } else await mbReload('Saved');
  $('dlg').close();
});
