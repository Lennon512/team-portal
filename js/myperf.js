// ---------- My performance: your clocked-in time, stretching, open time, contacts and daily tasks ----------
// Data: staff_daily (ClubReady Staff Utilization + Time Clock Payroll, one row per person per day, loaded by the bot),
// staff_contacts_daily (Contact Log counts per person per day) and the portal's own task checklists.
// Everyone sees their own; owners can pick anyone, managers anyone at their studio.
// The grade is an A-F summary. Owners and managers also get a team view: one line per person, by name (not ranked).
const MP = { range: 'mtd', uid: null, people: null, studio: null, back: false, seq: 0 };
const MP_RATE = 5;   // contacts expected per open hour (clocked in but not stretching)
const MP_UTIL_A = 0.75;   // utilization that counts as 100% on the grade card
// How much each part counts. A person's grade leans on what they control most (contacts, checklist); utilization still counts,
// but also depends on bookings. Filling the schedule is more on the studio, so the team grade weighs the three equally.
const MP_W = { c: .4, t: .4, u: .2 }, MP_TEAM_W = { c: 1, t: 1, u: 1 };
const mpAvg = (g, W, ks = ['c', 't', 'u']) => { const L = ks.filter(k => g[k] !== null), w = L.reduce((a, k) => a + W[k], 0); return w ? L.reduce((a, k) => a + g[k] * W[k], 0) / w : null; };
const MP_RANGES = [['mtd', 'This month to date'], ['30', 'Last 30 days']];
const mpAdd = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };
function mpSpan(range = MP.range) {
  const t = ymd(new Date()), y = mpAdd(t, -1);   // numbers come in each morning for the day before
  if (range === '30') return { from: mpAdd(y, -29), to: y };
  const f = t.slice(0, 8) + '01'; return { from: f, to: y < f ? f : y };
}
// The time to compare with: the same days last month, or the 30 days before
function mpPrev(S) {
  if (MP.range === '30') return { from: mpAdd(S.from, -30), to: mpAdd(S.from, -1) };
  const y = +S.from.slice(0, 4), m = +S.from.slice(5, 7) - 1, last = new Date(y, m, 0).getDate();   // day 0 = last day of the month before
  return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m - 1, Math.min(last, +S.to.slice(8, 10)))) };
}
const mpRange = S => fmt(S.from) + (S.to !== S.from ? ' – ' + fmt(S.to) : '');
// Is this ClubReady name this person? Their ClubReady name if set, else the same name, else same first name + last initial
// ("Dorothy E" for Dorothy Elemento) at their studio.
const mpNorm = s => String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
function mpIsMe(p, name, sid) {
  const n = mpNorm(name); if (!n) return false;
  const cr = mpNorm(p.clubready_name), fn = mpNorm(p.full_name);
  if (cr) return n === cr;
  if (n === fn) return true;
  const a = fn.split(' '), b = n.split(' ');
  return a.length > 1 && b.length > 1 && a[0] === b[0] && b[b.length - 1][0] === a[a.length - 1][0] && (!p.location_id || !sid || String(p.location_id) === String(sid));
}
const mpMins = v => { if (v === null || v === undefined || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[,\s]/g, '')); return isNaN(n) ? null : n; };
const mpCol = (data, re) => { if (!data) return null; const k = Object.keys(data).find(x => re.test(x)); return k ? mpMins(data[k]) : null; };
const mpH = m => m === null || m === undefined ? '–' : (Math.round(m / 6) / 10).toFixed(1).replace(/\.0$/, '');   // minutes -> hours, 1 decimal

// Who this person can see: owners everyone, managers their studios, staff just themselves
async function mpGetPeople() {
  if (MP.people) return;
  const { data, error } = await db.from('profiles').select('id,full_name,location_id,role,clubready_name').is('removed_at', null).order('full_name');
  const all = (data || []).filter(p => !/\bbot\b/i.test(p.full_name || ''));
  const L = ME.role === 'owner' ? all : ME.role === 'manager' ? all.filter(p => p.id === ME.id || myLoc(p.location_id)) : all.filter(p => p.id === ME.id);
  if (!L.some(p => p.id === ME.id)) L.unshift({ id: ME.id, full_name: ME.full_name, location_id: ME.location_id, role: ME.role, clubready_name: ME.clubready_name });
  if (error) throw new Error(error.message);   // don't remember a half-loaded list
  MP.people = L;
}

