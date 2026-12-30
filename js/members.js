// ---------- Members (ClubReady reports) ----------
const DAY = 864e5;
let mem = { sec: 'risk', g: 'attn', studio: '', rows: [], nrows: [], nt: {}, staff: [], notes: {}, contacts: {}, meta: null, sort: 'pri', dir: 1, find: '', mine: false, win: 60, bill: (() => { try { return +localStorage.getItem('memBillDays') || 30; } catch (_) { return 30; } })(), quick: null, form: null, doneOpen: false, gradOpen: false, editNote: null };
const SUBS = { risk: [['attn', 'Not booked'], ['member', 'All upcoming invoices']], renew: [['list', 'Running low or out']], new: [['list', 'First 30 days'], ['check', 'Billing check']], lead: [['list', 'Leads']], cx: [['list', 'Cancellations']], fz: [['list', 'Freezes']] };
let imp = { data: {}, store: null, asOf: null };
const daysAgo = s => s ? Math.floor((new Date(todayStr() + 'T00:00') - new Date(s + 'T00:00')) / DAY) : null;
const lc = r => { const a = (mem.contacts[r.club_id] || [])[0], x = a ? a.contacted_on : null, y = r.last_contact; return x && y ? (x > y ? x : y) : (x || y); };
const asg = r => { const a = (mem.notes[r.club_id] || {}).assigned_to, x = mem.staff.find(y => y.id === a); return x ? esc(x.full_name.split(' ')[0]) : ''; };
const noteOf = r => esc((mem.notes[r.club_id] || {}).note || '');

function calc(r) {
  const dl = daysAgo(r.last_session), dc = daysAgo(lc(r)), nbd = daysAgo(r.next_booking);
  const recent = dl === null || dl > 90 ? ['none', 'No visit in 90 days'] : dl <= 7 ? ['7', 'Last 7 days'] : dl <= 30 ? ['30', 'Last 30 days'] : ['90', 'Last 90 days'];
  const pace = r.plan_sessions ? (r.sessions_30d || 0) / r.plan_sessions : null;
  const label = pace === null ? '' : pace < .75 ? 'Behind' : pace >= 1.25 ? 'Ahead' : 'On pace';
  const nb = nbd !== null && nbd <= 0 && nbd >= -7;
  const base = r.grp === 'member' && !r.frozen && (label === 'Behind' || (r.credits || 0) >= 4) && !nb;
  const attn = base && (dc === null || dc > 14), reached = base && dc !== null && dc <= 14;
  const why = [];
  if (attn) {
    if (label === 'Behind') why.push(`Behind pace (${r.sessions_30d || 0} of ${r.plan_sessions} sessions in 30 days)`);
    if ((r.credits || 0) >= 4) why.push(`${r.credits} unused credits`);
    why.push('nothing booked in the next 7 days');
    why.push(dc === null ? 'never contacted' : `no contact in ${dc} days`);
    const k = r.next_due ? -daysAgo(r.next_due) : null;
    if (k !== null && k >= 0 && k <= 14) why.push(k === 0 ? 'invoice due today' : `invoice due in ${k} days`);
    why[0] = why[0][0].toUpperCase() + why[0].slice(1);
  }
  return { recent, label, nb, attn, reached, dl, dc, why: why.join(' \u2022 ') };
}

const dcell = d => `<td>${d ? fmt(d) : '-'}</td>`;
// Plain-English time: "today", "3 days ago", "in 5 days"
const ago = n => n === null ? 'never' : n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago';
const dueIn = d => { if (!d) return ''; const k = -daysAgo(d); return k === 0 ? 'today' : k === 1 ? 'tomorrow' : k > 0 ? 'in ' + k + ' days' : Math.abs(k) + ' days ago'; };
const visitDot = c => `<span class="vdot v${c.recent[0]}" title="${c.recent[1]}"></span>`;
const visitCell = ({ c }) => `<td class="vcell">${visitDot(c)}${c.dl === null ? 'None on record' : ago(c.dl)}</td>`;
const invCell = ({ r }) => { const k = r.next_due ? -daysAgo(r.next_due) : null; return `<td class="${k !== null && k >= 0 && k <= 7 ? 'due-soon' : ''}">${r.next_due ? fmt(r.next_due) : '-'}${r.amount != null ? ` <span class="muted">• $${Number(r.amount).toFixed(0)}</span>` : ''}</td>`; };
const CR_PROFILE = id => `https://app.clubready.com/admin/selectcustomer.asp?id=${encodeURIComponent(id)}`;
// A person's name that opens their ClubReady profile in a new tab (falls back to plain bold text with no ID)
const crName = (id, name) => id ? `<a class="crlink" href="${CR_PROFILE(id)}" target="_blank" rel="noopener" title="Open in ClubReady"><b>${esc(name)}</b></a>` : `<b>${esc(name)}</b>`;
const crOpen = id => id ? `<a class="crbtn" href="${CR_PROFILE(id)}" target="_blank" rel="noopener">Open in ClubReady ↗</a>` : '';
const slimName = ({ r, c }) => `<td>${crName(r.club_id, r.name)}${r.frozen ? '<span class="pill ice">Frozen</span>' : ''}${c.attn ? '<span class="flag" title="' + esc(c.why) + '">Needs attention</span>' : ''}</td>`;
const nameCell = ({ r, c }) => `<td>${crName(r.club_id, r.name)}${r.frozen ? '<span class="pill ice">Frozen</span>' : ''}${c.attn ? '<span class="pill warn">Needs attention</span><div class="why">' + esc(c.why) + '</div>' : ''}</td>`;
// ----- Priority: who to contact first (the default order on every Members & prospects list) -----
// lv 2 = call first, 1 = due / soon, 0 = can wait. "why" is the short reason shown under the pill.
// Lists open sorted by who's most important to contact; after clicking a heading, this link puts that order back
const priBack = (key, k) => key === 'pri' ? '' : `<p class="prinote"><button class="linkish" data-pri="${k}">↺ Back to most important first</button></p>`;
function memPri(r, c) {
  let s = 0; const why = [], k = r.next_due ? -daysAgo(r.next_due) : null, cr = r.credits || 0;
  if (c.dc !== null && c.dc <= 3) { s -= 4; why.push(c.dc === 0 ? 'contacted today' : `contacted ${c.dc}d ago`); }   // just talked to them: let it rest
  if (k !== null && k >= 0 && k <= 30) { s += k <= 7 ? 3 : k <= 14 ? 2 : 1; why.push(k === 0 ? 'bills today' : `bills in ${k}d`); }
  if (cr >= 4) { s += cr >= 10 ? 2 : 1; why.push(`${cr} unused credits`); }
  if (c.label === 'Behind') { s += 1; why.push('behind pace'); }
  if (c.dl === null || c.dl > 30) { s += 1; why.push(c.dl === null ? 'no visits on record' : `no visit in ${c.dl}d`); }
  if (c.dc === null || c.dc > 14) { s += c.dc === null || c.dc > 30 ? 2 : 1; why.push(c.dc === null ? 'never contacted' : `no contact in ${c.dc}d`); }
  if (r.frozen) s -= 6; else if (c.nb) { s -= 3; why.push('booked this week'); }
  return { s, lv: s >= 5 ? 2 : s >= 3 ? 1 : 0, why: why.slice(0, 3).join(' • ') };
}
function renewPri(r, c) {
  let s = 0; const why = [];
  if (c.dc !== null && c.dc <= 3) { s -= 4; why.push(c.dc === 0 ? 'contacted today' : `contacted ${c.dc}d ago`); }
  if (c.st === 'out') { s += 3; why.push('out of credits'); } else { s += 2; why.push(c.left !== null && c.left <= 7 ? 'about a week left' : 'running low'); if (c.left !== null && c.left <= 7) s += 1; }
  if (!r.next_booking) { s += 2; why.push('nothing booked'); }
  if (c.dc === null || c.dc > 14) { s += 1; why.push(c.dc === null ? 'never contacted' : `no contact in ${c.dc}d`); }
  return { s, lv: s >= 5 ? 2 : s >= 3 ? 1 : 0, why: why.slice(0, 3).join(' • ') };
}
const SORTABLE = { 'Member': 'name', 'Credits': 'credits', 'Next invoice': 'due', 'Last visit': 'last', 'Last contact': 'contact' };
const COLS = {
  member: [['Member', slimName], ['Credits', ({ r }) => `<td>${r.credits ?? 0}</td>`], ['Next invoice', invCell], ['Last visit', visitCell],
    ['Pace', ({ r, c }) => `<td>${c.label ? `<span class="pace ${c.label === 'Behind' ? 'pace-bad' : c.label === 'Ahead' ? 'pace-good' : ''}">${c.label}</span> <span class="muted">${r.sessions_30d || 0}/${r.plan_sessions}</span>` : '<span class="muted">-</span>'}</td>`],
    ['Last contact', ({ c }) => `<td>${c.dc === null ? '<span class="muted">Never</span>' : ago(c.dc)}</td>`], ['Assigned', ({ r }) => `<td>${asg(r) || '<span class="muted">-</span>'}</td>`]],
  check: [['Member', nameCell], ['Signed up', ({ r }) => dcell(r.signed_on)], ['What we saw', ({ r }) => `<td>${esc(r.detail)}</td>`],
    ['Last session', ({ r }) => dcell(r.last_session)], ['Last contact', ({ r }) => `<td>${lc(r) ? fmt(lc(r)) : 'None'}</td>`], ['Assigned', ({ r }) => `<td>${asg(r)}</td>`], ['Notes', ({ r }) => `<td class="nt">${noteOf(r)}</td>`]],
  package: [['Member', nameCell], ['How they started', ({ r }) => `<td>${esc(r.detail)}</td>`], ['Credits left', ({ r }) => `<td class="${(r.credits || 0) <= 1 ? 'lowc' : ''}">${r.credits ?? 0}</td>`],
    ['Last session', ({ r }) => dcell(r.last_session)], ['Next booked', ({ r }) => dcell(r.next_booking)], ['Last contact', ({ r }) => `<td>${lc(r) ? fmt(lc(r)) : 'None'}</td>`],
    ['Assigned', ({ r }) => `<td>${asg(r)}</td>`], ['Notes', ({ r }) => `<td class="nt">${noteOf(r)}</td>`]]
};

