function showFatal(msg) {
  let b = document.getElementById('fatal');
  if (!b) { b = document.createElement('div'); b.id = 'fatal'; b.setAttribute('role', 'alert'); b.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99;background:#7a1f1a;color:#fff;padding:.75rem 1rem;font:14px system-ui,sans-serif'; document.body.prepend(b); }
  b.textContent = 'Something went wrong: ' + msg + '. Please screenshot this message and send it to Claude.';
}
window.addEventListener('error', e => { if (!window.__stop && e.message && !/ResizeObserver/.test(e.message)) showFatal(e.message); });
window.addEventListener('unhandledrejection', e => showFatal((e.reason && e.reason.message) || String(e.reason)));
if (typeof supabase === 'undefined') { showFatal('the sign-in library did not load. Check your internet connection or an ad blocker, then refresh'); window.__stop = true; throw new Error('supabase library missing'); }
const SUPABASE_URL = 'https://hhjhsjmgywaoubvahbrr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_YGJo51nSp2xv33-kDbbrNQ_hk8xi6DV';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
// Supabase hands back at most 1,000 rows per request, whatever .limit() asks for. dbAll(() => query) fetches every row,
// 1,000 at a time, and returns { data, error } like a normal query. Give it a function that builds the query (with an order).
async function dbAll(build, max = 50000) {
  const out = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) return { data: out.length ? out : null, error };
    out.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  return { data: out, error: null };
}
let recovering = /type=recovery/.test(location.hash);   // arrived from a password reset email
db.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { recovering = true; showReset(); } });
function showReset() { $('login').hidden = true; $('app').hidden = true; $('reset').hidden = false; }
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TAGS = ['Six studios. One team. Zero stiff necks.','Reach higher today. Then hold it for 30 seconds.','Great teams are flexible. So are we.','Today\u2019s forecast: lots of range of motion.','Stretch your limits, not your lunch break.','Lengthen your day, one member at a time.'];
let locs = [];

async function init() {
  if (recovering) { showReset(); return; }
  const { data: { session } } = await db.auth.getSession();
  if (session) showApp(session.user); else { $('login').hidden = false; $('app').hidden = true; if (/error_code=/.test(location.hash)) $('err').textContent = 'That reset link has expired or was already used. Click Forgot your password to get a new one.'; }
}

$('loginForm').onsubmit = async e => {
  e.preventDefault();
  $('err').textContent = '';
  const { error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('pw').value });
  if (error) {
    $('err').textContent = /confirm/i.test(error.message) ? 'Almost there: check the inbox for that email for a message from Supabase and click the link in it, then come back and sign in.'
      : /invalid login/i.test(error.message) ? 'That email and password do not match. Double check both, or use Forgot your password below.'
      : /rate limit|too many/i.test(error.message) ? 'Too many attempts. Wait a few minutes and try again.'
      : 'Could not sign in: ' + error.message;
    return;
  }
  if (typeof loginExit === 'function') loginExit();   // rings zoom-through into the portal (js/login.js)
  init();
};

$('signout').onclick = async () => { await db.auth.signOut(); $('pw').value = ''; init(); };

