// ---------- Members > Sales pipeline (PREVIEW, with My members: see sql/sales_pipeline.sql) ----------
// Everyone sales should be working: open leads, plus win-backs (members gone past the practitioner's 30 days).
// Stages come from ClubReady and move on their own. Sales adds an owner, a next step with a date, and labels (sales_book).
// Bought and DNR leave the pipeline. Work today is a short daily list per person (SP_SEC), not everyone who could use a call.
const SP = { by: {}, who: 'all', stage: '', label: '', sel: new Set(), more: false, missing: false, err: '', assign: false, last: [], list: [] };
SUBS.sales = [['today', 'Work today'], ['all', 'Pipeline'], ['back', 'Win-back']];
const SP_ST = { new: 'New, not contacted', cont: 'Contacted, not booked', book: 'Booked', miss: 'No-show or cancelled', nobuy: 'Showed, didn’t buy', old: 'Older leads', back: 'Win-back' };
const SP_OLD = 60;   // open leads older than this move to Older leads, unless sales set a next step or label
// Work today: [key, title, which stages, how many a day (0 = all of them)]
const SP_SEC = [['own', 'Follow-ups you planned', [], 0], ['demo', 'Demos', ['book'], 0], ['new', 'New leads', ['new'], 10], ['miss', 'Almost had them', ['miss', 'nobuy'], 6], ['cont', 'Keep it going', ['cont'], 6], ['old', 'Worth another try', ['back', 'old'], 3]];
const SP_HINT = { own: 'The date you picked is here', demo: 'Confirm what’s coming, find out how the last ones went', new: 'Newest first', miss: 'No-shows, cancelled demos and people who didn’t buy', cont: 'Talked to us but haven’t booked', old: 'Win-backs and older leads' };
const spTeam = () => { const s = MB.staff.filter(p => p.pos === 'sales'); return [...s, ...MB.staff.filter(p => p.pos && p.pos !== 'sales' && p.pos !== 'practitioner')]; };   // sales first, then managers
// With nobody picked, leads belong to the studio's only salesperson, or its only manager if there's no sales yet
const spDefault = () => { const s = MB.staff.filter(p => p.pos === 'sales'), L = s.length ? s : spTeam(); return L.length === 1 ? L[0].id : null; };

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
    x.step = b.next_step || (b.next_on ? 'Follow up' : o.step); x.own = !!set; x.on = b.next_on || null;
    // Due: the date they picked, otherwise the usual follow-up rhythm. Pressing Contacted today clears it for the day.
    x.due = td === 0 ? false : wait !== null ? wait <= 0 : o.every !== null && (dc === null || dc >= Math.max(1, o.every));
    x.done = td === 0; x.sec = wait !== null && wait <= 0 ? 'own' : (SP_SEC.find(z => z[2].includes(x.st === 'cont' && x.done ? x.was || x.st : x.st)) || [])[0];
    x.late = wait !== null && wait < 0 ? -wait : 0;
    x.p = !x.due ? -1e6 - (wait || 0) : wait !== null ? 5e6 + x.late : o.p;
    return x;
  };
  const leads = LD.rows.filter(l => !isDnr(l) && !client.has(String(l.club_id)) && !gone.has(String(l.club_id))).map(l => {
    const c = leadCalc(l), st = spStage(l, (SP.by[l.club_id] || {}).touched_on), was = spStage(l, null), nb = l.next_booking ? -daysAgo(l.next_booking) : null, age = c.age || 0;
    let every = c.every, step = c.step, p = leadPri(l, c).s;
    if (st === 'book') { every = nb !== null && nb >= 0 && nb <= 1 ? 1 : nb === null ? 1 : null; step = nb === null ? 'Demo date passed: see how it went' : nb === 0 ? 'Demo is today: make sure they’re coming' : nb === 1 ? 'Confirm tomorrow’s demo' : 'Demo booked ' + fmt(l.next_booking); p = 4e6; }
    else if (st === 'new') { step = 'First contact'; p = 3e6 - age; every = 0; }
    else if (st === 'cont' && !c.n) { step = 'Follow up to get them booked'; every = age <= 7 ? 1 : 3; p = 1.5e6 - age; }   // contacted here, not logged in ClubReady yet
    else if (st === 'miss') { step = 'Get them rebooked'; every = age <= 30 ? 1 : 7; p = 2e6 - age; }
    else if (st === 'nobuy') { step = 'Follow up on the offer'; every = age <= 30 ? 3 : 7; p = 1.8e6 - age; }
    return wrap(l.club_id, l.name, { st, was, age, l, dc: c.dc, n: c.n, every, step, p, sub: [l.source, l.added_on ? 'added ' + ago(c.age) : ''].filter(Boolean).join(' • '), phone: l.phone, email: l.email, since: l.added_on });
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
const spRow = (x, o) => `<div class="sp-row" data-sp="${x.id}">${o.pick ? `<label class="ck"><input type="checkbox" data-spc="${x.id}" ${SP.sel.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.name)}"></label>` : ''}
  <div class="sp-who"><button type="button" class="mb-name">${esc(x.name)}</button>${x.labels.map(l => `<span class="mb-t lbl">${esc(l)}</span>`).join('')}<small>${esc(x.sub)}${o.owner ? ` • ${esc(mbWho(x.owner).split(' ')[0]) || 'no owner'}` : ''}</small></div>
  <div class="sp-step"><span>${esc(x.step)}</span><small class="${x.late ? 'sp-late' : ''}">${x.late ? `overdue, was ${fmt(x.on)}` : x.on && x.on !== todayStr() ? fmt(x.on) : x.dc2 === null ? 'never contacted' : 'last contact ' + ago(x.dc2)}</small></div>
  ${x.done ? '<span class="muted sp-ok">✓ Today</span>' : `<button type="button" class="sm" data-spt="${x.id}">Contacted</button>`}</div>`;

function drawSales() {
  $('memSum').innerHTML = ''; ['memWin', 'memBill', 'memSort'].forEach(k => $(k).hidden = true); $('memMine').closest('label').hidden = true;
  $('memFind').placeholder = 'Find a lead';
  if (SP.missing || MB.err) { $('memExtra').innerHTML = ''; $('memSubs').innerHTML = ''; $('memBody').innerHTML = /relation|does not exist|schema cache/i.test(SP.err) ? '<div class="pcard"><h3>One more setup step</h3><p>Run <b>sql/sales_pipeline.sql</b> in Supabase, then refresh this page.</p></div>' : `<p class="err">Could not load the pipeline: ${esc(SP.err || MB.err)}</p>`; return; }
  const mgr = mbMgr(), team = spTeam(), q = mem.find.toLowerCase().trim(), g = mem.g, all = SP.last = spAll();
  if (SP.who !== 'all' && SP.who !== 'none' && !team.some(p => p.id === SP.who)) SP.who = 'all';
  if (!mgr) { SP.assign = false; if (SP.who === 'all' || SP.who === 'none') SP.who = (team[0] || {}).id || 'all'; }
  const live = all.filter(x => !x.b.stopped), own = w => live.filter(x => w === 'all' ? true : w === 'none' ? !x.owner : x.owner === w), pool = own(SP.who), T = spToday(pool);
  const todayN = Object.values(T).reduce((n, L) => n + L.length, 0), done = pool.filter(x => x.done).length, sets = { all: pool.filter(x => x.st !== 'back'), back: pool.filter(x => x.st === 'back') };
  $('memSubs').innerHTML = SUBS.sales.map(([k, l]) => `<button data-g="${k}" class="${g === k ? 'on' : ''}">${l} <small>${k === 'today' ? todayN : sets[k].length}</small></button>`).join('');
  const none = own('none').length, owners = SP.who === 'all' && new Set(pool.map(x => x.owner)).size > 1;
  $('memExtra').innerHTML = `<select id="spWho" aria-label="Whose leads">${mgr ? `<option value="all">Everyone’s leads</option>${none ? `<option value="none" ${SP.who === 'none' ? 'selected' : ''}>No owner yet (${none})</option>` : ''}` : ''}${team.map(p => `<option value="${p.id}" ${p.id === SP.who ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select>` +
    (ME.role !== 'staff' ? `<label class="mem-mine"><input type="checkbox" id="spAs" ${MB.asStaff ? 'checked' : ''}> See it as staff</label>` : '');
  const card = (title, n, hint, rows, act = '') => `<section class="mb-card sp-card"><div class="sp-hd"><h3>${title}${n === '' ? '' : ` <span>${n}</span>`}</h3>${hint ? `<p>${hint}</p>` : ''}${act}</div>${rows}</section>`;
  let h = '', list = [];
  if (q) {   // searching looks through everyone, whatever tab is open
    list = pool.filter(x => x.name.toLowerCase().includes(q) || (x.phone || '').includes(q)).slice(0, 60);
    h = card('Search results', list.length, '', list.map(x => spRow({ ...x, sub: SP_ST[x.st] + (x.sub ? ' • ' + x.sub : '') }, { owner: owners })).join('') || '<p class="muted">Nobody matches.</p>');
  } else if (g === 'today') {
    const goal = todayN + done;
    h = `<section class="mb-card sp-prog"><div><b>${todayN ? `${todayN} to reach out to today` : done ? 'All done for today 🎉' : 'Nobody to reach out to today'}</b><span>${done ? `${done} done` : 'Press Contacted after each one. Still log it in ClubReady.'}</span></div>${goal ? `<div class="mp3-bar"><i class="ok" style="width:${Math.round(done / goal * 100)}%"></i></div>` : ''}</section>` +
      SP_SEC.filter(z => T[z[0]].length).map(([k, t]) => card(t, T[k].length, SP_HINT[k], T[k].map(x => spRow(x, { owner: owners })).join(''))).join('');
  } else {
    const cur = sets[g], stages = Object.keys(SP_ST).filter(k => cur.some(x => x.st === k)); let labels = [];
    if (g === 'all') {
      if (!stages.includes(SP.stage)) SP.stage = stages[0] || '';
      h += `<div class="sp-stages">${stages.map(k => `<button type="button" data-sps="${k}" class="${SP.stage === k ? 'on' : ''}" aria-pressed="${SP.stage === k}"><b>${cur.filter(x => x.st === k).length}</b>${SP_ST[k]}</button>`).join('')}</div>`;
      list = cur.filter(x => x.st === SP.stage);
    } else list = cur;
    labels = [...new Set(list.flatMap(x => x.labels))].sort(); if (!labels.includes(SP.label)) SP.label = '';
    const inStage = list; if (SP.label) list = list.filter(x => x.labels.includes(SP.label));
    list = [...list].sort((a, b) => (b.since || '').localeCompare(a.since || ''));
    const chips = labels.length ? `<div class="mb-chips">${labels.map(l => `<button type="button" data-spl="${esc(l)}" class="mb-chip${SP.label === l ? ' on' : ''}" aria-pressed="${SP.label === l}">${esc(l)} <small>${inStage.filter(x => x.labels.includes(l)).length}</small></button>`).join('')}</div>` : '';
    const act = mgr && list.length ? `<button type="button" class="linkish sp-as" id="spAssign">${SP.assign ? 'Done assigning' : 'Assign'}</button>` : '';
    const bulk = SP.assign && list.length ? `<div class="mb-bulk"><label><input type="checkbox" id="spAllBox"> Select all ${list.length}</label><select id="spTo" aria-label="Give to"><option value="">Give to…</option>${team.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select><button type="button" id="spGive" disabled>Give</button></div>` : '';
    const cap = SP.more ? list.length : 25;
    h += card(g === 'back' ? 'Win-back' : SP_ST[SP.stage] || 'Pipeline', list.length, g === 'back' ? `Gone over ${MB_DAYS} days (${MB_CRED} if they had credits). Most recent first.` : SP.stage === 'old' ? `Added over ${SP_OLD} days ago. A few come up in Work today each day.` : 'Newest first.',
      chips + bulk + (list.slice(0, cap).map(x => spRow(x, { owner: owners, pick: SP.assign })).join('') || '<p class="muted">Nobody here right now.</p>') + (list.length > cap ? `<button type="button" class="quiet sp-more" id="spMore">Show all ${list.length}</button>` : ''), act);
    const stop = all.filter(x => x.b.stopped && (SP.who === 'all' || x.owner === SP.who));
    if (stop.length) h += `<details class="tk-donebox"><summary>Asked us not to contact them <span>${stop.length}</span></summary><p class="lead">${stop.map(x => `<button type="button" class="linkish" data-sp="${x.id}">${esc(x.name)}</button>`).join(', ')}</p></details>`;
  }
  SP.list = list;
  $('memBody').innerHTML = h + `<p class="sp-foot">Preview: only you can see this tab. Nothing here changes the other tabs or ClubReady.${mgr && !MB.staff.some(p => p.pos === 'sales') ? ' Nobody at this studio is set as Sales, so leads go to the studio lead.' : ''}</p>`; spCount();
}
function spCount() { const b = $('spGive'); if (!b) return; const n = SP.sel.size; b.disabled = !n || !$('spTo').value; b.textContent = n ? `Give ${n}` : 'Give'; $('spAllBox').checked = !!n && SP.list.every(x => SP.sel.has(x.id)); }
async function spReload(msg) { await loadMine(); if (mem.sec === 'sales') drawSales(); if (msg) toast(msg); }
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
  $('dlgBody').innerHTML = `<h2>${esc(x.name)}</h2><p class="lead" style="margin:.25rem 0 .6rem">${esc(SP_ST[x.st])}${x.sub ? ' • ' + esc(x.sub) : ''} ${crOpen(id)}</p>
    ${x.phone || x.email ? `<p style="margin:0 0 .8rem">${x.phone ? `<a href="tel:${esc(x.phone.replace(/[^\d+]/g, ''))}">${esc(x.phone)}</a>` : ''}${x.phone && x.email ? ' • ' : ''}${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ''}</p>` : ''}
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
  if ((b = at('[data-sps]'))) { SP.stage = b.dataset.sps; SP.label = ''; SP.more = false; SP.sel.clear(); return drawSales(); }
  if ((b = at('[data-spl]'))) { SP.label = SP.label === b.dataset.spl ? '' : b.dataset.spl; SP.sel.clear(); return drawSales(); }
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
