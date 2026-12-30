// ---------- New portal view (PREVIEW: owners in feature_preview only, see sql/member_book.sql) ----------
// Shows the portal the way one of the staff would see it with the two new pages: practitioners get My members, sales gets
// Sales pipeline, studio leads get both. The old Members tabs and the owner pages are hidden. Turn it on from the account menu;
// it stays on (on this device) until Back to my portal is pressed.
// Nothing real is saved while it's on: only the preview pages (My members, Sales pipeline) can save, everything else is refused.
const NP = { can: false, on: false, real: null, people: [], who: null, pages: [], secs: [] };
const NP_NONE = '00000000-0000-0000-0000-000000000000';   // stand-in for a studio's sales person until someone is set as Sales
const npGet = () => { try { return localStorage.getItem('npWho') || ''; } catch (_) { return ''; } };
const npGo = v => { try { v ? localStorage.setItem('npWho', v) : localStorage.removeItem('npWho'); } catch (_) {} location.hash = '#home'; location.reload(); };
// Database calls that only read, plus the preview pages' own saves
const NP_OK = new Set(['is_finance_viewer', 'my_pages', 'task_overview', 'task_scores', 'time_off_to_act', 'studio_util', 'member_staff', 'can_use_my_members', 'can_use_sales', 'assign_members', 'set_member_labels', 'member_update', 'sales_assign', 'sales_update']);

// Called once at sign-in with the real profile. Returns the profile the portal should use.
async function npBoot(me) {
  if (!me || me.role !== 'owner') return me;
  try {
    const { data, error } = await db.rpc('can_use_my_members'); NP.can = !error && data === true;
    $('npBtn').hidden = !NP.can;
    if (!NP.can || !npGet()) return me;
    const [p, g] = await Promise.all([db.from('profiles').select('*').order('full_name'), db.from('page_groups').select('*')]);
    if (p.error || !p.data) return me;
    const real = p.data.filter(x => !x.removed_at && x.location_id && x.role !== 'owner' && !/\bbot\b/i.test(x.full_name || '') && ['practitioner', 'sales', 'lead'].includes(posOf(x)));
    const fake = locs.filter(l => !real.some(x => posOf(x) === 'sales' && [x.location_id, ...(x.extra_locations || [])].map(String).includes(String(l.id))))
      .map(l => ({ key: 'sales:' + l.id, id: NP_NONE, full_name: 'Sales person', role: 'staff', position: 'sales', location_id: l.id, extra_locations: [] }));
    NP.people = [{ ...me, key: 'me' }, ...real.map(x => ({ ...x, key: x.id })), ...fake]; if (!NP.people.length) return me;
    const who = NP.people.find(x => x.key === npGet()) || NP.people[0], pos = posOf(who);
    const grp = (g.data || []).find(x => x.position === pos) || (who.page_group && (g.data || []).find(x => x.id === who.page_group));
    NP.real = me; NP.who = who; NP.pages = [...new Set([...(grp ? grp.pages || [] : DEFPAGES[who.role] || DEFPAGES.staff), 'members'])];
    NP.secs = pos === 'lead' || pos === 'owner' ? ['mine', 'sales'] : pos === 'sales' ? ['sales'] : ['mine'];
    NP.on = true; if (npSelf()) DL.all = true; else npGuard(); npBar();
    return { ...who };
  } catch (e) { console.warn('New portal view:', e); NP.on = false; return me; }
}
const npSelf = () => NP.on && NP.who.key === 'me';   // the new portal as yourself: your own pages, and everything saves
const npStaff = () => NP.on && NP.who.role === 'staff';
const npSec = s => NP.secs.includes(s) ? s : s === 'lead' && NP.secs.includes('sales') ? 'sales' : NP.secs[0];   // links to the old tabs open the new page instead

// Refuse every save that would land in someone's real records
function npGuard() {
  const no = () => { const m = `Nothing is saved while you’re looking as ${NP.who.id === NP_NONE ? 'a sales person' : NP.who.full_name || 'someone else'}.`; toast(m); return { data: null, error: { message: m }, count: null }; };
  const stop = () => { let r; const q = new Proxy(function () {}, { get: (_, k) => k === 'then' ? (ok, bad) => Promise.resolve(r = r || no()).then(ok, bad) : () => q }); return q; };
  const from = db.from.bind(db), rpc = db.rpc.bind(db), store = db.storage;
  db.from = t => new Proxy(from(t), { get: (o, k) => ['insert', 'update', 'upsert', 'delete'].includes(k) ? stop : typeof o[k] === 'function' ? o[k].bind(o) : o[k] });
  db.rpc = (n, ...a) => NP_OK.has(n) ? rpc(n, ...a) : stop();
  Object.defineProperty(db, 'functions', { configurable: true, value: { invoke: async () => no() } });
  Object.defineProperty(db, 'storage', { configurable: true, value: { from: b => { const s = store.from(b); return new Proxy(s, { get: (o, k) => ['upload', 'remove', 'move', 'copy', 'update'].includes(k) ? async () => no() : typeof o[k] === 'function' ? o[k].bind(o) : o[k] }); } } });
}