async function loadMyPerf() {
  if (!MP.uid) MP.uid = ME.id;
  try { await mpGetPeople(); } catch (e) { $('mpBody').innerHTML = `<p class="err">Could not load the team: ${esc(e.message)}</p>`; return; }
  const seq = ++MP.seq, team = MP.uid === 'team' && mpCanTeam();
  if (MP.uid === 'team' && !team) MP.uid = ME.id;
  if (team && !mpStudios().some(l => l.id === MP.studio) && MP.studio !== 'all') { const L = mpStudios(); MP.studio = (L.find(l => l.id === ME.location_id) || L[0] || { id: 'all' }).id; }
  drawMpBar(); $('mpBody').innerHTML = '<p class="lead loading">Loading…</p>';
  const S = mpSpan(), prev = mpPrev(S);
  const list = team ? MP.people.filter(p => mpGraded(p) && (MP.studio === 'all' || p.location_id === MP.studio)) : [MP.people.find(x => x.id === MP.uid) || MP.people[0]];
  const res = await mpLoad(list, S, prev);
  if (seq !== MP.seq) return;   // someone picked something else while this was loading
  if (res.error) { $('mpBody').innerHTML = /staff_daily/.test(res.error) && /relation|does not exist|schema cache/i.test(res.error) ? '<p class="lead">My performance needs a one-time setup: run <b>sql/staff_daily.sql</b> in Supabase.</p>' : `<p class="err">Could not load the numbers: ${esc(res.error)}</p>`; return; }
  // Studio average utilization, to compare with (sql/studio_util.sql; left out until that has been run)
  let studioU = null;
  if (!team && list[0].location_id) { const { data } = await db.rpc('studio_util', { sid: String(list[0].location_id), d1: S.from, d2: S.to }); if (seq !== MP.seq) return; if (data !== null && data !== undefined && !isNaN(data)) studioU = +data; }
  MP.data = { S, prev, team, list: res.list, studioU };
  team ? drawMpTeam() : drawMyPerf();
}
const mpCanTeam = () => ME.role !== 'staff' && !!MP.people && MP.people.length > 1;
const mpGraded = p => p.role !== 'owner';   // owners never get a grade or count in a team's, even if they clock in
const mpStudios = () => { const has = new Set((MP.people || []).filter(mpGraded).map(p => p.location_id)); return locs.filter(l => has.has(l.id)); };

