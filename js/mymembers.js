// ---------- Members > My members (PREVIEW: only people in feature_preview see this tab, see sql/member_book.sql) ----------
// Every client has an owner. One page per person with all their members (at risk, renewals, new, frozen, cancelled) and filters.
// Managers and owners also get Needs an owner. After 30 days gone, people move to sales as win-backs (js/salespipe.js).
// Read-only toward the other tabs: it uses their lists but only writes to member_book.
const MB = { ok: null, rows: [], by: {}, staff: [], who: null, f: '', label: '', asStaff: false, sel: new Set(), more: false, err: '' };
SUBS.mine = [['my', 'My members'], ['need', 'Needs an owner']];
const MB_DAYS = 30, MB_CRED = 90, MB_GAP = 14, MB_QUICK = 7, MB_RT = 30, MB_RTLATE = 60, MB_RT0 = '2026-12-30';   // retest due after RT days, red after RTLATE. RT0: when retests started being tracked (move it to launch day)
// Nothing for 30 days and sales takes over (90 if they still have credits to use). GAP: a member with no visit in this long and nothing booked is at risk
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
  MB.rows = b.data || []; MB.can = MB.rows.some(x => 'retest_on' in x);   // false until sql/member_retest.sql has been run
  MB.staff = s.data || []; MB.sel.clear();
  if (!mbPrac().some(x => x.id === MB.who)) MB.who = mbPrac().some(x => x.id === ME.id) && (!NP.on || npStaff() || MB.rows.some(b => b.owner_id === ME.id)) ? ME.id : 'all';
}