function npBar() {
  const w = NP.who, pos = posOf(w), c = document.documentElement.classList; c.add('np', 'np-' + pos);
  $('npBtn').hidden = true; $('pwBtn').hidden = !npSelf();
  const at = l => NP.people.filter(p => String(p.location_id) === String(l.id)).sort((a, b) => ['lead', 'sales', 'practitioner'].indexOf(posOf(a)) - ['lead', 'sales', 'practitioner'].indexOf(posOf(b)));
  $('npBar').innerHTML = `<b>New portal</b><label>See it as <select id="npWho"><option value="me" ${npSelf() ? 'selected' : ''}>Yourself • ${posName(posOf(NP.real))}</option>${locs.map(l => at(l).length ? `<optgroup label="${esc(l.name)}">${at(l).map(p => `<option value="${esc(p.key)}" ${p.key === w.key ? 'selected' : ''}>${p.id === NP_NONE ? 'Sales (nobody yet)' : `${esc(p.full_name || p.email)} • ${posName(posOf(p))}`}</option>`).join('')}</optgroup>` : '').join('')}</select></label>
    <button type="button" class="sm" id="npExit">Back to my portal</button><small>${npSelf() ? 'Only you can see this. You’re yourself here, so everything you do saves.' : 'Only you can see this. The two new pages save what you do. Everything else is look only.'}</small>`;
  $('npBar').hidden = false;
  $('npWho').onchange = e => npGo(e.target.value); $('npExit').onclick = () => npGo('');
  // Performance: My performance comes first and is what the menu opens
  const rt = $('repTabs'); ['mine', 'dpr', 'weekly', 'monthly', 'projection', 'master', 'compare', 'flow', 'enter'].forEach(k => rt.appendChild(rt.querySelector(`[data-t="${k}"]`)));
  $('navRep').setAttribute('href', npSelf() ? '#dpr' : '#myperf');
  // One top row on Performance: title, tabs, then that page's own drop-downs and switches
  const head = document.createElement('div'); head.className = 'nphead'; head.innerHTML = '<h2 id="npTitle">Performance</h2>'; rt.before(head); head.append(rt, $('mpBar')); head.insertAdjacentHTML('beforeend', '<div id="npDl"></div><div id="npGp"></div><div id="npPf"></div>'); $('npPf').append($('pfNetSeg'), $('pfMonth')); document.querySelector('#repView > h2').remove();
  npSide('navRep', rt, [...rt.children]); if (NP.secs.length > 1) npSide('navMem', $('memTabs'), [$('mbTab'), $('spTab')]);
  npFly();
  $('memBody').after($('repFlow'));   // the Lead flow graph moves to Sales pipeline (js/salespipe.js)
  // The menu item is named after the one page they have
  const n = $('navMem'), t = [...n.childNodes].find(x => x.nodeType === 3), nm = pos === 'sales' ? 'Sales pipeline' : pos === 'lead' || pos === 'owner' ? 'Members & sales' : 'My members', h = document.querySelector('#memView h1, #memView h2');
  if (t) t.textContent = nm; if (h) h.textContent = nm;
}
// What the top row shows depends on the tab that's open
function npPerfHead() { if (!$('npDl')) return; const dl = ['dpr', 'weekly', 'monthly', 'enter'].includes(REP.sub) && canPage('dpr'); const goal = REP.sub === 'projection'; $('mpBar').hidden = REP.sub !== 'mine'; $('npDl').hidden = !dl; $('npGp').hidden = !goal; $('npPf').hidden = !['master', 'compare', 'score'].includes(REP.sub); if (!dl && !goal) $('npTitle').textContent = 'Performance'; }
// Side menu (computers): a page's tabs sit under its menu item while it's open. They copy the real tabs, which phones and tablets still show.
// With the menu collapsed, pointing at an icon opens them beside it (npFly).
function npSide(id, tabs, list) {
  const box = document.createElement('div'); box.className = 'navsub'; box.setAttribute('role', 'group'); $(id).after(box);
  const draw = () => { box.hidden = !$(id).classList.contains('on'); box.innerHTML = list.map((b, i) => b.hidden ? '' : `<button type="button" data-i="${i}" class="${b.classList.contains('on') ? 'on' : ''}" ${b.classList.contains('on') ? 'aria-current="page"' : ''}>${esc(b.textContent)}</button>`).join(''); };
  box.onclick = e => { const b = e.target.closest('[data-i]'); if (b) list[+b.dataset.i].click(); };
  NP.menus[id] = () => list.map((b, i) => ({ b, i, t: b.textContent, on: $(id).classList.contains('on') && b.classList.contains('on'), hide: id === 'navRep' && b.hidden }));
  const o = new MutationObserver(draw); o.observe(tabs, { subtree: true, attributes: true, childList: true, characterData: true }); o.observe($(id), { attributes: true, attributeFilter: ['class'] }); draw();
}
// Collapsed menu: point at (or tab to) an icon and its name shows beside it, with that page's tabs under it when it has any
NP.menus = {};
function npFly() {
  const f = document.createElement('div'); f.id = 'npFly'; f.hidden = true; document.body.appendChild(f); let id = '', t = 0;
  const shut = () => { f.hidden = true; id = ''; }, later = () => { clearTimeout(t); t = setTimeout(shut, 220); }, small = () => document.documentElement.classList.contains('sbmin') && innerWidth >= 1100;
  const open = a => {
    clearTimeout(t); if (!small()) return shut(); if (a.id === id && !f.hidden) return; id = a.id;
    if (id === 'navRep') updateRepTabs();
    const nm = [...a.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim(), L = NP.menus[id] ? NP.menus[id]().filter(x => !x.hide) : [];
    f.innerHTML = `<b>${esc(nm)}</b>` + L.map(x => `<button type="button" data-i="${x.i}" class="${x.on ? 'on' : ''}">${esc(x.t)}</button>`).join(''); f.classList.toggle('has', !!L.length); f.hidden = false;
    const r = a.getBoundingClientRect(); f.style.left = r.right + 10 + 'px'; f.style.top = Math.max(8, Math.min(L.length ? r.top - 6 : r.top + r.height / 2 - f.offsetHeight / 2, innerHeight - f.offsetHeight - 8)) + 'px';
  };
  const link = e => e.target.closest && e.target.closest('#topnav a');
  $('topnav').addEventListener('mouseover', e => { const a = link(e); if (a) open(a); }); $('topnav').addEventListener('mouseleave', later);
  $('topnav').addEventListener('focusin', e => { const a = link(e); if (a && a.matches(':focus-visible')) open(a); });
  $('topnav').addEventListener('keydown', e => { if (e.key === 'ArrowRight' && !f.hidden) { const b = f.querySelector('button'); if (b) { e.preventDefault(); b.focus(); } } });
  $('topnav').addEventListener('scroll', shut);
  f.addEventListener('mouseenter', () => clearTimeout(t)); f.addEventListener('mouseleave', later); f.addEventListener('focusout', e => { if (!f.contains(e.relatedTarget)) later(); });
  f.addEventListener('keydown', e => { const B = [...f.querySelectorAll('button')], i = B.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); B[(i + d + B.length) % B.length].focus(); } else if (e.key === 'Escape' || e.key === 'ArrowLeft') { const a = $(id); shut(); if (a) a.focus(); } });
  f.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const x = NP.menus[id]()[+b.dataset.i], m = id; shut();
    if (m === 'navMem' && !$('navMem').classList.contains('on')) { mem.sec = x.b.dataset.sec; mem.g = SUBS[mem.sec][0][0]; location.hash = '#members'; } else x.b.click(); };
}
$('npBtn').onclick = () => npGo('start');

// My page: how many people they should reach out to today, opening their page
async function npTile() {
  const box = $('nlTile'); if (!npStaff() || !box) return;
  try {
    await loadMem(); let n, t, s;
    if (NP.secs[0] === 'sales') { const all = spAll().filter(x => !x.b.stopped), own = spTeam().some(p => p.id === ME.id); n = Object.values(spToday(own ? all.filter(x => x.owner === ME.id) : all)).reduce((a, L) => a + L.length, 0); t = 'To reach out to today'; s = 'open your sales pipeline'; }
    else { const mine = mbAll().filter(x => x.owner === ME.id); n = mine.filter(x => x.p >= 4).length; t = `Member${n === 1 ? '' : 's'} to reach out to first`; s = mine.length ? `of your ${mine.length} members` : 'no members given to them yet'; }
    box.innerHTML = `<a class="mtile hatile${n ? ' warm' : ''}" href="#members"><b>${n}</b>${t}<span>${s}</span></a>`;
  } catch (e) { console.warn('New portal tile:', e); }
}