async function loadMem() {
  const own = ME.role === 'owner';
  if (!mem.studio || !myLoc(mem.studio)) mem.studio = own ? (locs[0] || {}).id : ME.location_id;
  const pick = myLocs().length > 1;   // owners, and anyone who works at more than one studio
  $('memStudio').hidden = !pick; $('memUp').hidden = ME.role === 'staff';
  if (pick) $('memStudio').innerHTML = myLocs().map(x => `<option value="${x.id}" ${x.id === mem.studio ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  if (!mem.studio) { $('memBody').innerHTML = '<p class="lead">You have not been assigned to a studio yet. Ask the owner.</p>'; return; }
  const [s, n, c, mt, nn, nt, st] = await Promise.all([
    dbAll(() => db.from('member_snapshot').select('*').eq('studio_id', mem.studio).order('club_id')),
    db.from('member_notes').select('*').eq('studio_id', mem.studio),
    dbAll(() => db.from('member_contacts').select('club_id,contacted_on,method,note').eq('studio_id', mem.studio).order('contacted_on', { ascending: false }).order('club_id')),
    db.from('snapshot_meta').select('*').eq('studio_id', mem.studio).maybeSingle(),
    dbAll(() => db.from('new_member_snapshot').select('*').eq('studio_id', mem.studio).order('club_id')),
    db.from('new_member_tasks').select('*').eq('studio_id', mem.studio),
    db.from('team_directory').select('id,full_name,location_id').eq('location_id', mem.studio)]);
  await Promise.all([loadLeads(), loadCx(), mbLoad().catch(e => console.warn('My members:', e))]);   // mbLoad: My members preview (js/mymembers.js)
  mem.rows = s.data || []; mem.meta = mt.data; mem.notes = {}; mem.contacts = {};
  botStatus();
  (n.data || []).forEach(x => mem.notes[x.club_id] = x);
  mem.nrows = nn.data || []; mem.nt = {}; (nt.data || []).forEach(x => mem.nt[x.club_id] = x); mem.staff = await stillHere(st.data);
  (c.data || []).forEach(x => (mem.contacts[x.club_id] = mem.contacts[x.club_id] || []).push(x));
  const old = mem.meta ? daysAgo(mem.meta.as_of) : null;
  // When it was last updated: the newest of the bot's last run for this studio's Members reports and a hand upload (if the meta row records a time)
  const studioName = (locs.find(l => String(l.id) === String(mem.studio)) || {}).name || '';
  const br = await db.from('bot_runs').select('finished_at,results').not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(15);
  const MEMREP = new Set(['members', 'bookings', 'contacts', 'invoices', 'agreements', 'leads', 'cancels']);
  const run = (br.data || []).find(x => (x.results || []).some(r => r.ok && MEMREP.has(r.report) && String(r.studio || '').toLowerCase() === studioName.toLowerCase()));
  const times = [run && run.finished_at, mem.meta && (mem.meta.updated_at || mem.meta.uploaded_at || mem.meta.created_at)].filter(Boolean).map(t => new Date(t)).filter(d => !isNaN(d));
  const at = times.length ? new Date(Math.max(...times)) : null;
  const when = at ? `${at.toDateString() === new Date().toDateString() ? 'today' : fmt(ymd(at))} at ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : mem.meta ? fmt(mem.meta.as_of) : '';
  $('memAsOf').innerHTML = mem.meta ? (old > 7 ? `<span class="stale">ClubReady data is ${old} days old (${fmt(mem.meta.as_of)}). ${ME.role === 'staff' ? 'Ask a manager to upload new reports.' : 'Upload new reports for accurate flags.'}</span>` : `ClubReady data last updated ${when}`) : 'No reports uploaded yet';
  drawMem();
}

const tile = (n, l, sub, key) => key ? `<button class="mtile${(mem.sec === 'renew' ? 'R' : mem.g) + '|' + (mem.quick || '') === key ? ' on' : ''}" data-tile="${key}"><b>${n}</b>${l}${sub ? `<span>${sub}</span>` : ''}</button>` : `<div><b>${n}</b>${l}${sub ? `<br><span>${sub}</span>` : ''}</div>`;
// The member success list: billing in the window, frozen excluded, nothing booked
const notBooked = () => mem.rows.filter(r => r.grp === 'member' && !r.frozen && billOk(r) && !r.next_booking).map(r => ({ r, c: calc(r) }));
function sumRisk() {
  if (!mem.meta) { $('memSum').innerHTML = ''; return; }
  const L = notBooked(), inv = hasInv(), win = mem.bill < 9999 ? `next ${mem.bill} days` : 'upcoming';
  const money = L.reduce((n, x) => n + (+x.r.amount || 0), 0);
  const due7 = L.filter(x => x.r.next_due && -daysAgo(x.r.next_due) <= 7).length;
  const cold = L.filter(x => x.c.dl === null || x.c.dl > 30).length, nocon = L.filter(x => x.c.dc === null || x.c.dc > 30).length;
  $('memSum').innerHTML = tile(L.length, inv ? `Billing ${win === 'upcoming' ? 'soon' : 'in the ' + win}, not booked` : 'Members not booked', inv ? '$' + Math.round(money).toLocaleString() + ' due' : 'add Invoices Coming Due to see billing', 'attn|') +
    (inv ? tile(due7, 'Billing within 7 days', 'call these first', 'attn|due7') : '') +
    tile(cold, 'No session in 30+ days', 'of the list', 'attn|cold') + tile(nocon, 'No contact in 30+ days', 'of the list', 'attn|nocon');
}
function sumNew() {
  if (!mem.nrows.length) { $('memSum').innerHTML = ''; return; }
  const rs = mem.nrows.filter(r => daysAgo(r.signed_on) <= mem.win).map(r => ({ r, c: nmCalc(r) })), cur = rs.filter(x => !x.c.past), act = cur.filter(x => !x.r.cancelled);
  const n = k => act.filter(x => x.c.health === k).length;
  const old = rs.filter(x => !x.r.is_package && x.c.past), made = old.filter(x => x.c.m2 === 'Yes').length;
  $('memSum').innerHTML = tile(n('ok'), 'On track', `of ${act.length} active in first 30 days`, 'list|ok') + tile(n('watch'), 'Need a nudge', 'one warning sign', 'list|watch') +
    tile(n('risk'), 'At risk', 'two or more warning signs', 'list|risk') + tile(old.length ? made + ' of ' + old.length : '-', 'Made it to month 2', 'see past 30 days', 'list|past');
}
// True when the last upload included Invoices Coming Due (due dates, amounts, pace)
const hasInv = () => mem.rows.some(r => r.grp === 'member' && r.next_due);
// Billing window: only members with an invoice due in the next N days (when invoice data exists)
const billOk = r => r.grp !== 'member' || !hasInv() || mem.bill >= 9999 || (r.next_due && -daysAgo(r.next_due) <= mem.bill);
const mineOk = r => !mem.mine || (mem.notes[r.club_id] || {}).assigned_to === ME.id;

function drawMem() {
  $('repFlow').hidden = NP.on || $('repFlow').hidden; $('memStudio').hidden = myLocs().length < 2; $('memFind').hidden = $('memBody').hidden = false;
  if (NP.on) mem.sec = npSec(mem.sec);   // new portal preview: only the new pages (js/newview.js)
  if (BOT.ready && !BOT.req) $('memBot').textContent = 'Update ' + (BOT_TAB[mem.sec] || 'from ClubReady');   // the button follows the tab
  if (!SUBS[mem.sec].some(x => x[0] === mem.g)) mem.g = SUBS[mem.sec][0][0];
  document.querySelectorAll('#memTabs button').forEach(b => b.classList.toggle('on', b.dataset.sec === mem.sec));
  $('memSubs').hidden = SUBS[mem.sec].length < 2;
  $('memSubs').innerHTML = SUBS[mem.sec].map(x => `<button data-g="${x[0]}" class="${mem.g === x[0] ? 'on' : ''}">${x[0] === 'member' && mem.rows.length && !hasInv() ? 'All members' : x[1]}</button>`).join('');
  $('memSum').style.display = mem.sec === 'mine' || mem.sec === 'sales' ? 'none' : '';
  if (mem.sec === 'mine') return drawMine();
  if (mem.sec === 'sales') return drawSales();
  mem.sec === 'risk' ? sumRisk() : mem.sec === 'renew' ? sumRenew() : mem.sec === 'lead' ? sumLeads() : mem.sec === 'cx' ? sumCx() : mem.sec === 'fz' ? sumFz() : sumNew();
  $('memWin').hidden = mem.g !== 'list' || mem.sec === 'lead' || mem.sec === 'cx' || mem.sec === 'fz'; $('memBill').hidden = true;
  $('memMine').closest('label').hidden = true; mem.mine = false;   // "Mine only" is turned off on every tab
  $('memFind').placeholder = mem.sec === 'lead' ? 'Find a lead' : 'Find a member';
  $('memExtra').innerHTML = '';   // tab-specific filters that sit on the same line as Find (Leads uses this)
  if (mem.sec === 'lead') { $('memSort').hidden = true; return drawLeads(); }
  if (mem.sec === 'renew') { $('memSort').hidden = true; $('memWin').hidden = true; return drawRenew(); }
  if (mem.sec === 'cx' || mem.sec === 'fz') { $('memSort').hidden = true; return drawCx(); }
  if (mem.g === 'list') { $('memSort').hidden = true; return drawNew(); }
  const g = mem.g === 'attn' ? 'member' : mem.g, q = mem.find.toLowerCase();
  $('memSort').hidden = true;   // sorting is done by clicking the column headers
  const all = mem.rows.filter(r => r.grp === g && billOk(r));
  $('memBill').hidden = !(mem.sec === 'risk' && g === 'member' && hasInv()); $('memBill').value = String(mem.bill);
  const quickOk = x => !mem.quick || (mem.quick === 'due7' ? (x.r.next_due && -daysAgo(x.r.next_due) <= 7) : mem.quick === 'cold' ? (x.c.dl === null || x.c.dl > 30) : mem.quick === 'nocon' ? (x.c.dc === null || x.c.dc > 30) : mem.quick === 'cred' ? (x.r.credits || 0) >= 4 : true);
  const pool = all.filter(r => (!q || r.name.toLowerCase().includes(q)) && mineOk(r)).map(r => ({ r, c: calc(r) })).filter(quickOk);
  if (mem.g === 'attn') return drawAttn(pool);
  const rows = pool;
  const by = { pri: (a, b) => memPri(b.r, b.c).s - memPri(a.r, a.c).s || (b.r.credits - a.r.credits), attn: (a, b) => (b.c.attn - a.c.attn) || (b.r.credits - a.r.credits), credits: (a, b) => b.r.credits - a.r.credits, due: (a, b) => (a.r.next_due || 'z') < (b.r.next_due || 'z') ? -1 : 1, last: (a, b) => (a.r.last_session || '') < (b.r.last_session || '') ? -1 : 1, contact: (a, b) => (lc(a.r) || '') < (lc(b.r) || '') ? -1 : 1, name: (a, b) => String(a.r.name).localeCompare(String(b.r.name)) };
  rows.sort(g === 'member' ? (a, b) => mem.dir * (by[mem.sort] || by.pri)(a, b) : g === 'package' ? (a, b) => a.r.credits - b.r.credits : (a, b) => (b.r.signed_on || '') < (a.r.signed_on || '') ? -1 : 1);
  const attn = rows.filter(x => x.c.attn).length, fz = all.filter(r => r.frozen).length;
  const blurb = { member: (mem.quick === 'cred' ? `${rows.length} members holding 4+ unused credits. <button class="linkish" data-quick="">Show everyone</button>` : mem.quick === 'cold' ? `${rows.length} members with no visit in 30+ days. <button class="linkish" data-quick="">Show everyone</button>` : `${hasInv() ? (mem.bill < 9999 ? `Members billing in the next ${mem.bill} days` : 'Everyone with an upcoming invoice') : 'Everyone in your latest reports'}. Click a heading to sort, or a member to log a contact.`) + (fz ? ' ' + fz + ' frozen members are listed but never flagged.' : ''),
    check: `${all.length} recent signups with monthly billing but no invoice coming due. Worth a look in ClubReady.`,
    package: `${all.length} people on packages instead of memberships, fewest credits first. They need a nudge to join.` }[g];
  const cols = g === 'member' && !hasInv() ? COLS.member.filter(c => c[0] !== 'Next invoice' && c[0] !== 'Pace') : COLS[g];
  $('memBody').innerHTML = mem.meta ? `<p class="lead">${blurb}</p>` + (rows.length ? (g === 'member' ? priBack(mem.sort, 'mem') : '') + `<div class="table-wrap"><table class="mt"><thead><tr>${cols.map(c => { const k = g === 'member' && SORTABLE[c[0]]; return k ? `<th data-sort=\"${k}\" class=\"${mem.sort === k ? 'on' : ''}\" title=\"Sort by ${c[0].toLowerCase()}\">${c[0]}${mem.sort === k ? (mem.dir > 0 ? ' \u25BE' : ' \u25B4') : ''}</th>` : `<th>${c[0]}</th>`; }).join('')}</tr></thead><tbody>${rows.map(x => `<tr data-m="${x.r.club_id}">${cols.map(c => c[1](x)).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="lead empty">Nothing here.</p>')
    : '<p class="lead empty none">No reports uploaded for this studio yet.' + (ME.role === 'staff' ? '' : ' Click Upload reports to start.') + '</p>';
}

// ----- Renewals: no active membership (nothing recurring), active in the last/next 30 days, low on or out of credits -----
// Active = visited in the last 30 days or booked in the next 30. Low = 2 or fewer credits (0 = out), or about 2 weeks left at their pace.
const RN_LOW = 2, RN_DAYS = 14, RN_ACTIVE = 30;
function renewCalc(r) {
  const cr = r.credits || 0, rate = (r.sessions_30d || 0) / 30, left = cr > 0 && rate > 0 ? Math.round(cr / rate) : null, dl = daysAgo(r.last_session);
  const nb = r.next_booking ? -daysAgo(r.next_booking) : null, active = (dl !== null && dl <= RN_ACTIVE) || (nb !== null && nb >= 0 && nb <= RN_ACTIVE);
  const st = !active ? null : cr === 0 ? 'out' : (cr <= RN_LOW || (left !== null && left <= RN_DAYS)) ? 'low' : null;
  return { cr, left, dl, dc: daysAgo(lc(r)), st };
}
// Shared memberships: only the person who pays gets an invoice, so leave out anyone sharing a last name with someone who has a membership here
const lastName = n => String(n || '').trim().split(/\s+/).pop().toLowerCase();
const renewList = () => {
  const memLast = new Set(mem.rows.filter(r => r.grp === 'member').map(r => lastName(r.name)).filter(Boolean));
  return mem.rows.filter(r => r.grp === 'package' && !r.frozen && !memLast.has(lastName(r.name))).map(r => ({ r, c: renewCalc(r) })).filter(x => x.c.st);
};
function sumRenew() {
  if (!mem.meta) { $('memSum').innerHTML = ''; return; }
  const L = renewList(), low = L.filter(x => x.c.st === 'low'), out = L.filter(x => x.c.st === 'out');
  $('memSum').innerHTML = tile(L.length, 'Renewal opportunities', `no recurring billing, active in the last or next ${RN_ACTIVE} days`, 'R|') + tile(low.length, 'Running low', `${RN_LOW} or fewer credits, or about ${RN_DAYS / 7} weeks left`, 'R|low') +
    tile(out.length, 'Out of credits', `0 credits left`, 'R|out') + tile(L.filter(x => !x.r.next_booking).length, 'Nothing booked', 'of the list', 'R|nobook');
}
const leftTxt = c => c.st === 'out' ? '<span class="pill warn">Out of credits</span>' : c.left === null ? '<span class="muted">No recent visits</span>' : c.left <= 7 ? `About ${Math.max(c.left, 1)} day${c.left > 1 ? 's' : ''}` : `About ${Math.round(c.left / 7)} week${Math.round(c.left / 7) > 1 ? 's' : ''}`;
function drawRenew() {
  if (!mem.meta) { $('memBody').innerHTML = '<p class="lead empty none">No reports uploaded for this studio yet.' + (ME.role === 'staff' ? '' : ' Click Upload reports to start.') + '</p>'; return; }
  if (!hasInv()) { $('memBody').innerHTML = '<p class="lead"><b>Add the Invoices Coming Due report</b> in Upload reports so we can tell who has recurring billing. Renewal opportunities are the people who don\u2019t.</p>'; return; }
  const q = mem.find.toLowerCase(), quick = mem.quick;
  const list = renewList().filter(x => (!q || x.r.name.toLowerCase().includes(q)) && (!quick || (quick === 'nobook' ? !x.r.next_booking : x.c.st === quick)));
  const by = { name: (a, b) => String(a.r.name).localeCompare(String(b.r.name)), credits: (a, b) => a.c.cr - b.c.cr || (a.c.left ?? 1e9) - (b.c.left ?? 1e9),
    left: (a, b) => (a.c.st === 'out' ? -1 : a.c.left ?? 1e9) - (b.c.st === 'out' ? -1 : b.c.left ?? 1e9), last: (a, b) => (b.r.last_session || '') < (a.r.last_session || '') ? -1 : 1,
    visits: (a, b) => (b.r.sessions_30d || 0) - (a.r.sessions_30d || 0), next: (a, b) => (a.r.next_booking || 'z') < (b.r.next_booking || 'z') ? -1 : 1,
    contact: (a, b) => (lc(a.r) || '') < (lc(b.r) || '') ? -1 : 1, pri: (a, b) => renewPri(b.r, b.c).s - renewPri(a.r, a.c).s };
  const key = by[mem.rsort] ? mem.rsort : 'pri', dir = mem.rdir || 1;
  list.sort((a, b) => dir * by[key](a, b) || by.credits(a, b));
  const th = (label, k) => `<th data-rsort="${k}" class="${key === k ? 'on' : ''}" title="Sort by ${label.toLowerCase()} (click again to flip)">${label}${key === k ? (dir > 0 ? ' \u25BE' : ' \u25B4') : ''}</th>`;
  const qt = { low: 'running low', out: 'out of credits', nobook: 'with nothing booked' }[quick];
  $('memBody').innerHTML = `<p class="lead mem-lead"><b>${list.length}</b> ${list.length === 1 ? 'person' : 'people'} with no recurring billing who came in during the last ${RN_ACTIVE} days or are booked in the next ${RN_ACTIVE}, and ${quick === 'out' ? 'are out of credits' : quick === 'low' ? 'are running low on credits' : 'are low on or out of credits'}${quick === 'nobook' ? ', with nothing booked' : ''}. ` +
      (qt ? '<button class="linkish" data-quick="">Show all</button> ' : '') + 'Good people to offer a membership or a new package. Click someone to add a note or assign them.</p>' +
    (list.length ? priBack(key, 'ren') + `<div class="table-wrap"><table class="mt nb"><thead><tr>${th('Member', 'name')}${th('Credits', 'credits')}${th('Left at their pace', 'left')}${th('Last visit', 'last')}${th('Visits (30 days)', 'visits')}${th('Next booked', 'next')}${th('Last contact', 'contact')}<th>Assigned</th></tr></thead><tbody>` +
      list.map(({ r, c }) => `<tr data-m="${r.club_id}"><td>${crName(r.club_id, r.name)}${r.detail && r.detail !== 'No recurring billing' ? `<div class="why">${esc(r.detail)}</div>` : ''}</td>
        <td class="num${c.cr <= 1 ? ' lowc' : ''}">${c.cr}</td><td>${leftTxt(c)}</td>
        <td>${dateChip(r.last_session, c.dl, [7, 30, 60, 90], 'None on record')}</td><td class="num">${r.sessions_30d || 0}</td>
        <td>${r.next_booking ? fmt(r.next_booking) : '<span class="muted">Nothing booked</span>'}</td>
        <td>${dateChip(lc(r), c.dc, [7, 14, 30, 60], 'Never')}</td><td>${asg(r) || '<span class="muted">-</span>'}</td></tr>`).join('') + '</tbody></table></div>'
      : '<p class="lead empty">Nobody right now. This fills in from your latest ClubReady upload.</p>');
}

// ----- Not booked: everyone billing soon with nothing on the books -----
// Color scale for how long ago something happened: green (recent) -> red (long ago / never)
const heat = (n, cuts) => n === null ? 'h4' : n <= cuts[0] ? 'h0' : n <= cuts[1] ? 'h1' : n <= cuts[2] ? 'h2' : n <= cuts[3] ? 'h3' : 'h4';
const dateChip = (d, n, cuts, none) => `<span class="hchip ${heat(n, cuts)}">${d ? `<b>${fmt(d)}</b> ${ago(n)}` : none}</span>`;
function drawAttn(pool) {
  if (!mem.meta) { $('memBody').innerHTML = '<p class="lead empty none">No reports uploaded for this studio yet.' + (ME.role === 'staff' ? '' : ' Click Upload reports to start.') + '</p>'; return; }
  const inv = hasInv(), list = pool.filter(x => !x.r.frozen && !x.r.next_booking);
  const by = { pri: (a, b) => memPri(b.r, b.c).s - memPri(a.r, a.c).s, credits: (a, b) => (b.r.credits || 0) - (a.r.credits || 0), due: (a, b) => (a.r.next_due || 'z') < (b.r.next_due || 'z') ? -1 : 1,
    last: (a, b) => (a.r.last_session || '') < (b.r.last_session || '') ? -1 : 1, contact: (a, b) => (lc(a.r) || '') < (lc(b.r) || '') ? -1 : 1,
    name: (a, b) => String(a.r.name).localeCompare(String(b.r.name)) };
  const key = by[mem.sort] ? mem.sort : 'pri';
  list.sort((a, b) => mem.dir * (by[key](a, b) || (b.r.credits || 0) - (a.r.credits || 0)));
  const th = (label, k) => k ? `<th data-sort="${k}" class="${key === k ? 'on' : ''}" title="Sort by ${label.toLowerCase()} (click again to flip)">${label}${key === k ? (mem.dir > 0 ? ' ▾' : ' ▴') : ''}</th>` : `<th>${label}</th>`;
  const what = inv ? `billing in the ${mem.bill < 9999 ? 'next ' + mem.bill + ' days' : 'upcoming invoices'}` : 'in your latest reports';
  const quickTxt = { due7: 'billing within 7 days', cold: 'with no session in 30+ days', nocon: 'with no contact in 30+ days' }[mem.quick];
  $('memBody').innerHTML = `<p class="lead mem-lead"><b>${list.length}</b> member${list.length === 1 ? '' : 's'} ${what} with nothing booked${quickTxt ? ', ' + quickTxt + ` <button class="linkish" data-quick="">Show all</button>` : ''}.` +
      (inv ? '' : ' <b>Add the Invoices Coming Due report</b> to limit this to people about to be charged and show due dates.') + '</p>' +
    (list.length ? priBack(key, 'mem') + `<div class="table-wrap"><table class="mt nb"><thead><tr>${th('Member', 'name')}${th('Credits', 'credits')}${inv ? th('Next due', 'due') + th('Amount') : ''}${th('Last session', 'last')}${th('Last contact', 'contact')}</tr></thead><tbody>` +
      list.map(({ r, c }) => { const k = r.next_due ? -daysAgo(r.next_due) : null; return `<tr>
        <td>${crName(r.club_id, r.name)}</td>
        <td class="num${(r.credits || 0) >= 10 ? ' strong' : ''}">${r.credits ?? 0}</td>
        ${inv ? `<td class="${k !== null && k <= 7 ? 'due-soon' : ''}">${r.next_due ? `${fmt(r.next_due)} <span class="muted">${dueIn(r.next_due)}</span>` : '-'}</td><td class="num">${r.amount != null ? '$' + Number(r.amount).toFixed(2) : '-'}</td>` : ''}
        <td>${dateChip(r.last_session, c.dl, [7, 30, 60, 90], 'None on record')}</td>
        <td>${dateChip(lc(r), c.dc, [7, 14, 30, 60], 'Never')}</td></tr>`; }).join('') + '</tbody></table></div>' +
      `<p class="legend nb-legend"><span><i class="hchip h0"></i>0–7 days</span><span><i class="hchip h1"></i>8–30</span><span><i class="hchip h2"></i>31–60</span><span><i class="hchip h3"></i>61–90</span><span><i class="hchip h4"></i>90+ or none</span><span class="muted">(last contact: 7 / 14 / 30 / 60 days)</span></p>` : '');
}

// ----- New members: the first 30 days -----
// Checklist columns. Two pairs are combined, matching the team's sheet; ticking one sets both fields.
const NT = [['welcome', 'Welcome email', ['welcome']], ['appflex', 'App / Flex points', ['app', 'flex']], ['fbrev', 'Feedback / Review', ['feedback', 'review']], ['referrals', 'Referrals', ['referrals']]];
const ntOn = (id, fields) => fields.some(f => (mem.nt[id] || {})[f]);
// Joins a new member to their row in the at-risk snapshot for last session / last contact
const snapOf = id => mem.rows.find(x => x.club_id == id);
// Warning signs for a new member; shared with the home page so the counts match
function nmHealth(r, day, dl, ratio) {
  if (r.cancelled) return { health: 'cx', why: [] };
  const why = [];
  if (!(r.sessions_booked > 0)) why.push('nothing booked');
  if (ratio !== null && day >= 7 && ratio < .5) why.push('behind on sessions');
  // Normal gap between visits depends on the plan: ~11 days for 4x/month, ~22 for 2x
  const gap = r.plan_sessions ? Math.max(10, Math.round(30 / r.plan_sessions * 1.5)) : 14;
  if (dl !== null ? dl > gap : day > 7 && !r.sessions_done) why.push(dl === null ? 'no session yet' : `no session in ${dl} days`);
  return { health: why.length >= 2 ? 'risk' : why.length ? 'watch' : 'ok', why };
}
function nmCalc(r) {
  const d = s => new Date(s + 'T00:00'), day = Math.max(1, daysAgo(r.signed_on) + 1), snap = snapOf(r.club_id) || {};
  const lastS = snap.last_session || null, lastC = snap.club_id ? lc(snap) : ((mem.contacts[r.club_id] || [])[0] || {}).contacted_on || null;
  const dl = lastS ? daysAgo(lastS) : null, dc = lastC ? daysAgo(lastC) : null;
  // Sessions they should have done by now, pro-rated over the first 30 days
  const expect = r.plan_sessions ? r.plan_sessions * Math.min(day, 30) / 30 : null, ratio = expect ? r.sessions_done / Math.max(expect, 1) : null;
  const m2 = r.is_package ? 'N/A' : r.cancelled ? ((r.cancel_date && (d(r.cancel_date) - d(r.signed_on)) / DAY >= 30) ? 'Yes' : 'No') : day > 30 ? 'Yes' : 'Not yet';
  const { health, why } = nmHealth(r, day, dl, ratio);
  const done = NT.filter(x => ntOn(r.club_id, x[2])).length;
  return { day, lastS, lastC, dl, dc, ratio, m2, health, why: why.join(', '), done, past: day > 30 };
}
const HEALTH = { ok: 'On track', watch: 'Needs a nudge', risk: 'At risk', cx: 'Cancelled' };

function drawNew() {
  const w = document.querySelector('#memBody .table-wrap'), sl = w ? w.scrollLeft : 0, q = mem.find.toLowerCase();
  if (!mem.meta || !mem.nrows.length) { $('memBody').innerHTML = '<p class="lead">No new-member data yet. Upload the Agreements Log along with the other reports.</p>'; return; }
  const all = mem.nrows.filter(r => daysAgo(r.signed_on) <= mem.win && (!q || r.name.toLowerCase().includes(q)) && mineOk(r)).map(r => ({ r, c: nmCalc(r) }));
  const ORD = { risk: 0, watch: 1, ok: 2, cx: 3 };
  const cur = all.filter(x => !x.c.past && (!mem.quick || x.c.health === mem.quick)).sort((a, b) => ORD[a.c.health] - ORD[b.c.health] || (a.r.signed_on < b.r.signed_on ? -1 : 1));
  const past = all.filter(x => x.c.past).sort((a, b) => a.r.signed_on < b.r.signed_on ? 1 : -1);
  const box = (r, x) => `<td class="ck"><input type="checkbox" data-nt="${x[0]}" data-id="${r.club_id}" aria-label="${x[1]} for ${esc(r.name)}" ${ntOn(r.club_id, x[2]) ? 'checked' : ''}></td>`;
  const sess = ({ r, c }) => { const cls = c.ratio === null ? '' : c.ratio >= .8 ? 'h0' : c.ratio >= .5 ? 'h2' : 'h4';
    return `<span class="hchip ${cls}" title="${r.plan_sessions ? 'About ' + Math.round(r.plan_sessions * Math.min(c.day, 30) / 30) + ' expected by day ' + Math.min(c.day, 30) : ''}"><b>${r.sessions_done}${r.plan_sessions ? ' of ' + r.plan_sessions : ''}</b></span>`; };
  const noteCell = r => mem.editNote === String(r.club_id)
    ? `<td class="nt-edit"><textarea data-note="${r.club_id}" rows="2" maxlength="600">${noteOf(r)}</textarea></td>`
    : `<td class="nt2" data-editnote="${r.club_id}" title="Click to add a note">${noteOf(r) || '<span class="muted">+ note</span>'}</td>`;
  const row = (x, isPast) => { const { r, c } = x; return `<tr class="nm-${c.health}">
    <td>${crName(r.club_id, r.name)}<small class="nm-sub">${esc(r.membership || '')}${isPast ? '' : ` • day ${Math.min(c.day, 30)} of 30`}</small></td>
    <td>${fmt(r.signed_on)}</td>
    <td>${r.cancelled ? `<span class="nm-pill cx">Cancelled ${r.cancel_date ? fmt(r.cancel_date) : ''}</span>` : isPast ? `<span class="nm-pill ${c.m2 === 'Yes' ? 'ok' : 'cx'}">${c.m2 === 'Yes' ? 'Made it to month 2' : c.m2}</span>` : `<span class="nm-pill ${c.health}">${HEALTH[c.health]}</span>${c.why ? `<small class="nm-sub">${esc(c.why)}</small>` : ''}`}</td>
    <td>${sess(x)}</td>
    <td class="num"><span class="hchip ${r.cancelled ? '' : r.sessions_booked > 0 ? 'h0' : 'h4'}"><b>${r.sessions_booked || 0}</b></span></td>
    <td>${dateChip(c.lastS, c.dl, [7, 14, 21, 30], 'None yet')}</td>
    <td>${dateChip(c.lastC, c.dc, [7, 14, 21, 30], 'Never')}</td>
    ${NT.map(n => box(r, n)).join('')}${noteCell(r)}</tr>`; };
  const head = `<thead><tr><th>Member</th><th>Signed up</th><th>Status</th><th>Sessions done</th><th>Booked out</th><th>Last session</th><th>Last contact</th>${NT.map(n => `<th class="ck">${n[1]}</th>`).join('')}<th>Notes / month 2 plan</th></tr></thead>`;
  const quickTxt = { risk: 'at risk', watch: 'needing a nudge', ok: 'on track' }[mem.quick];
  $('memBody').innerHTML = `<p class="lead mem-lead"><b>${cur.length}</b> member${cur.length === 1 ? '' : 's'} in their first 30 days${quickTxt ? ', ' + quickTxt + ' <button class="linkish" data-quick="">Show all</button>' : ''}. Sessions, bookings and last session fill in from your reports; tick the checklist and add notes as you go.</p>` +
    (cur.length ? `<div class="table-wrap"><table class="mt nm">${head}<tbody>${cur.map(x => row(x, false)).join('')}</tbody></table></div>` : '') +
    `<p class="legend nb-legend"><span><i class="hchip h0"></i>Within 7 days / on pace</span><span><i class="hchip h2"></i>Getting behind</span><span><i class="hchip h4"></i>Over 30 days, none, or nothing booked</span></p>` +
    (past.length ? `<details class="tk-donebox mem-done" id="nmPast"${mem.gradOpen ? ' open' : ''}><summary>Past 30 days, ready to come off the list <span>${past.length}</span></summary>
      <div class="table-wrap"><table class="mt nm">${head}<tbody>${past.map(x => row(x, true)).join('')}</tbody></table></div></details>` : '');
  const d = $('nmPast'); if (d) d.ontoggle = () => { mem.gradOpen = d.open; };
  const w2 = document.querySelector('#memBody .table-wrap'); if (w2) w2.scrollLeft = sl;
  const ta = document.querySelector('[data-note]'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}

async function saveNote(id, text) {
  const cur = mem.notes[id] || {}, note = text.trim() || null;
  mem.editNote = null;
  if ((cur.note || null) === note) { drawNew(); return; }
  const { error } = await db.from('member_notes').upsert({ studio_id: mem.studio, club_id: +id, note, assigned_to: cur.assigned_to || null, updated_by: ME.id, updated_at: new Date().toISOString() }, { onConflict: 'studio_id,club_id' });
  if (error) { alert('Could not save the note. ' + error.message); drawNew(); return; }
  mem.notes[id] = { ...cur, club_id: +id, note }; drawNew(); toast('Note saved');
}

function memCard(id) {
  const r = mem.rows.find(x => x.club_id == id) || mem.nrows.find(x => x.club_id == id); if (!r) return;
  const hist = (mem.contacts[id] || []).slice(0, 8);
  $('dlgBody').innerHTML = `<h2>${esc(r.name)}</h2><p class="lead" style="margin:.25rem 0 1rem">${esc(r.detail || (r.frozen ? 'Frozen' : ''))} ${crOpen(r.club_id)}</p>
    <h3 class="sub">Note and owner</h3>
    <label>Note <textarea id="mNote" maxlength="600" placeholder="Anything the team should know about this member">${noteOf(r)}</textarea></label>
    <label>Assigned to <select id="mAsg"><option value="">Nobody yet</option>${mem.staff.map(x => `<option value="${x.id}" ${x.id === (mem.notes[id] || {}).assigned_to ? 'selected' : ''}>${esc(x.full_name)}</option>`).join('')}</select></label>
    <div class="acts"><button class="quiet" data-act="mSave" data-id="${id}">Save note</button><button class="quiet" data-act="close">Close</button></div>
    <div id="mErr" style="color:var(--danger)" role="alert"></div>` +
    (hist.length ? '<h3 class="sub" style="margin-top:1.4rem">Contact history</h3><ul class="mhist">' + hist.map(c => `<li><b>${fmt(c.contacted_on)}</b> ${esc(c.method || '')}${c.note ? ' \u2022 ' + esc(c.note) : ''}</li>`).join('') + '</ul>' : '');
  if (!$('dlg').open) $('dlg').showModal();
}

// ----- upload and import -----
const KINDS = { leads: ['Date Added', 'Referral Type', 'Prospect Type'], members: ['User ID', 'Unused Credits'], invoices: ['Invoice ID', 'Due Date', 'Invoice Type'], bookings: ['Booking Event', 'Booking Date', 'Current Status'], contacts: ['Client User ID', 'Contact Date'], agreements: ['Gross Down', 'Description', 'Customer'], cancels: ['Change Type', 'Membership Status', 'Change Date'] };
const LABEL = { leads: 'Leads Added', members: 'Members by Session Type', invoices: 'Invoices Coming Due', bookings: 'Booking Events Log', contacts: 'Contact Log', agreements: 'Agreements Log', cancels: 'Invoice Changes' };
// What each report adds, shown as a checklist in the upload window
const ADDS = { leads: 'the Leads tab: every new lead and how we followed up (optional)', members: 'unused credits (required for members)', bookings: 'last visit, sessions in the last 30 days, next booking', contacts: 'last contact', invoices: 'due dates, amounts and pace (optional)', agreements: 'new members and package follow-up (optional)', cancels: 'the Freezes and Cancellations tabs and our follow-up (optional)' };

function upForm() {
  imp = { data: {}, store: null, asOf: null, bad: [] };
  $('dlgBody').innerHTML = `<h2>Upload ClubReady reports</h2>
    <p class="lead" style="margin:.25rem 0 1rem">For <b>${esc(studio(mem.studio))}</b>. Add your ClubReady reports, all at once or a few at a time (or drag them onto the box). The portal sorts them out and builds the member success list.</p>
    <label class="updrop" id="upDrop"><input id="upFiles" type="file" multiple accept=".xlsx,.xls,.csv"><b>Choose files</b> or drop them here</label><div id="upList">${upChecklist()}</div>
    <div id="mErr" style="color:var(--danger)" role="alert"></div>
    <div class="acts"><button data-act="upGo" id="upGo" disabled>Import</button><button class="quiet" data-act="close">Cancel</button><button class="quiet" id="upReset" hidden>Start over</button></div>`;
  $('upFiles').onchange = e => { readFiles(e.target.files); e.target.value = ''; };
  $('upReset').onclick = () => { imp = { data: {}, store: null, asOf: null, bad: [] }; $('upList').innerHTML = upChecklist(); $('mErr').textContent = ''; $('upGo').disabled = true; $('upReset').hidden = true; };
  const dz = $('upDrop');
  ['dragenter', 'dragover'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', e => { if (e.dataTransfer.files.length) readFiles(e.dataTransfer.files); });
  $('dlg').showModal();
}

function upChecklist(bad = []) {
  return '<ul class="upcheck">' + ['members', 'bookings', 'contacts', 'invoices', 'agreements', 'leads', 'cancels'].map(k => {
    const got = imp.data[k];
    return `<li class="${got ? 'ok' : k === 'members' ? 'need' : ''}"><span class="upmark">${got ? '\u2713' : '\u2013'}</span><span><b>${LABEL[k]}</b>${got ? ` <small>${got.length} rows</small>` : ''}<small class="upadds">${got ? 'Adds ' : ''}${ADDS[k]}</small></span></li>`;
  }).join('') + bad.map(b => `<li class="bad"><span class="upmark">\u2717</span><span>${b}</span></li>`).join('') + '</ul>';
}

// Adds files to what's already been picked, so reports can be added in more than one go.
// A newer file of the same report replaces the older one.
async function readFiles(files) {
  const lines = (imp.bad || []).map(b => '\u2717 ' + b);
  for (const f of [...files]) {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
      let kind = null, rows = null;
      for (const sn of wb.SheetNames) {
        const a = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: null, raw: true });
        const i = a.findIndex((r, k) => k < 6 && Object.values(KINDS).some(h => h.every(x => r.includes(x))));
        if (i < 0) continue;
        kind = Object.keys(KINDS).find(k => KINDS[k].every(x => a[i].includes(x)));
        rows = a.slice(i + 1).map(r => Object.fromEntries(a[i].map((h, k) => [h, r[k]])));
        break;
      }
      if (!kind) { lines.push(`\u2717 ${esc(f.name)}: not a report I recognize`); continue; }
      imp.data[kind] = rows; lines.push(`\u2713 ${LABEL[kind]} (${rows.length} rows)`);
      if (kind === 'bookings') {   // the Customer Summary tab says who holds a membership
        for (const sn of wb.SheetNames) {
          const a = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: null, raw: true });
          const i = a.findIndex((r, k) => k < 6 && r.includes('Membership Type') && r.includes('User ID'));
          if (i >= 0) { imp.data.custsum = a.slice(i + 1).map(r => Object.fromEntries(a[i].map((h, k) => [h, r[k]]))); break; }
        }
      }
      const sm = f.name.match(/_(\d{4,6})(?=[_.])/); if (sm) imp.store = sm[1];
      const dm = f.name.match(/_-_\d{4}-\d{2}-\d{2}_-_(\d{4}-\d{2}-\d{2})/);
      if (dm && kind !== 'invoices' && (!imp.asOf || dm[1] > imp.asOf)) imp.asOf = dm[1];
    } catch (e) { lines.push(`\u2717 ${esc(f.name)}: could not be read. If it is a PDF, export it from ClubReady as Excel instead`); }
  }
  const loc = locs.find(x => x.id === mem.studio);
  let err = '';
  if (!imp.data.members && !imp.data.leads && !imp.data.cancels) err = 'Add the Members by Session Type report. It is the one the list is built from.';
  else if (loc && loc.club_store_id && imp.store && loc.club_store_id !== imp.store) err = `These files are for ClubReady store ${imp.store}, but ${loc.name} is store ${loc.club_store_id}. Pick the right studio.`;
  imp.bad = lines.filter(x => x.startsWith('\u2717')).map(x => x.slice(2));
  $('upList').innerHTML = upChecklist(imp.bad) + (imp.asOf ? `<p class="lead" style="margin:.4rem 0 .5rem">Data through ${fmt(imp.asOf)}</p>` : '') +
    (!imp.data.invoices && imp.data.members ? '<p class="lead" style="margin:.2rem 0 .5rem">Tip: add Invoices Coming Due to limit the list to members about to be charged.</p>' : '');
  $('mErr').textContent = err; $('upGo').disabled = !!err; $('upReset').hidden = !Object.keys(imp.data).length && !imp.bad.length;
}