async function showApp(user) {
  $('login').hidden = true; $('app').hidden = false;
  let [l, m] = await Promise.all([
    db.from('locations').select('*').order('name'),
    db.from('profiles').select('*').eq('id', user.id).maybeSingle()
  ]);
  // The studio list occasionally comes back empty or errors right after sign-in; try again before giving up
  for (let i = 0; i < 2 && (l.error || !(l.data || []).length); i++) {
    if (l.error) console.warn('Studio list did not load, retrying:', l.error.message);
    await new Promise(r => setTimeout(r, 1500));
    l = await db.from('locations').select('*').order('name');
  }
  locs = (l.data || []).sort((a, b) => /four\s*points/i.test(a.name) - /four\s*points/i.test(b.name));   // Fourpoints last in every list
  const me = await npBoot(m.data);   // new portal preview (js/newview.js); everyone else gets their own profile back
  if (!me) { $('hello').textContent = 'Account not set up'; $('note').textContent = 'Your login has no profile yet. Ask the owner for help.'; return; }
  ME = me;
  ME.locs = me.position === 'regional' ? locs.map(l => String(l.id)) : [me.location_id, ...(me.extra_locations || [])].filter(Boolean).map(String);   // Regional: every studio   // home studio first, then any other studios they work at
  await loadPages(); applyNav();
  $('studioFilter').innerHTML = '<option value="">All studios</option>' + locs.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  route();
  const loc = locs.find(x => x.id === me.location_id);
  $('who').textContent = me.full_name || me.email;
  $('acctAv').textContent = String(me.full_name || me.email || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  if (me.photo_path) db.storage.from('team-photos').createSignedUrl(me.photo_path, 3600).then(({ data }) => { if (data && data.signedUrl) $('acctAv').innerHTML = `<img src="${esc(data.signedUrl)}" alt="">`; });
  $('meta').textContent = posName(posOf(me)) + ' \u2022 ' + (me.role === 'owner' || me.position === 'regional' ? 'All locations' : loc ? loc.name : 'No location yet');
  const h = new Date().getHours(), first = me.full_name ? me.full_name.split(' ')[0] : '';
  $('hello').textContent = (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + first : '');
  const tagEl = $('tag'); if (tagEl) tagEl.textContent = TAGS[Math.floor(Date.now() / 864e5) % TAGS.length];   // tagline removed from the home page
  $('note').hidden = !(me.role !== 'owner' && me.position !== 'regional' && !loc);
  $('note').textContent = 'You have not been assigned to a studio yet. Ask the owner to add you.';
  $('team').hidden = !canPage('people'); $('addPerson').hidden = me.role !== 'owner';
  if (canPage('people')) loadTeam(me);
}

// One Position per person sets their data access and their pages (sql/positions.sql)
const POSITIONS = [['practitioner', 'Practitioner'], ['sales', 'Sales'], ['lead', 'Studio Lead'], ['regional', 'Regional'], ['owner', 'Owner']];
const posOf = p => p.position || (p.role === 'owner' ? 'owner' : p.role === 'manager' ? 'lead' : 'practitioner');
const posName = k => (POSITIONS.find(x => x[0] === k) || [k, k])[1];
function seesList(p) {
  const pos = posOf(p); if (pos === 'owner') return 'Everything';
  const g = (acc.groups || []).find(x => x.position === pos) || (p.page_group && (acc.groups || []).find(x => x.id === p.page_group)), ks = g ? (g.pages || []) : (DEFPAGES[p.role] || DEFPAGES.staff);
  return ['Home'].concat(PAGES.filter(([k]) => ks.includes(k)).map(x => x[1])).join(', ');
}
function posCell(p, canEdit) {
  const pos = posOf(p);
  return `<select class="pos" aria-label="Position for ${esc(p.full_name || p.email)}" ${canEdit ? '' : 'disabled'}>${POSITIONS.map(([k, n]) => `<option value="${k}" ${k === pos ? 'selected' : ''}>${n}</option>`).join('')}</select>${acc.groups ? `<small class="sees">${pos === 'owner' ? 'Sees everything' : 'Sees: ' + esc(seesList(p))}</small>` : ''}`;
}
const agoTxt = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 60 ? 'just now' : m < 1440 ? Math.round(m / 60) + ' hr ago' : Math.round(m / 1440) === 1 ? 'yesterday' : Math.round(m / 1440) < 60 ? Math.round(m / 1440) + ' days ago' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
function signinCell(p) {
  const st = (acc.status || {})[p.id]; if (!st) return '';
  if (!st.confirmed_at) return `<span class="pill warn">Hasn’t confirmed email</span><button class="linkish" data-resend="${esc(p.email)}">Resend email</button>`;
  if (!st.last_sign_in_at) return '<span class="pill ice">Never signed in</span>';
  return `<span class="muted">Active ${agoTxt(st.last_sign_in_at)}</span>`;
}

// Studios: one picker. The first studio ticked is their home studio; any others are studios they also work at.
const stOrder = p => [p.location_id, ...(p.extra_locations || [])].filter(Boolean).map(String);
function stCell(p, canEdit) {
  const pos = posOf(p);
  if (pos === 'owner' || pos === 'regional') return `<span class="muted">All studios</span>`;
  const ord = stOrder(p), nm = id => { const l = locs.find(x => String(x.id) === id); return l ? esc(l.name) : ''; };
  const sum = ord.length ? ord.map((id, i) => nm(id) + (i === 0 && ord.length > 1 ? ' <span class="sthome">home</span>' : '')).join(', ') : '<span class="muted">None</span>';
  if (!canEdit) return sum;
  return `<details class="xloc"><summary>${sum}</summary><div class="xlocbox"><small class="muted">First one ticked is their home studio</small>${locs.map(l => { const i = ord.indexOf(String(l.id)); return `<label><input type="checkbox" class="stx" value="${l.id}" ${i >= 0 ? 'checked' : ''}> ${esc(l.name)}${i === 0 ? ' <span class="sthome">home</span>' : ''}</label>`; }).join('')}</div></details>`;
}

async function loadTeam(me) {
  const isOwner = me.role === 'owner';
  $('teamTitle').textContent = isOwner ? 'Everyone' : 'Your location’s team';
  $('teamNote').textContent = isOwner ? 'Everyone with a portal login. Changes save as soon as you make them.' : 'People at your location.';
  const [pr, gr, ss] = await Promise.all([db.from('profiles').select('*').order('full_name'), isOwner ? db.from('page_groups').select('*').order('name') : Promise.resolve({ data: null }), isOwner ? db.rpc('people_status') : Promise.resolve({ data: null })]);
  const all = pr.data || [], data = all.filter(p => !p.removed_at), gone = isOwner ? all.filter(p => p.removed_at) : [];   // removed people: sql/remove_person.sql
  acc.groups = isOwner && !gr.error ? (gr.data || []) : null; acc.people = all;
  acc.status = !ss.error && Array.isArray(ss.data) ? Object.fromEntries(ss.data.map(x => [x.id, x])) : null;
  $('teamHead').innerHTML = `<th>Name</th><th>Email</th><th>Position</th><th>Studios</th>${isOwner && acc.status ? '<th>Sign-in</th>' : ''}<th class="rowst"></th>`;
  const dis = isOwner ? '' : 'disabled';
  $('rows').innerHTML = (data || []).map(p => {
    const self = p.id === me.id;
    return `<tr data-id="${p.id}">
      <td><input class="n" value="${esc(p.full_name)}" placeholder="Full name" ${dis}></td>
      <td>${esc(p.email)}</td>
      <td class="poscell">${posCell(p, isOwner && !self)}</td>
      <td class="xloccell">${stCell(p, isOwner)}</td>
      ${isOwner && acc.status ? `<td class="sicell">${signinCell(p)}</td>` : ''}<td class="rowst"><span class="status"></span>${isOwner && !self ? `<button class="rm-btn" data-rm="${p.id}" title="Remove from the portal">Remove</button>` : ''}</td></tr>`;
  }).join('') + (gone.length ? `<tr class="rm-head"><td colspan="8"><details><summary>Removed (${gone.length})</summary><div class="rm-list">${gone.map(p => `<div class="rm-row"><span><b>${esc(p.full_name || p.email)}</b> <span class="muted">${esc(p.email || '')} \u2022 removed ${new Date(p.removed_at).toLocaleDateString()}</span></span><button class="quiet" data-restore="${p.id}">Restore</button></div>`).join('')}</div></details></td></tr>` : '') || '<tr><td colspan="7">No one here yet.</td></tr>';
  drawAccess();
}

// Save a row as soon as something changes
async function saveRow(tr) {
  const s = tr.querySelector('.status'), p = acc.people.find(x => x.id === tr.dataset.id); if (!p) return;
  const upd = { full_name: tr.querySelector('.n').value.trim() || null }, ps = tr.querySelector('.pos');
  if (ps && !ps.disabled && ps.value !== posOf(p)) {
    if (ps.value === 'owner' && !confirm(`Make ${upd.full_name || p.email} an owner? Owners see and change everything, including everyone’s pay.`)) { ps.value = posOf(p); return; }
    upd.position = ps.value;
  }
  if (tr._st) { upd.location_id = tr._st[0] || null; upd.extra_locations = tr._st.slice(1); tr._st = null; }
  s.textContent = 'Saving…'; s.className = 'status';
  const { error } = await db.from('profiles').update(upd).eq('id', tr.dataset.id);
  if (error) { s.textContent = 'Could not save'; s.className = 'status bad'; s.title = error.message; return; }
  if (upd.position) { const back = await db.from('profiles').select('role,page_group,position').eq('id', p.id).maybeSingle(); Object.assign(upd, back.data || { role: upd.position === 'owner' ? 'owner' : ['regional', 'lead'].includes(upd.position) ? 'manager' : 'staff' }); }
  Object.assign(p, upd); s.textContent = '✓ Saved'; s.className = 'status ok'; setTimeout(() => { if (s.textContent === '✓ Saved') s.textContent = ''; }, 2500);
  const cell = tr.querySelector('.poscell'); if (cell && upd.position) cell.innerHTML = posCell(p, true);
  const xc = tr.querySelector('.xloccell'); if (xc && (upd.extra_locations || upd.position)) { const open = xc.querySelector('details') && xc.querySelector('details').open; xc.innerHTML = stCell(p, true); if (open) xc.querySelector('details').open = true; }
  drawAccess();
}
$('rows').onchange = e => { const tr = e.target.closest('tr[data-id]'); if (!tr) return;
  if (e.target.matches('.stx')) {   // studios: keep the order they were ticked in, first = home
    const p = acc.people.find(x => x.id === tr.dataset.id), ord = tr._st || stOrder(p), v = String(e.target.value);
    tr._st = e.target.checked ? [...ord.filter(x => x !== v), v] : ord.filter(x => x !== v);
  }
  if (e.target.matches('.n, .pos, .stx')) saveRow(tr); };
$('rows').onclick = async e => {
  const rm = e.target.closest('[data-rm], [data-restore]');
  if (rm) {
    const restore = !!rm.dataset.restore, id = rm.dataset.rm || rm.dataset.restore, p = acc.people.find(x => x.id === id), who = p ? (p.full_name || p.email) : 'this person';
    if (!confirm(restore ? `Restore ${who}? They can sign in again with their old password, with the same role and studio as before.`
      : `Remove ${who} from the portal?\n\nTheir login stops working right away and they're signed out. Their past tasks, time off and performance stay in the records. You can restore them later under "Removed".`)) return;
    rm.disabled = true; rm.textContent = restore ? 'Restoring…' : 'Removing…';
    const { error } = await db.rpc('remove_person', { p_id: id, p_restore: restore });
    if (error) { rm.disabled = false; rm.textContent = restore ? 'Restore' : 'Remove'; alert(/remove_person|schema cache|does not exist/i.test(error.message) ? 'The database is not set up for this yet. Run remove_person.sql in Supabase, then try again.' : 'Could not ' + (restore ? 'restore' : 'remove') + ': ' + error.message); return; }
    GONE = null; return loadTeam(ME);
  }
  const b = e.target.closest('[data-resend]'); if (!b) return;
  b.disabled = true; const { error } = await db.auth.resend({ type: 'signup', email: b.dataset.resend });
  b.textContent = error ? 'Could not send' : 'Sent'; if (error) b.title = error.message;
};

let ME = null, people = [], urls = {}, cur = null;
// Studios someone works at: owners every studio; everyone else their home studio plus any "Also works at" (sql/multi_studio.sql)
function myLoc(id) { return !!ME && (ME.role === 'owner' || ME.position === 'regional' || (id !== null && id !== undefined && (ME.locs || []).includes(String(id)))); }
function myLocs() { return !ME ? [] : ME.role === 'owner' || ME.position === 'regional' ? locs : locs.filter(l => (ME.locs || []).includes(String(l.id))); }

function route() {
  if (NP.on && ME && location.hash === '#leadflow') { if (NP.secs.includes('sales')) { mem.sec = 'sales'; mem.g = 'flow'; } location.hash = NP.secs.includes('sales') ? '#members' : '#dpr'; return; }
  if (ME && location.hash === '#studio' && tstOn()) { location.hash = '#team'; return; }   // one page in the new portal view (js/newteam.js)
  const v = location.hash === '#team' ? 'team' : location.hash === '#calendar' ? 'cal' : location.hash.startsWith('#tasks') ? 'tasks' : location.hash === '#members' ? 'mem' : location.hash === '#timeoff' ? 'off' : location.hash.startsWith('#studio') ? 'studio' : location.hash === '#people' ? 'people' : location.hash === '#performance' || location.hash === '#leadflow' || location.hash === '#myperf' ? 'perf' : location.hash === '#supplies' ? 'sup' : location.hash === '#dpr' || location.hash === '#enter' ? 'dpr' : location.hash === '#leadership' ? 'hr' : location.hash === '#payroll' ? 'pay' : location.hash === '#library' ? 'lib' : location.hash === '#financials' ? 'fin' : location.hash === '#socials' ? 'soc' : 'home';
  const PK = { lib: 'library', soc: 'socials', team: 'team', cal: 'calendar', tasks: 'tasks', mem: 'members', off: 'timeoff', studio: 'studio', people: 'people', perf: 'performance', sup: 'supplies', dpr: 'dpr', hr: 'leadership', pay: 'payroll' };
  if (ME && PK[v] && !canPage(PK[v])) { location.hash = v === 'dpr' && canPage('performance') ? '#performance' : '#home'; return; }   // Performance opens for people without the daily numbers too (Sales)
  $('homeView').hidden = v !== 'home'; $('teamView').hidden = v !== 'team'; $('calView').hidden = v !== 'cal'; $('taskView').hidden = v !== 'tasks'; $('memView').hidden = v !== 'mem'; $('toView').hidden = v !== 'off'; $('studioView').hidden = v !== 'studio'; $('peopleView').hidden = v !== 'people'; $('repView').hidden = v !== 'perf' && v !== 'dpr'; $('supView').hidden = v !== 'sup'; $('hrView').hidden = v !== 'hr'; $('payView').hidden = v !== 'pay'; $('libView').hidden = v !== 'lib'; $('finView').hidden = v !== 'fin'; $('soView').hidden = v !== 'soc';
  if (v === 'dpr') { if (location.hash === '#enter') REP.sub = 'enter'; else if (REP.sub !== 'weekly' && REP.sub !== 'monthly') REP.sub = 'dpr'; } else if (v === 'perf' && location.hash === '#leadflow') REP.sub = 'flow'; else if (v === 'perf' && location.hash === '#myperf') REP.sub = 'mine'; else if (v === 'perf' && (REP.sub === 'mine' || REP.sub === 'dpr' || REP.sub === 'weekly' || REP.sub === 'monthly' || REP.sub === 'enter' || (REP.sub === 'score' && !REP.sheet))) REP.sub = canPage('dpr') ? 'monthly' : 'score';   // Monthly opens the Weekly-style review; the sheet view only when asked for
  $('navTasks').classList.toggle('on', v === 'tasks'); $('navMem').classList.toggle('on', v === 'mem'); $('navOff').classList.toggle('on', v === 'off'); $('navStudio').classList.toggle('on', v === 'studio'); $('navPeople').classList.toggle('on', v === 'people'); $('navSup').classList.toggle('on', v === 'sup'); $('navHr').classList.toggle('on', v === 'hr'); $('navPay').classList.toggle('on', v === 'pay'); $('navLib').classList.toggle('on', v === 'lib'); $('navFin').classList.toggle('on', v === 'fin'); $('navSoc').classList.toggle('on', v === 'soc');
  $('navRep').classList.toggle('on', v === 'perf' || v === 'dpr');
  $('navAdminBtn').classList.toggle('on', ['hr', 'pay', 'fin', 'soc', 'people', 'sup', 'team', 'studio', 'off'].includes(v));   // pages inside More
  $('navHome').classList.toggle('on', v === 'home'); $('navTeam').classList.toggle('on', v === 'team' || (v === 'studio' && tstOn())); $('navCal').classList.toggle('on', v === 'cal');
  if (v === 'team' && ME) { loadPeople(); tstLoad(); }
  if (v === 'cal' && ME) loadCal();
  if (v === 'tasks' && ME) { const id = location.hash.split('/')[1]; tk.uid = id || ME.id; if (id) tk.tab = 'mine'; loadTasks(); }
  if (v === 'mem' && ME) loadMem();
  if (v === 'off' && ME) loadTimeOff();
  if (ME && v !== 'off') timeOffBadge();
  if (ME) suppliesBadge();
  if (v === 'home' && ME) loadHome();
  if ((v === 'perf' || v === 'dpr') && ME) drawRepTabs();
  if (v === 'sup' && ME) loadSupplies();
  if (v === 'lib' && ME) loadLibrary();

  if (v === 'hr' && ME) loadHr();
  if (v === 'pay' && ME) loadPayroll();
  if (v === 'fin' && ME) loadFin();
  if (v === 'soc' && ME) loadSocials();
  if (v === 'studio' && ME) loadStudio(location.hash.split('/')[1] || null);
}
addEventListener('hashchange', route);

const studio = id => (locs.find(x => x.id === id) || {}).name || 'No studio yet';
const photo = p => urls[p.photo_path] ? `<img src="${esc(urls[p.photo_path])}" alt="">` : esc((p.full_name || '?').trim()[0].toUpperCase());

let teamX = { offs: [], pos: [], posNames: {}, ws: null };
// Usual work days (1 = Mon ... 7 = Sun); used by Tasks so scores only count days someone works
const WDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const workDaysOf = id => (teamX.ws && teamX.ws[id]) || [1, 2, 3, 4, 5, 6, 7];
const workDaysText = id => { const d = workDaysOf(id); return d.length === 7 ? 'Every day' : d.length ? d.map(x => WDAYS[x - 1]).join(', ') : 'No set days'; };
// People removed from the portal (sql/remove_person.sql). The team list keeps them because payroll and past time off match names from it, so pages that show the current team leave them out here.
// Everyone gets the list from sql/removed_people.sql; before that has been run, owners still get it from their own access
let GONE = null;
async function goneIds() {
  if (GONE && Date.now() - GONE.at < 60000) return GONE.ids;
  let ids = []; const r = await db.rpc('removed_people');
  if (!r.error && Array.isArray(r.data)) ids = r.data; else { const q = await db.from('profiles').select('id,removed_at').not('removed_at', 'is', null); ids = (q.data || []).filter(p => p.removed_at).map(p => p.id); }
  GONE = { at: Date.now(), ids: new Set(ids) }; return GONE.ids;
}
const stillHere = async rows => { const g = await goneIds(); return (rows || []).filter(p => !g.has(p.id)); };

async function loadPeople() {
  const td = todayStr();
  const [{ data }, o, pp, ps, ws] = await Promise.all([db.from('team_directory').select('*').order('full_name'), db.from('time_off_calendar').select('*').gte('end_date', td).order('start_date'), db.from('profile_positions').select('*'), db.from('positions').select('id,name'), db.from('work_schedules').select('user_id,days')]);
  people = (await stillHere(data)).filter(p => !/\bbot\b/i.test(p.full_name || '')); urls = {};
  // Who's an owner or a studio lead (for the Leadership group and putting leads first)
  if (!people.some(p => p.role)) { const ap = await db.from('time_off_approvers').select('id,role'); (ap.data || []).forEach(a => { const p = people.find(x => x.id === a.id); if (p) p.role = a.role; }); }
  teamX = { offs: o.data || [], pos: pp.data || [], posNames: Object.fromEntries((ps.data || []).map(x => [x.id, x.name])),
    ws: ws.error ? null : Object.fromEntries((ws.data || []).map(x => [x.user_id, x.days || []])) };
  const paths = people.map(p => p.photo_path).filter(Boolean);
  if (paths.length) {
    const { data: s } = await db.storage.from('team-photos').createSignedUrls(paths, 3600);
    (s || []).forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
  }
  renderPeople();
}

// ----- Team page helpers -----
const fmtPhone = v => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (v || ''); };
const telOf = v => String(v || '').replace(/[^\d+]/g, '');
const AVA = ['#2f5f8f', '#0f8a5f', '#b0683a', '#7a4fb3', '#a5321f', '#3d7a8a', '#8a6d1f'];
const avaColor = id => AVA[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % AVA.length];
const initials = p => (p.full_name || '?').trim().split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const avatar = (p, cls) => urls[p.photo_path] ? `<span class="tava ${cls || ''}"><img src="${esc(urls[p.photo_path])}" alt=""></span>` : `<span class="tava ${cls || ''}" style="background:${avaColor(p.id)}">${esc(initials(p))}</span>`;
const wd = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { weekday: 'short' });
// Out today / out soon / birthday this week, for the little badges on each card
function teamBadges(p) {
  const td = todayStr(), wk = ymd(new Date(Date.now() + 6 * DAY)), out = [];
  const o = teamX.offs.find(x => x.user_id === p.id && x.start_date <= td && x.end_date >= td);
  if (o) out.push(`<span class="tbadge out">Out${o.end_date > td ? ' until ' + fmt(o.end_date) : ' today'}${o.status === 'pending' ? ' (pending)' : ''}</span>`);
  else { const n = teamX.offs.find(x => x.user_id === p.id && x.start_date > td && x.start_date <= wk); if (n) out.push(`<span class="tbadge tsoon">Out ${wd(n.start_date)}${n.end_date !== n.start_date ? '–' + wd(n.end_date) : ''}${n.status === 'pending' ? ' (pending)' : ''}</span>`); }
  if (p.start_date) { for (let i = 0; i < 7; i++) { const d = ymd(new Date(Date.now() + i * DAY)), yrs = +d.slice(0, 4) - +p.start_date.slice(0, 4);
    if (yrs > 0 && d.slice(5) === p.start_date.slice(5)) { out.push(`<span class="tbadge anniv">🎉 ${yrs} yr${yrs > 1 ? 's' : ''} ${i === 0 ? 'today' : i === 1 ? 'tomorrow' : wd(d)}</span>`); break; } } }
  if (p.birthday) { for (let i = 0; i < 7; i++) { const d = ymd(new Date(Date.now() + i * DAY)); if (d.slice(5) === p.birthday.slice(5)) { out.push(`<span class="tbadge bday">🎂 Birthday ${i === 0 ? 'today' : i === 1 ? 'tomorrow' : wd(d)}</span>`); break; } } }
  return out.join('');
}
const missing = p => [!p.photo_path && 'a photo', !p.job_title && 'your title', !p.bio && 'a short bio', !p.birthday && 'your birthday', !p.phone && 'your phone'].filter(Boolean);