// Numbers for one or more people: a line per day, covering this time frame, the one before it and the last 60 days (streaks).
// Leave prev out to load just this time frame (the home page boxes: no trend or streaks).
async function mpLoad(list, S, prev) {
  const yday = mpAdd(ymd(new Date()), -1), k60 = mpAdd(yday, -60), F = !prev ? S.from : prev.from < k60 ? prev.from : k60, T = S.to > yday ? S.to : yday, ids = list.map(p => p.id);
  // Only these people's rows (by first name; exact matching happens below)
  const firsts = [...new Set(list.map(p => (mpNorm(p.clubready_name) || mpNorm(p.full_name)).split(' ')[0]).filter(Boolean))];
  // Supabase returns at most 1,000 rows per request, so read in pages, in a fixed order so no row is skipped or read twice
  const paged = async mk => {
    const out = [];
    for (let i = 0; i < 60; i++) { const { data, error } = await mk().range(i * 1000, i * 1000 + 999); if (error) return { error }; out.push(...(data || [])); if (!data || data.length < 1000) return { data: out }; }
    return { error: { message: 'too many rows' } };
  };
  const byName = (table, cols, ord) => firsts.length ? paged(() => ord.reduce((q, c) => q.order(c), db.from(table).select(cols).gte('day', F).lte('day', T).or(firsts.map(f => `staff_name.ilike.${f}%`).join(',')))) : { data: [] };
  const have = typeof templates !== 'undefined' && templates.length;
  const [sd, sc, pp, ck, tt] = await Promise.all([
    byName('staff_daily', 'studio_id,day,staff_key,staff_name,data,clock_minutes', ['day', 'studio_id', 'staff_key']),
    byName('staff_contacts_daily', 'studio_id,day,staff_name,kind,n', ['day', 'studio_id', 'staff_name', 'kind']),
    db.from('profile_positions').select('user_id,position_id').in('user_id', ids),
    paged(() => db.from('task_checks').select('user_id,template_id,check_date').in('user_id', ids).gte('check_date', F).lte('check_date', T).order('check_date').order('user_id').order('template_id')),
    have ? { data: templates } : db.from('task_templates').select('id,position_id,frequency').eq('active', true)]);
  const bad = [sd, sc, pp, ck, tt].find(r => r.error); if (bad) return { error: bad.error.message };
  const daily = (tt.data || []).filter(t => (t.frequency || 'daily') === 'daily');   // weekly and monthly tasks are on the Tasks page
  return { list: list.map(p => {
    const mine = new Set((pp.data || []).filter(x => x.user_id === p.id).map(x => x.position_id)), dailyIds = new Set(daily.filter(t => mine.has(t.position_id)).map(t => t.id));
    const wide = []; for (let d = F; d <= T; d = mpAdd(d, 1)) wide.push({ d, clock: null, stretch: null, contacts: 0, tasks: 0 });
    const at = Object.fromEntries(wide.map(x => [x.d, x])), hours = sd.data.filter(r => mpIsMe(p, r.staff_name, r.studio_id));
    hours.forEach(r => {
      const x = at[r.day]; if (!x) return;
      const clock = r.clock_minutes ?? mpCol(r.data, /^clocked\s*in\s*minutes$/i), svc = mpCol(r.data, /^services\s*provided\s*minutes$/i);
      if (clock !== null) x.clock = (x.clock || 0) + clock; if (svc !== null) x.stretch = (x.stretch || 0) + svc;
    });
    sc.data.filter(r => mpIsMe(p, r.staff_name, r.studio_id)).forEach(r => { const x = at[r.day]; if (x) x.contacts += r.n || 0; });
    ck.data.filter(c => c.user_id === p.id && dailyIds.has(c.template_id)).forEach(c => { const x = at[c.check_date]; if (x) x.tasks++; });
    wide.forEach(x => {
      x.worked = (x.clock || 0) > 0 || x.tasks > 0;
      x.open = x.clock !== null ? Math.max(0, x.clock - (x.stretch || 0)) : null;
      x.goal = x.open !== null ? Math.round(x.open / 60 * MP_RATE) : null;
      x.assigned = x.worked ? dailyIds.size : 0;
    });
    const cut = R => wide.filter(x => x.d >= R.from && x.d <= R.to), days = cut(S), sum = mpSum(days);
    if (!mpGraded(p)) sum.g = { c: null, t: null, u: null, n: null };
    return { p, days, sum, trend: prev ? mpTrend(sum, cut(prev), prev) : null, nTasks: dailyIds.size, matched: hours.length > 0, streaks: mpStreaks(wide.filter(x => x.d >= k60 && x.d <= yday), dailyIds.size) };
  }) };
}

