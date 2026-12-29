// ---------- Time off page ----------
let to = { reqs: [], offs: [], msg: '', apv: [], apvLoaded: false, dir: {}, err: '', tab: 'req', aw: 'up', ast: '', aloc: '', aq: '' };
// Lennon and Kevin (time off admins) can delete any request; everyone can delete their own
const canDelOff = r => !!r && (r.user_id === ME.id || (to.admins ? to.admins.includes(ME.id) : ME.role === 'owner'));
async function delOff(id) {
  let { error } = await db.rpc('delete_time_off', { p_id: id });
  if (error && /function|schema cache/i.test(error.message)) ({ error } = await db.from('time_off_requests').delete().eq('id', id));   // before sql/time_off_delete.sql is run
  return error;
}
const SHIFT = { full: 'Full shift', partial: 'Partial shift', flexible: 'Can adjust shift time' };
const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / DAY);

const reqLoc = r => (r.profiles && r.profiles.location_id) || (to.dir[r.user_id] || {}).location_id;
const nameList = a => { const n = a.map(x => String(x.full_name).split(' ')[0]); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; };
const isBot = x => /\bbot\b/i.test(x.full_name || '');
const apvFor = (loc, uid) => to.apv.filter(x => x.id !== uid && !isBot(x) && (x.role === 'owner' || (x.role === 'manager' && x.location_id === loc)));
async function loadApv() {
  if (to.apvLoaded) return;
  const [{ data }, ad] = await Promise.all([db.from('time_off_approvers').select('*'), db.from('time_off_admins').select('user_id')]);
  to.apv = data || []; to.admins = ad.error ? null : (ad.data || []).map(x => x.user_id); to.apvLoaded = true;
}
// Double approval: Lennon or Kevin always, plus the studio lead when a staff member asks
const toName = id => ((to.apv.find(x => x.id === id) || to.dir[id] || {}).full_name || 'a manager');
const first = id => toName(id).split(' ')[0];
const leadsFor = (loc, uid) => to.apv.filter(x => x.role === 'manager' && x.location_id === loc && x.id !== uid && !isBot(x));
const isLeadUp = uid => { const p = to.apv.find(x => x.id === uid); return !!p && (p.role === 'manager' || p.role === 'owner'); };
function waitLine(r, loc) {
  if (!to.admins) return 'Waiting on ' + (nameList(apvFor(loc, r.user_id)) || 'a decision');
  const adm = to.admins.filter(id => id !== r.user_id).map(first), leads = isLeadUp(r.user_id) ? [] : leadsFor(loc, r.user_id), done = [], wait = [];
  if (leads.length) r.lead_ok_by ? done.push(first(r.lead_ok_by) + ' approved') : wait.push(nameList(leads));
  r.admin_ok_by ? done.push(first(r.admin_ok_by) + ' approved') : wait.push(adm.join(' or ') || 'Lennon');
  return [...done, wait.length ? 'Waiting on ' + wait.join(' and ') : ''].filter(Boolean).join(' \u2022 ');
}
const approvedBy = r => r.admin_ok_by && r.lead_ok_by && r.status === 'approved' ? ' by ' + first(r.lead_ok_by) + ' and ' + first(r.admin_ok_by)
  : r.decided_by ? ' by ' + toName(r.decided_by) : '';
const toInfo = r => [SHIFT[r.shift_type], r.can_cover && 'Can cover another shift: ' + r.can_cover, r.coverage && 'Coverage arranged: ' + r.coverage + (r.coverage_note ? ' (' + r.coverage_note + ')' : ''), r.note].filter(Boolean).map(esc).join(' \u2022 ');