const toDT = v => {
  if (!v) return null;
  if (v instanceof Date) return new Date(v.getTime() + 120000);
  const m = String(v).match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})\s*([AP]M))?/i); if (!m) return null;
  let h = +m[4] || 0; if (m[6]) h = h % 12 + (m[6].toUpperCase() === 'PM' ? 12 : 0);
  return new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], m[1] - 1, m[2], h, +m[5] || 0);
};
const toDay = v => { const d = toDT(v); return d ? ymd(d) : null; };

function buildRows() {
  const { members = [], invoices = [], bookings = [], contacts = [], agreements = [] } = imp.data;
  const asOf = imp.asOf || todayStr(), names = {};
  const nm = (id, f, l) => { if (!names[id] && (f || l)) names[id] = `${f || ''} ${l || ''}`.replace(/\s+/g, ' ').trim(); };
  const charged = {}, freeze = new Set(), credits = {};
  invoices.forEach(r => {
    const id = +r['User ID']; if (!id) return; nm(id, r['First Name'], r['Last Name']);
    if (r['Invoice Type'] === 'Monthly Freeze Fee') { freeze.add(id); return; }
    const d = toDay(r['Due Date']), c = charged[id];
    if (!c || d < c.next_due) charged[id] = { next_due: d, amount: +r['Amount'] || 0, plan: (String(r['Details'] || '').match(/(\d+)\s*sessions?\s*per\s*month/i) || [])[1] };
  });
  // People missing from the Members report have no session credits left, so they count as 0.
  members.forEach(r => { const id = +r['User ID']; if (id) { nm(id, r['First Name'], r['Last Name']); credits[id] = +r['Unused Credits'] || 0; } });
  const bk = {};
  bookings.forEach(r => {
    const id = +r['User ID']; if (!id) return; nm(id, r['First Name'], r['Last Name']);
    const d = toDay(r['Booking Date']), st = String(r['Current Status'] || ''), b = bk[id] = bk[id] || { last: null, n30: 0, next: null, dates: [], open: 0, sLast: null, sN30: 0, sNext: null };
    const demo = /assessment|consultation|demo/i.test(String(r['Booking Detail'] || ''));   // demos / consultations aren't paid stretches
    if (st.startsWith('Completed') && d <= asOf) { b.dates.push(d); if (!b.last || d > b.last) b.last = d; const in30 = (new Date(asOf + 'T00:00') - new Date(d + 'T00:00')) / DAY < 30; if (in30) b.n30++;
      if (!demo) { if (!b.sLast || d > b.sLast) b.sLast = d; if (in30) b.sN30++; } }
    else if (st.startsWith('Open Booking') && d >= asOf) { b.open++; if (!b.next || d < b.next) b.next = d; if (!demo && (!b.sNext || d < b.sNext)) b.sNext = d; }
  });
  const ct = {};
  contacts.forEach(r => { const id = +r['Client User ID'], d = toDay(r['Contact Date']); if (id && d && (!ct[id] || d > ct[id])) ct[id] = d; });
  const ag = {}, prevK = agreements.length ? Object.keys(agreements[0]).find(k => /prev/i.test(k) && /agree/i.test(k)) : null;
  agreements.forEach(r => {
    const id = +r['User ID']; if (!id) return; nm(id, String(r['Customer'] || '').trim(), '');
    const desc = String(r['Description'] || ''), item = desc.split('\n')[0].trim(), when = toDT(r['Date']);
    const cm = desc.match(/CANCELLED (\d+\/\d+\/\d+ \d+:\d+ [AP]M)/), cd = cm ? toDT(cm[1]) : null;
    (ag[id] = ag[id] || []).push({ item, when, cd, agr: (String(r['Date']).match(/#(\d+)/) || [])[1], cancelled: !!cd, quick: !!(cd && when && cd - when <= DAY), hrs: cd && when ? Math.max(1, Math.round((cd - when) / 36e5)) : 0,
      pkg: /promotion|single session/i.test(item), addon: /add-on/i.test(item), eft: +r['New EFT'] || 0, prev: prevK ? (parseFloat(r[prevK]) || 0) : null });
  });
  // Renewals (package group) only look at real stretches, so prospects who only had a demo or consultation aren't on it
  const stretchOnly = id => { const b = bk[id] || {}; return { last_session: b.sLast || null, sessions_30d: b.sN30 || 0, next_booking: b.sNext || null }; };
  const rows = [], mk = (id, grp, extra) => { if (grp === 'package') extra = { ...stretchOnly(id), ...extra }; const b = bk[id] || {}; rows.push({ club_id: id, name: names[id] || 'Unknown', grp, credits: credits[id] || 0, last_session: b.last || null, sessions_30d: b.n30 || 0, next_booking: b.next || null, last_contact: ct[id] || null, plan_sessions: null, next_due: null, amount: null, frozen: false, signed_on: null, detail: null, ...extra }); };
  Object.keys(charged).forEach(k => { const c = charged[k]; mk(+k, 'member', { plan_sessions: c.plan ? +c.plan : null, next_due: c.next_due, amount: c.amount }); });
  if (!invoices.length) {
    // No invoice report: members are people ClubReady lists with a membership (Booking Events
    // customer summary) plus anyone in the Members report still holding credits.
    const memberType = new Set((imp.data.custsum || []).filter(r => /member/i.test(String(r['Membership Type'] || ''))).map(r => +r['User ID']).filter(Boolean));
    (imp.data.custsum || []).forEach(r => nm(+r['User ID'], r['First Name'], r['Last Name']));
    const ids = new Set([...memberType, ...Object.keys(credits).map(Number).filter(id => credits[id] > 0)]);
    ids.forEach(id => mk(id, 'member', {}));
  }
  freeze.forEach(id => { if (!charged[id]) mk(id, 'member', { frozen: true }); });
  const have = new Set(rows.map(r => r.club_id));
  Object.keys(ag).forEach(k => {
    const id = +k, L = ag[k].filter(x => x.when && (new Date(asOf + 'T00:00') - x.when) / DAY <= 125); if (have.has(id) || !L.length) return;
    const rec = L.find(x => !x.cancelled && !x.pkg && !x.addon && x.eft > 0);
    if (rec) { mk(id, 'check', { signed_on: ymd(rec.when), detail: 'Signed up with monthly billing, but no invoice is coming due' }); return; }
    const q = L.find(x => x.quick), p = L.find(x => x.pkg);
    if (q || p) mk(id, 'package', { signed_on: ymd((q || p).when), detail: q ? 'Cancelled membership ' + (q.hrs <= 1 ? 'within an hour' : 'about ' + q.hrs + ' hrs') + ' after signing up' : p.item.replace(/^1 x /, '').replace(/\s+T2$/, '') });
  });
  // Renewal opportunities: nothing recurring (no upcoming invoice, not frozen), credits running low or recently out.
  // Saved in the 'package' group (people without recurring billing) so they show on the Renewals tab.
  if (invoices.length) {
    const have2 = new Set(rows.map(r => r.club_id)), recent = d => d && (new Date(asOf + 'T00:00') - new Date(d + 'T00:00')) / DAY <= 60;
    new Set([...Object.keys(credits), ...Object.keys(bk)].map(Number)).forEach(id => {
      if (!id || have2.has(id) || charged[id]) return;
      const cr = credits[id] || 0, b = bk[id] || {};
      if (cr > 0 || recent(b.sLast)) mk(id, 'package', { detail: 'No recurring billing' });
    });
  }
  // New members: not someone who had another agreement in the 6 months before this signup.
  // Counts if an earlier agreement was signed in those 6 months, or a membership was still going (or cancelled) in them.
  // Someone whose last membership ended more than 6 months ago counts as new again.
  const SIX = 183 * DAY, mcx = {};
  { let cur = 0; (imp.data.cancels || []).forEach(x => { if (x['User Id']) cur = +x['User Id']; const t = toDT(x['Change Date']);
      if (cur && t && /membership/i.test(String(x['Description'] || '')) && /^(invoice )?cancel/i.test(String(x['Change Type'] || '').trim())) (mcx[cur] = mcx[cur] || []).push(t); }); }
  const notNew = (id, a, L) => {
    if (a.prev === 0) return false;   // ClubReady says this is their first agreement
    const from = a.when - SIX;
    if (L.some(x => x !== a && x.when < a.when && (x.when >= from || (!x.pkg && (!x.cancelled || x.cd >= from))))) return true;
    return (mcx[id] || []).some(t => t >= from && t < a.when);
  };
  imp.newRows = []; imp.notNew = 0;
  Object.keys(ag).forEach(k => {
    const id = +k, L = ag[k].filter(x => x.when && !x.addon && !/single session/i.test(x.item)); if (!L.length) return;
    const a = L.sort((x, y) => y.when - x.when)[0];
    if ((new Date(asOf + 'T00:00') - a.when) / DAY > 125) return;   // signed too long ago to be on the list anyway
    if (notNew(id, a, L)) { imp.notNew++; return; }
    const it = a.item, pk = /promotion/i.test(it), day = ymd(a.when), b = bk[id] || { dates: [], open: 0 };
    const n = (it.match(/(\d+)\s*Sessions?\s*per\s*Month/i) || it.match(/Promotion\s*(\d+)\s*x/i) || [])[1];
    imp.newRows.push({ club_id: id, name: names[id] || 'Unknown', agreement_id: a.agr || null, signed_on: day,
      membership: pk ? n + 'x' + ((it.match(/x\s*(\d+)\s*min/i) || [])[1] || '') + 'min package' : n ? n + 'x Membership' : /basic/i.test(it) ? 'Basic Membership' : it.replace(/^1 x /, ''),
      plan_sessions: n ? +n : null, is_package: pk, cancelled: a.cancelled, cancel_date: a.cd ? ymd(a.cd) : null, sessions_booked: b.open, sessions_done: b.dates.filter(d => d >= day).length });
  });
  return rows;
}

$('memTabs').onclick = e => { const b = e.target.closest('[data-sec]'); if (b) { mem.sec = b.dataset.sec; mem.g = SUBS[mem.sec][0][0]; mem.quick = null; drawMem(); } };
$('memSubs').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { mem.g = b.dataset.g; mem.quick = null; mem.form = null; drawMem(); } };
$('memSum').onclick = e => { const t = e.target.closest('[data-tile]'); if (!t) return; const [g, q] = t.dataset.tile.split('|'); if (g === 'L') { mem.sec = 'lead'; mem.g = 'list'; leadTile(q); drawMem(); return; } if (g === 'C') { mem.sec = 'cx'; mem.g = 'list'; cxTile(q); drawMem(); return; } if (g === 'R') { mem.sec = 'renew'; mem.g = 'list'; mem.quick = q || null; drawMem(); return; } if (g === 'F') { mem.sec = 'fz'; mem.g = 'list'; fzTile(q); drawMem(); return; } if (q === 'past') { mem.sec = 'new'; mem.g = 'list'; mem.quick = null; mem.gradOpen = true; drawMem(); const d = $('nmPast'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; } mem.sec = g === 'list' ? 'new' : 'risk'; mem.g = g; mem.quick = q || null; mem.form = null; drawMem(); };
$('memWin').onchange = e => { mem.win = +e.target.value; drawMem(); };
$('memMine').onchange = e => { mem.mine = e.target.checked; drawMem(); };
$('memBody').onchange = async e => {
  const c = e.target, id = c.dataset.id, k = c.dataset.nt; if (!k) return;
  const fields = (NT.find(x => x[0] === k) || [0, 0, [k]])[2], patch = Object.fromEntries(fields.map(f => [f, c.checked]));
  const { error } = await db.from('new_member_tasks').upsert({ studio_id: mem.studio, club_id: +id, ...patch, updated_by: ME.id, updated_at: new Date().toISOString() }, { onConflict: 'studio_id,club_id' });
  if (error) { c.checked = !c.checked; alert('Could not save that. ' + error.message); return; }
  Object.assign(mem.nt[id] = mem.nt[id] || {}, patch); sumNew();
};
// Notes: click to edit in place, saved when you click away or press Enter
$('memBody').addEventListener('focusout', e => { const t = e.target; if (t.dataset && t.dataset.note) saveNote(t.dataset.note, t.value); });
$('memBody').addEventListener('keydown', e => {
  const t = e.target; if (!t.dataset || !t.dataset.note) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); t.blur(); }
  else if (e.key === 'Escape') { mem.editNote = null; drawNew(); }
});
$('memSort').onchange = e => { mem.sort = e.target.value; drawMem(); };
$('memBill').onchange = e => { mem.bill = +e.target.value; try { localStorage.setItem('memBillDays', mem.bill); } catch (_) {} drawMem(); };
$('memFind').oninput = e => { mem.find = e.target.value; drawMem(); };
$('memStudio').onchange = e => { mem.studio = e.target.value; loadMem(); };
$('memUp').onclick = upForm;

