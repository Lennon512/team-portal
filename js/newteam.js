// ---------- Team & studios (new portal view only, js/newview.js) ----------
// One page: a small card per studio on top, then everyone grouped by studio. A studio's own page (#studio/ID) is the same as in the regular portal.
// Needs both pages: people whose position only has Team or only Studio keep that one page.
const tstOn = () => NP.on && canPage('team') && canPage('studio');
// Their own studio first
const tstLocs = () => { const home = l => String(l.id) === String(ME.location_id), mine = l => ME.role !== 'owner' && myLoc(l.id); return NP.on ? [...locs].sort((a, b) => home(b) - home(a) || mine(b) - mine(a)) : locs; };
function tstNav() {
  if (!tstOn()) return; $('navStudio').hidden = true;
  const t = [...$('navTeam').childNodes].find(x => x.nodeType === 3 && x.textContent.trim()); if (t) t.textContent = 'Team & studios';
  document.querySelector('#teamView > h2').textContent = 'Team & studios'; document.querySelector('#teamView > .lead').textContent = 'Tap a studio for its hours, address and what’s happening this week, or a person to read more.';
  if (!$('tstBox')) { const d = document.createElement('div'); d.id = 'tstBox'; $('teamNudge').before(d); }
}
async function tstLoad() {
  if (!tstOn()) return; tstNav();
  const i = await db.from('studio_info').select('*'); sd.all = {}; (i.data || []).forEach(x => sd.all[x.location_id] = x); sd.allReq = [];
  $('tstBox').innerHTML = `<div class="sgrid2">${tstLocs().map(studioCard).join('')}</div>`; tstShow(); loadStudioPhotos();
}
// Searching or picking a studio puts the studio cards away
function tstShow() { const el = $('tstBox'); if (el) el.hidden = !!($('studioFilter').value || $('teamFind').value.trim()); }