// When a request was sent in, e.g. "Submitted Dec 29 at 2:46 PM" (with the year if it wasn't this year).
// Blank for requests imported from the old Google Form: their saved time is the import, not when the person asked.
function toSent(r) {
  if (!r || !r.created_at || /\(from time off form\)\s*$/.test(r.note || '')) return '';
  const d = new Date(r.created_at); if (isNaN(d)) return '';
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  return `Submitted ${day} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}
const toSentLine = r => { const t = toSent(r); return t ? `<small class="tosent">${esc(t)}</small>` : ''; };

async function timeOffBadge() {
  if (!ME || ME.role === 'staff') return;
  const [{ data }] = await Promise.all([db.from('time_off_requests').select('id,user_id').eq('status', 'pending'), loadToAct()]);
  const n = (data || []).filter(r => toAct ? toAct.has(r.id) : (r.user_id !== ME.id || ME.role === 'owner')).length;
  setNavBadge('navOff', n);
}

async function showOff(id) {
  const o = offs.find(x => x.id === id); if (!o) return;
  await Promise.all([loadApv(), loadToAct()]);
  const { data: r } = await db.from('time_off_requests').select('*').eq('id', id).maybeSingle();
  const decide = r && canDecide(o);
  const line = o.status === 'pending' ? waitLine(r || o, o.location_id) : 'Approved' + (r ? approvedBy(r) : '');
  $('dlgBody').innerHTML = `<h2>${esc(o.full_name)}</h2>
    <p class="lead" style="margin:.25rem 0 1rem">${esc(fmt(o.start_date) + (o.end_date !== o.start_date ? ' \u2013 ' + fmt(o.end_date) : ''))} \u2022 ${esc(studio(o.location_id))} \u2022 <span class="pill ${o.status === 'approved' ? '' : 'ice'}" style="margin:0">${o.status}</span></p>
    <p style="margin:0 0 .75rem">${esc(line)}</p>
    ${toSent(r) ? `<p class="muted" style="margin:0 0 .75rem">${esc(toSent(r))}</p>` : ''}
    ${clashes(o).length ? `<p class="clash">Heads up: also out at ${esc(studio(o.location_id))} during these days: ${clashes(o).map(c => `<b>${esc(c.full_name)}</b> (${esc(fmt(c.start_date) + (c.end_date !== c.start_date ? '\u2013' + fmt(c.end_date) : ''))}${c.status === 'pending' ? ', pending' : ''})`).join(', ')}.</p>` : ''}
    ${r && toInfo(r) ? `<p style="margin:0 0 .75rem">${toInfo(r)}</p>` : '<p class="lead" style="font-size:.85rem;margin:0 0 .75rem">Only the person and their managers can see the reason and coverage details.</p>'}
    <div class="acts">${decide ? `<button data-act="offDecide" data-s="approved" data-id="${id}">Approve</button><button class="quiet" data-act="offDecide" data-s="denied" data-id="${id}">Deny</button>` : ''}${canDelOff(r) ? `<button class="quiet" data-act="offCancel" data-id="${id}">${r.user_id === ME.id && r.status === 'pending' ? 'Cancel request' : 'Delete'}</button>` : ''}<button class="quiet" data-act="close">Close</button></div>`;
  if (!$('dlg').open) $('dlg').showModal();
}

$('dlgBody').addEventListener('click', async e => {
  const a = e.target.dataset.act; if (a !== 'offDecide' && a !== 'offCancel') return;
  const id = e.target.dataset.id;
  if (a === 'offCancel' && !confirm('Delete this time off request? This can\u2019t be undone.')) return;
  const { error } = a === 'offCancel' ? { error: await delOff(id) } : await db.rpc('decide_time_off', { p_id: id, p_status: e.target.dataset.s });
  if (error) { alert('That did not work: ' + error.message); return; }
  $('dlg').close(); loadCal(); timeOffBadge();
});

async function loadTimeOff() {
  const q = sel => db.from('time_off_requests').select(sel).order('start_date', { ascending: false }).limit(3000);
  const [r0, o, d] = await Promise.all([q('*, profiles!time_off_requests_user_id_fkey(full_name, email, location_id)'), db.from('time_off_calendar').select('*'), db.from('team_directory').select('id,full_name,location_id')]);
  const r = r0.error ? await q('*') : r0;
  to.reqs = r.data || []; to.offs = o.data || []; to.err = r.error ? r.error.message : '';
  to.dir = {}; (d.data || []).forEach(x => to.dir[x.id] = x);
  await Promise.all([loadApv(), loadToAct()]); drawTimeOff(); timeOffBadge();
}

// Form state survives re-renders so a half-filled request isn't lost
to.f = to.f || { s: '', e: '', shift: 'full', from: '', till: '', cv: 'no', co: 'no', cn: '', n: '' };
const toSpan = r => fmt(r.start_date) + (r.end_date !== r.start_date ? ' – ' + fmt(r.end_date) : '');
const toPill = st => `<span class="topill ${st}">${st === 'approved' ? 'Approved' : st === 'denied' ? 'Denied' : 'Pending'}</span>`;
const toNm = r => (r.profiles && (r.profiles.full_name || r.profiles.email)) || (to.dir[r.user_id] || {}).full_name || 'Someone';
const toClash = (loc, uid, s, e, skip) => loc ? to.offs.filter(o => o.location_id === loc && o.user_id !== uid && o.id !== skip && o.start_date <= e && o.end_date >= s) : [];
const seg = (k, opts) => `<span class="tabs toseg" data-seg="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${to.f[k] === v ? 'on' : ''}">${l}</button>`).join('')}</span>`;

// Can I still edit this request? Mine, pending, and nobody has approved it yet
const toEditable = r => r.user_id === ME.id && r.status === 'pending' && !r.admin_ok_by && !r.lead_ok_by && r.end_date >= todayStr();

function drawTimeOff() {
  const F = to.f, td = todayStr();
  const sline = r => r.status === 'pending' ? waitLine(r, reqLoc(r))
    : (r.status === 'approved' ? 'Approved' : 'Denied') + approvedBy(r) + (r.decided_at ? ' on ' + fmt(r.decided_at.slice(0, 10)) : '');
  const urgent = r => r.status === 'pending' && r.created_at && dayDiff(r.created_at.slice(0, 10), r.start_date) <= 14;
  const pend = ME.role === 'staff' ? [] : to.reqs.filter(r => canDecide(r));
  const mine = to.reqs.filter(r => r.user_id === ME.id), up = mine.filter(r => r.end_date >= td).sort((a, b) => a.start_date < b.start_date ? -1 : 1), past = mine.filter(r => r.end_date < td);
  const myRow = r => `<div class="toreq ${r.status}"><div><b>${toSpan(r)}</b> <span class="muted">${dayDiff(r.start_date, r.end_date) + 1} day${r.end_date !== r.start_date ? 's' : ''}</span><small>${toInfo(r)}</small>${toSentLine(r)}<small class="toline">${esc(sline(r))}</small>${r.status === 'approved' && r.end_date >= td ? `<small class="tocr">\uD83D\uDCC5 Block ${r.start_date === r.end_date ? 'this day' : 'these days'} off in your <a href="https://stretchzone.clubready.com/" target="_blank" rel="noopener">ClubReady</a> schedule so no one can book you.</small>` : ''}</div><div class="toacts">${toPill(r.status)}${toEditable(r) ? `<button class="quiet sm" data-a="edit" data-id="${r.id}">Edit</button>` : ''}${r.end_date >= td ? `<button class="quiet sm" data-a="cancel" data-id="${r.id}">${r.status === 'pending' ? 'Cancel' : 'Delete'}</button>` : ''}</div></div>`;
  const apRow = r => { const cl = toClash(reqLoc(r), r.user_id, r.start_date, r.end_date, r.id);
    return `<div class="toreq pending"><div><b>${esc(toNm(r))}</b> <span class="muted">• ${esc(studio(reqLoc(r)))}</span><div class="todates">${toSpan(r)} <span class="muted">• ${dayDiff(r.start_date, r.end_date) + 1} day${r.end_date !== r.start_date ? 's' : ''}</span>${urgent(r) ? ' <span class="topill denied">Within 2 weeks</span>' : ''}</div><small>${toInfo(r)}</small>${toSentLine(r)}${cl.length ? `<small class="up-warn">Also out: ${esc(cl.map(c => c.full_name.split(' ')[0] + ' (' + toSpan(c) + ')').join(', '))}</small>` : ''}</div><div class="toacts"><button class="sm" data-a="approved" data-id="${r.id}">Approve</button><button class="quiet sm" data-a="denied" data-id="${r.id}">Decline</button></div></div>`; };
  const lead = ME.role !== 'staff';
  if (!lead) to.tab = 'req';
  const tabs = lead ? `<div class="tabs totabs" id="toTabs"><button data-tot="req" class="${to.tab === 'req' ? 'on' : ''}">Request time off${pend.length ? ` <span class="hcount">${pend.length}</span>` : ''}</button><button data-tot="all" class="${to.tab === 'all' ? 'on' : ''}">All requests</button><button data-tot="people" class="${to.tab === 'people' ? 'on' : ''}">By person</button></div>` : '';
  if (to.tab === 'people') { $('toBody').innerHTML = tabs + (to.err ? `<p class="err">Could not load requests: ${esc(to.err)}</p>` : '') + byPerson(); return; }
  if (to.tab === 'all') { $('toBody').innerHTML = tabs + (to.err ? `<p class="err">Could not load requests: ${esc(to.err)}</p>` : '') + allRequests(sline); return; }
  $('toBody').innerHTML = tabs + (to.err ? `<p class="err">Could not load requests: ${esc(to.err)}</p>` : '') + (to.msg ? `<p class="hclear">✓ ${to.msg}</p>` : '') +
    (pend.length ? `<h3 class="sub">Waiting for your approval <span class="hcount">${pend.length}</span></h3><div class="tolist">${pend.sort((a, b) => a.start_date < b.start_date ? -1 : 1).map(apRow).join('')}</div>` : '') +
    `<h3 class="sub" style="margin-top:${pend.length ? '1.6rem' : '0'}">${to.editId ? 'Edit your request' : 'Request time off'}</h3>${to.editId ? '<p class="muted toedit-note">Change anything below and save. You can edit until someone approves it.</p>' : ''}
    <div class="toform-wrap"><div class="pcard toform">
      <div class="tofield"><span class="tolbl">When</span>
        <div class="toquick"><button type="button" class="quiet sm" data-quick="tomorrow">Tomorrow</button><button type="button" class="quiet sm" data-quick="fri">This Friday</button><button type="button" class="quiet sm" data-quick="nextwk">Next week</button></div>
        <div class="grid2"><label>First day <input id="tS" type="date" min="${td}" value="${F.s}"></label><label>Last day <small class="muted">(if more than one)</small> <input id="tE" type="date" min="${td}" value="${F.e}"></label></div></div>
      <div class="tofield"><span class="tolbl">Shift</span>${seg('shift', [['full', 'Full shift'], ['partial', 'Part of my shift'], ['flexible', 'Can adjust my time']])}
        <div class="grid2 topart"${F.shift === 'partial' ? '' : ' hidden'}><label>Out from <input id="tFrom" type="time" value="${F.from}"></label><label>Until <input id="tTill" type="time" value="${F.till}"></label></div></div>
      <div class="tofield"><span class="tolbl">Have you arranged coverage for your shift?</span>${seg('co', [['yes', 'Yes'], ['no', 'Not yet'], ['other', 'Other']])}
        <label class="tocn"${F.co === 'no' ? ' hidden' : ''}>Who is covering, or what is arranged <input id="tCn" maxlength="200" value="${esc(F.cn)}"></label></div>
      <div class="tofield"><span class="tolbl">Can you help cover another shift that week?</span>${seg('cv', [['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']])}</div>
      <label class="tofield">Reason <small class="muted">(only you and your managers see this)</small><textarea id="tN" maxlength="400" rows="3">${esc(F.n)}</textarea></label>
      <div id="tErr" role="alert" class="err"></div>
      <div class="toform-acts"><button id="tSend">${to.editId ? 'Save changes' : 'Send request'}</button>${to.editId ? '<button type="button" class="quiet" id="tEditCancel">Cancel editing</button>' : ''}</div>
    </div><aside class="tosum" id="toSum"></aside></div>
    <h3 class="sub" style="margin-top:1.8rem">My requests</h3>` +
    (up.length ? `<div class="tolist">${up.map(myRow).join('')}</div>` : '<p class="lead" style="margin:0">No upcoming requests.</p>') +
    (past.length ? `<details class="tk-donebox mem-done"><summary>Past requests <span>${past.length}</span></summary><div class="tolist">${past.map(myRow).join('')}</div></details>` : '');
  toHint();
}

// One line per person: time off taken this year, coming up, pending and denied. Click someone for their full history.
function byPerson() {
  const td = todayStr(), own = ME.role === 'owner', yrs = [...new Set(to.reqs.map(r => r.start_date.slice(0, 4)))].sort().reverse();
  if (!to.py || !yrs.includes(to.py)) to.py = td.slice(0, 4);
  const Y = to.py, ys = Y + '-01-01', ye = Y + '-12-31', q = to.aq.trim().toLowerCase();
  const daysIn = (r, a, b) => { const s = r.start_date > a ? r.start_date : a, e = r.end_date < b ? r.end_date : b; return e >= s ? dayDiff(s, e) + 1 : 0; };
  const P = {};
  to.reqs.filter(r => own || reqLoc(r) === ME.location_id || r.user_id === ME.id).forEach(r => {
    const p = P[r.user_id] = P[r.user_id] || { id: r.user_id, name: toNm(r), loc: reqLoc(r), taken: 0, part: 0, up: 0, pend: 0, den: 0, n: 0, last: '' };
    if (r.start_date <= ye && r.end_date >= ys) p.n++;
    if (!p.last || r.start_date > p.last) p.last = r.start_date;
    if (r.status === 'pending' && r.end_date >= td) p.pend++;
    if (r.status === 'denied' && r.start_date <= ye && r.end_date >= ys) p.den++;
    if (r.status !== 'approved') return;
    if ((r.shift_type || 'full') === 'partial') { if (r.start_date <= ye && r.end_date >= ys) p.part += daysIn(r, ys, ye); return; }
    const yest = dAddTo(td, -1); if (yest >= ys) p.taken += daysIn(r, ys, yest < ye ? yest : ye);   // days before today
    p.up += daysIn(r, td > ys ? td : ys, ye);
  });
  const L = Object.values(P).filter(p => (!to.aloc || p.loc === to.aloc) && (!q || p.name.toLowerCase().includes(q))).sort((a, b) => (b.taken + b.up) - (a.taken + a.up) || a.name.localeCompare(b.name));
  const opt = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
  return `<div class="tofilters"><select id="toPy" aria-label="Year">${yrs.map(y => opt(y, y, Y)).join('')}</select>
      ${own ? `<select id="toAloc" aria-label="Studio">${opt('', 'All studios', to.aloc)}${locs.map(l => opt(l.id, esc(l.name), to.aloc)).join('')}</select>` : ''}
      <input id="toAq" type="search" placeholder="Find a name" value="${esc(to.aq)}"></div>
    <p class="muted tocount">Approved days off in ${Y}. Days taken are before today; coming up are today and later. Partial-shift days are counted separately. Click someone to see every request they\u2019ve made.</p>` +
    (L.length ? `<div class="table-wrap"><table class="mt topeople"><thead><tr><th>Person</th><th>Days taken</th><th>Coming up</th><th>Partial days</th><th>Pending</th><th>Denied</th><th>Requests</th><th>Latest</th></tr></thead><tbody>` +
      L.map(p => `<tr data-pid="${p.id}" tabindex="0" title="See ${esc(p.name)}\u2019s requests"><td><b>${esc(p.name)}</b><small class="nm-sub">${esc(studio(p.loc))}</small></td><td>${p.taken || '–'}</td><td>${p.up || '–'}</td><td>${p.part || '–'}</td>
        <td>${p.pend ? `<span class="topill pending">${p.pend}</span>` : '–'}</td><td>${p.den || '–'}</td><td>${p.n}</td><td>${p.last ? fmt(p.last) : '–'}</td></tr>`).join('') + '</tbody></table></div>'
    : '<p class="lead" style="margin:0">No time off requests match.</p>');
}
const dAddTo = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };

// Every request in one place (owners: all studios, managers: their studio), with filters
function allRequests(sline) {
  const td = todayStr(), own = ME.role === 'owner', q = to.aq.trim().toLowerCase();
  const mineLoc = r => own || reqLoc(r) === ME.location_id || r.user_id === ME.id;
  let L = to.reqs.filter(r => mineLoc(r)
    && (to.aw === 'all' || (to.aw === 'up' ? r.end_date >= td : r.end_date < td))
    && (!to.ast || r.status === to.ast) && (!to.aloc || reqLoc(r) === to.aloc) && (!q || toNm(r).toLowerCase().includes(q)));
  L.sort(to.aw === 'up' ? (a, b) => a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : 0 : (a, b) => a.start_date < b.start_date ? 1 : -1);
  const n = st => L.filter(r => r.status === st).length;
  const opt = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
  const row = r => { const cl = r.status !== 'denied' && r.end_date >= td ? toClash(reqLoc(r), r.user_id, r.start_date, r.end_date, r.id) : [];
    return `<div class="toreq ${r.status}"><div><b>${esc(toNm(r))}</b> <span class="muted">• ${esc(studio(reqLoc(r)))}</span>
      <div class="todates">${toSpan(r)} <span class="muted">• ${dayDiff(r.start_date, r.end_date) + 1} day${r.end_date !== r.start_date ? 's' : ''}${r.start_date <= td && r.end_date >= td ? ' • out now' : ''}</span></div>
      <small>${toInfo(r)}</small>${toSentLine(r)}<small class="toline">${esc(sline(r))}</small>${cl.length ? `<small class="up-warn">Also out: ${esc(cl.map(c => c.full_name.split(' ')[0] + ' (' + toSpan(c) + ')').join(', '))}</small>` : ''}</div>
      <div class="toacts">${toPill(r.status)}${r.status === 'pending' && canDecide(r) ? `<button class="sm" data-a="approved" data-id="${r.id}">Approve</button><button class="quiet sm" data-a="denied" data-id="${r.id}">Decline</button>` : ''}${canDelOff(r) ? `<button class="quiet sm todel" data-a="del" data-id="${r.id}" title="Delete this request">Delete</button>` : ''}</div></div>`; };
  return `<div class="tofilters">
      <select id="toAw" aria-label="When">${opt('up', 'Upcoming and out now', to.aw)}${opt('past', 'Past', to.aw)}${opt('all', 'All dates', to.aw)}</select>
      <select id="toAst" aria-label="Status">${opt('', 'Any status', to.ast)}${opt('pending', 'Pending', to.ast)}${opt('approved', 'Approved', to.ast)}${opt('denied', 'Denied', to.ast)}</select>
      ${own ? `<select id="toAloc" aria-label="Studio">${opt('', 'All studios', to.aloc)}${locs.map(l => opt(l.id, esc(l.name), to.aloc)).join('')}</select>` : ''}
      <input id="toAq" type="search" placeholder="Find a name" value="${esc(to.aq)}">
    </div>
    <p class="muted tocount">${L.length} request${L.length === 1 ? '' : 's'}${L.length ? ` • ${n('pending')} pending • ${n('approved')} approved${n('denied') ? ` • ${n('denied')} denied` : ''}` : ''}</p>` +
    (L.length ? `<div class="tolist">${L.map(row).join('')}</div>` : '<p class="lead" style="margin:0">No requests match.</p>');
}