// ---------- Update from ClubReady (supabase/functions/run-bot + sql/bot_requests.sql) ----------
// Starts the bot for this studio and only the reports the tab you're on uses. The page reloads itself when it's done.
const BOT = { req: null, timer: null, ready: null, last: null };
const BOT_HOUR = 60 * 60000;   // each studio can be updated once an hour (owners any time); the run-bot function enforces it too
const botClock = d => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const BOT_TAB = { risk: 'At-risk members', renew: 'Renewals', new: 'New members', lead: 'Leads', fz: 'Freezes', cx: 'Cancellations' };
async function botStatus() {
  clearTimeout(BOT.timer);
  const { data, error } = await db.from('bot_requests').select('*').order('requested_at', { ascending: false }).limit(1);
  BOT.ready = !error; $('memBot').hidden = !BOT.ready || !mem.studio;
  if (!BOT.ready) { $('memBotStat').textContent = ''; return; }   // not set up yet (sql/bot_requests.sql)
  const lr = mem.studio ? await db.from('bot_requests').select('requested_at,requested_by_name,what_label').eq('studio_id', mem.studio).order('requested_at', { ascending: false }).limit(1) : { data: [] };
  BOT.last = (lr.data || [])[0] || null;
  const r = (data || [])[0], running = r && !r.finished_at && Date.now() - new Date(r.requested_at).getTime() < 40 * 60000;
  const was = BOT.req; BOT.req = running ? r : null;
  $('memBot').disabled = !!running;
  $('memBot').textContent = running ? 'Updating…' : 'Update ' + (BOT_TAB[mem.sec] || 'from ClubReady');
  $('memBot').title = running ? '' : 'Pull the latest ' + (BOT_TAB[mem.sec] || 'Members') + ' reports from ClubReady for this studio';
  const nextAt = BOT.last && ME.role !== 'owner' ? new Date(BOT.last.requested_at).getTime() + BOT_HOUR : 0;
  $('memBotStat').innerHTML = !running && nextAt > Date.now() ? `Last updated from ClubReady at ${botClock(BOT.last.requested_at)}${BOT.last.requested_by_name ? ' by ' + esc(BOT.last.requested_by_name.split(' ')[0]) : ''} • next update available at ${botClock(nextAt)}`
    : running ? `Updating ${esc(r.what_label || 'Members')} for ${esc(r.studio_name || '')} (started ${new Date(r.requested_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${r.requested_by_name ? ' by ' + esc(r.requested_by_name.split(' ')[0]) : ''}). This page refreshes itself when it\u2019s done.` : '';
  if (was && !running) {
    const d = (await db.from('bot_requests').select('ok,studio_id').eq('id', was.id).maybeSingle()).data || {};
    toast(d.ok === false ? 'The update ran into a problem. Try again, or upload the reports by hand.' : `${was.what_label || 'Members'} updated from ClubReady`);
    if (!$('memView').hidden && String(was.studio_id) === String(mem.studio)) loadMem();
  }
  if (running && !$('memView').hidden) BOT.timer = setTimeout(botStatus, 30000);
  else if (nextAt > Date.now() && !$('memView').hidden) BOT.timer = setTimeout(botStatus, Math.min(nextAt - Date.now() + 1000, 2147483647));   // clears the note when the hour is up
}
$('memBot').onclick = async () => {
  const b = $('memBot'), what = BOT_TAB[mem.sec] ? mem.sec : 'all';
  const nextAt = BOT.last && ME.role !== 'owner' ? new Date(BOT.last.requested_at).getTime() + BOT_HOUR : 0;
  if (nextAt > Date.now()) { alert(`Updates are limited to once an hour per studio. This studio was last updated at ${botClock(BOT.last.requested_at)}${BOT.last.requested_by_name ? ' by ' + BOT.last.requested_by_name.split(' ')[0] : ''}. You can update again at ${botClock(nextAt)}.`); return; }
  b.disabled = true; b.textContent = 'Starting…';
  const { data, error } = await db.functions.invoke('run-bot', { body: { studio_id: mem.studio, what } });
  if (error) {
    let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (_) {}
    alert(/Failed to send|NetworkError|FunctionsFetchError/i.test(msg) ? 'The update button isn\u2019t set up yet (the run-bot function isn\u2019t deployed).' : msg);
    botStatus(); return;
  }
  toast(`Updating ${data.label} for ${data.studio}. It takes a few minutes.`);
  botStatus();
};
$('memBody').onclick = e => {
  const at = s => e.target.closest(s);
  const pb = at('[data-pri]'); if (pb) { const k = pb.dataset.pri; if (k === 'lead') Object.assign(LD, { sort: 'pri', dir: 1 }); else if (k === 'ren') Object.assign(mem, { rsort: 'pri', rdir: 1 }); else Object.assign(mem, { sort: 'pri', dir: 1 }); drawMem(); return; }
  const rs = at('th[data-rsort]'); if (rs) { if (mem.rsort === rs.dataset.rsort) mem.rdir = -(mem.rdir || 1); else { mem.rsort = rs.dataset.rsort; mem.rdir = 1; } drawMem(); return; }
  const th = at('th[data-sort]'); if (th) { if (mem.sort === th.dataset.sort) mem.dir = -mem.dir; else { mem.sort = th.dataset.sort; mem.dir = 1; } drawMem(); return; }
  const qk = at('[data-quick]'); if (qk) { mem.quick = qk.dataset.quick || null; drawMem(); return; }
  const en = at('[data-editnote]'); if (en) { mem.editNote = en.dataset.editnote; drawNew(); return; }
  if (at('.nm')) return;
  if (at('summary') || at('input')) return;
  if (at('a.crlink')) return;   // the name opens ClubReady in a new tab
  const ld = at('[data-lead]'); if (ld) return leadCard(ld.dataset.lead);
  const cx = at('[data-cx]'); if (cx) return cxCard(cx.dataset.cx);
  const tr = at('[data-m]'); if (tr) memCard(tr.dataset.m);
};