function renderPeople() {
  const f = $('studioFilter').value, q = ($('teamFind').value || '').toLowerCase().trim();
  const list = people.filter(p => (!f || p.location_id === f) && (!q || [p.full_name, p.job_title, studio(p.location_id)].join(' ').toLowerCase().includes(q)));
  const isOwner = p => p.role === 'owner', isLead = p => !isOwner(p) && (p.role === 'manager' || /\blead\b|\bgm\b|general manager|studio manager/i.test(p.job_title || ''));   // manager access, or Lead / GM in their title (not e.g. "Social Media Manager")
  const card = (p, lead) => `<div class="tcard" data-id="${p.id}" tabindex="0" role="button" aria-label="Open ${esc(p.full_name)}">
      ${avatar(p)}
      <div class="tinfo"><b>${esc(p.full_name)}</b><span>${esc(p.job_title || '')}${isOwner(p) && p.location_id ? (p.job_title ? ' • ' : '') + esc(studio(p.location_id)) : ''}</span>${teamBadges(p) ? `<div class="tbadges">${teamBadges(p)}</div>` : ''}</div>
      <div class="tacts">${p.phone ? `<a class="tic" href="tel:${esc(telOf(p.phone))}" title="Call ${esc(fmtPhone(p.phone))}" aria-label="Call">☎</a><a class="tic" href="sms:${esc(telOf(p.phone))}" title="Text" aria-label="Text">💬</a>` : ''}${p.email ? `<a class="tic" href="mailto:${esc(p.email)}" title="${esc(p.email)}" aria-label="Email">✉</a>` : ''}</div>
    </div>`;
  const leadsFirst = ps => ps.slice().sort((a, b) => isLead(b) - isLead(a));   // the list is already A-Z
  const owners = list.filter(isOwner), rest = list.filter(p => !isOwner(p));
  const groups = (owners.length && !f ? [['Leadership', owners]] : []).concat(locs.map(l => [l.name, leadsFirst((f ? list : rest).filter(p => p.location_id === l.id))]))
    .concat([['No studio yet', rest.filter(p => !p.location_id || !locs.some(l => l.id === p.location_id))]]).filter(g => g[1].length);
  // New portal view: no button that's always there. Finish your card shows until it's done or they hide it; later they tap their own name, or My profile in the account menu.
  $('editMine').hidden = NP.on;
  const me = people.find(p => p.id === ME.id), need = me && !(NP.on && cardHid()) ? missing(me) : [];
  $('teamNudge').innerHTML = need.length ? `<div class="tnudge"><span>${avatar(me, 'sm')}<span><b>Finish your card.</b> Add ${need.length > 1 ? need.slice(0, -1).join(', ') + ' and ' + need.slice(-1) : need[0]} so the team gets to know you.</span></span>${NP.on ? '<span class="tnbtns"><button class="sm" data-editme="1">Finish it</button><button class="sm quiet" data-hidecard="1">Hide this</button></span>' : '<button class="sm" data-editme="1">Edit my card</button>'}</div>` : '';
  $('people').className = 'tgroups';
  if (tstOn()) { $('people').innerHTML = tstDraw(list, leadsFirst, !!(f || q)); if (!f && !q) loadStudioPhotos(); return; }   // new portal view (js/newteam.js)
  $('people').innerHTML = groups.map(([name, ps]) => `<section class="tgroup${name === 'No studio yet' ? ' nostudio' : ''}"><h3>${esc(name)} <span class="hcount">${ps.length}</span>${name === 'No studio yet' && ME.role === 'owner' ? ' <a class="tfix" href="#people">Assign studios in People →</a>' : ''}</h3><div class="tgrid">${ps.map(p => card(p, name !== 'Leadership' && isLead(p))).join('')}</div></section>`).join('')
    || `<p class="lead">${q ? 'No one matches that search.' : 'No one here yet. Names are added by the owner.'}</p>`;
}
$('teamFind').oninput = renderPeople;
const cardHid = () => { try { return !!localStorage.getItem('cardhide-' + ME.id); } catch (e) { return false; } };
$('teamNudge').onclick = e => { if (e.target.closest('[data-hidecard]')) { try { localStorage.setItem('cardhide-' + ME.id, '1'); } catch (x) {} $('teamNudge').innerHTML = ''; return; } if (e.target.closest('[data-editme]')) $('editMine').click(); };
$('studioFilter').onchange = renderPeople;
$('people').onclick = e => { if (e.target.closest('.tic')) return; const b = e.target.closest('.person, .tcard, .tprow'); if (b) openCard(b.dataset.id); };
$('people').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.tcard, .tprow')) { e.preventDefault(); openCard(e.target.dataset.id); } };
// Account menu → My profile: open your own team card
$('myProfileBtn').onclick = async () => { if (!people.find(p => p.id === ME.id)) await loadPeople(); if (people.find(p => p.id === ME.id)) openCard(ME.id, false); else alert('Ask the owner to add your name first.'); };
$('editMine').onclick = () => {
  if (!people.find(p => p.id === ME.id)) { alert('Ask the owner to add your name first, then you can edit your card.'); return; }
  openCard(ME.id, true);
};