// Live summary beside the form
function toHint() {
  const F = to.f, el = $('toSum'); if (!el) return;
  const s = F.s, e = F.e && F.e >= s ? F.e : s, ap = APV_TXT;
  if (!s) { el.innerHTML = `<h4>Your request</h4><p class="muted">Pick your first day to see a summary here.</p>${ap ? `<p class="tosmall">Requests go to <b>${esc(ap)}</b> for approval.</p>` : ''}`; return; }
  const n = dayDiff(s, e) + 1, fd = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const cl = toClash(ME.location_id, ME.id, s, e), soon = dayDiff(todayStr(), s) <= 14;
  el.innerHTML = `<h4>Your request</h4><p class="todays"><b>${fd(s)}${e !== s ? ' – ' + fd(e) : ''}</b><span>${n} day${n === 1 ? '' : 's'}${F.shift === 'partial' && F.from && F.till ? ' • out ' + t12h(F.from) + ' – ' + t12h(F.till) : F.shift === 'partial' ? ' • part of shift' : F.shift === 'flexible' ? ' • can adjust time' : ''}</span></p>` +
    (soon ? '<p class="towarn"><b>Within 2 weeks.</b> This will be marked as a short-notice request, so give your manager a heads-up too.</p>' : '') +
    (cl.length ? `<p class="towarn"><b>Scheduling conflict:</b> this request may be denied because someone else at your studio is already out then: ${cl.map(o => `<b>${esc(o.full_name.split(' ')[0])}</b> (${toSpan(o)}${o.status === 'pending' ? ', pending' : ''})`).join(', ')}. You can still send it.</p>` : '<p class="took">✓ No one else at your studio is out those days.</p>') +
    '<p class="tosmall tocr">\uD83D\uDCC5 Once it\u2019s approved, block those days off in your ClubReady schedule so no bookings can be made.</p>' +
    `<p class="tosmall">Coverage: ${F.co === 'yes' ? 'arranged' : F.co === 'other' ? 'other' : 'not yet'}${F.cn ? ' (' + esc(F.cn) + ')' : ''}</p>` + (ap ? `<p class="tosmall">Goes to <b>${esc(ap)}</b> for approval.</p>` : '');
}
// Who time off requests go to, shown on the request form
const APV_TXT = 'Lennon and your studio lead';
const t12h = t => { let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return m ? `${h}:${String(m).padStart(2, '0')} ${ap}` : `${h} ${ap}`; };

