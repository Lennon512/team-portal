// ---------- Team & studios (new portal view only, js/newview.js) ----------
// One page: a card per studio with its people listed under its photo. A studio's own page (#studio/ID) is the same as in the regular portal.
// Needs both pages: people whose position only has Team or only Studio keep that one page.
const tstOn = () => NP.on && canPage('team') && canPage('studio');
// Their own studio first
const tstLocs = () => { const home = l => String(l.id) === String(ME.location_id), mine = l => ME.role !== 'owner' && myLoc(l.id); return NP.on ? [...locs].sort((a, b) => home(b) - home(a) || mine(b) - mine(a)) : locs; };
function tstNav() {
  if (!tstOn()) return; $('navStudio').hidden = true;
  const t = [...$('navTeam').childNodes].find(x => x.nodeType === 3 && x.textContent.trim()); if (t) t.textContent = 'Team & studios';
  document.querySelector('#teamView > h2').textContent = 'Team & studios'; document.querySelector('#teamView > .lead').textContent = 'Tap a studio for its hours, address and what’s happening this week, or a person to read more.';
}
async function tstLoad() {
  if (!tstOn()) return; tstNav();
  const i = await db.from('studio_info').select('*'); sd.all = {}; (i.data || []).forEach(x => sd.all[x.location_id] = x); sd.allReq = [];
  renderPeople();
}
// One person on one line. wide: with their studio and the call, text and email buttons
const tstRow = (p, wide) => `<div class="tprow${wide ? ' wide' : ''}" data-id="${p.id}" tabindex="0" role="button" aria-label="Open ${esc(p.full_name)}">${avatar(p, 'sm')}<span class="tpn"><b>${esc(p.full_name)}</b><small>${esc([p.job_title, wide && p.role !== 'owner' ? studio(p.location_id) : ''].filter(Boolean).join(' • '))}</small>${teamBadges(p) ? `<span class="tbadges">${teamBadges(p)}</span>` : ''}</span>
  <span class="tacts">${p.phone ? `<a class="tic" href="tel:${esc(telOf(p.phone))}" title="Call ${esc(fmtPhone(p.phone))}" aria-label="Call">☎</a><a class="tic" href="sms:${esc(telOf(p.phone))}" title="Text" aria-label="Text">💬</a>` : ''}${p.email ? `<a class="tic" href="mailto:${esc(p.email)}" title="${esc(p.email)}" aria-label="Email">✉</a>` : ''}</span></div>`;
// list: everyone who matches the search and studio picked. leadsFirst: leads, then A to Z (both from renderPeople)
function tstDraw(list, leadsFirst, looking) {
  if (looking) return list.length ? `<div class="tpcard tpfound">${leadsFirst(list).map(p => tstRow(p, true)).join('')}</div>` : '<p class="lead">No one matches that search.</p>';
  if (!sd.all) return '<p class="lead">Loading…</p>';
  const own = list.filter(p => p.role === 'owner'), rest = list.filter(p => p.role !== 'owner'), none = rest.filter(p => !locs.some(l => l.id === p.location_id));
  return (own.length ? `<div class="tpcard tplead"><h3>Leadership</h3>${own.map(p => tstRow(p)).join('')}</div>` : '') +
    `<div class="tpcols">${tstLocs().map(l => { const T = leadsFirst(rest.filter(p => p.location_id === l.id)); return `<section class="tpcard" aria-label="${esc(l.name)}">${studioCard(l)}<div class="tplist">${T.map(p => tstRow(p)).join('') || '<p class="muted">No one here right now.</p>'}</div></section>`; }).join('')}</div>` +
    (none.length ? `<div class="tpcard tplead"><h3>No studio yet</h3>${none.map(p => tstRow(p)).join('')}${ME.role === 'owner' ? '<a class="tpfix" href="#people">Assign studios in People →</a>' : ''}</div>` : '');
}