// Totals and grade for a set of days
function mpSum(days) {
  const sum = k => days.reduce((n, x) => n + (x[k] || 0), 0);
  const clock = sum('clock'), stretch = sum('stretch'), contacts = sum('contacts'), goal = sum('goal'), assigned = sum('assigned'), tasks = Math.min(sum('tasks'), assigned);
  const util = clock ? stretch / clock : null, cpct = goal ? contacts / goal : null, tpct = assigned ? tasks / assigned : null;
  return { clock, stretch, open: sum('open'), contacts, goal, assigned, tasks, util, cpct, tpct, worked: days.filter(x => x.worked).length,
    g: clock ? mpGrade(cpct, tpct, util) : { c: null, t: null, u: null, n: null } };   // no grade until there are clocked-in hours
}
// Change in the grade since the time before, in points. Nothing shows without a fair comparison: 3+ days clocked in on both sides,
// and hours on record from near the start of the earlier time. Only parts graded both times count, and the checklist
// is left out if this person hadn't checked anything off in the first week of the earlier time (they may not have been using it yet).
function mpTrend(now, before, prev) {
  const early = n => mpAdd(prev.from, n), on = before.filter(x => x.clock > 0), was = mpSum(before);
  if (now.g.n === null || now.worked < 3 || on.length < 3 || on[0].d > early(9)) return null;
  const useT = before.some(x => x.tasks > 0 && x.d < early(7)), ks = ['c', 't', 'u'].filter(k => now.g[k] !== null && was.g[k] !== null && (k !== 't' || useT));
  if (!ks.length) return null;
  const avg = g => mpAvg(g, MP_W, ks);
  return { d: Math.round(avg(now.g) - avg(was.g)), noTasks: now.g.t !== null && !ks.includes('t') };
}
function mpTrendHtml(tr, prev, short) {
  if (!tr) return short ? '<span class="muted">–</span>' : '';
  const cls = tr.d > 0 ? 'up' : tr.d < 0 ? 'down' : 'flat', n = Math.abs(tr.d), txt = !tr.d ? 'Same' : `${tr.d > 0 ? '▲' : '▼'} ${n}${short ? '' : ` point${n === 1 ? '' : 's'}`}`;
  return `<span class="mp4-tr ${cls}" title="Compared with ${mpRange(prev)}${tr.noTasks ? '. Checklist not compared: it wasn’t in use yet back then' : ''}">${txt}${short ? '' : ` ${tr.d ? 'from' : 'as'} ${mpRange(prev)}`}</span>`;
}
// One next step: whichever of contacts or checklist is costing the grade the most (utilization only once those are full)
function mpTip(s, nTasks) {
  const g = s.g; if (g.n === null) return '';
  const cGap = g.c === null ? 0 : 100 - g.c, tGap = g.t === null ? 0 : 100 - g.t, left = s.goal - s.contacts;
  const A = l => (l === 'A' ? 'an ' : 'a ') + l, up = (n, to) => mpLetter(to) !== mpLetter(n) ? `bring this grade up to ${A(mpLetter(to))}` : to > n ? `bring this grade from ${n}% to ${to}%` : '';
  if (left > 0 && cGap > 0 && cGap >= tGap) {
    let n = left, to = g.n;
    for (let i = 1; i <= left; i++) { const x = mpGrade((s.contacts + i) / s.goal, s.tpct, s.util).n; to = x; if (mpLetter(x) !== mpLetter(g.n)) { n = i; break; } }
    const u = up(g.n, to); return `About <b>${n} more contact${n === 1 ? '' : 's'}</b> would ${u || 'hit the contact goal'}.`;
  }
  if (tGap > 0) { const u = up(g.n, mpGrade(s.cpct, 1, s.util).n); return `<b>Finish all ${nTasks} checklist task${nTasks === 1 ? '' : 's'}</b> every work day.${u ? ` A full checklist would ${u}.` : ''}`; }
  if (g.u !== null && g.u < 100) return `Contacts and checklist are in great shape. <b>Getting more stretches booked</b> into open time is what’s left.`;
  return 'Every part is at 100%. <b>Keep it up!</b>';
}

// Streaks: work days in a row (days clocked in; days off don't break a streak) hitting the contact goal,
// and finishing every daily task. Current streak runs up to the latest work day; best is the longest in the last 60 days.
function mpStreaks(wide, nTasks) {
  const W = wide.filter(x => (x.clock || 0) > 0);
  const run = ok => { let cur = 0, best = 0, n = 0; W.forEach(x => { n = ok(x) ? n + 1 : 0; best = Math.max(best, n); }); for (let i = W.length - 1; i >= 0 && ok(W[i]); i--) cur++; return { cur, best }; };
  return { contacts: run(x => x.goal > 0 && x.contacts >= x.goal), tasks: nTasks ? run(x => x.tasks >= nTasks) : null, any: W.length > 0 };
}
function mpStreakHtml(st) {
  if (!st || !st.any) return '';
  const one = (label, r) => `<span class="mpsk${r.cur ? ' on' : ''}">${r.cur ? '\uD83D\uDD25 ' : ''}<b>${r.cur}-day</b> ${label} streak <small>best ${r.best}</small></span>`;
  if (NP.on) { const L = [['contact', st.contacts], ['checklist', st.tasks]].filter(([, r]) => r && r.cur); if (!L.length) return ''; st = Object.fromEntries(L.map(([k, r]) => [k === 'contact' ? 'contacts' : 'tasks', r])); }   // new portal view: only streaks that are going
  return `<div class="mp3-streaks" title="Work days in a row, counting only days clocked in (days off never break a streak). Best is the longest in the last 60 days.">` + (st.contacts ? one('contact', st.contacts) : '') + (st.tasks ? one('checklist', st.tasks) : '') + '</div>';
}