function openCard(id, edit) {
  const p = people.find(x => x.id === id); if (!p) return;
  cur = id;
  const canEdit = ME && (ME.id === id || ME.role === 'owner');
  const sub = `<p class="lead" style="margin:.25rem 0 1rem">${esc([p.job_title, studio(p.location_id)].filter(Boolean).join(' \u2022 '))}</p>`;
  const yrs = d => { const a = new Date(d + 'T00:00'), b = new Date(); let y = b.getFullYear() - a.getFullYear(); if (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate())) y--; return y; };
  const bday = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const since = p.start_date ? new Date(p.start_date + 'T00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) + (yrs(p.start_date) > 0 ? ' (' + yrs(p.start_date) + ' yr' + (yrs(p.start_date) === 1 ? '' : 's') + ')' : '') : '';
  const facts = [p.birthday ? ['Birthday', bday(p.birthday)] : null, since ? ['Here since', since] : null,
    (teamX.pos.filter(x => x.user_id === id).map(x => teamX.posNames[x.position_id]).filter(Boolean).join(', ') || null) && ['Task sets', teamX.pos.filter(x => x.user_id === id).map(x => teamX.posNames[x.position_id]).filter(Boolean).join(', ')],
    (() => { const o = teamX.offs.find(x => x.user_id === id); return o ? ['Next time off', fmt(o.start_date) + (o.end_date !== o.start_date ? ' \u2013 ' + fmt(o.end_date) : '') + (o.status === 'pending' ? ' (pending)' : '')] : null; })()].filter(Boolean);
  $('dlgBody').innerHTML = edit
    ? `<h2>${esc(p.full_name)}</h2>${sub}
       <label>Photo <input type="file" id="fPhoto" accept="image/*"></label>
       <label>Job title <input id="fTitle" value="${esc(p.job_title)}" maxlength="80"></label>
       <div class="grid2"><label>Phone <input id="fPhone" type="tel" value="${esc(p.phone)}" maxlength="30"></label>
       <label>Birthday <input id="fBday" type="date" value="${esc(p.birthday)}"></label>
       <label>Start date <input id="fStart" type="date" value="${esc(p.start_date)}"></label></div>
       <label>Bio <textarea id="fBio" maxlength="1000" placeholder="Where you're from, what you love about stretching, a fun fact...">${esc(p.bio)}</textarea></label>
       <div id="fErr" role="alert" style="color:var(--danger)"></div>
       <div class="acts"><button id="fSave">Save</button><button class="quiet" id="fCancel">Cancel</button></div>`
    : `<div class="tprof">${urls[p.photo_path] ? `<div class="tprof-ph"><img src="${esc(urls[p.photo_path])}" alt=""></div>` : `<div class="tprof-ph" style="background:${avaColor(p.id)}">${esc(initials(p))}</div>`}
       <div><h2 tabindex="-1" autofocus>${esc(p.full_name)}</h2>${sub.replace('margin:.25rem 0 1rem', 'margin:.2rem 0 .6rem')}${teamBadges(p) ? `<div class="tbadges">${teamBadges(p)}</div>` : ''}
       <div class="tbtns">${p.phone ? `<a class="tbtn" href="tel:${esc(telOf(p.phone))}">\u260E ${esc(fmtPhone(p.phone))}</a><a class="tbtn" href="sms:${esc(telOf(p.phone))}">\uD83D\uDCAC Text</a>` : ''}${p.email ? `<a class="tbtn" href="mailto:${esc(p.email)}">\u2709 Email</a>` : ''}</div></div></div>
       ${facts.length ? `<dl class="tfacts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
       ${teamX.ws ? (ME.role === 'owner'
         ? `<div class="twork"><b>Works</b><span class="twdays" role="group" aria-label="Work days">${WDAYS.map((d, i) => `<button type="button" class="twday${workDaysOf(id).includes(i + 1) ? ' on' : ''}" data-wday="${i + 1}" aria-pressed="${workDaysOf(id).includes(i + 1)}">${d}</button>`).join('')}</span><small class="muted">Tasks only count on these days.</small></div>`
         : `<dl class="tfacts"><dt>Works</dt><dd>${esc(workDaysText(id))}</dd></dl>`) : ''}
       <p class="tbio">${p.bio ? esc(p.bio) : `<span class="muted">${ME.id === id ? 'No bio yet. Tap Edit to add a little about you.' : 'No bio yet.'}</span>`}</p>
       <div class="acts">${canEdit ? '<button id="fEdit">Edit</button>' : ''}${(ME.id === id || ME.role === 'owner' || (ME.role === 'manager' && myLoc(p.location_id))) ? `<button class="quiet" data-tasks="${id}">View tasks</button>` : ''}<button class="quiet" id="fClose">Close</button></div>`;
  if (!$('dlg').open) $('dlg').showModal();
}

function square(file) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height), c = document.createElement('canvas');
      c.width = c.height = 480;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 480, 480);
      URL.revokeObjectURL(img.src);
      c.toBlob(b => b ? ok(b) : no(new Error('Photo failed')), 'image/jpeg', .85);
    };
    img.onerror = () => no(new Error('That photo could not be read. Try a JPG or PNG.'));
    img.src = URL.createObjectURL(file);
  });
}

$('dlgBody').onclick = async e => {
  const id = e.target.id, wb = e.target.closest('[data-wday]');
  if (wb && ME.role === 'owner') {   // toggle a work day for this person
    const d = +wb.dataset.wday, cur0 = workDaysOf(cur), on = !cur0.includes(d);
    const days = (on ? [...cur0, d] : cur0.filter(x => x !== d)).sort();
    wb.disabled = true;
    const { error } = await db.from('work_schedules').upsert({ user_id: cur, days, updated_at: new Date().toISOString() });
    wb.disabled = false;
    if (error) { alert('Could not save that. ' + error.message); return; }
    teamX.ws[cur] = days; if (typeof sched !== 'undefined' && sched) sched[cur] = days;
    wb.classList.toggle('on', on); wb.setAttribute('aria-pressed', String(on)); toast('Work days saved');
    return;
  }
  if (id === 'fClose') $('dlg').close();
  else if (id === 'fEdit') openCard(cur, true);
  else if (id === 'fCancel') openCard(cur);
  else if (id === 'fSave') {
    $('fSave').disabled = true; $('fErr').textContent = '';
    try {
      let path = null; const file = $('fPhoto').files[0];
      if (file) {
        const blob = await square(file);
        path = `${cur}/${Date.now()}.jpg`;
        const { error } = await db.storage.from('team-photos').upload(path, blob, { contentType: 'image/jpeg' });
        if (error) throw error;
      }
      const { error } = await db.rpc('update_profile_card', { p_id: cur, p_title: $('fTitle').value, p_phone: $('fPhone').value, p_birthday: $('fBday').value || null, p_start_date: $('fStart').value || null, p_bio: $('fBio').value, p_photo_path: path });
      if (error) throw error;
      await loadPeople(); openCard(cur);
    } catch (err) { $('fErr').textContent = 'Could not save. ' + (err.message || ''); $('fSave').disabled = false; }
  }
};

// Small message above the tab bar, with an optional Undo
function toast(msg, undo) {
  let el = $('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  clearTimeout(el._t);
  el.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button type="button">Undo</button>' : '');
  if (undo) el.querySelector('button').onclick = () => { el.classList.remove('show'); undo(); };
  el.classList.add('show');
  el._t = setTimeout(() => el.classList.remove('show'), undo ? 6000 : 2200);
}

// Pop-up cards close when you click outside them. If you've typed something, it asks first so nothing is lost.
// (Only counts when the click starts and ends outside, so selecting text and dragging out doesn't close it.)
(() => {
  const d = $('dlg'); let downOut = false, dirty = false;
  const outside = e => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  d.addEventListener('mousedown', e => { downOut = e.target === d && outside(e); });
  d.addEventListener('input', () => { dirty = true; });
  d.addEventListener('close', () => { dirty = false; });
  new MutationObserver(() => { dirty = false; }).observe($('dlgBody'), { childList: true });   // new card content = nothing unsaved yet
  d.addEventListener('click', e => {
    if (!(downOut && e.target === d && outside(e))) return;
    downOut = false;
    if (dirty && !confirm('Close without saving your changes?')) return;
    d.close();
  });
})();