$('dlgBody').addEventListener('click', async e => {
  const a = e.target.dataset.act, id = e.target.dataset.id, fail = m => { $('mErr').textContent = m; };
  if (a === 'mSave') {
    const { error } = await db.from('member_notes').upsert({ studio_id: mem.studio, club_id: +id, note: $('mNote').value.trim() || null, assigned_to: $('mAsg').value || null, updated_by: ME.id, updated_at: new Date().toISOString() }, { onConflict: 'studio_id,club_id' });
    if (error) return fail('Could not save. ' + error.message);
    $('dlg').close(); loadMem();
  } else if (a === 'mLog') {
    if (!$('cDate').value) return fail('Pick a date.');
    const { error } = await db.from('member_contacts').insert({ studio_id: mem.studio, club_id: +id, contacted_on: $('cDate').value, method: $('cHow').value, note: $('cWhat').value.trim() || null });
    if (error) return fail('Could not save. ' + error.message);
    $('dlg').close(); loadMem();
  } else if (a === 'upGo') {
    e.target.disabled = true; e.target.textContent = 'Importing...';
    if (imp.data.members) {
      const { error } = await db.rpc('replace_snapshot', { p_studio: mem.studio, p_as_of: imp.asOf || todayStr(), p_store: imp.store, p_rows: buildRows() });
      if (error) { e.target.disabled = false; e.target.textContent = 'Import'; return fail('Import failed. ' + error.message); }
    }
    if (imp.data.leads) {
      const le = await saveLeads();
      if (le) { e.target.disabled = false; e.target.textContent = 'Import'; return fail('Leads import failed. ' + le.message + (/relation|does not exist|schema cache/i.test(le.message) ? ' Run sql/leads.sql in Supabase first.' : '')); }
    }
    if (imp.data.agreements && imp.data.members) {
      const r2 = await db.rpc('replace_new_members', { p_studio: mem.studio, p_rows: imp.newRows });
      if (r2.error) { e.target.disabled = false; e.target.textContent = 'Import'; return fail('New member import failed. ' + r2.error.message); }
    }
    // Per-person contact counts (My performance); never blocks the rest of the import
    if (imp.data.contacts) { const se = await saveStaffContacts().catch(e => e); if (se) console.warn('Staff contact counts not saved:', se.message || se); }
    // Last, so a missing setup here never blocks the member and lead lists
    if (imp.data.cancels) {
      const ce = await saveCx();
      if (ce) { e.target.disabled = false; e.target.textContent = 'Import'; return fail('Cancellations import failed. ' + ce.message + (/relation|does not exist|schema cache/i.test(ce.message) ? ' Run sql/cancels.sql in Supabase first.' : '')); }
    }
    // Fill in the Daily log from these reports. Never blocks the import: the member lists matter more.
    if (canWrite(mem.studio)) { const de = await saveDailyAuto().catch(err => err); if (de) console.warn('Daily numbers were not updated:', de.message || de); }
    // Sessions not logged off, for the Studio Lead task (sql/task_shared.sql). Never blocks the import.
    if (imp.data.bookings && canWrite(mem.studio)) { const so = await saveOpenSessions().catch(err => err); if (so) console.warn('Open sessions were not saved:', so.message || so); }
    $('dlg').close(); loadMem();
  }
});