// Everything known about one person: status, tags, why they need a call, and how urgent it is
function mbCalc(b, X) {
  const s = X.snap[b.club_id], n = X.nm[b.club_id], x = X.cx[b.club_id], today = todayStr(), max = (...d) => d.filter(Boolean).sort().pop() || null;
  const billing = !!s && (s.grp === 'member' || s.grp === 'check'), frozen = !!((s && s.frozen) || (x && x.kind === 'frozen'));
  const next = [s && s.next_booking, x && x.next_booking].filter(d => d && d >= today).sort()[0] || null, visit = max(b.last_visit, s && s.last_session, x && x.last_visit);
  const contact = max(s && lc(s), ((mem.contacts[b.club_id] || [])[0] || {}).contacted_on, ((CX.cs[b.club_id] || [])[0] || {}).contacted_at && dayOf(CX.cs[b.club_id][0].contacted_at), b.touched_on);
  const dl = daysAgo(visit), dc = daysAgo(contact), cr = s ? s.credits || 0 : 0;
  // Some people sign up for a membership and cancel it right away (within MB_QUICK days), so it works like a package: they aren't a cancellation. Same for someone who bought again after cancelling
  const pack1 = !!b.cancelled_on && [b.signed_on, s && s.signed_on, n && n.signed_on].some(d => d && daysAgo(d) - daysAgo(b.cancelled_on) <= MB_QUICK);
  const quickN = !!n && n.cancelled && !!n.cancel_date && daysAgo(n.signed_on) - daysAgo(n.cancel_date) <= MB_QUICK;
  const gone = !billing && !frozen && !!b.cancelled_on && !pack1 && daysAgo(b.cancelled_on) <= MB_CRED;   // cancelled
  const base = max(b.last_visit, visit, b.billing_on, b.cancelled_on, b.signed_on), keep = cr > RN_LOW || (gone && cr > 0) ? MB_CRED : MB_DAYS;   // low or out of credits: 30 days as a renewal, then sales
  const off = !billing && !frozen && !next && (!base || daysAgo(base) > keep), left = !billing && !frozen && !next && base ? keep - daysAgo(base) : null;   // left: days until sales takes over
  const owner = !off && mbPrac().some(p => p.id === b.owner_id) ? b.owner_id : null;
  const newer = !!n && (!n.cancelled || quickN) && daysAgo(n.signed_on) <= 30, h = newer ? nmHealth({ ...n, cancelled: false, sessions_booked: next ? Math.max(1, n.sessions_booked || 0) : n.sessions_booked }, daysAgo(n.signed_on) + 1, dl, n.plan_sessions ? n.sessions_done / Math.max(n.plan_sessions * Math.min(daysAgo(n.signed_on) + 1, 30) / 30, 1) : null) : null;
  const cancelled = gone;
  const shares = !billing && X.last.has(lastName(b.name));   // only the person who pays gets the invoice, so family on the same plan isn't a renewal
  const renew = !billing && !frozen && !off && !shares && !cancelled && (cr <= RN_LOW || (s && renewCalc(s).st));
  const pack = !billing && !frozen && !cancelled && !off && !shares;   // no invoices coming: a 5, 10 or 20 pack, or a membership cancelled right away
  const quiet = dl !== null ? dl : b.signed_on ? daysAgo(b.signed_on) : 999;   // days since they were last in (or since they joined)
  const risk = billing && !frozen && !next && quiet > MB_GAP;   // paying, but not coming in
  const tags = []; if (risk) tags.push('risk'); if (renew) tags.push('renew'); if (newer) tags.push('new'); if (pack) tags.push('pack'); if (frozen) tags.push('frozen'); if (cancelled) tags.push('cancel');
  if (!next && !off) tags.push('nobook'); else if (next && !frozen && !cancelled && quiet <= MB_GAP) tags.unshift('ok');
  // Retests: due 30 days after the last one, or after they signed up. Long-time members with none on record start a few each week over 6 weeks. Only people who are coming in
  const signed = max(b.signed_on, s && s.signed_on, n && n.signed_on), from = b.retest_on || (signed && signed >= dAdd(MB_RT0, -MB_RTLATE) ? signed : null), since = from ? daysAgo(from) : daysAgo(dAdd(MB_RT0, (b.club_id % 6) * 7)) + MB_RT;
  const rt = MB.can && !off && !frozen && !cancelled && (next || (dl !== null && dl <= MB_GAP)) && since >= MB_RT ? (since >= MB_RTLATE ? 'late' : 'due') : '';
  if (rt) tags.push('retest');
  // Urgency: one short reason, most important first. Someone contacted in the last 3 days can rest.
  const why = []; let p = 0;
  if (cancelled) { p += 4; why.push(`cancelled ${ago(daysAgo(b.cancelled_on))}`); if (cr > 0) { p += 2; why.push(`${cr} credit${cr === 1 ? '' : 's'} left to use`); } }
  else if (renew) { p += 3; why.push(cr === 0 ? 'out of credits' : `${cr} credit${cr === 1 ? '' : 's'} left`); }
  if (newer) { p += h.health === 'risk' ? 4 : h.health === 'watch' ? 2 : 0; why.push(`day ${Math.min(daysAgo(n.signed_on) + 1, 30)} of their first 30`); }
  if (off) { p += 1; why.push(base ? `last with us ${ago(daysAgo(base))}` : 'no visits on record'); }
  if (billing && s.next_due) { const k = -daysAgo(s.next_due); if (k >= 0 && k <= 14) { p += k <= 7 ? 2 : 1; why.push(k === 0 ? 'bills today' : `bills in ${k} day${k === 1 ? '' : 's'}`); } }
  if (!frozen && !off) { if (dl === null || dl > 14) { p += dl === null || dl > 30 ? 2 : 1; why.push(dl === null ? newer ? 'no visits yet' : 'no visit in 4+ months' : `no visit in ${dl} days`); } if (!next) { p += 1; why.push('nothing booked'); } else p -= 3; }
  if (billing && cr >= 4) { p += 1; why.push(`${cr} unused credits`); }
  if (dc === null || dc > 14) p += 1;
  if (frozen) { p = dc === null || dc >= 30 ? 3 : 0; why.length = 0; why.push(cr > 0 ? `${cr} credit${cr === 1 ? '' : 's'} to use` : 'frozen', next ? `next visit ${fmt(next)}` : cr > 0 ? 'nothing booked' : dc === null || dc >= 30 ? 'monthly check-in due' : 'checked in this month'); if (!p && cr > 0 && !next) p = 2; }
  if (risk) why.sort((a, b) => /^no visit/.test(b) - /^no visit/.test(a));
  if (dc !== null && dc <= 3) p = 0;
  if (!off && left !== null && left <= 14) why.splice(1, 0, `goes to sales in ${left + 1} day${left ? 's' : ''}`);
  const status = frozen ? 'Frozen' : billing ? 'Active' : off ? 'Win-back' : cancelled ? (cr > 0 ? 'Cancelled, has credits' : 'Cancelled') : renew ? 'Package, up for renewal' : pack ? 'Package' : 'Active';
  return { b, s, id: b.club_id, name: b.name || 'Unknown', owner, off, billing, next, visit, contact, dl, dc, cr, tags, rt, newer, status, due: billing && s.next_due >= today ? s.next_due : null, p, why: why.slice(0, 3).join(' • '), base };
}
function mbAll() {
  const idx = L => Object.fromEntries((L || []).map(r => [r.club_id, r]));
  const X = { snap: idx(mem.rows), nm: idx(mem.nrows), cx: idx(CX.rows), last: new Set(mem.rows.filter(r => r.grp === 'member').map(r => lastName(r.name)).filter(Boolean)) };
  return MB.rows.map(b => mbCalc(b, X)).sort((a, b) => b.p - a.p || a.name.localeCompare(b.name));
}
// Labels: someone can have more than one. [name, what it means]
const MB_TAG = { new: ['New', 'First 30 days'], ok: ['Consistent', `Came in within ${MB_GAP / 7} weeks and the next visit is booked`], risk: ['At risk', `Has a membership, hasn’t been in for ${MB_GAP / 7} weeks and nothing booked`],
  pack: ['Package', 'No monthly billing: bought a package, or cancelled the membership within a week of signing up'], renew: ['Renewal', `${RN_LOW} credits or fewer, or about to run out, and no invoice coming due. Goes to sales after ${MB_DAYS} days`], frozen: ['Frozen', 'Membership on freeze. Keep them coming in'], cancel: ['Cancelled', 'Cancelled lately. Win them back'], nobook: ['Not booked', 'No next visit booked'],
  retest: ['Needs a retest', `${MB_RT} days or more since the last one. Red after ${MB_RTLATE}`] };