async function sendTo() {
  const F = to.f;
  if (!F.s) { $('tErr').textContent = 'Pick the first day.'; return; }
  if (F.e && F.e < F.s) { $('tErr').textContent = 'The last day is before the first day.'; return; }
  if (F.shift === 'partial' && (!F.from || !F.till)) { $('tErr').textContent = 'Add the hours you will be out.'; return; }
  const part = F.shift === 'partial' ? `Out ${t12h(F.from)} – ${t12h(F.till)}.` : '';
  const r = { user_id: ME.id, start_date: F.s, end_date: F.e || F.s, shift_type: F.shift, can_cover: F.cv, coverage: F.co, coverage_note: F.cn.trim() || null, note: [part, F.n.trim()].filter(Boolean).join(' ') || null };
  $('tSend').disabled = true;
  if (to.editId) {   // editing a request nobody has approved yet (sql/time_off_edit.sql)
    const { error } = await db.rpc('edit_time_off', { p_id: to.editId, p_start: r.start_date, p_end: r.end_date, p_shift: r.shift_type, p_can_cover: r.can_cover, p_coverage: r.coverage, p_coverage_note: r.coverage_note || '', p_note: r.note || '' });
    if (error) { $('tSend').disabled = false; $('tErr').textContent = /edit_time_off/.test(error.message) ? 'Editing needs a quick database update first (sql/time_off_edit.sql).' : error.message; return; }
    to.editId = null; to.msg = 'Request updated. It\u2019s still waiting for approval.';
    to.f = { s: '', e: '', shift: 'full', from: '', till: '', cv: 'no', co: 'no', cn: '', n: '' }; loadTimeOff(); return;
  }
  const { error } = await db.from('time_off_requests').insert(r);
  if (error) { $('tSend').disabled = false; $('tErr').textContent = 'Could not send. ' + error.message; return; }
  const nl = APV_TXT, clash = toClash(ME.location_id, ME.id, F.s, F.e && F.e >= F.s ? F.e : F.s).length; to.msg = 'Request sent' + (nl ? ' to ' + esc(nl) : '') + '. Their decision will show under My requests. Once it\u2019s approved, block those days off in your ClubReady schedule.' + (clash ? ' Someone else at your studio is already out then, so it may be denied due to a scheduling conflict.' : '');
  to.f = { s: '', e: '', shift: 'full', from: '', till: '', cv: 'no', co: 'no', cn: '', n: '' }; loadTimeOff();
}