// Grade card: contact goal, checklist and utilization, each out of 100, weighted by MP_W.
// Going over a goal still counts as 100. A part with nothing to grade (like no daily tasks) is left out and the rest fill in.
const mpLetter = n => n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F';
const mpScore = v => v === null ? null : Math.round(Math.max(0, Math.min(1, v)) * 100);
function mpGrade(cpct, tpct, util) {
  const g = { c: mpScore(cpct), t: mpScore(tpct), u: mpScore(util === null ? null : util / MP_UTIL_A) }, n = mpAvg(g, MP_W);
  return { ...g, n: n === null ? null : Math.round(n + 1e-9) };
}
const mpBadge = (n, big) => `<b class="mpg-l${big ? ' big' : ''} ${n === null ? 'na' : mpLetter(n).toLowerCase()}">${n === null ? '–' : mpLetter(n)}</b>`;

function drawMpBar() {
  const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`, team = MP.uid === 'team', st = mpStudios();
  const pick = MP.people && MP.people.length > 1 ? `<select id="mpWho" aria-label="Person">${mpCanTeam() ? opt('team', 'Whole team', MP.uid) : ''}${MP.people.map(p => opt(p.id, esc(p.full_name || 'Unnamed') + (p.id === ME.id ? ' (you)' : ''), MP.uid)).join('')}</select>` : '';
  const studios = team && st.length > 1 ? `<select id="mpStudio" aria-label="Studio">${st.map(l => opt(l.id, esc(l.name), MP.studio)).join('')}${opt('all', 'All studios', MP.studio)}</select>` : '';
  $('mpBar').innerHTML = `${MP.back && !team ? '<button type="button" class="quiet sm" id="mpBack">← Whole team</button>' : ''}${pick}${studios}<select id="mpRange" aria-label="Time frame">${MP_RANGES.map(([k, l]) => opt(k, l, MP.range)).join('')}</select>`;
}

// Team grade: contacts, checklist and utilization a third each. Each part is everyone's score averaged by hours worked, so someone with 100 hours counts ten times as much as someone with 10.
// It averages each person's own (capped) scores rather than adding up contacts, so one big number can't cover for everyone else.
function mpTeamGrade(on) {
  const avg = k => { const L = on.filter(x => x.sum.g[k] !== null), h = L.reduce((n, x) => n + x.sum.clock, 0); return h ? Math.round(L.reduce((n, x) => n + x.sum.g[k] * x.sum.clock, 0) / h) : null; };
  const clock = on.reduce((n, x) => n + x.sum.clock, 0), stretch = on.reduce((n, x) => n + x.sum.stretch, 0);
  const g = { c: avg('c'), t: avg('t'), u: avg('u') }, n = mpAvg(g, MP_TEAM_W);
  return { ...g, n: n === null ? null : Math.round(n + 1e-9), clock, util: clock ? stretch / clock : null, people: on.length };
}
function mpTeamHead(on, S) {
  const all = MP.studio === 'all', T = mpTeamGrade(on), name = all ? 'All studios' : esc(studio(MP.studio)), ppl = n => `${n} ${n === 1 ? 'person' : 'people'}`;
  const part = (label, n, v) => `<div class="mp5-p">${mpBadge(n)}<div><b>${label}</b><small>${v}</small></div></div>`;
  // All studios: each studio's own grade too
  const st = !all ? [] : mpStudios().map(l => ({ l, T: mpTeamGrade(on.filter(x => x.p.location_id === l.id)) })).filter(x => x.T.people);
  return `<div class="mp3-head">${mpBadge(T.n, true)}<div class="mp3-who"><h3>${name}</h3><p>${T.n !== null ? `<b>${T.n}% team grade</b> • ` : ''}${mpRange(S)}${T.people ? ` • ${ppl(T.people)}, ${Math.round(T.clock / 60).toLocaleString('en-US')} hours` : ''}</p></div>
    ${T.people ? `<div class="mp5-parts">${part('Contacts', T.c, T.c === null ? 'No goal yet' : T.c + '%')}${part('Checklist', T.t, T.t === null ? 'No tasks' : T.t + '%')}${part('Utilization', T.u, Math.round(T.util * 100) + '%')}</div>` : ''}</div>` +
    (st.length > 1 ? `<div class="mp5-st">${st.map(x => `<button type="button" data-mps="${x.l.id}">${mpBadge(x.T.n)}<span><b>${esc(x.l.name)}</b><small>${x.T.n}% • ${ppl(x.T.people)}</small></span></button>`).join('')}</div>` : '');
}

// Whole team: the team grade, then one line per person, by name. Click someone for their page.
function drawMpTeam() {
  const { S, prev, list } = MP.data, on = list.filter(x => x.sum.clock > 0), off = list.filter(x => !x.sum.clock);
  const cell = n => n === null ? '<span class="muted">–</span>' : `<span class="mp4-c">${mpBadge(n)}${n}%</span>`;
  $('mpBody').innerHTML = `<section class="mp2-card">${mpTeamHead(on, S)}</section><section class="mp2-card"><h3 class="mp3-h">Each person</h3>` +
    (on.length ? `<div class="mp4-wrap"><table class="mp4"><thead><tr><th>Person</th><th>Overall</th><th title="Compared with ${mpRange(prev)}">Trend</th><th>Contacts</th><th>Checklist</th><th>Utilization</th><th>Days</th></tr></thead><tbody>${on.map(({ p, sum, trend }) =>
      `<tr data-mpp="${p.id}"><td><button type="button" class="mp4-n">${esc(p.full_name || 'Unnamed')}</button>${MP.studio === 'all' ? `<small>${esc(studio(p.location_id))}</small>` : ''}</td><td>${cell(sum.g.n)}</td><td>${mpTrendHtml(trend, prev, true)}</td><td>${sum.g.c === null ? '–' : sum.g.c + '%'}</td><td>${sum.g.t === null ? '–' : sum.g.t + '%'}</td><td>${Math.round(sum.util * 100)}%</td><td>${sum.worked}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="lead" style="margin:0">No hours on record for this time frame yet.</p>') +
    (off.length ? `<p class="mp4-off"><b>No hours on record:</b> ${off.map(x => esc(x.p.full_name || 'Unnamed')).join(', ')}</p>` : '') +
    `<p class="mp4-off">The team grade counts contacts, checklist and utilization equally, because filling the schedule is a studio job. Each person’s grade is 40% contacts, 40% checklist and 20% utilization, so the team grade isn’t a plain average of them. People who work more hours count more. Click a name to see the details. Trend is the change in points from ${mpRange(prev)}. Only managers and owners see this list.</p></section>`;
}

// One summary card (grade, then contacts, checklist and utilization side by side), then one line per day.
function drawMyPerf() {
  const { S, prev, list, studioU } = MP.data, { p, days, nTasks, matched, sum, trend, streaks } = list[0];
  const { clock, stretch, open, contacts, goal, assigned, tasks, util, cpct, tpct, g, worked } = sum;
  const first = String(p.full_name || '').split(' ')[0], you = p.id === ME.id, who = you ? 'You' : esc(first);
  const note = !matched ? `<p class="lead">No ClubReady hours found for ${you ? 'you' : esc(first)} in this time frame yet.${ME.role === 'owner' ? ` If ${you ? 'your' : 'their'} name is spelled differently in ClubReady, it needs to be linked once (profiles.clubready_name in Supabase).` : ''} Hours and stretching come in each morning for the day before.</p>` : '';
  const bar = (n, cls) => `<div class="mp3-bar" aria-hidden="true"><i class="${cls}" style="width:${Math.max(0, Math.min(100, n || 0)).toFixed(1)}%"></i></div>`;
  const tone = n => n === null ? 'na' : n >= 90 ? 'ok' : n >= 60 ? 'mid' : 'lo';
  const go = NP.on && you, link = (k, t) => go ? `<button type="button" class="linkish mpgo" data-mpgo="${k}">${t} →</button>` : '';   // new portal view, on your own page
  const stat = (label, wt, n, big, small, line, w, act = '') => `<div class="mp3-stat"><div class="mp3-sh">${mpBadge(n)}<span>${label}${g.c !== null && g.t !== null && g.u !== null ? `<small>${wt}% of grade</small>` : ''}</span></div><div class="mp3-num"><b>${big}</b>${small ? ` <span>${small}</span>` : ''}</div>${bar(w, tone(n))}<p>${line}</p>${act}</div>`;
  const left = goal - contacts, dayN = `${worked} day${worked === 1 ? '' : 's'} worked`, tip = mpTip(sum, nTasks);
  const top = `<section class="mp2-card mp3">
    <div class="mp3-head">${mpBadge(g.n, true)}<div class="mp3-who"><h3>${esc(p.full_name || '')}</h3><p>${g.n !== null ? `<b>${g.n}% overall</b> • ` : ''}${mpRange(S)} • ${dayN}</p>${trend ? `<p>${mpTrendHtml(trend, prev)}</p>` : ''}</div>${mpStreakHtml(streaks)}</div>
    ${tip ? `<p class="mp4-tip"><b class="mp4-tl">Next step</b><span>${tip}</span></p>` : ''}
    <div class="mp3-stats">
      ${stat('Contacts', 40, g.c, contacts, goal ? `of ${goal} goal` : '', !goal ? 'No contact goal yet' : left > 0 ? `${left} more to hit the goal` : 'Goal hit ✓', (cpct || 0) * 100, link('contacts', NP.secs.includes('sales') ? 'Open today’s call list' : 'Open my members'))}
      ${stat('Checklist', 40, g.t, assigned ? tasks : '–', assigned ? `of ${assigned} tasks` : '', assigned ? `${Math.round(tpct * 100)}% done` : nTasks ? 'No work days yet' : 'No daily tasks assigned', (tpct || 0) * 100, assigned ? link('tasks', 'Open my tasks') : '')}
      ${stat('Utilization', 20, g.u, util === null ? '–' : Math.round(util * 100) + '%', util === null ? '' : `of ${Math.round(MP_UTIL_A * 100)}% goal`, util === null ? 'No hours yet' : `${mpH(stretch)} of ${mpH(clock)} hours stretching${studioU !== null ? `<br>Studio average ${Math.round(studioU * 100)}%` : ''}`, (util || 0) / MP_UTIL_A * 100)}
    </div>
    <details class="mp3-how"><summary>How this works</summary>
      <p><b>Grade:</b> 40% contacts, 40% checklist and 20% utilization. Each part tops out at 100%. A is 90 and up, B 80s, C 70s, D 60s, F under 60.</p>
      <p><b>Contacts:</b> the goal is ${MP_RATE} for every open hour (clocked in but not stretching).${open ? ` ${who} had ${mpH(open)} open hours.` : ''} Calls, texts and emails logged in ClubReady all count.</p>
      <p><b>Checklist:</b> daily tasks finished on days worked.</p>
      <p><b>Utilization:</b> time stretching out of time clocked in. ${Math.round(MP_UTIL_A * 100)}% counts as 100%. It’s a smaller part of the grade because it also depends on bookings. Rebooking clients and using open time to fill the schedule is how you raise it.</p>
      <p><b>Trend:</b> the change in the grade from the same days last month, or from the 30 days before. It shows once there are at least 3 work days in both.</p>
      <p>Only you and your managers can see this page.</p></details></section>`;
  // Each day, newest first. Bars fill up to the goal, so a full bar means the goal was hit.
  const shown = days.filter(x => x.worked || x.contacts).reverse();   // days with no time, contacts or tasks are left out
  const row = x => {
    const lbl = new Date(x.d + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), hit = x.goal > 0 && x.contacts >= x.goal, u = x.clock ? (x.stretch || 0) / x.clock : null;
    return `<div class="mp3-row" role="row"><b role="cell">${lbl.replace(', ', ', <span class="mp3-d">')}</span></b>
      <div role="cell"><div class="mp3-cell"><b>${x.contacts}</b>${x.goal ? ` of ${x.goal}` : ''}${hit ? ' <em>✓</em>' : ''}</div>${x.goal ? bar(x.contacts / x.goal * 100, hit ? 'ok' : 'mid') : ''}</div>
      <div role="cell">${u !== null ? `<div class="mp3-cell"><b>${mpH(x.stretch || 0)}</b> of ${mpH(x.clock)}<span class="mp3-u"> hrs</span></div>${bar(u * 100, 'st')}` : `<span class="muted">${x.clock === null ? 'No hours yet' : 'Not clocked in'}</span>`}</div>
      <div role="cell">${x.assigned ? `<span class="mp2-tk ${x.tasks >= x.assigned ? 'ok' : 'lo'}">${x.tasks >= x.assigned ? '✓ Done' : `${x.tasks} of ${x.assigned}`}</span>` : '<span class="muted">–</span>'}</div></div>`; };
  const dayList = shown.length ? `<section class="mp2-card"><h3 class="mp3-h">Each day</h3><div role="table" aria-label="Each day"><div class="mp3-row mp3-rh" role="row"><span role="columnheader">Day</span><span role="columnheader">Contacts</span><span role="columnheader">Stretching</span><span role="columnheader">Checklist</span></div>${shown.map(row).join('')}</div></section>`
    : '<p class="lead empty">Nothing on record for this time frame yet.</p>';
  $('mpBody').innerHTML = note + top + dayList;
}

$('mpBar').addEventListener('change', e => {
  const v = e.target.value, id = e.target.id;
  if (id === 'mpWho') { MP.uid = v; MP.back = false; } else if (id === 'mpRange') MP.range = v; else if (id === 'mpStudio') MP.studio = v; else return;
  loadMyPerf();
});
$('mpBar').addEventListener('click', e => { if (e.target.id === 'mpBack') { MP.uid = 'team'; MP.back = false; loadMyPerf(); } });
$('mpBody').addEventListener('click', e => { const st = e.target.closest('[data-mps]'); if (st) { MP.studio = locs.find(l => String(l.id) === st.dataset.mps).id; loadMyPerf(); return; } const r = e.target.closest('[data-mpp]'); if (r) { MP.uid = r.dataset.mpp; MP.back = true; loadMyPerf(); } });

// ----- Home page: a small box with your grade; managers also get their studio's team grade, owners all studios -----
// Early in the month there's too little to grade, so the first week uses the last 30 days.
let mpHome = { key: '', at: 0, html: '' };
async function loadHomeGrade() {
  const box = $('grTile'); if (!box) return;
  if (!canPage('performance')) { box.innerHTML = ''; return; }
  const today = ymd(new Date()), key = ME.id + today; box.innerHTML = mpHome.key === key ? mpHome.html : '';
  if (mpHome.key === key && Date.now() - mpHome.at < 6e5) return;   // the numbers only change once a day
  try {
    await mpGetPeople();
    const range = +today.slice(8) <= 7 ? '30' : 'mtd', S = mpSpan(range), own = ME.role === 'owner', sid = own ? 'all' : ME.role === 'manager' ? ME.location_id : null;
    const inTeam = p => mpGraded(p) && (own || p.location_id === sid), list = MP.people.filter(p => (p.id === ME.id && !own) || (sid && inTeam(p)));
    const res = await mpLoad(list, S, null); if (res.error) throw new Error(res.error);
    const tile = (who, n, label, sub) => `<a class="mtile hatile grtile" href="#myperf" data-gr="${who}" data-grs="${who === 'team' ? sid : ''}" data-grr="${range}"><b>${n === null ? '–' : `<i class="grl ${mpLetter(n).toLowerCase()}">${mpLetter(n)}</i> ${n}%`}</b>${label}<span>${sub}</span></a>`;
    const me = res.list.find(x => x.p.id === ME.id), team = sid ? res.list.filter(x => inTeam(x.p) && x.sum.clock > 0) : [], T = mpTeamGrade(team), when = range === '30' ? 'last 30 days' : 'this month';
    let html = ''; const gr = [];   // gr: the same grades for the new portal's rings (js/newhome.js)
    if (sid) gr.push({ who: 'team', sid, range, n: T.n, label: own ? 'All studios' : 'Team grade', sub: T.people ? `${T.people} people, ${when}` : '' }); if (!own) gr.push({ who: 'me', sid: '', range, n: me.sum.g.n, label: 'Your grade', sub: `${me.sum.worked} days worked, ${when}` });
    if (sid) html += tile('team', T.n, own ? 'All studios grade' : `${esc(studio(sid))} team grade`, T.people ? `${T.people} ${T.people === 1 ? 'person' : 'people'} • ${when}` : 'no hours on record yet');
    if (!own) html += tile('me', me.sum.g.n, 'Your grade', me.sum.clock ? `${me.sum.worked} day${me.sum.worked === 1 ? '' : 's'} worked • ${when}` : 'no hours on record yet');   // owners aren't graded, so they just get the team
    mpHome = { key, at: Date.now(), html, gr }; box.innerHTML = html; if (NP.on) nhDraw();
  } catch (e) { console.warn('Grade box:', e); }
}
// Tapping a box opens that view of My performance, for the same dates
document.addEventListener('click', e => {
  const a = e.target.closest('[data-gr]'); if (!a) return;
  MP.range = a.dataset.grr; MP.back = false; MP.uid = a.dataset.gr === 'team' ? 'team' : ME.id;
  if (MP.uid === 'team') MP.studio = a.dataset.grs === 'all' ? 'all' : ME.location_id;
});

$('mpBody').addEventListener('click', e => { const b = e.target.closest('[data-mpgo]'); if (!b) return; if (b.dataset.mpgo === 'tasks') location.hash = '#tasks'; else dlPeople(NP.secs.includes('sales') ? 'contacts' : 'mine', ME.location_id); });