const mbTag = (k, x) => `<span class="mb-t ${k}${k === 'retest' && x.rt === 'late' ? ' late' : ''}" title="${MB_TAG[k][1]}">${MB_TAG[k][0]}</span>`;
// Click a column title to sort, again to flip. [key, title, value (null = blank, always last), what the tip says]. Labels goes by who to reach out to first, the order mbAll gives
const MB_COLS = [['name', 'Member', x => x.name.toLowerCase(), 'name'], ['first', 'Labels', null, 'who to reach out to first'], ['visit', 'Last visit', x => x.visit || '0', 'last visit'], ['next', 'Next visit', x => x.next, 'next visit'],
  ['credits', 'Credits', x => x.s ? x.cr : null, 'credits'], ['due', 'Next invoice', x => x.due, 'next invoice'], ['retest', 'Last retest', x => x.b.retest_on || '0', 'last retest'], ['contact', 'Last contact', x => x.contact || '0', 'last contact']];
const mbCols = () => MB_COLS.filter(c => c[0] !== 'retest' || MB.can);
// ClubReady's visits go back 4 months and contacts 6, so nothing on record only means "none" for new members
const mbNo = (x, k) => k === 'visit' ? (x.newer ? 'None yet' : '4+ months') : x.newer ? 'Never' : '6+ months';
const mbOurs = x => MB.can && (mbMgr() || (x.owner && x.owner === ME.id));
const mbDo = (x, k) => !mbOurs(x) || (k === 'c' ? x.b.touched_on : x.b.retest_on) === todayStr() ? '' : `<button type="button" class="mb-do" data-mbdo="${k}" title="${k === 'c' ? 'Contacted' : 'Retested'} today" aria-label="${k === 'c' ? 'Contacted' : 'Retested'} ${esc(x.name)} today">✓ ${k === 'c' ? 'Contacted' : 'Retested'}</button>`;
MB.sort = 'first'; MB.dir = 1;
function mbSorted(L) {
  const v = MB_COLS.find(c => c[0] === MB.sort)[2]; if (!v) return MB.dir > 0 ? L : [...L].reverse();
  return [...L].sort((a, b) => { const x = v(a), y = v(b); return x === null || y === null ? (x === null) - (y === null) : x < y ? -MB.dir : x > y ? MB.dir : 0; });
}
const mbTh = ([k, l, , by]) => { const on = MB.sort === k; return `<th${on ? ` aria-sort="${MB.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" class="mb-th${on ? ' on' : ''}" data-mbsort="${k}" title="Sort by ${by}${on ? ' (click to flip)' : ''}">${l}<i aria-hidden="true">${on ? (MB.dir > 0 ? '▾' : '▴') : ''}</i></button></th>`; };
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
  const has = k => pool.filter(x => x.tags.includes(k)).length; if (MB.f && !MB_TAG[MB.f]) MB.f = '';
  let list = pool.filter(x => (!MB.f || x.tags.includes(MB.f)) && (!MB.label || (x.b.labels || []).includes(MB.label)) && (!q || x.name.toLowerCase().includes(q)));
  const chip = (attr, k, l, n, on) => `<button type="button" ${attr}="${esc(k)}" class="mb-chip${on ? ' on' : ''}" aria-pressed="${on}">${esc(l)} <small>${n}</small></button>`;
  const chips = `<div class="mb-chips">${chip('data-mbf', '', 'All', pool.length, !MB.f && !MB.label)}${Object.keys(MB_TAG).filter(k => has(k)).map(k => chip('data-mbf', k, MB_TAG[k][0], has(k), MB.f === k)).join('')}${labels.map(l => chip('data-mbl', l, '# ' + l, pool.filter(x => (x.b.labels || []).includes(l)).length, MB.label === l)).join('')}</div>`;
  list = mbSorted(list);
  let h = '';
  if (g !== 'my') h += `<p class="lead mem-lead">${need.length ? 'Nobody owns these members yet. Check the ones you want and give them to someone.' : 'Every member has an owner.'}</p>`;
  const cap = MB.more ? list.length : 60, shown = list.slice(0, cap);
  const pick = mgr && g === 'need', bulk = !pick || !list.length ? '' : `<div class="mb-bulk"><label><input type="checkbox" id="mbAllBox"> Select all ${list.length}</label><select id="mbTo" aria-label="Give to"><option value="">Give to…</option>${mbPrac().map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select><button type="button" id="mbGive" disabled>Give</button></div>`;
  const row = x => `<tr data-mb="${x.id}">${pick ? `<td class="ck"><input type="checkbox" data-mbs="${x.id}" ${MB.sel.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.name)}"></td>` : ''}
    <td><button type="button" class="mb-name" title="${esc(x.why)}">${esc(x.name)}</button></td>
    <td><div class="mb-tags">${Object.keys(MB_TAG).filter(k => x.tags.includes(k)).map(k => mbTag(k, x)).join('')}${(x.b.labels || []).map(l => `<span class="mb-t lbl">${esc(l)}</span>`).join('')}</div></td>
    <td class="${x.dl === null || x.dl > MB_GAP ? 'mb-late' : ''}">${x.visit ? ago(x.dl) : mbNo(x, 'visit')}</td><td>${x.next ? fmt(x.next) : '<span class="muted">–</span>'}</td><td class="num">${x.s ? x.cr : '–'}</td><td>${x.due ? fmt(x.due) : '<span class="muted">–</span>'}</td>
    ${MB.can ? `<td class="mb-act ${x.rt === 'late' ? 'mb-late' : ''}"><span>${x.b.retest_on ? ago(daysAgo(x.b.retest_on)) : '<span class="muted">–</span>'}</span>${mbDo(x, 'r')}</td>` : ''}<td class="mb-act ${x.dc === null || x.dc > 30 ? 'mb-late' : ''}"><span>${x.contact ? ago(x.dc) : mbNo(x, 'contact')}</span>${mbDo(x, 'c')}</td></tr>`;
  h += chips + bulk + (list.length ? `<div class="table-wrap"><table class="mt mb-tbl"><thead><tr>${pick ? '<th></th>' : ''}${mbCols().map(mbTh).join('')}</tr></thead><tbody>${shown.map(row).join('')}</tbody></table></div>${list.length > cap ? `<p class="lead"><button type="button" class="quiet" id="mbMore">Show all ${list.length}</button></p>` : ''}`
    : g === 'my' ? `<p class="lead empty">${pool.length ? 'Nobody matches.' : mgr ? 'No members yet. Give them some from <button class="linkish" data-mbgo="need">Needs an owner</button>.' : 'No members yet. Your manager can give you some.'}</p>` : pool.length ? '<p class="lead empty">Nobody matches.</p>' : '');
  MB.list = list; $('memBody').innerHTML = `<p class="mb-prev">Preview: only you can see this tab. Nothing you do here changes the other tabs.</p>` + h; mbCount();
}
function mbCount() { const b = $('mbGive'); if (!b) return; const n = MB.sel.size; b.disabled = !n || !$('mbTo').value; b.textContent = n ? `Give ${n}` : 'Give'; $('mbAllBox').checked = !!n && MB.list.every(x => MB.sel.has(x.id)); }

// Contacted / Retested. Saves, then redraws where you were
async function mbMark(id, p, msg) {
  const { error } = await db.rpc('member_update', { sid: String(mem.studio), cid: +id, p }); if (error) return error.message;
  const w = $('memBody').querySelector('.table-wrap'), l = w ? w.scrollLeft : 0, y = scrollY; await mbReload(msg); const n = $('memBody').querySelector('.table-wrap'); if (n) n.scrollLeft = l; scrollTo(0, y); return '';
}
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
    <div class="mb-facts"><div><small>Last visit</small><b>${x.visit ? fmt(x.visit) : mbNo(x, 'visit')}</b></div><div><small>Next booking</small><b>${x.next ? fmt(x.next) : 'None'}</b></div><div><small>Credits</small><b>${x.s ? x.cr : '–'}</b></div><div><small>Last contact</small><b>${x.contact ? fmt(x.contact) : mbNo(x, 'contact')}</b></div></div>
    ${mbOurs(x) ? `<div class="mb-did"><button type="button" class="quiet" data-mbdid="c">${x.b.touched_on === todayStr() ? 'Contacted today ✓ Undo' : '✓ Contacted today'}</button><button type="button" class="quiet" data-mbdid="r">✓ Retested today</button><label>Last retest <input type="date" id="mbRt" max="${todayStr()}" value="${x.b.retest_on || ''}"></label></div>` : ''}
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
  if ((b = at('[data-mbsort]'))) { const k = b.dataset.mbsort, w = b.closest('.table-wrap').scrollLeft; MB.dir = MB.sort === k ? -MB.dir : 1; MB.sort = k; drawMine(); const t = $('memBody').querySelector('.table-wrap'); t.scrollLeft = w; t.querySelector(`[data-mbsort="${k}"]`).focus({ preventScroll: true }); return; }
  if ((b = at('[data-mbf]'))) { MB.f = b.dataset.mbf; MB.label = ''; MB.sel.clear(); return drawMine(); }
  if ((b = at('[data-mbl]'))) { MB.label = MB.label === b.dataset.mbl ? '' : b.dataset.mbl; MB.f = ''; MB.sel.clear(); return drawMine(); }
  if ((b = at('[data-mbgo]'))) { mem.g = b.dataset.mbgo; return drawMine(); }
  if (at('#mbMore')) { MB.more = true; return drawMine(); }
  if (at('#mbGive')) { const to = $('mbTo').value, n = MB.sel.size; if (n > 1 && !confirm(`${to === 'none' ? 'Remove the owner from' : 'Give ' + mbWho(to)} ${n} members?`)) return; at('#mbGive').disabled = true; return mbGive([...MB.sel], to); }
  if ((b = at('[data-mbdo]'))) { const id = b.closest('[data-mb]').dataset.mb, c = b.dataset.mbdo === 'c', x = MB.last.find(y => y.id == id); b.disabled = true;
    const m = await mbMark(id, c ? { contacted: true } : { retest_on: todayStr() }, `${x.name}: ${c ? 'contacted' : 'retested'} today`); if (m) { b.disabled = false; alert(m); } return; }
  if ((b = at('[data-mb]'))) mbCard(b.dataset.mb);
});
$('dlgBody').addEventListener('click', async e => {
  const s = e.target.closest('[data-mbsave]'), did = e.target.closest('[data-mbdid]');
  if (did) { const id = document.querySelector('[data-mbsave]').dataset.mbsave, x = MB.last.find(y => y.id == id), c = did.dataset.mbdid === 'c', undo = c && x.b.touched_on === todayStr(); did.disabled = true;
    const m = await mbMark(id, c ? { contacted: !undo } : { retest_on: todayStr() }, `${x.name}: ${undo ? 'contact undone' : c ? 'contacted today' : 'retested today'}`); if (m) { $('mErr').textContent = m; did.disabled = false; } else $('dlg').close(); return; }
  if (!s) return;
  const id = +s.dataset.mbsave, x = MB.last.find(y => y.id === id), own = $('mbOwn'), tags = $('mbTags'); s.disabled = true;
  if (tags) {
    const L = [...new Set(tags.value.split(',').map(t => t.trim().slice(0, 24)).filter(Boolean))].slice(0, 8);
    if (L.join() !== (x.b.labels || []).join()) { const { error } = await db.rpc('set_member_labels', { sid: String(mem.studio), cid: id, tags: L }); if (error) { $('mErr').textContent = error.message; s.disabled = false; return; } }
  }
  const rt = $('mbRt'); if (rt && rt.value !== (x.b.retest_on || '')) { const { error } = await db.rpc('member_update', { sid: String(mem.studio), cid: id, p: { retest_on: rt.value } }); if (error) { $('mErr').textContent = error.message; s.disabled = false; return; } }
  if (own && own.value !== (x.owner || 'none')) { if (!await mbGive([id], own.value)) { s.disabled = false; return; } } else await mbReload('Saved');
  $('dlg').close();
});