$('toBody').addEventListener('change', e => { const m = { toAw: 'aw', toAst: 'ast', toAloc: 'aloc', toPy: 'py' }[e.target.id]; if (m) { to[m] = e.target.value; drawTimeOff(); } });
$('toBody').oninput = e => {
  if (e.target.id === 'toAq') { to.aq = e.target.value; drawTimeOff(); const f = $('toAq'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); return; }
  const id = e.target.id, F = to.f, map = { tS: 's', tE: 'e', tFrom: 'from', tTill: 'till', tCn: 'cn', tN: 'n' };
  if (map[id]) { F[map[id]] = e.target.value; if (id === 'tS' && F.e && F.e < F.s) { F.e = ''; $('tE').value = ''; } if (id === 'tS') $('tE').min = F.s || todayStr(); $('tErr').textContent = ''; toHint(); }
};
$('toBody').onclick = async e => {
  const t = e.target;
  if (t.id === 'tSend') return sendTo();
  if (t.id === 'tEditCancel') { to.editId = null; to.f = { s: '', e: '', shift: 'full', from: '', till: '', cv: 'no', co: 'no', cn: '', n: '' }; drawTimeOff(); return; }
  if (t.dataset.a === 'edit') {   // load the request into the form
    const r = to.reqs.find(x => x.id === t.dataset.id); if (!r) return;
    const m = (r.note || '').match(/^Out (\d{1,2}(?::\d{2})?\s*[AP]M) \u2013 (\d{1,2}(?::\d{2})?\s*[AP]M)\.\s*/i);
    const t24 = x => { const [, h, mi, ap] = x.match(/(\d{1,2})(?::(\d{2}))?\s*([AP]M)/i); let H = +h % 12; if (/p/i.test(ap)) H += 12; return String(H).padStart(2, '0') + ':' + (mi || '00'); };
    to.editId = r.id; to.msg = '';
    to.f = { s: r.start_date, e: r.end_date !== r.start_date ? r.end_date : '', shift: r.shift_type || 'full', from: m ? t24(m[1]) : '', till: m ? t24(m[2]) : '',
      cv: r.can_cover || 'no', co: r.coverage || 'no', cn: r.coverage_note || '', n: m ? (r.note || '').slice(m[0].length) : (r.note || '') };
    drawTimeOff(); document.querySelector('.toform').scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
  }
  const pr = t.closest('[data-pid]'); if (pr) { const r = to.reqs.find(x => x.user_id === pr.dataset.pid); to.tab = 'all'; to.aw = 'all'; to.ast = ''; to.aq = r ? toNm(r) : ''; drawTimeOff(); return; }
  const tb = t.closest('[data-tot]'); if (tb) { to.tab = tb.dataset.tot; to.msg = ''; drawTimeOff(); return; }
  const q = t.closest('[data-quick]');
  if (q) {
    const d = new Date(), add = n => { const x = new Date(d); x.setDate(d.getDate() + n); return ymd(x); };
    if (q.dataset.quick === 'tomorrow') { to.f.s = add(1); to.f.e = ''; }
    else if (q.dataset.quick === 'fri') { const k = (5 - d.getDay() + 7) % 7; to.f.s = add(k); to.f.e = ''; }
    else { const k = (8 - d.getDay()) % 7 || 7; to.f.s = add(k); to.f.e = add(k + 4); }
    $('tS').value = to.f.s; $('tE').value = to.f.e; toHint(); return;
  }
  const sb = t.closest('[data-seg] [data-v]');
  if (sb) {
    const k = sb.parentNode.dataset.seg; to.f[k] = sb.dataset.v;
    sb.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === sb));
    if (k === 'shift') document.querySelector('.topart').hidden = to.f.shift !== 'partial';
    if (k === 'co') document.querySelector('.tocn').hidden = to.f.co === 'no';
    toHint(); return;
  }
  const a = t.dataset.a, id = t.dataset.id; if (!a) return;
  if (a === 'del' || a === 'cancel') { const r = to.reqs.find(x => x.id === id);
    if (r && !confirm(`Delete ${r.user_id === ME.id ? 'your' : toNm(r).split(' ')[0] + '\u2019s'} time off request for ${toSpan(r)}? This can\u2019t be undone.`)) return; }
  to.msg = ''; t.disabled = true;
  const { error } = a === 'cancel' || a === 'del' ? { error: await delOff(id) } : await db.rpc('decide_time_off', { p_id: id, p_status: a });
  if (error) { t.disabled = false; alert('That did not work: ' + error.message); return; }
  toast(a === 'del' ? 'Request deleted' : a === 'cancel' ? 'Request cancelled' : a === 'approved' ? 'Approved' : 'Declined');
  loadTimeOff();
};
