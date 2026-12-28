/* ============ CONFIG (edit these) ============ */
const CFG = {
  siteUrl: 'https://your-site.example',
  siteName: 'Shadowdark',
  artTitle: 'Shadowdark',          // big ASCII-art banner text
  subtitle: 'Western Reaches v1.0',
  gmEmail: 'dr.crox.gm@gmail.com',
  vapidKey: 'BHYA8l7xMqWx7YClEQUTWn0ixOTvVvOvJscv9yZ8ezeBMllmH0jtaBTfCsrRwOnV2ju7WvVD7r6r3-WDCOWVEU4',   // public push key, safe in the page
  supabaseUrl: 'https://lyfgkcmhaeyxhpgtewpv.supabase.co',
  supabaseKey: 'sb_publishable_G9tQqx4R5cdANwr09b5Y9A_uDpc8_6E',   // public key, safe in the page; the data is locked behind the server login          // mock only: visible in page source. The real version checks this on a server.        // whoever signs in with this email is the GM
};
const ANCESTRIES = ['Dwarf','Elf','Goblin','Half-Elf','Half-Orc','Halfling','Human','Kobold'];
// 'None' = level 0 (no class yet). Core four, then the Western Reaches classes.
const CLASSES    = ['None','Fighter','Priest','Thief','Wizard','Bard','Basilisk Warrior','Delver','Desert Rider','Duelist','Green Knight','Knight of St. Ydris','Kyzian Archer','Monk of Yag-Kesh','Necromancer','Paladin','Pit Fighter','Ranger','Ras-Godai','Roustabout','Sea Wolf','Seer','Warlock','Witch','Wyrdling'];
const ALIGNMENTS = ['Lawful','Neutral','Chaotic'];
const STATS = ['STR','DEX','CON','INT','WIS','CHA'];

/* ============ STORAGE (shared database on Supabase) ============ */
const uid = () => Math.random().toString(36).slice(2, 9);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate()+n); return x; };
const parseYmd = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));


const TOKEN_KEY = 'wm-token-v1';
const net = { token: localStorage.getItem(TOKEN_KEY) || '', version: 0, last: '', busy: false, again: false, status: '' };
let db = null;
const RESERVED = ['session', 'gm'];
async function rpc(fn, body){
  const r = await fetch(CFG.supabaseUrl + '/rest/v1/rpc/' + fn, { method:'POST', headers:{ apikey: CFG.supabaseKey, 'Content-Type':'application/json' }, body: JSON.stringify(body) });
  if(!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const uniq = a => [...new Set(a)];
function norm(d){
  d = d || {};
  d.users = d.users || []; d.chars = d.chars || []; d.events = d.events || []; d.allowed = d.allowed || [];
  d.avail = d.avail || {}; d.pavail = d.pavail || {}; d.tomb = d.tomb || {}; d.tomb.chars = d.tomb.chars || []; d.tomb.events = d.tomb.events || []; d.tomb.users = d.tomb.users || [];
  const ALL = {m:true,a:true,e:true,n:true}, fix = m => Object.keys(m||{}).forEach(k => { if(m[k]===true) m[k] = {...ALL}; });
  fix(d.avail); Object.values(d.pavail).forEach(fix);
  d.events.forEach(e => { if(!e.part) e.part = 'n'; e.signups = e.signups || []; });
  d.map = d.map || {}; d.map.hexes = d.map.hexes || {}; if(!d.map.party) d.map.party = {k:'0,0',at:0}; if(!d.map.hexes['0,0']) d.map.hexes['0,0'] = {t:'plains',m:'town',n:'Home',by:'',at:0};
  if(!d.allowed.includes(CFG.gmEmail)) d.allowed.unshift(CFG.gmEmail);
  if(!d.users.some(u=>u.email===CFG.gmEmail)) d.users.unshift({email:CFG.gmEmail,name:'The GM'});
  return d;
}
const shared = () => { const o = {}; Object.keys(db).forEach(k => { if(!RESERVED.includes(k)) o[k] = db[k]; }); return o; };
function adopt(data, version, email){ const keepGM = db && db.gm;
  db = norm(JSON.parse(JSON.stringify(data))); if(keepGM) db.gm = keepGM; net.real = email; db.session = (email===CFG.gmEmail && ui.actAs && db.users.some(u=>u.email===ui.actAs&&u.test)) ? ui.actAs : (ssSet('sd-actas',null), ui.actAs=null, email); net.version = version; net.last = JSON.stringify(shared()); }
// When two people save at once: keep the server's copy, then re-apply what this person owns.
function merge(R, L, me, base){
  const gm = (net.real||me) === CFG.gmEmail, out = JSON.parse(JSON.stringify(R));
  out.tomb = { chars: uniq([...(R.tomb.chars||[]), ...(L.tomb.chars||[])]), events: uniq([...(R.tomb.events||[]), ...(L.tomb.events||[])]), users: uniq([...(R.tomb.users||[]), ...(L.tomb.users||[])]) };
  const um = new Map(R.users.map(u=>[u.email,u])); L.users.forEach(u => { if(u.email===me || !um.has(u.email)) um.set(u.email,u); }); out.users = [...um.values()].filter(u => !out.tomb.users.includes(u.email));
  const cm = new Map(R.chars.map(c=>[c.id,c])); L.chars.forEach(c => { const r = cm.get(c.id); if(!r || (c.at||0) > (r.at||0)) cm.set(c.id,c); });
  out.chars = [...cm.values()].filter(c => !out.tomb.chars.includes(c.id) && !out.tomb.users.includes(c.owner));
  const hm = {...((R.map&&R.map.hexes)||{})}; Object.entries((L.map&&L.map.hexes)||{}).forEach(([k,h]) => { const x = hm[k]; if(!x || (h.at||0) > (x.at||0)) hm[k] = h; }); const pr=(R.map&&R.map.party)||null, pl=(L.map&&L.map.party)||null; out.map = {hexes:hm, party:(pl&&(!pr||(pl.at||0)>(pr.at||0)))?pl:pr};
  const testSet = new Set([...R.users, ...L.users].filter(u=>u.test).map(u=>u.email));
  if(gm){ out.avail = L.avail; out.allowed = L.allowed; testSet.forEach(em => { if(L.pavail[em]) out.pavail[em] = L.pavail[em]; else delete out.pavail[em]; }); }
  if(L.pavail[me]) out.pavail[me] = L.pavail[me]; else delete out.pavail[me];
  const em = new Map(R.events.map(e=>[e.id,e]));
  L.events.forEach(e => {
    const r = em.get(e.id);
    if(!r){ if(e.creator===me || gm) em.set(e.id, e); return; }
    const base = (e.creator===me || gm) ? {...e} : {...r};
    const mine = x => x.owner===me || (gm && testSet.has(x.owner)), sg = [...r.signups.filter(x=>!mine(x)), ...e.signups.filter(mine)], seen = new Set();
    base.signups = sg.filter(x => !seen.has(x.charId) && seen.add(x.charId));
    em.set(e.id, base);
  });
  out.events = [...em.values()].filter(e => !out.tomb.events.includes(e.id));
  out.events.forEach(e => { e.signups = (e.signups||[]).filter(x => !out.tomb.users.includes(x.owner)); });
  out.tomb.users.forEach(em => { delete out.pavail[em]; });
  /* Everything the old merge doesn't know about (rumors, sessions, availability, game calendar...):
     three-way against what we last loaded. If we changed it here, ours wins; otherwise the
     server's copy stands. Keyed maps (sessions, availability) are merged entry by entry. */
  const B = base || {}, HANDLED = ['users','chars','events','allowed','avail','pavail','tomb','map','session','gm'];
  const J = x => JSON.stringify(x === undefined ? null : x);
  const ENTRY = ['ev2','rec','av2'];
  new Set([...Object.keys(L), ...Object.keys(R)]).forEach(k => {
    if(HANDLED.includes(k)) return;
    if(ENTRY.includes(k) && L[k] && typeof L[k] === 'object'){
      const o = {...(R[k]||{})}, b = B[k] || {};
      new Set([...Object.keys(L[k]), ...Object.keys(b)]).forEach(e => {
        if(J(L[k][e]) === J(b[e])) return;              // untouched here
        if(L[k][e] === undefined) delete o[e]; else o[e] = L[k][e];
      });
      out[k] = o; return;
    }
    if(J(L[k]) !== J(B[k])){ if(L[k] === undefined) delete out[k]; else out[k] = L[k]; }
  });
  return norm(out);
}
let saveTimer = null;
function setStatus(t){ net.status = t; const el = document.getElementById('netstat'); if(el) el.textContent = t; }
const UNDO_MAX = 60;
function undoNote(){
  if(ui.undoBusy || !ui.draft || (typeof onGMMap === 'function' && onGMMap())) return;
  const cur = JSON.stringify(ui.draft);
  if(ui.undoLast == null){ ui.undoLast = cur; return; }
  if(cur === ui.undoLast) return;
  (ui.undoStack = ui.undoStack || []).push(ui.undoLast);
  while(ui.undoStack.length > UNDO_MAX) ui.undoStack.shift();
  ui.redoStack = [];
  ui.undoLast = cur;
}
function undoStep(back){
  if(!ui.draft || (typeof onGMMap === 'function' && onGMMap())) return false;
  const from = back ? (ui.undoStack = ui.undoStack || []) : (ui.redoStack = ui.redoStack || []);
  const to   = back ? (ui.redoStack = ui.redoStack || []) : (ui.undoStack = ui.undoStack || []);
  if(!from.length) return false;
  to.push(JSON.stringify(ui.draft));
  const prev = from.pop();
  ui.draft = JSON.parse(prev);
  ui.undoLast = prev;
  if(ui.mapSel && !(ui.draft.hexes && ui.draft.hexes[ui.mapSel])) ui.mapSel = null;
  ui.undoBusy = 1; save(); ui.undoBusy = 0;   // persist without recording it
  ui.msg = back ? 'Undone.' : 'Redone.';
  return true;
}
function save(){
  if(typeof onGMMap === 'function' && onGMMap()){ gmSave(); return; }
  undoNote();
  clearTimeout(saveTimer); saveTimer = setTimeout(push, 250); }
async function go(url){ clearTimeout(saveTimer); const idle = async () => { for(let i=0;i<50&&net.busy;i++) await new Promise(r=>setTimeout(r,100)); }; await idle(); try{ await push(); await idle(); }catch(e){} location.href = url; }
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('.menu nav a[href]'); if(!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); go(a.getAttribute('href')); });
async function push(){
  if(!db || !db.session) return;
  if(pview()) return;
  if(net.busy){ net.again = true; return; }
  const cur = JSON.stringify(shared()); if(cur === net.last) return;
  net.busy = true; setStatus('saving...');
  try{
    for(let i=0; i<4; i++){
      const r = await rpc('wm_save', { p_token: net.token, p_data: shared(), p_base: net.version });
      if(!r.ok){ setStatus('signed out'); db.session = null; net.token = ''; localStorage.removeItem(TOKEN_KEY); render(); return; }
      if(!r.conflict){ net.version = r.version; net.last = JSON.stringify(shared()); setStatus('saved'); break; }
      const email = db.session, m = merge(norm(r.data), norm(shared()), email, net.last ? JSON.parse(net.last) : {});
      Object.keys(db).forEach(k => delete db[k]); Object.assign(db, m); db.session = email; net.version = r.version; render();
      if(i===3) setStatus('could not save, try again');
    }
  }catch(e){ setStatus('offline - changes not saved yet'); setTimeout(()=>save(), 5000); }
  net.busy = false;
  if(net.again){ net.again = false; save(); }
}
async function pull(){
  if(!db || !db.session || net.busy || document.hidden) return;
  if(JSON.stringify(shared()) !== net.last){ save(); return; }
  try{
    const r = await rpc('wm_load', { p_token: net.token });
    if(!r.ok){ db.session = null; net.token = ''; localStorage.removeItem(TOKEN_KEY); render(); return; }
    if(r.version !== net.version){
      const ae = document.activeElement;
      if(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;   // don't disturb someone mid-typing; next poll will catch up
      adopt(r.data, r.version, r.email); render();
    }
    setStatus('saved');
  }catch(e){ setStatus('offline'); }
}
/* last-seen: tell the server this person opened the app (the GM reads it on the Members page). Never blocks or breaks anything. */
let lastPing = 0;
function ping(login){
  if(!net.token) return;
  const now = Date.now(); if(!login && now - lastPing < 5*60*1000) return; lastPing = now;
  try{ rpc('wm_ping', { p_token: net.token, p_login: !!login }).catch(()=>{}); }catch(e){}
}
async function boot(){
  if(net.token){
    try{ const r = await rpc('wm_load', { p_token: net.token }); if(r.ok){ adopt(r.data, r.version, r.email); if(!db.users.some(u=>u.email===r.email)){ db.users.push({email:r.email, name:r.email.split('@')[0]}); save(); } if(claimSignup()) save();
  if(r && r.must_change) db.mustChange = true; { const dj = ssGet('sd-day'); if(dj){ ssSet('sd-day',null); ui.sel = dj; ui.scrollDay = false; const dd = parseYmd(dj); ui.year = dd.getFullYear(); ui.month = dd.getMonth(); } } ui.loading = false; render(); ping(false); return; } }
    catch(e){ if(db && db.session){ console.error(e); ui.loading = false; const ap = document.getElementById('app'); if(ap) ap.innerHTML = '<div class="card" style="margin:1rem">Something went wrong drawing this page. Reload it; if it keeps happening, tell the GM.</div>'; return; }  /* a drawing bug must not look like being signed out, or the page loops back to login */
      ui.loading = false; ui.loginErr = 'Cannot reach the server. Check your connection and reload.'; db = norm(null); db.session = null; render(); return; }
    net.token = ''; localStorage.removeItem(TOKEN_KEY);
  }
  db = norm(null); db.session = null; ui.loading = false; render();
}
async function doLogin(email, password){
  ui.loginErr = ''; ui.busy = true; render();
  try{
    const r = await rpc('wm_login', { p_email: email, p_password: password });
    if(r.ok){
      net.token = r.token; localStorage.setItem(TOKEN_KEY, r.token); adopt(r.data, r.version, r.email); ssSet('sd-actas',null); ui.actAs = null;
      if(!db.users.some(u=>u.email===r.email)) db.users.push({email:r.email, name:r.email.split('@')[0]});
      ui.busy = false; await push(); ping(true); await new Promise(r => setTimeout(r, 300)); location.href = nextPage(); return;
    }
    ui.loginErr = 'Email or password not accepted.';
  }catch(e){ ui.loginErr = 'Cannot reach the server. Check your connection and try again.'; }
  ui.busy = false; render();
}
setInterval(pull, 20000);
document.addEventListener('visibilitychange', () => { if(!document.hidden){ pull(); ping(false); } });
window.addEventListener('online', () => { save(); pull(); });

/* ============ HELPERS ============ */
const me = () => db.users.find(u => u.email === db.session);
/* Player view: the GM looks at the site exactly as a player does. It is only a display switch kept for this browser tab, and while it is on nothing is saved. */
const pview = () => { try{ return sessionStorage.getItem('sd-pview') === '1'; }catch(e){ return false; } };
const isGM = () => db.session === CFG.gmEmail && !pview();
const phoneOf = email => { const u = db.users.find(x=>x.email===email); return u && u.phone && u.showPhone ? u.phone : ''; };
const phoneTag = email => { const p = phoneOf(email); return p ? ` · <a href="tel:${esc(p.replace(/[^\d+]/g,''))}">${esc(p)}</a>` : ''; };
const userName = email => (db.users.find(u => u.email === email) || {name:email}).name;
const charById = id => db.chars.find(c => c.id === id);
const myChars = () => db.chars.filter(c => c.owner === db.session);
const eventsOn = d => db.events.filter(e => e.date === d).sort(cmpEv);
const mod = s => smod(s);
const fmtMod = n => (n >= 0 ? '+' : '') + n;
const gearCap = c => Math.max(10, c.stats.STR) + (c.class === 'Fighter' ? Math.max(0, mod(c.stats.CON)) : 0);
const gearUsed = c => c.gear.reduce((a,g) => a + (Number(g.slots)||0), 0);
const longDate = s => parseYmd(s).toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'});
function dayStr(ms){ try{ return new Date(ms).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}); }catch(e){ return ''; } }
const todayStr = () => ymd(new Date());
const PARTS = [
  {k:'m', label:'Morning'},
  {k:'a', label:'Afternoon'},
  {k:'e', label:'Evening'},
  {k:'n', label:'Night'},
];
const partIdx = k => PARTS.findIndex(p=>p.k===k);
const partLabel = k => (PARTS.find(p=>p.k===k)||{label:''}).label;
/* ---- session times: stored as a UTC instant (ts), shown in each viewer's own time zone ---- */
const PART_HOURS = {m:[6,7,8,9,10,11], a:[12,13,14,15,16], e:[17,18,19,20,21], n:[22,23,0,1,2,3,4,5]};
const partOfHour = h => Object.keys(PART_HOURS).find(k=>PART_HOURS[k].includes(h));
const myTz = () => { try{ return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }catch(e){ return ''; } };
const hm24 = (d, tz) => { const o = {hour:'2-digit',minute:'2-digit',hourCycle:'h23'}; if(tz) o.timeZone = tz; try{ return new Intl.DateTimeFormat('en-GB',o).format(d); }catch(e){ return new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d); } };
const tzAbbr = (d, tz) => { try{ const o = {timeZoneName:'short'}; if(tz) o.timeZone = tz; const x = new Intl.DateTimeFormat('en-US',o).formatToParts(d).find(p=>p.type==='timeZoneName'); return x?x.value:''; }catch(e){ return ''; } };
const dateIn = (d, tz) => { try{ const o = tz?{timeZone:tz}:{}; return new Intl.DateTimeFormat('en-CA',o).format(d); }catch(e){ return ymd(d); } };
const evTs = e => e.ts ? new Date(e.ts) : null;
function evTime(e, long){
  const d = evTs(e); if(!d) return partLabel(e.part);
  let s = hm24(d);
  const shift = Math.round((parseYmd(dateIn(d)) - parseYmd(dateIn(d, e.tz||undefined)))/864e5);
  if(shift) s += shift>0 ? ' +'+shift+'d' : ' '+shift+'d';
  return long ? s+' '+tzAbbr(d) : s;
}
const evByCreator = e => { const d = evTs(e); if(!d || !e.tz || e.tz===myTz()) return ''; if(hm24(d,e.tz)===hm24(d)) return ''; return `${hm24(d,e.tz)} ${tzAbbr(d,e.tz)} for ${userName(e.creator)}`; };
const cmpEv = (a,b) => (a.ts||0)-(b.ts||0) || (a.date+partIdx(a.part)).localeCompare(b.date+partIdx(b.part));
function timeOptions(parts){
  return parts.map(p=>`<optgroup label="${p.label}">${PART_HOURS[p.k].flatMap(h=>[0,30].map(m=>`${pad(h)}:${pad(m)}`)).map(x=>`<option value="${x}">${x}${p.k==='n'&&+x.slice(0,2)<6?' (after midnight)':''}</option>`).join('')}</optgroup>`).join('');
}
const has = (m,d,k) => !!(m[d] && m[d][k]);
const dayHas = (m,d) => !!m[d] && Object.keys(m[d]).length > 0;
function setPart(m,d,k,on){ const o = m[d] || (m[d] = {}); if(on) o[k] = true; else delete o[k]; if(!Object.keys(o).length) delete m[d]; }
const myAvailMap = () => isGM() ? db.avail : (db.pavail[db.session] = db.pavail[db.session] || {});
const freePlayers = (d,k) => db.users.filter(u => u.email !== CFG.gmEmail && (db.allowed.includes(u.email) || u.test) && (k ? has(db.pavail[u.email]||{}, d, k) : dayHas(db.pavail[u.email]||{}, d)));
const shortDate = d => parseYmd(d).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

const today = new Date();
const PAGE = document.body.dataset.view || 'calendar';
const PAGE_FILES = {'home': 'home.html', 'map': 'map.html', 'calendar': 'calendar.html', 'rumors': 'rumors.html', 'known': 'known.html', 'wiki': 'wiki.html', 'chars': 'crawlers.html', 'settings': 'profile.html', 'members': 'users.html'};
const PAGE_FILE = location.pathname.split('/').pop() || 'index.html';
const nextPage = () => { const n = new URLSearchParams(location.search).get('next'); return Object.values(PAGE_FILES).includes(n) ? n : 'home.html'; };
const ssGet = k => { try{ return sessionStorage.getItem(k); }catch(e){ return null; } };
const ssSet = (k,v) => { try{ v==null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k,v); }catch(e){} };
const ui = { pwMsg:'', avMode:'usual', avWeek:0, calEdit:false, actAs: ssGet('sd-actas') || null, view:PAGE==='login'?'calendar':(PAGE==='rumors'||PAGE==='known')?'wiki':PAGE, wtab: PAGE==='known'?'known':PAGE==='rumors'?'rumors':(ssGet('sd-wtab')||'rumors'), year:today.getFullYear(), month:today.getMonth(), sel:null, editing:null, msg:'', qpart:'all', loginErr:'', loading:true, busy:false };

/* ============ ANSI-STYLE PIXEL ART + FRAMES ============ */
const BF = {"A":["   #   ","  # #  "," #   # ","#     #","#######","#     #","#     #"],"B":["###### ","#     #","#     #","###### ","#     #","#     #","###### "],"C":[" ##### ","#     #","#      ","#      ","#      ","#     #"," ##### "],"D":["###### ","#     #","#     #","#     #","#     #","#     #","###### "],"E":["#######","#      ","#      ","#####  ","#      ","#      ","#######"],"F":["#######","#      ","#      ","#####  ","#      ","#      ","#      "],"G":[" ##### ","#     #","#      ","#  ####","#     #","#     #"," ##### "],"H":["#     #","#     #","#     #","#######","#     #","#     #","#     #"],"I":["###"," # "," # "," # "," # "," # ","###"],"J":["      #","      #","      #","      #","#     #","#     #"," ##### "],"K":["#    #","#   # ","#  #  ","###   ","#  #  ","#   # ","#    #"],"L":["#      ","#      ","#      ","#      ","#      ","#      ","#######"],"M":["#     #","##   ##","# # # #","#  #  #","#     #","#     #","#     #"],"N":["#     #","##    #","# #   #","#  #  #","#   # #","#    ##","#     #"],"O":["#######","#     #","#     #","#     #","#     #","#     #","#######"],"P":["###### ","#     #","#     #","###### ","#      ","#      ","#      "],"Q":[" ##### ","#     #","#     #","#     #","#   # #","#    # "," #### #"],"R":["###### ","#     #","#     #","###### ","#   #  ","#    # ","#     #"],"S":[" ##### ","#     #","#      "," ##### ","      #","#     #"," ##### "],"T":["#######","   #   ","   #   ","   #   ","   #   ","   #   ","   #   "],"U":["#     #","#     #","#     #","#     #","#     #","#     #"," ##### "],"V":["#     #","#     #","#     #","#     #"," #   # ","  # #  ","   #   "],"W":["#     #","#  #  #","#  #  #","#  #  #","#  #  #","#  #  #"," ## ## "],"X":["#     #"," #   # ","  # #  ","   #   ","  # #  "," #   # ","#     #"],"Y":["#     #"," #   # ","  # #  ","   #   ","   #   ","   #   ","   #   "],"Z":["#######","     # ","    #  ","   #   ","  #    "," #     ","#######"],"0":["  ###  "," #   # ","#     #","#     #","#     #"," #   # ","  ###  "],"1":["  #  "," ##  ","# #  ","  #  ","  #  ","  #  ","#####"],"2":[" ##### ","#     #","      #"," ##### ","#      ","#      ","#######"],"3":[" ##### ","#     #","      #"," ##### ","      #","#     #"," ##### "],"4":["#      ","#    # ","#    # ","#    # ","#######","     # ","     # "],"5":["#######","#      ","#      ","###### ","      #","#     #"," ##### "],"6":[" ##### ","#     #","#      ","###### ","#     #","#     #"," ##### "],"7":["#######","#    # ","    #  ","   #   ","  #    ","  #    ","  #    "],"8":[" ##### ","#     #","#     #"," ##### ","#     #","#     #"," ##### "],"9":[" ##### ","#     #","#     #"," ######","      #","#     #"," ##### "],"-":["     ","     ","     ","#####","     ","     ","     "],"'":["###","###"," # ","#  ","   ","   ","   "],":":[" # ","###"," # ","   "," # ","###"," # "],".":["   ","   ","   ","   ","###","###","###"],"!":["###","###","###"," # ","   ","###","###"],"?":[" ##### ","#     #","      #","   ### ","   #   ","       ","   #   "],"&":["  ##   "," #  #  ","  ##   "," ###   ","#   # #","#    # "," ###  #"]," ":["   ","   ","   ","   ","   ","   ","   "]};
const COL=['#f7f7f7','#f7f7f7','#e6e6e6','#c4c4c4','#a4a4a4','#c4c4c4','#878787','#878787'];
const BC='#878787';
const AG={"A": ["       d8888 ", "      d88888 ", "     d88P888 ", "    d88P 888 ", "   d88P  888 ", "  d88P   888 ", " d8888888888 ", "d88P     888 "], "B": ["888888b.   ", "888  \"88b  ", "888  .88P  ", "8888888K.  ", "888  \"Y88b ", "888    888 ", "888   d88P ", "8888888P\"  "], "C": [" .d8888b.  ", "d88P  Y88b ", "888    888 ", "888        ", "888        ", "888    888 ", "Y88b  d88P ", " \"Y8888P\"  "], "D": ["8888888b.  ", "888  \"Y88b ", "888    888 ", "888    888 ", "888    888 ", "888    888 ", "888  .d88P ", "8888888P\"  "], "E": ["8888888888 ", "888        ", "888        ", "8888888    ", "888        ", "888        ", "888        ", "8888888888 "], "F": ["8888888888 ", "888        ", "888        ", "8888888    ", "888        ", "888        ", "888        ", "888        "], "G": [" .d8888b.  ", "d88P  Y88b ", "888    888 ", "888        ", "888  88888 ", "888    888 ", "Y88b  d88P ", " \"Y8888P88 "], "H": ["888    888 ", "888    888 ", "888    888 ", "8888888888 ", "888    888 ", "888    888 ", "888    888 ", "888    888 "], "I": ["8888888 ", "  888   ", "  888   ", "  888   ", "  888   ", "  888   ", "  888   ", "8888888 "], "J": ["  888888 ", "    \"88b ", "     888 ", "     888 ", "     888 ", "     888 ", "     88P ", "     888 "], "K": ["888    d8P  ", "888   d8P   ", "888  d8P    ", "888d88K     ", "8888888b    ", "888  Y88b   ", "888   Y88b  ", "888    Y88b "], "L": ["888      ", "888      ", "888      ", "888      ", "888      ", "888      ", "888      ", "88888888 "], "M": ["888b     d888 ", "8888b   d8888 ", "88888b.d88888 ", "888Y88888P888 ", "888 Y888P 888 ", "888  Y8P  888 ", "888   \"   888 ", "888       888 "], "N": ["888b    888 ", "8888b   888 ", "88888b  888 ", "888Y88b 888 ", "888 Y88b888 ", "888  Y88888 ", "888   Y8888 ", "888    Y888 "], "O": [" .d88888b.  ", "d88P\" \"Y88b ", "888     888 ", "888     888 ", "888     888 ", "888     888 ", "Y88b. .d88P ", " \"Y88888P\"  "], "P": ["8888888b.  ", "888   Y88b ", "888    888 ", "888   d88P ", "8888888P\"  ", "888        ", "888        ", "888        "], "Q": [" .d88888b.  ", "d88P\" \"Y88b ", "888     888 ", "888     888 ", "888     888 ", "888 Y8b 888 ", "Y88b.Y8b88P ", " \"Y888888\"  "], "R": ["8888888b.  ", "888   Y88b ", "888    888 ", "888   d88P ", "8888888P\"  ", "888 T88b   ", "888  T88b  ", "888   T88b "], "S": [" .d8888b.  ", "d88P  Y88b ", "Y88b.      ", " \"Y888b.   ", "    \"Y88b. ", "      \"888 ", "Y88b  d88P ", " \"Y8888P\"  "], "T": ["88888888888 ", "    888     ", "    888     ", "    888     ", "    888     ", "    888     ", "    888     ", "    888     "], "U": ["888     888 ", "888     888 ", "888     888 ", "888     888 ", "888     888 ", "888     888 ", "Y88b. .d88P ", " \"Y88888P\"  "], "V": ["888     888 ", "888     888 ", "888     888 ", "Y88b   d88P ", " Y88b d88P  ", "  Y88o88P   ", "   Y888P    ", "    Y8P     "], "W": ["888       888 ", "888   o   888 ", "888  d8b  888 ", "888 d888b 888 ", "888d88888b888 ", "88888P Y88888 ", "8888P   Y8888 ", "888P     Y888 "], "X": ["Y88b   d88P ", " Y88b d88P  ", "  Y88o88P   ", "   Y888P    ", "   d888b    ", "  d88888b   ", " d88P Y88b  ", "d88P   Y88b "], "Y": ["Y88b   d88P ", " Y88b d88P  ", "  Y88o88P   ", "   Y888P    ", "    888     ", "    888     ", "    888     ", "    888     "], "Z": ["8888888888P ", "      d88P  ", "     d88P   ", "    d88P    ", "   d88P     ", "  d88P      ", " d88P       ", "d8888888888 "], "0": [" .d8888b.  ", "d88P  Y88b ", "888    888 ", "888    888 ", "888    888 ", "888    888 ", "Y88b  d88P ", " \"Y8888P\"  "], "1": [" d888   ", "d8888   ", "  888   ", "  888   ", "  888   ", "  888   ", "  888   ", "8888888 "], "2": [" .d8888b.  ", "d88P  Y88b ", "       888 ", "     .d88P ", " .od888P\"  ", "d88P\"      ", "888\"       ", "888888888  "], "3": [" .d8888b.  ", "d88P  Y88b ", "     .d88P ", "    8888\"  ", "     \"Y8b. ", "888    888 ", "Y88b  d88P ", " \"Y8888P\"  "], "4": ["    d8888  ", "   d8P888  ", "  d8P 888  ", " d8P  888  ", "d88   888  ", "8888888888 ", "      888  ", "      888  "], "5": ["888888888  ", "888        ", "888        ", "8888888b.  ", "     \"Y88b ", "       888 ", "Y88b  d88P ", " \"Y8888P\"  "], "6": [" .d8888b.  ", "d88P  Y88b ", "888        ", "888d888b.  ", "888P \"Y88b ", "888    888 ", "Y88b  d88P ", " \"Y8888P\"  "], "7": ["8888888888 ", "      d88P ", "     d88P  ", "    d88P   ", " 88888888  ", "  d88P     ", " d88P      ", "d88P       "], "8": [" .d8888b.  ", "d88P  Y88b ", "Y88b. d88P ", " \"Y88888\"  ", ".d8P\"\"Y8b. ", "888    888 ", "Y88b  d88P ", " \"Y8888P\"  "], "9": [" .d8888b.  ", "d88P  Y88b ", "888    888 ", "Y88b. d888 ", " \"Y888P888 ", "       888 ", "Y88b  d88P ", " \"Y8888P\"  "], ".": ["    ", "    ", "    ", "    ", "    ", "    ", "d8b ", "Y8P "], "-": ["       ", "       ", "       ", "       ", "       ", "888888 ", "       ", "       "], ":": ["    ", "    ", "    ", "d8b ", "Y8P ", "    ", "d8b ", "Y8P "], "'": ["d8b ", "88P ", "8P  ", "\"   ", "    ", "    ", "    ", "    "], " ": ["     ", "     ", "     ", "     ", "     ", "     ", "     ", "     "]};
const gl=w=>{ const rows=Array(8).fill(''); for(const ch of w){ (AG[ch]||AG['-']).forEach((r,i)=>{ rows[i]+=r+' '; }); } return rows.map(r=>r.replace(/\s+$/,'')); };
const mw=rows=>Math.max(...rows.map(r=>r.length));
const bspan=t=>`<span style="color:${BC}">${t}</span>`;
function segment(rows,C,topB,botB){
  const inner=C-2, out=[];
  const side=(txt,col)=>bspan('8')+`<span style="color:${col}">${esc(txt)}</span>`+bspan('8');
  const blank=side(' '.repeat(inner),'#fff');
  if(topB) out.push(bspan('8'.repeat(C)));
  out.push(blank);
  if(rows){ const w=mw(rows), l=Math.floor((inner-w)/2); rows.forEach((r,i)=>out.push(side(' '.repeat(l)+r.padEnd(inner-l),COL[i]))); out.push(blank); }
  if(botB) out.push(bspan('8'.repeat(C)));
  return out.join('\n');
}
function pix(text, p){
  const T=text.trim().toUpperCase(), big=p>=8;
  const pre=(html,fs,mt,mb)=>`<pre class="asc" style="font-size:${fs};margin:${mt} 0 ${mb}" aria-hidden="true">${html}</pre>`;
  if(big){
    const i=T.lastIndexOf(' ');
    const low=gl(T.slice(i+1)), top=i>0?gl(T.slice(0,i)):null;
    const Cl=mw(low)+10, Ct=top?mw(top)+10:0;
    const fsL=`min(16px,calc((100vw - 56px)/${(Cl*0.6).toFixed(1)}),${(1060/(Cl*0.6)).toFixed(1)}px)`;
    let html='';
    if(top) html+=pre(segment(top,Ct,true,false),`calc(${fsL} * ${(Cl/Ct).toFixed(4)})`,'.2rem','0');
    html+=pre(segment(low,Cl,!top,true),fsL,top?'0':'.2rem','.8rem');
    return `<div role="img" aria-label="${esc(text)}">${html}</div>`;
  }
  let lines=[gl(T)];
  const width=600;
  if(T.includes(' ') && mw(lines[0])*0.6*10>width) lines=T.split(' ').map(gl);
  const cols=Math.max(...lines.map(mw));
  const fs=`min(15px,calc((100vw - 130px)/${(cols*0.6).toFixed(1)}),${(width/(cols*0.6)).toFixed(1)}px)`;
  const body=lines.map(rows=>rows.map((r,i)=>`<span style="color:${COL[i]}">${esc(r)}</span>`).join('\n')).join('\n\n');
  return `<pre class="asc" style="font-size:${fs}" role="img" aria-label="${esc(text)}">${body}</pre>`;
}
const SKULL="                          :.\n                        :-+-\n                       :*#**=:\n                     :+*#*+%%#+.\n               .    :*%%#-=%@%#-\n              .-. :=*#*%#-+%*++=.\n              -+:=#%%%%%++*+=***-                               ..--=-.\n              :==#@%%@@#=#%%%%%%*:                            :.=###+*+:\n              -#%%@%%%%=.=##*#%%@%+:       :=-               .=+#%#**%#*:\n             .-+%%@%%*-. .=##%%%@@@*-.    -*#+.            .-++=##==##**:\n             :-:=*%%%#:  ::=%@%%@#+++-.   =##=          .-=*%@%=**..:-=*+.\n             :.  .:-**::=+:-#%#+-:    .--.=#*-.      :=+*%%*%@@%%*:++=+*#-\n             :..   -*=:*##+-...  .    .-+-+*+-=+-:.  .=#@%%*%@@@%++@@%%%%#:\n            .:.:.  :=-===-.     :-:     :+-=+=----.   -*%%%##%%%*+#%#**%@%+.\n            .. :.  .:.:        ...:      :.:-.      .  :*#%%#+++==*%#**%%%%-.       .\n            .  .   .--=:.     .--.      .. .-.    ..:.  .-+*%*+:-=+%@@%@%%#+-     .::\n             ::-..-=*#*++: ...:+=-:::..---:-:    .-- ..  :*+##:.=**%%%%#+=..     :+*-\n           ..-+*++***+=##***#*+#%#*##*#%*+++-.    --.     ::--.:*#=---:.        :+*=:           .\n          .++==+--*#+-=+=#%@%+-#*=**#####=+##+:-----:.    ..-.. ..          :=:.=#=:.         ...\n          .=++**--++:+%+=##+=++*+=+-=++*#++*#%%#+=**+=:...-==...      :...  :=*+++:.         .:.\n         .=*###*-==+=*#--#*::####%#+#**%++###%%*::+*#*+++=++*=-=.     -:--.  .=#+:          ::..\n        .+##++*##*::..-=+*++-+++*#++*=+**+##%%%#-=##*=:---*+-+*++-..  ::..    :-.        .. ::\n        .-=-:--***-:==#***++==+***==+=+=--+**====*#*=+=::-+*==*#*++*==-:       .. ..    .-.\n     ...:-:=+*+*++-+**%**%%#*****==+#%%#*+***=:. -===**++==*#*##=*##++*=.  .. .. ...:  .::...\n   .:=*#*++=-+-=-=+=**%**%**#%#+=++#%#*+--::-***=**+=-:.-=-+**##++=::=+*=-::. .  :.   .:::...\n  .=++*+*##+-:.-+=+==+#+=*++*%#%#+-=***=-=+++++#*%#**#*++=====**##=:+*=-=**=-..  :.   ::.:..\n  :=+*=-++=+-...::: ..::.=**+#**+*+===**##%@%+==-#@%*#@%#===--==--:=#%*+##+-:-+-::.  :=-...\n .:-+=...  .  ..:==:.-====+==+====::==-.-+#%%*++=*@@#%@%%##+++##*+*#+++++-.. -++**=:.:=-\n ::-=:   .====+-:=*+*%@%%@%@@@%%@@#**+++-.:--. ..-#*==+**##==+##+====+=:  .-=-:=+=+*=::.\n .:-.  -*#%%#+=:+%@%%@@#*####*#####%%%@@%*+..:::.::. -++=--=**##+: ..-+*:.:-:.::: -++=:\n..    =%%@@@@%*--#@%%@%-...........-=++#%%%*-+#%##*--:...  .-=:=*+::..-#**#+:-=.  .:..\n    .=#@%%@@%%@%+*%%%@%*=.             .-+%%=:#@%**%%#*++=::.   :+**+++%%*%%##*+-     ..\n   .=###*=++::+%%**#%##%%+.               =#=:*@%+:=#%%#%%##*--:.:::-=*%@%##%%#*=::.  ..\n  .=+=-.       =#*+**++*#*:..              =+:-+*#- -*#*%%##@@@#+=:..:==++==+#**##+-:..\n  :+-.         :###*#%+.::...              -#*: .-- -%@%%%@%@@@%##*#*:.   -*+*#+**::--.\n  :=.         :*%#**#%+.    ....           =%%+:    :%@%@%@%@@@@@@@@@%#+-: .:=**+*..:=:.\n  .:.   .     .+**###%%=.  ....            =%#=---  .=*#%%@%@@@@@@%@@@@@@%+-  .-=+. .:-.\n   .-..:.      .:+####%%+:.               .*%#: --  .:+#%%@%@@@@@@%@@@%@@@@%*-. .:.:-=-.\n   .==..  ...    -*#*-#%%%*-:.          .:+%%%:    .++%%%%@%@@@@@@%@@@%@@@@@@%#=.   .:=:.\n   .=+: :=+*-    .-#*-#%%@%%%*=-=:...:=+#%%@@%+.    ..*%@%@%@@@@@@%@@@%@@@@@@%@%=.   .:....\n  .=*=..=*#%+     :##*%%%%%#=*%%#==*++%@@@@@@@%#*#*-::-*@@@%@@@@@@%@@@%@@@@@@%@@#+-    ..::\n  :##-:=+:+%#:::  -%%%%%%#%+-+%@@%%%*:*@@@@@@@@@@@@###*=+#@%@@@@@@%@@@%@@@@@@%@@%+=:     .:\n  -%#=*%*=*%%-+%+=#%%@@%%@#*%@@@@@@@%*%@@@@@@@@%++**+==:.-==*%@%%@%@@@%@@@%@@%@@@*-..  . ..\n  :#%*#@@@@@%=*@@%@@@@@@%@%@@@@@@@@@@@@%%@@@@%*-.=++=:  .:.-#*+**%%@@@%@@@@@@%@@*=-.  .:..\n  -#**#@#%@@@%@@@@@@@@@@%@%@@@%@@@@@@@@##%%@#-.   ....   ..:*%#++*#@%#+*##%%%#*+:.:...\n  -+..+%=*@@@%@@@%@@@##%%@%@@@%%@#+==+%%%#=-.      .:: .    =+-.  :*%%+++****=-.  ....\n  ..  :*=#@@@%@@@%@@@#+%@@%@@@%%###+: :-::...  ..-+*+::-:-. .  ... -%%#**#*+*=-.:. ..\n      .=***#%%#%%*%@@@%@%@%@@@%##@%#*. :--##*=-*#%%*::--:::.. :+*+-#%%**#+-:-:   ..\n      -*#*=+%#+%#+#%#*@@%@%@@@%#%@%*- .##=*@#*#@%%+:... . .-=-:-%##%@%+=*--.\n     :=+=+=+*==*=-##+*%%%@%#%#**#*=:  .#@**@@##@%*.       .-++**#*+*#+:.-:-:..    .\n     .-::.--:::=. :..==+##=-#+-**:.    +%#*#%%%@%+     . ..--=+=:. .:. ....\n    --=+*+*****%==+=-+==-:..--.:-..    =#*#*%%%@%=   .:... ....     ..:.\n   .++*#%#%%%##@**#+*@%*=**=.::.  ==:.+%#=#%%%%#*-     ....         ..::\n   .+**%#=#%*%@%%%@%%@@@%@@%*%#+==+**+%@*=%@@%#+*=.    .::::..:      ...\n    :*#%%*#%#%@#%%@#%@@@@@@@@@@@@@%#%%@*=*%@@%%%#:     .. ...\n    .*%@%%@@@@@%%%@%@@@@@@@@@@@@@@@%@@#.-%@@@%%%=.\n    :#%@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@#=.=%@@@%*-.\n    :#%@@@@@@@@@@@@@@@@%%%%%%%%%%%@#==*#%%%%#=.\n   .+%##**##*#%%%%@%##=-.....::::-+- :+***+-.\n   -*=:.     ..::-=-:.\n   ..\n               ..";
function skullArt(px=8,vh=52){
  const fs=`min(${px}px,calc(${vh}vh / 63.2),calc((100vw - 40px) / 58.2))`;
  return `<pre class="asc skull" style="font-size:${fs}" role="img" aria-label="A skull wearing a crown">${esc(SKULL)}</pre>`;
}
(function(){ const st=document.createElement('style'); const bars='|\\A'.repeat(300);
  st.textContent=`.bl:before,.br:before{content:"${bars}"}`; document.head.appendChild(st); })();
/* Signup collects a phone number and availability, but the request row on the
   server has no column for either, so request.js leaves them here. Claim them
   the first time that same person signs in on this device. */
function claimSignup(){
  let g; try{ g = JSON.parse(localStorage.getItem('wm-signup-v1')||'null'); }catch(e){ return false; }
  if(!g || !db.session || String(g.email).toLowerCase() !== String(db.session).toLowerCase()) return false;
  let touched = false;
  if(g.phone){ const u = db.users.find(x=>x.email===db.session);
    if(u && !u.phone){ u.phone = g.phone; touched = true; } }
  if(g.rec && Object.keys(g.rec).length){
    db.rec = db.rec || {};
    if(!db.rec[db.session] || !Object.keys(db.rec[db.session]).length){
      db.rec[db.session] = g.rec; touched = true; }
  }
  try{ localStorage.removeItem('wm-signup-v1'); }catch(e){}
  return touched;
}
const PW_RULES = [
  ['8 characters or more', p => p.length >= 8],
  ['a letter',             p => /[A-Za-z]/.test(p)],
  ['a number',             p => /[0-9]/.test(p)],
  ['a symbol',             p => /[^A-Za-z0-9]/.test(p)]
];
const pwOk = p => PW_RULES.every(r => r[1](p || ''));
function pwChecklist(p){
  return '<ul class="pwrules">' + PW_RULES.map(r =>
    '<li class="' + (r[1](p||'') ? 'yes' : '') + '">'
    + (r[1](p||'') ? '\u2713' : '\u00b7') + ' ' + r[0] + '</li>').join('') + '</ul>';
}
const artTitle = t => `<h2 class="ptitle">${esc(t)}</h2>`;
function frame(root){ /* ASCII card frames retired - ui.css draws .card */ }

/* ============ VIEWS ============ */
function render(){
  const app = document.getElementById('app');
  if(ui.loading || !db){ app.innerHTML = '<div class="login"><p class="muted" style="text-align:center">Loading...</p></div>'; return; }
  if(!db.session){
    if(PAGE!=='login'){ location.replace('index.html?next=' + encodeURIComponent(PAGE_FILE)); return; }
    app.innerHTML = authView(); frame(app); fitLogin(); return;
  }
  if(PAGE==='login'){ location.replace(nextPage()); return; }
  if((PAGE==='map'||PAGE==='members') && (!isRealGM() || pview())){ location.replace('calendar.html'); return; }   /* GM-only pages */
  { const T = {home:'Home',calendar:'Calendar',crawls:'Sessions',map:'Map',chars:'Characters',members:'Users',avail:'Availability',settings:'Profile',rules:'Rules',spells:'Spells',wiki:'Info'}; document.title = 'Shadowdark \u00b7 ' + (T[PAGE]||''); }
  const _bk = document.getElementById('bnkeep'); if(_bk) _bk.remove();
  const oldMap = document.getElementById('hexmap'); if(oldMap) ui.mapScroll = {l:oldMap.scrollLeft, t:oldMap.scrollTop};
  const _pageY = (typeof keepY === 'object' && keepY.y) || window.scrollY || 0;
  app.innerHTML = `
    ${actBar()}${pviewBar()}
    <div class="card menu">
      <nav>
        <a href="home.html" class="${ui.view==='home'?'on':''}"><span class="tl-f">Home</span><span class="tl-s">Home</span></a>
        <a href="calendar.html" class="${ui.view==='calendar'?'on':''}"><span class="tl-f">Dates</span><span class="tl-s">Dates</span></a>
        <a href="crawlers.html" class="${ui.view==='chars'||ui.view==='edit'?'on':''}"><span class="tl-f">Party</span><span class="tl-s">Party</span></a>
        <a href="wiki.html" class="${ui.view==='wiki'?'on':''}"><span class="tl-f">Info</span><span class="tl-s">Info</span></a>
        <a href="profile.html" class="${ui.view==='settings'||ui.view==='members'?'on':''}"><span class="tl-f">Profile</span><span class="tl-s">Prof</span></a>
        <button data-a="signout" class="btn"><span class="tl-f">Log off</span><span class="tl-s">Log off</span></button>
      </nav>
    </div>
    <main class="pgframe">${ui.msg?`<div class="banner">${esc(ui.msg)}</div>`:''}${
      ui.view==='home' ? homeView() : ui.view==='wiki' ? wikiView() : ui.view==='calendar' ? calendarView() : ui.view==='chars' ? charsView() : ui.view==='avail' ? availView() : ui.view==='settings' ? settingsView() : ui.view==='members' ? settingsView() : ui.view==='map' ? mapView() : editView()
    }<div class="foot"><span class="who">${esc(me().name)}${isGM()?' <span class="badge">GM</span>':''} &lt;${esc(db.session)}&gt;</span><span id="netstat">${esc(net.status||'saved')}</span></div></main>`;
  if(_bk){ const _nb = document.getElementById('bnkeep'); if(_nb) _nb.replaceWith(_bk); }
  ui.msg = '';
  frame(app);
  const hmEl = document.getElementById('hexmap');
  if(hmEl){ const SW = +hmEl.dataset.sw || +hmEl.dataset.s, SH = +hmEl.dataset.sh || +hmEl.dataset.s,
      fit = Math.max(.2, Math.min(3, Math.min((hmEl.clientWidth-2)/SW, (hmEl.clientHeight-2)/SH))),
      sc = Math.max(.2, Math.min(4, fit * (ui.mapZoom||1))), w = hmEl.querySelector('.hxw'), inn = hmEl.querySelector('.hxin');
    inn.style.transform = `scale(${sc})`; inn.style.transformOrigin = '0 0';
    w.style.width = (SW*sc)+'px'; w.style.height = (SH*sc)+'px'; w.style.position = 'relative';
    if(ui.mapCenter){ const c = ui.mapCenter; ui.mapCenter = null; ui.mapScroll = null;
      hmEl.scrollLeft = c.x * hmEl.scrollWidth - hmEl.clientWidth/2; hmEl.scrollTop = c.y * hmEl.scrollHeight - hmEl.clientHeight/2; }
    else if(ui.mapScroll){ hmEl.scrollLeft = ui.mapScroll.l; hmEl.scrollTop = ui.mapScroll.t; }
    else { hmEl.scrollLeft = SW*sc/2 - hmEl.clientWidth/2; hmEl.scrollTop = SH*sc/2 - hmEl.clientHeight/2; }
    mapPan(hmEl); hexPopFollow(hmEl); placeHexPop(hmEl); }
  const _tq = document.getElementById('tileq');
  if(_tq){
    _tq.addEventListener('input', e => {
      ui.tileQ = e.target.value; ui.tileFocus = 1;
      clearTimeout(_tq._t); _tq._t = setTimeout(render, 140);   // one render per pause, not per key
    });
    if(ui.tileFocus){ _tq.focus(); const n = _tq.value.length; try{ _tq.setSelectionRange(n, n); }catch(e){} }
  }
  if(_pageY && !ui.scrollDay){ keepY.hold = Date.now() + 500;
    const _restore = () => { if(Math.abs((window.scrollY||0) - _pageY) > 1) window.scrollTo(0, _pageY); };
    _restore(); requestAnimationFrame(_restore); setTimeout(_restore, 60); setTimeout(_restore, 180); }
  if(ui.scrollDay){ ui.scrollDay=false; if(window.innerWidth<=850){ const dp=document.getElementById('daypanel'); if(dp) setTimeout(()=>dp.scrollIntoView({behavior:'smooth',block:'start'}),30); } }
}

function fitLogin(){ document.querySelectorAll('.login .bw').forEach(bw => { const fs = parseFloat(getComputedStyle(bw).fontSize) || 10; bw.style.setProperty('--k', (fs/16).toFixed(4)); bw.querySelectorAll('.fld input').forEach(i => i.style.setProperty('--k', (fs/16).toFixed(4))); }); }
window.addEventListener('resize', () => { if(document.querySelector('.login')) fitLogin(); });
function authView(){
  /* The old login form was absolutely positioned onto the banner's character
     grid. With the splash gone it is a normal panel like every other page. */
  return `<div class="login">
    <div class="card">
      <h2 class="ptitle">Login</h2>
      <form data-f="login" autocomplete="off">
        <label class="f2"><span>Username (your email)</span>
          <input name="email" type="text" inputmode="email" autocapitalize="none"
                 autocorrect="off" spellcheck="false" autocomplete="username" required></label>
        <label class="f2"><span>Password</span>
          <input name="password" data-pw type="password" autocomplete="current-password" required></label>
        <label class="chk" style="display:flex;align-items:center;margin:.5rem 0"><input type="checkbox" onchange="this.closest('form').querySelectorAll('[data-pw]').forEach(i=>{i.type=this.checked?'text':'password'})"> Show password</label>
        <button type="submit" class="btn" ${ui.busy?'disabled':''}>${ui.busy?'Checking...':'Log in'}</button>
      </form>
      ${ui.loginErr ? `<div class="err">${esc(ui.loginErr)}</div>` : ''}
      <div class="alt"><a href="request.html">Request access</a></div>
    </div>
  </div>`;
}

function monthGrid(mode){
  const gm = isGM(), my = myAvailMap();
  const first = new Date(ui.year, ui.month, 1), days = new Date(ui.year, ui.month+1, 0).getDate();
  let cells = '';
  for(let i=0;i<first.getDay();i++) cells += '<div class="day blank"><i class="cn tl"></i><i class="cn tr"></i><i class="cn bl"></i><i class="cn br"></i></div>';
  for(let d=1; d<=days; d++){
    const s = `${ui.year}-${pad(ui.month+1)}-${pad(d)}`, evs = eventsOn(s);
    const bandInfo = PARTS.map(p=>{
      const open = has(db.avail,s,p.k), fpl = freePlayers(s,p.k), fp = fpl.length, pe = evs.filter(e=>e.part===p.k);
      const names = esc(`${p.label}: `+(fpl.map(u=>u.name).join(', ')||'nobody free yet'));
      const me = !gm && has(my,s,p.k);
      let cls = 'bd', txt = '', sl = '';
      if(open) cls += ' open';
      if(open && fp>=2) cls += ' match';
      if(me) cls += ' mine';
      if(!open && !me && fp) cls += ' demand';
      if(mode==='cal' && pe.length){ const e = pe[0]; cls = 'bd ev' + (e.signups.length>=e.max?' full':(e.max-e.signups.length===1?' l1':(e.max-e.signups.length===2?' l2':'')));
        txt = esc(evTime(e))+(pe.length>1?' +'+(pe.length-1):''); sl = e.signups.length+'/'+e.max; }
      else if(mode==='avail' && pe.length) txt = esc(evTime(pe[0]));
      const act = mode==='avail' ? ` data-a="togPart" data-d="${s}" data-p="${p.k}"` : '';
      const fch = cls.includes(' ev')? (cls.includes('full')?'x':'=') : (cls.includes('mine')&&cls.includes('open')?'#': cls.includes('open')?'/': cls.includes('mine')?':': cls.includes('demand')?'.':' ');
      return {cls, key: cls==='bd' ? '' : cls.replace(' match',''), act, fch, names, txt, fp, sl};
    });
    const bandColor = c => c.includes(' ev') ? (c.includes('full')?'#e6e6e6':c.includes(' l1')?'#c4c4c4':c.includes(' l2')?'#e6e6e6':'#878787') : c.includes('mine')&&c.includes('open') ? '#f7f7f7' : c.includes('open') ? '#a4a4a4' : c.includes('mine') ? '#e6e6e6' : c.includes('demand') ? '#6e6e6e' : 'transparent';
    const bands = bandInfo.map((b,i)=>{
      const pv = bandInfo[i-1], nx = bandInfo[i+1];
      const ju = b.key && pv && pv.key && pv.key!==b.key, nb = b.key && nx && nx.key && nx.key!==b.key;
      const jt = b.key && bandInfo[i-1] && bandInfo[i-1].key===b.key, jb = b.key && bandInfo[i+1] && bandInfo[i+1].key===b.key;
      return `<div class="${b.cls}${jt?' jt':''}${jb?' jb':''}${nb?' nb':''}${ju?' ju':''}" style="--uc:${ju?bandColor(pv.cls):'transparent'}"${b.act} data-f="${b.fch.repeat(60)}" title="${b.names}"><span class="px">${b.txt}</span>${b.sl?`<span class="sl">${b.sl}</span>`:(b.fp?`<i class="pc">${b.fp}</i>`:'')}</div>`;
    }).join('');
    const cls = ['day', s<todayStr()?'past':'', mode==='cal'&&s===ui.sel?'sel':'', s===todayStr()?'today':''].join(' ');
    const dayAttr = mode==='cal' ? `data-a="day" data-d="${s}"` : '';
    const numAttr = mode==='avail' ? `data-a="togDay" data-d="${s}" title="Toggle the whole day"` : '';
    cells += `<div class="${cls}" ${dayAttr}><div class="bds">${bands}</div><div class="hd"><span class="num" ${numAttr}>${d}</span></div><i class="cn tl"></i><i class="cn tr"></i><i class="cn bl"></i><i class="cn br"></i></div>`;
  }
  for(let i=(first.getDay()+days)%7; i && i<7; i++) cells += '<div class="day blank"><i class="cn tl"></i><i class="cn tr"></i><i class="cn bl"></i><i class="cn br"></i></div>';
  return `<div class="cal">${DOW.map(x=>`<div class="dow">${x}</div>`).join('')}${cells}</div>`;
}
const partsLegend = `<span>Each day, top to bottom: Morning, Afternoon, Evening, Night</span>`;

function calendarView(){
  const first = new Date(ui.year, ui.month, 1);
  const monthName = first.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  const upcoming = db.events.filter(e=>e.date>=todayStr()).sort(cmpEv).slice(0,6);
  return nextCrawlCard() + upcomingBox() + `<div class="grid2">
    <div class="card">
      <div class="cal-head"><span style="flex:1;font-size:1.6rem;letter-spacing:.2em;text-transform:uppercase;color:var(--white)">${esc(monthName)}</span>
        <button class="btn ghost sm" data-a="month" data-n="-1">‹ Prev</button>
        <button class="btn ghost sm" data-a="month" data-n="0">Today</button>
        <button class="btn ghost sm" data-a="month" data-n="1">Next ›</button></div>
      <div style="margin:.2rem 0 .5rem"><button class="btn sm${ui.calEdit?'':' ghost'}" data-a="calEdit">${ui.calEdit?'Done editing':'Edit my availability'}</button></div>
      ${ui.calEdit?`<p class="small" style="margin:.2rem 0">${isGM()?'Click a band to open that part of the day for games, or a day number to toggle the whole day.':'Click a band for each part of the day you are free, or a day number to toggle the whole day.'}</p>`:''}
      ${monthGrid(ui.calEdit?'avail':'cal')}
      <div class="legend">${partsLegend}</div>
      <div class="legend"><span><i class="sw bx" style="background:transparent;border:2px solid #a4a4a4"></i>GM available</span><span><i class="sw bx" style="background:#262626;border:2px solid #a4a4a4"></i>highlighted: GM available and 3+ players free</span>${isGM()?'':'<span><i class="sw bx" style="background:transparent;border:2px solid #e6e6e6"></i>you are free</span><span><i class="sw bx" style="background:transparent;border:2px solid #f7f7f7"></i>match: GM available and you are free</span>'}<span><i class="sw bx" style="background:transparent;border:1px dashed #878787"></i>session (time, filled/total)</span><span><i class="sw bx" style="background:transparent;border:1px dashed #e6e6e6"></i>2 seats left</span><span><i class="sw bx" style="background:transparent;border:1px dashed #c4c4c4"></i>1 seat left</span><span><i class="sw bx" style="background:#454545;border:1px dashed #e6e6e6"></i>full</span><span><i class="sw bx" style="background:transparent;border:1px dashed #6e6e6e"></i>players free, GM unavailable</span><span style="color:var(--cyan)">number = players free</span></div>
      <div class="legend"><span>${isGM()?'<b>GM:</b> click a day to open or close its parts':'Click a day to mark when you are free, or to start or join a session'}</span></div>
    </div>
    <div>
      <div class="card" id="daypanel">${ui.sel ? dayPanel(ui.sel) : `<h3>Select a day</h3><p class="muted">Click a day on the calendar to see sessions${isGM()?' and set your availability':' or propose one'}.</p>`}</div>
      <div class="card" style="margin-top:1rem"><h3>System info</h3>${sysInfo()}</div>
    </div>
  </div>`;
}

function availView(){
  const gm = isGM();
  const monthName = new Date(ui.year, ui.month, 1).toLocaleDateString(undefined,{month:'long',year:'numeric'});
  const upcoming = Object.keys(db.avail).filter(d=>d>=todayStr() && dayHas(db.avail,d)).sort().slice(0,10);
  return `<div class="grid2"><div class="card">
    ${artTitle(gm ? 'GM Availability' : 'My Availability')}
    <p class="small">${gm ? 'Click a band to open that part of the day for games, or a day number to toggle the whole day.' : 'Click a band for each part of the day you are free, or a day number to toggle the whole day.'}</p>
    <div class="cal-head"><span class="strip">${esc(monthName)}</span><span style="flex:1"></span>
      <button class="btn ghost sm" data-a="month" data-n="-1">‹ Prev</button><button class="btn ghost sm" data-a="month" data-n="0">Today</button><button class="btn ghost sm" data-a="month" data-n="1">Next ›</button></div>
    ${monthGrid('avail')}
    <div class="legend">${partsLegend}</div>
    <div class="legend">${gm?'<span><i class="sw bx" style="background:transparent;border:2px solid #a4a4a4"></i>you are available</span>':'<span><i class="sw bx" style="background:transparent;border:2px solid #e6e6e6"></i>you are free</span><span><i class="sw bx" style="background:transparent;border:2px solid #a4a4a4"></i>GM available</span><span><i class="sw bx" style="background:transparent;border:2px solid #f7f7f7"></i>match</span>'}<span><i class="sw bx" style="background:transparent;border:1px dashed #6e6e6e"></i>other players free</span><span style="color:var(--cyan)">number = players free</span></div>
    <h3 style="margin-top:1rem">Quick set</h3>
    <div class="row" style="gap:.4rem;margin-top:.3rem;align-items:center"><span class="small" style="flex:0;white-space:nowrap">Part of day:</span>
      <select data-a="qpart" style="flex:0;width:auto"><option value="all" ${ui.qpart==='all'?'selected':''}>All day</option>${PARTS.map(p=>`<option value="${p.k}" ${ui.qpart===p.k?'selected':''}>${p.label}</option>`).join('')}</select></div>
    <div class="row" style="gap:.4rem;margin-top:.4rem">${DOW.map((x,i)=>`<button class="btn ghost sm" style="flex:0" data-a="dowSet" data-w="${i}">Every ${x}</button>`).join('')}<button class="btn danger sm" style="flex:0" data-a="clearMonth">Clear month</button></div>
    <p class="small muted">"Every Fri" marks the chosen part of every remaining Friday in the month shown. Press again to unmark.</p>
  </div>
  <div class="card"><h3>${gm?'Who is free on your open days':'Game days'}</h3>
    ${upcoming.length ? upcoming.map(d=>`<div class="small" style="margin:.5rem 0"><a href="#" data-a="day" data-d="${d}" data-go="calendar">${esc(longDate(d))}</a><br>${
      PARTS.filter(p=>has(db.avail,d,p.k)).map(p=>{const n=freePlayers(d,p.k), ev=eventsOn(d).filter(e=>e.part===p.k).length;
        return `<b>${p.label}:</b> ${n.length?`${n.length} free (${esc(n.map(u=>u.name).join(', '))})`:'<span class="muted">nobody yet</span>'}${ev?` <span class="muted">· ${ev} session${ev>1?'s':''}</span>`:''}`;}).join('<br>')}</div>`).join('') : '<p class="muted small">The GM has not opened any upcoming days yet.</p>'}
  </div></div>`;
}

function profileCard(){
  const u = me();
  return `<div class="card" style="max-width:560px">
    <form data-f="settings">
      <label>Display name</label><input name="name" value="${esc(u.name)}" required>
      <label>Phone number (optional)</label><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="555-123-4567" value="${esc(u.phone||'')}">
      <label style="display:flex;gap:.6rem;align-items:center;margin:.6rem 0"><input type="checkbox" name="showPhone" value="1" style="width:auto;min-height:0" ${u.showPhone?'checked':''}> Show my number to other users (on session sign-ups and the member list)</label>
      <label style="display:flex;gap:.6rem;align-items:center;margin:.6rem 0"><input type="checkbox" name="showEmail" value="1" style="width:auto;min-height:0" ${u.showEmail?'checked':''}> Show my email to other players</label>
      <p><button class="btn" type="submit">Save</button>${ui.msg==='Saved.'?' <span class="small"> display name updated: '+esc(u.name)+'</span>':''}</p>
    </form>
    <form data-f="ownpw" style="margin-top:1.5rem" autocomplete="off">
      <label>Change your password</label>
      ${db.mustChange ? '<p class="small">Your password was reset for you. Pick a new one.</p>'
        : '<input name="old" data-pw type="password" autocomplete="current-password" placeholder="current password" required>'}
      <input name="pw" data-pw type="password" autocomplete="new-password" placeholder="new password" maxlength="72" required>
      <div id="pwrules">${pwChecklist('')}</div>
      <input name="pw2" data-pw type="password" autocomplete="new-password" placeholder="type it again" maxlength="72" required>
      <label class="chk" style="display:flex;align-items:center;margin:.5rem 0"><input type="checkbox" onchange="this.closest('form').querySelectorAll('[data-pw]').forEach(i=>{i.type=this.checked?'text':'password'})"> Show password</label>
      <p><button class="btn" type="submit">Change password</button>
        ${ui.pwMsg?' <span class="small">'+esc(ui.pwMsg)+'</span>':''}</p>
    </form>
    <label style="display:flex;gap:.6rem;align-items:center;margin:1.5rem 0 0"><input type="checkbox" style="width:auto;min-height:0" ${localStorage.getItem('sd-crt')==='off'?'':'checked'} onchange="try{localStorage.setItem('sd-crt',this.checked?'on':'off')}catch(e){};document.documentElement.classList.toggle('nocrt',!this.checked)"> CRT screen effect (scanlines and glow, this device only)</label></div>`;
}

/* ============ AVAILABILITY EDITOR (Profile) ============
   Writes the same two keys the calendar page reads:
     db.rec[email]  -> {"d,b": true}            recurring "usual week"
     db.av2[email]  -> {"YYYY-MM-DD,b": bool}   one-off override for a date
   The calendar renders these read-only; this is the only place they are set. */
const AV_DAYS   = ["mon","tue","wed","thu","fri","sat","sun"];
const AV_BLOCKS = [570,660,750,840,930,1020,1110,1200];
const avHHMM = m => String(Math.floor(m/60)).padStart(2,"0")+String(m%60).padStart(2,"0");
const avH12  = m => { let h=Math.floor(m/60), x=m%60, ap=h>=12?"pm":"am";
                      h=h%12||12; return h+":"+String(x).padStart(2,"0")+ap; };
const avIso  = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")
                    +"-"+String(d.getDate()).padStart(2,"0");
function avWeekDates(){
  const n=new Date(), dow=(n.getDay()+6)%7;           // monday-first
  const mon=new Date(n.getFullYear(),n.getMonth(),n.getDate()-dow+(ui.avWeek|0)*7);
  return Array.from({length:7},(_,i)=>new Date(mon.getFullYear(),mon.getMonth(),mon.getDate()+i));
}
const avMe   = () => db.session;
const avRec  = () => ((db.rec = db.rec || {})[avMe()] = db.rec[avMe()] || {});
const avOvr  = () => ((db.av2 = db.av2 || {})[avMe()] = db.av2[avMe()] || {});
function avFree(d,b,dates){
  if(ui.avMode==='usual') return !!avRec()[d+','+b];
  const k=avIso(dates[d])+','+b, o=avOvr();
  if(k in o) return !!o[k];                            // an explicit false matters
  return !!avRec()[d+','+b];
}
function avSet(d,b,dates){
  if(ui.avMode==='usual'){
    const r=avRec(), k=d+','+b;
    if(r[k]) delete r[k]; else r[k]=true;
  } else {
    const k = avIso(dates[d])+','+b, o = avOvr();
    const want = !avFree(d,b,dates);          // what the click asks for
    const base = !!avRec()[d+','+b];          // what the usual week says
    if(want === base) delete o[k];            // agrees again: drop the override
    else o[k] = want;                         // differs: record it for this date
  }
}
function availEditor(){
  const dates=avWeekDates(), wk=ui.avMode==='week';
  const ov=avOvr(), rec=avRec();
  let n=0; for(let d=0;d<7;d++) for(let b=0;b<8;b++) if(avFree(d,b,dates)) n++;
  let h='<div class="card av">'+artTitle('My availability')
    +'<div class="avsub">When you are free to play. The GM sees this on the calendar '
    +'and schedules sessions into it.</div>'
    +'<div class="row avrow">'
    +'<button class="btn'+(!wk?' on':'')+'" data-a="avMode" data-v="usual">My usual week</button>'
    +'<button class="btn'+( wk?' on':'')+'" data-a="avMode" data-v="week">A specific week</button>'
    +'</div>';
  if(wk){
    const f=dates[0], l=dates[6], mn=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    h+='<div class="avwk"><button class="btn sm" data-a="avNav" data-v="-1">&lsaquo;</button>'
      +'<span>'+mn[f.getMonth()]+' '+f.getDate()+' &ndash; '+mn[l.getMonth()]+' '+l.getDate()
      +((ui.avWeek|0)===0?' (this week)':'')+'</span>'
      +'<button class="btn sm" data-a="avNav" data-v="1">&rsaquo;</button></div>';
  }
  h+='<table class="avgrid"><tr><th></th>';
  for(let d=0;d<7;d++) h+='<th>'+AV_DAYS[d]+(wk?'<i>'+dates[d].getDate()+'</i>':'')+'</th>';
  h+='</tr>';
  for(let b=0;b<8;b++){
    h+='<tr><td class="avt" title="'+avH12(AV_BLOCKS[b])+'">'+avHHMM(AV_BLOCKS[b])+'</td>';
    for(let d=0;d<7;d++){
      const on=avFree(d,b,dates);
      const dot = wk && ((avIso(dates[d])+','+b) in ov);
      h+='<td><button class="avc'+(on?' on':'')+(dot?' ovr':'')+'" data-a="avCell" '
        +'data-d="'+d+'" data-b="'+b+'" aria-pressed="'+(on?'true':'false')+'"></button></td>';
    }
    h+='</tr>';
  }
  h+='</table><div class="avsum">'+n+(wk?' free that week':' slots in your usual week')+'</div>'
    +'<div class="row avrow"><button class="btn" data-a="avClear">Clear '
    +(wk?'this week':'all')+'</button></div>';
  if(wk) h+='<div class="avsub">A change here only affects that week. '
    +'Changed slots get a dot.</div>';
  return h+'</div>';
}

function settingsView(){
  /* the GM's Users page lives here as a second sub-tab */
  if(isRealGM() && !pview()){
    const tab = ui.ptab || (ui.view==='members' || new URLSearchParams(location.search).get('tab')==='users' ? 'users' : 'me');
    const sub = `<div class="subtabs"><button class="btn sm${tab==='me'?' on':''}" data-a="ptab" data-v="me">My profile</button>`
      + `<button class="btn sm${tab==='users'?' on':''}" data-a="ptab" data-v="users">Users</button></div>`;
    if(tab==='users') return sub + usersPage();
    return sub + profileCard() + notifyCard() + specialCard() + '<div style="margin-top:1rem">' + availEditor() + '</div>' + pviewCard();
  }
  return profileCard() + notifyCard() + '<div style="margin-top:1rem">' + availEditor() + '</div>'
    + ((isRealGM() && !pview()) ? '' : '<div style="margin-top:1rem">' + membersView() + '</div>');
}
/* GM only: set the day for holidays that have no fixed date (Six-Lash, Imprisonment, ...) */
function specialCard(){
  const S = window.SkyCal; if(!S || !isRealGM()) return '';
  S.setSpecial(db.trig);
  const MO = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const fmt = d => { const [y,m,x] = d.split('-').map(Number); return WD[new Date(Date.UTC(y,m-1,x)).getUTCDay()] + ' ' + MO[m-1] + ' ' + x + ', ' + y; };
  const fulls = S.phasesInRange(todayYmd(), S.addDays(todayYmd(), 800)).filter(p => p.type === 'full');
  const rows = S.SPECIAL.map((h,i) => {
    const l = ((db.trig||{})[h.name] || []).slice().sort();
    const last = l.length ? +l[l.length-1].slice(0,4) : 0;
    return `<div class="sh"><b>${esc(h.name)} <small>${esc(h.whose)}</small></b><div class="small muted">Trigger: ${esc(h.trigger)}</div>`
      + (h.every && last ? `<div class="small">Last set for ${last}. Next due ${last + h.every}.</div>` : '')
      + `<div class="shl">${l.length ? l.map(d => `<span>${esc(fmt(d))} <button type="button" class="x" data-a="spDel" data-i="${i}" data-d="${d}" aria-label="Remove">&times;</button></span>`).join('') : '<span class="none">No date set</span>'}</div>`
      + (h.moon ? `<div class="row" style="margin:0 0 .3rem"><div style="flex:1"><label>Pick a full moon</label><select data-sppick="${i}"><option value="">Choose&hellip;</option>${fulls.map(p => `<option value="${p.date}">${esc(fmt(p.date))}</option>`).join('')}</select></div></div>` : '')
      + `<div class="row" style="align-items:end"><div style="flex:1"><label>Date</label><input type="date" data-spin="${i}" value="${esc((ui.spv||{})[i] || '')}"></div><div style="flex:0 0 auto"><button type="button" class="btn" data-a="spAdd" data-i="${i}">Set</button></div></div></div>`;
  }).join('');
  return `<div class="card" style="margin-top:1rem"><div class="lab">SPECIAL HOLIDAYS</div><p class="small muted">Holidays with no fixed date. Set the day when it is known and it shows on the calendar and in Coming up, like the others.</p>${rows}</div>`;
}
/* the date being typed is kept in ui.spv so a re-render never wipes it */
function spEdit(e){
  const d = e.target && e.target.dataset; if(!d) return;
  ui.spv = ui.spv || {};
  if(d.spin !== undefined) ui.spv[d.spin] = e.target.value;
  else if(d.sppick !== undefined && e.target.value){ ui.spv[d.sppick] = e.target.value; const i = document.querySelector('[data-spin="' + d.sppick + '"]'); if(i) i.value = e.target.value; }
}
document.addEventListener('input', spEdit, true);
document.addEventListener('change', spEdit, true);
function usersPage(){
  return requestsBlock() + '<div style="margin-top:1rem">' + membersView() + '</div>';
}
async function loadReqs(){
  if(!isRealGM()) return;
  try{ const r = await rpc('wm_requests_list', { p_token: net.token }); ui.reqs = (r && r.ok) ? r.items : []; ui.reqsErr = !(r && r.ok); }catch(e){ ui.reqs = []; ui.reqsErr = true; }
  render();
}
function requestsBlock(){
  if(!isRealGM()) return '';
  if(ui.reqs === undefined){ ui.reqs = null; loadReqs(); }
  if(ui.reqs === null) return '';
  const rows = ui.reqs.map(q => {
    const cs = '';
    return `<div class="mrow rq-row"><div class="mi"><div class="me">${esc(q.name)} &lt;${esc(q.email)}&gt;</div>
      <div class="small muted">${esc(String(q.created_at||'').slice(0,10))}</div>${cs}</div>
      <span style="display:flex;gap:.4rem"><button class="btn sm" data-a="reqOk" data-r="${esc(q.id)}">Approve</button><button class="btn danger sm" data-a="reqNo" data-r="${esc(q.id)}">Decline</button></span></div>`; }).join('');
  return `<div style="margin-top:1rem"><div class="card" style="max-width:720px">${artTitle('Access requests' + (ui.reqs.length ? ' (' + ui.reqs.length + ')' : ''))}
    ${ui.reqsErr ? '<p class="small muted">The request list is not set up on the server yet.</p>' : ui.reqs.length ? '<p class="small">Approving adds the email to the allowed list' + '. You still tell them yourself.</p>' + rows : '<p class="small muted">No pending requests.</p>'}</div></div>`;
}
async function resolveReq(id, ok){
  if(ui.reqBusy) return; ui.reqBusy = true;
  const idle = async () => { for(let i=0;i<50&&net.busy;i++) await new Promise(r=>setTimeout(r,100)); };
  try{
    clearTimeout(saveTimer); await idle(); try{ await push(); }catch(e){} await idle();
    const r = await rpc('wm_request_resolve', { p_token: net.token, p_id: id, p_approve: ok });
    if(r && r.ok){
      if(ok){ const l = await rpc('wm_load', { p_token: net.token }); if(l.ok) adopt(l.data, l.version, l.email); }
      ui.reqs = (ui.reqs||[]).filter(q => q.id !== id); ui.msg = ok ? 'Approved. They can log in now.' : 'Request declined.';
    } else ui.msg = 'Could not update that request.';
  }catch(e){ ui.msg = 'Could not reach the server.'; }
  ui.reqBusy = false; render();
}
function schedForm(){
  const evs = db.events.filter(e=>e.date>=todayStr()).sort(cmpEv), months = [...new Set(evs.map(e=>e.date.slice(0,7)))];
  const body = months.length ? months.map(m=>{ const [y,mo] = m.split('-').map(Number);
    return `<div style="margin:1.1rem 0 .3rem;color:var(--white);letter-spacing:.06em"><b>${esc(new Date(y,mo-1,1).toLocaleDateString(undefined,{month:'long'}).toUpperCase())} ${y}:</b></div>
    ${evs.filter(e=>e.date.slice(0,7)===m).map(e=>{ const mine = e.signups.some(x=>x.owner===db.session), full = e.signups.length>=e.max, d = parseYmd(e.date);
      return `<div style="margin:.45rem 0"><a href="#" data-a="day" data-go="calendar" data-d="${e.date}">${esc(d.toLocaleDateString(undefined,{month:'short'}))} ${d.getDate()}</a> @ <b style="color:#c4c4c4">${esc(evTime(e,true))}</b> · <b>${esc(e.title)}</b> <span class="muted">(${e.signups.length}/${e.max})</span>${mine?' <span class="badge">you</span>':''}
        <div class="small muted">${esc(e.location||'Location TBD')} · ${mine?'you are in':full?'full':'open'}${e.signups.length?' · '+e.signups.map(x=>{const c=charById(x.charId);return esc(c?c.name:'(deleted)')}).join(', '):''}</div></div>`}).join('')}`}).join('') : '<p class="muted">No sessions scheduled yet. Pick a day on the calendar to propose one.</p>';
  const openDates = Object.keys(db.avail).filter(d=>d>=todayStr() && PARTS.some(p=>has(db.avail,d,p.k))).sort(), dr = ui.schedDraft || {};
  const sd = openDates.includes(ui.schedDate) ? ui.schedDate : openDates[0], sparts = sd ? PARTS.filter(p=>has(db.avail,sd,p.k)) : [], mine = myChars();
  const form = !ui.sched ? '' : (!openDates.length && !isGM()) ? '<p class="small muted">The GM hasn\'t opened any days yet. Sessions can only be scheduled on days the GM has marked open.</p>' :
    `<form data-f="newEvent" style="margin:.6rem 0;border:1px dashed #454545;padding:.6rem">
      <label>Date</label>${isGM()?`<input type="date" name="date" required min="${todayStr()}" value="${esc(sd||todayStr())}">`:`<select name="date" data-a="schedDate">${openDates.map(d=>`<option value="${d}"${d===sd?' selected':''}>${esc(longDate(d))}</option>`).join('')}</select>`}
      <label>Title</label><input name="title" required placeholder="e.g. Delve into the Drowned Crypt" value="${esc(dr.title||'')}">
      <div class="row"><div><label>Start time <span class="small">(24h, ${esc(myTz()||'your time zone')})</span></label><select name="time">${timeOptions(isGM()?PARTS:sparts)}</select></div>
      <div><label>Max players</label><input name="max" type="number" min="1" max="12" value="${esc(dr.max||5)}" required></div></div>
      <p class="small muted">${isGM()?'As GM you can schedule any day and time, open or not. ':'Only days and times the GM has opened are listed. '}Others see this in their own time zone.</p>
      <label>Target / location</label><input name="location" placeholder="Where are you heading?" value="${esc(dr.location||'')}">
      <label>Notes</label><textarea name="notes" placeholder="Goals, what to bring...">${esc(dr.notes||'')}</textarea>
      <label>Join with (optional)</label><select name="char"><option value="">— don't sign up yet —</option>${mine.map(c=>`<option value="${c.id}"${dr.char===c.id?' selected':''}>${esc(c.name)} (${c.class&&c.class!=='None'?esc(c.class)+' ':''}${c.level})</option>`).join('')}</select>
      <p><button class="btn" type="submit">Create session</button> <button class="btn ghost" type="button" data-a="schedToggle">Cancel</button></p></form>`;
  return form;
}

function nextCrawlCard(){
  const evs = db.events.filter(e=>e.date>=todayStr()).sort(cmpEv), n = evs[0], rest = evs.slice(1, 6);
  let head;
  if(n){
    const mine = n.signups.some(x=>x.owner===db.session), full = n.signups.length>=n.max, d = parseYmd(n.date);
    const who = n.signups.map(x=>{const c=charById(x.charId); return esc(c?c.name:'(deleted)')}).join(', ');
    head = `<div class="nc-when">${esc(longDate(n.date))} <span class="nc-at">@</span> <b class="nc-time">${esc(evTime(n,true))}</b></div>
      <div class="nc-title">${esc(n.title)}</div>
      <div class="small">${esc(n.location||'Location TBD')}</div>
      <div class="small" style="margin:.3rem 0">${n.signups.length}/${n.max} signed up${mine?' <span class="badge">you</span>':full?' · full':' · open'}${who?' <span class="muted">· '+who+'</span>':''}</div>
      <div><button class="btn sm" data-a="day" data-d="${n.date}">${mine?'View / edit my signup':full?'View session':'Join this session'}</button></div>`;
  } else {
    head = `<p class="muted" style="margin:.3rem 0">No sessions scheduled yet. Pick an open day on the calendar below, or use the button to propose one.</p>`;
  }
  const more = '';
  return `<div class="card nc">${artTitle(n?'Next session':'Sessions')}${head}${more}
    <div style="margin:.6rem 0 0"><button class="btn sm${ui.sched?' ghost':' ghost'}" data-a="schedToggle">${ui.sched?'Close form':'+ Schedule a session'}</button></div>${schedForm()}</div>`;
}
/* ============ TEST USERS (GM only) ============ */
const isRealGM = () => net.real === CFG.gmEmail;
const TEST_FIRST = ['Brannoc','Mirelle','Dunstan','Ysolde','Gorm','Tam','Oska','Vex','Pip','Halric','Sable','Wren','Thorne','Isolde','Cobb','Nim','Rook','Maelis','Orin','Fenn'];
const pick = a => a[Math.floor(Math.random()*a.length)];
function randTestChar(owner){
  const c = ensureChar({id:uid(), owner, name:pick(TEST_FIRST), ancestry:pick(ANCESTRIES), class:pick(['Fighter','Priest','Thief','Wizard']), level:1, alignment:pick(ALIGNMENTS)}, true);
  STATS.forEach(k => { c.base[k] = d6like(6)+d6like(6)+d6like(6); });
  c.hpRolls = [rollHd(c)];
  normTalents(c);
  if(c.class==='Priest'||c.class==='Wizard'){ const al = derive(c).allow; c.spells = []; al.forEach((cnt,i)=>{ const L = [...SPELLS[c.class][i+1]]; for(let k=0;k<cnt && L.length;k++) c.spells.push(L.splice(Math.floor(Math.random()*L.length),1)[0]); }); }
  c.talents = c.talents.slice(0, talentSlots(c));
  const d = derive(c); c.stats = d.stats; c.hp = d.hp; c.ac = d.ac; c.at = Date.now(); return c;
}
const TEST_TITLES = ['Delve into the Drowned Crypt','Clear the Goblin Warren','Escort the Salt Caravan','Scout the Ashen Ridge','Loot the Sunken Chapel','Hunt the Marsh Wyrm','Map the Hollow Road','Raid the Bandit Tower','Find the Lost Prospectors','Burn out the Rat Kings'];
const TEST_PLACES = ['Drowned Crypt','Goblin Warren','Salt Road','Ashen Ridge','Sunken Chapel','Marsh','Hollow Road','Bandit Tower'];
function randomTestAvail(density){
  const t0 = new Date();
  db.users.filter(u=>u.test).forEach(u => {
    const m = {};
    for(let i=0;i<28;i++){ const row = {}; PARTS.forEach(p => { if(Math.random()<density) row[p.k] = 1; }); if(Object.keys(row).length) m[ymd(addDays(t0,i))] = row; }
    db.pavail[u.email] = m;
  });
}
function randomTestEvents(n){
  const tus = db.users.filter(u=>u.test);
  if(!tus.length) return 'Create test users first.';
  const slots = [], t0 = new Date();
  for(let i=0;i<42;i++){ const s = ymd(addDays(t0,i)); PARTS.forEach(p => { if(has(db.avail,s,p.k) && !db.events.some(e=>e.date===s && e.part===p.k)) slots.push({s,p}); }); }
  if(!slots.length) return 'No free GM-available slots. Open some days on your own availability first: sessions can only go on GM-available slots.';
  const chars = db.chars.filter(c => tus.some(u=>u.email===c.owner));
  let made = 0;
  while(made<n && slots.length){
    const {s,p} = slots.splice(Math.floor(Math.random()*slots.length),1)[0], hh = pick(PART_HOURS[p.k]), mm = pick([0,30]), dd = parseYmd(s);
    const when = new Date(dd.getFullYear(), dd.getMonth(), dd.getDate() + (p.k==='n' && hh<6 ? 1 : 0), hh, mm);
    const max = 3 + Math.floor(Math.random()*4), creator = pick(tus).email;
    const ev = {id:uid(), date:s, part:p.k, ts:when.getTime(), tz:myTz(), title:'[TESTEE] '+pick(TEST_TITLES), location:pick(TEST_PLACES), max, notes:'Generated test session.', creator, signups:[], test:1};
    const pool = [...chars].sort(()=>Math.random()-.5), want = Math.floor(Math.random()*(max+1));
    for(const c of pool){ if(ev.signups.length>=want) break; if(!ev.signups.some(x=>x.owner===c.owner)) ev.signups.push({charId:c.id, owner:c.owner}); }
    db.events.push(ev); made++;
  }
  return made ? made+' test session'+(made>1?'s':'')+' created.' : 'No sessions created.';
}
function clearTestData(){
  db.events.filter(e=>e.test).forEach(e => db.tomb.events.push(e.id));
  db.events = db.events.filter(e=>!e.test);
  db.users.filter(u=>u.test).forEach(u => { delete db.pavail[u.email]; });
  db.events.forEach(e => { e.signups = e.signups.filter(x => !db.users.some(u=>u.test&&u.email===x.owner)); });
}
function makeTestUsers(n, k){
  const used = new Set(db.users.map(u=>u.name));
  for(let i=0;i<n;i++){
    let nm; for(let t=0;t<30;t++){ nm = '[TESTEE] ' + pick(TEST_FIRST); if(!used.has(nm)) break; }
    if(used.has(nm)) nm += ' ' + (1+Math.floor(Math.random()*99));
    used.add(nm);
    const email = 'testee-' + uid() + '@test.invalid';
    db.users.push({email, name:nm, test:1});
    for(let j=0;j<k;j++) db.chars.push(randTestChar(email));
  }
}
function deleteTestUser(em){
  const u = db.users.find(x=>x.email===em); if(!u || !u.test) return;
  db.chars.filter(c=>c.owner===em).forEach(c => db.tomb.chars.push(c.id));
  db.chars = db.chars.filter(c=>c.owner!==em);
  db.events.forEach(e => { e.signups = e.signups.filter(x=>x.owner!==em); });
  db.events.filter(e=>e.test && e.creator===em).forEach(e => db.tomb.events.push(e.id)); db.events = db.events.filter(e=>!(e.test && e.creator===em));
  delete db.pavail[em]; db.users = db.users.filter(x=>x.email!==em);
  if(!db.tomb.users.includes(em)) db.tomb.users.push(em);
  if(ui.actAs===em){ ui.actAs = null; ssSet('sd-actas',null); db.session = net.real; }
}
function testUsersBlock(){
  const tus = db.users.filter(u=>u.test); if(!tus.length && !isGM()) return '';
  const rows = tus.map(u => { const cs = db.chars.filter(c=>c.owner===u.email);
    return `<div class="mrow"><div class="mi"><div class="me">${esc(u.name)}</div><div class="small muted">${cs.length?cs.map(c=>esc(c.name+' the '+c.ancestry+(c.class&&c.class!=='None'?' '+c.class:'')+' '+c.level)).join(' · '):'no characters'}</div></div>
      ${isGM()?`<span style="display:flex;gap:.4rem"><button class="btn sm" data-a="actAs" data-e="${esc(u.email)}">Act as</button><button class="btn danger sm" data-a="delTest" data-e="${esc(u.email)}">Delete</button></span>`:''}</div>`; }).join('');
  const opts = (a,b,sel) => Array.from({length:b-a+1},(_,i)=>`<option${a+i===sel?' selected':''}>${a+i}</option>`).join('');
  return `<div style="margin-top:1.4rem"><h2 class="ptitle">Test users</h2>
    <p class="small muted">${isGM()?'Fake users with fake characters for trying things out. Everyone can see them, marked [TESTEE]. They cannot log in.':'Fake users the GM uses for testing. They are marked [TESTEE].'}</p>
    ${isGM()?`<form data-f="mkTest" class="row" style="align-items:flex-end"><div><label>Users</label><select name="n">${opts(1,5,2)}</select></div><div><label>Characters each</label><select name="k">${opts(0,3,2)}</select></div><button class="btn sm" style="flex:0" type="submit">+ Create</button></form>`:''}
    ${rows}
    ${isGM()&&tus.length?`<div style="margin-top:1rem;color:var(--green);letter-spacing:.08em">-- RANDOM TEST DATA --</div>
      <form data-f="rndAvail" class="row" style="align-items:flex-end"><div><label>Test users' availability (next 4 weeks)</label><select name="d"><option value="0.25">Sparse</option><option value="0.45" selected>Normal</option><option value="0.7">Busy</option></select></div><button class="btn sm" style="flex:0" type="submit">Randomize</button></form>
      <form data-f="rndEvents" class="row" style="align-items:flex-end"><div><label>Random sessions on GM-available slots</label><select name="n">${opts(1,10,3)}</select></div><button class="btn sm" style="flex:0" type="submit">+ Create</button></form>
      <p style="margin-top:.6rem"><button class="btn ghost sm" data-a="clearTestData">Clear test sessions and availability</button></p>`:''}
    ${isGM()&&tus.length?`<p style="margin-top:.8rem"><button class="btn danger sm" data-a="delAllTest">Delete all test users</button></p>`:''}</div>`;
}
function actBar(){
  if(!(isRealGM() && ui.actAs)) return '';
  return `<div class="actbar"><span>ACTING AS ${esc(userName(db.session))}</span><button class="btn sm" data-a="unAct">Return to GM</button></div>`;
}
function pviewBar(){
  if(!(isRealGM() && pview())) return '';
  return `<div class="actbar"><span>PLAYER VIEW &middot; a preview, nothing is saved</span><button class="btn sm" data-a="pviewOff">Exit player view</button></div>`;
}
function pviewCard(){
  if(!isRealGM() || pview() || ui.actAs) return '';
  return `<div class="card" style="margin-top:1rem"><div class="lab">PLAYER VIEW</div>
    <div class="chline">See the site the way players see it. Nothing you tap there is saved.</div>
    <div class="cs-acts" style="margin-top:.5rem"><button class="btn" data-a="pviewOn">View as player</button></div></div>`;
}
async function loadSeen(){
  if(!isRealGM()) return;
  try{ const r = await rpc('wm_seen_list', { p_token: net.token }); ui.seen = (r && r.ok) ? r.items : []; }catch(e){ ui.seen = []; }
  render();
}
function agoTxt(iso){
  if(!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime())/60000));
  if(m < 2) return 'just now'; if(m < 60) return m + ' min ago';
  const h = Math.round(m/60); if(h < 24) return h + ' hr ago';
  const d = Math.round(h/24); if(d < 14) return d + (d===1?' day':' days') + ' ago';
  return new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric'});
}
function seenLine(em){
  if(ui.seen === undefined){ ui.seen = null; loadSeen(); }
  if(!ui.seen) return '';
  const r = ui.seen.find(x => x.email === em);
  return `<div class="small seen">${r ? `Last seen <b>${esc(agoTxt(r.last_seen))}</b>` : '<span class="muted">Not seen since this feature started</span>'}</div>`;
}
function membersView(){
  const rows = db.allowed.map(em => { const u = db.users.find(x=>x.email===em);
    if(!isGM()){   /* players see names; an email only if its owner chose to share it */
      if(!u) return '';
      const mail = (u.showEmail || em===db.session) ? `<div class="small muted">${esc(em)}${em===db.session && !u.showEmail ? ' <i>(only you see this)</i>' : ''}</div>` : '';
      return `<div class="mrow"><div class="mi"><div class="me">${esc(u.name)}${em===CFG.gmEmail?' <span class="muted small">GM</span>':''}</div>${mail}${phoneTag(em)?`<div class="small">${phoneTag(em)}</div>`:''}</div></div>`;
    }
    return `<div class="mrow"><div class="mi"><div class="me">${esc(em)}</div><div class="small ${u?'':'muted'}">${u?'joined as '+esc(u.name)+phoneTag(em):'not joined yet'}</div>${em===CFG.gmEmail?'':seenLine(em)}</div>
      ${em===CFG.gmEmail?'<span class="muted small">GM</span>':!isGM()?'':`<button class="btn sm" data-a="resetPw" data-e="${esc(em)}">Reset password</button> <button class="btn danger sm" data-a="removeMember" data-e="${esc(em)}">Remove</button>`}</div>`; }).join('');
  return `<div class="card" style="max-width:720px">
    ${isGM() ? artTitle('Members') : artTitle('Players')}
    <p class="small">${isGM()?'Only these emails can log in. Removing one locks that person out.':'Everyone playing in the Western Reaches. Emails show only for people who choose to share theirs.'}</p>
    ${rows}
    ${isGM()?`<form data-f="addMember" class="row" style="align-items:center;margin-top:1rem"><input name="email" type="email" placeholder="new user email" required><button class="btn sm" style="flex:0" type="submit">Add</button></form>`:''}
    ${testUsersBlock()}
  </div>`;
}
function sysInfo(){
  const up = db.events.filter(e=>e.date>=todayStr()).sort(cmpEv);
  const row = (k,v)=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`;
  return `<dl class="info">${row('Sysop',userName(CFG.gmEmail))}${row('Users',db.users.filter(u=>db.allowed.includes(u.email)).length)}${row('Characters',db.chars.length)}${row('Sessions',up.length+' upcoming')}${row('Next session',up[0]?longDate(up[0].date):'none yet')}</dl>`;
}
function editEventForm(e){
  const gm = isGM(), openParts = PARTS.filter(p => has(db.avail,e.date,p.k));
  return `<form data-f="editEvent" data-e="${e.id}" style="margin-top:.6rem;border:1px dashed #454545;padding:.6rem">
    <label>Title</label><input name="title" required value="${esc(e.title)}">
    <div class="row"><div><label>Date</label>${gm?`<input type="date" name="date" required min="${todayStr()}" value="${esc(e.date)}">`:`<input type="date" name="date" value="${esc(e.date)}" disabled><input type="hidden" name="date" value="${esc(e.date)}">`}</div>
    <div><label>Start time <span class="small">(24h, ${esc(myTz()||'your time zone')})</span></label><select name="time">${timeOptionsSel(gm?PARTS:(openParts.length?openParts:PARTS), evLocalHM(e))}</select></div>
    <div><label>Max players</label><input name="max" type="number" min="${Math.max(1,e.signups.length)}" max="12" value="${e.max}" required></div></div>
    <label>Target / location</label><input name="location" value="${esc(e.location||'')}">
    <label>Notes</label><textarea name="notes">${esc(e.notes||'')}</textarea>
    <p class="small muted">Everyone signed up keeps their place. Changing the time shows in each person's own time zone.</p>
    <p><button class="btn" type="submit">Save changes</button> <button class="btn ghost sm" type="button" data-a="editEventCancel">Cancel</button></p></form>`;
}
function timeOptionsSel(parts, sel){ return timeOptions(parts).replace('value="'+sel+'"', 'value="'+sel+'" selected'); }
function evLocalHM(e){ try{ const d = new Date(e.ts); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }catch(_){ return ''; } }
function dayPanel(s){
  const past = s < todayStr(), evs = eventsOn(s), mine = myChars(), gm = isGM(), my = myAvailMap();
  const openParts = PARTS.filter(p => has(db.avail,s,p.k));
  let h = `<h3>${esc(longDate(s))}</h3><div style="margin:.5rem 0">` + PARTS.map(p => {
    const open = has(db.avail,s,p.k), fp = freePlayers(s,p.k), on = has(my,s,p.k);
    return `<div class="prow"><div><b>${p.label}</b></div>
      <div class="small">${open?'<span style="color:var(--green)">GM available</span>':'<span class="muted">unavailable</span>'}<br>${fp.length?esc(fp.map(u=>u.name).join(', ')):'<span class="muted">no players free</span>'}</div>
      ${past?'':`<button class="btn sm ${on?'ghost':''}" data-a="togPart" data-d="${s}" data-p="${p.k}">${gm?(on?'Close':'Open'):(on?'Not free':"I'm free")}</button>`}</div>`;
  }).join('') + '</div>';
  h += evs.map(e => {
    const signed = e.signups.find(x => x.owner === db.session);
    const full = e.signups.length >= e.max;
    const free = mine.filter(c => !e.signups.some(x => x.charId === c.id));
    return `<div class="event">
      <h3>${esc(e.title)}</h3>
      <div class="small muted"><b class="tm">${esc(evTime(e,true))}</b> (${esc(partLabel(e.part))})${evByCreator(e)?` · <span title="Time zone of the person who proposed it">${esc(evByCreator(e))}</span>`:''} · ${esc(e.location||'Location TBD')} · proposed by ${esc(userName(e.creator))}</div>
      ${e.notes?`<p class="small">${esc(e.notes)}</p>`:''}
      <div><b class="small">Party (${e.signups.length}/${e.max}):</b><br>${
        e.signups.length ? e.signups.map(x=>{const c=charById(x.charId)||{name:'(deleted)',ancestry:'',class:'',level:'?'};
          return `<span class="pill">${esc(c.name)} · ${esc(c.ancestry)}${c.class&&c.class!=='None'?' '+esc(c.class):''} ${c.level} <span class="muted">(${esc(userName(x.owner))}${phoneTag(x.owner)})</span></span>`}).join('') : '<span class="muted small">No one yet.</span>'}</div>
      <div style="margin-top:.6rem">${
        past ? '' :
        signed ? `<button class="btn ghost sm" data-a="withdraw" data-e="${e.id}">Withdraw ${esc((charById(signed.charId)||{}).name||'')}</button>` :
        full ? '<span class="muted small">This session is full.</span>' :
        !free.length ? '<span class="muted small">Create a character first to sign up.</span>' :
        `<form data-f="signup" data-e="${e.id}" class="row" style="align-items:center"><select name="char">${free.map(c=>`<option value="${c.id}">${esc(c.name)} (${c.class&&c.class!=='None'?esc(c.class)+' ':''}${c.level})</option>`).join('')}</select><button class="btn sm" style="flex:0">Sign up</button></form>`
      }
      ${(gm||e.creator===db.session)&&!past?`<div class="hxrow" style="margin-top:.5rem"><button class="btn warn sm" data-a="editEvent" data-e="${e.id}">${ui.evEdit===e.id?'Close editor':'Edit session'}</button><button class="btn danger sm" data-a="cancelEvent" data-e="${e.id}">Cancel session</button></div>`:''}
      ${ui.evEdit===e.id&&(gm||e.creator===db.session)&&!past?editEventForm(e):''}</div>
    </div>`;
  }).join('');
  if((openParts.length || gm) && !past){
    h += `<details ${evs.length?'':'open'} style="margin-top:.75rem"><summary>Propose a session this day</summary>
      <form data-f="newEvent" data-d="${s}">
        <label>Title</label><input name="title" required placeholder="e.g. Delve into the Drowned Crypt">
        <div class="row"><div><label>Start time <span class="small">(24h, ${esc(myTz()||'your time zone')})</span></label><select name="time">${timeOptions(gm?PARTS:openParts)}</select></div>
        <div><label>Max players</label><input name="max" type="number" min="1" max="12" value="5" required></div></div>
        <p class="small muted">Other users see this converted to their own time zone.</p>
        <label>Target / location</label><input name="location" placeholder="Where are you heading?">
        <label>Notes</label><textarea name="notes" placeholder="Goals, what to bring..."></textarea>
        <label>Join with (optional)</label><select name="char"><option value="">— don't sign up yet —</option>${mine.map(c=>`<option value="${c.id}">${esc(c.name)} (${c.class&&c.class!=='None'?esc(c.class)+' ':''}${c.level})</option>`).join('')}</select>
        <p><button class="btn" type="submit">Create session</button></p></form></details>`;
  } else if(!openParts.length && !past && !gm) {
    h += '<p class="muted small">Sessions can only be proposed on parts of the day the GM has opened.</p>';
  }
  return h;
}

function rosterStats(em){
  const mine = db.chars.filter(c=>c.owner===em && !c.lost);
  const lost = mine.filter(c=>c.lost);
  return { rolled: mine.length, lost: lost.length, living: mine.length - lost.length, chars: mine };
}
function rosterRow(u){
  const s = rosterStats(u.email), me = u.email===db.session;
  /* a collapsible list: your own player row starts open, the rest closed */
  ui.rosterOpen = ui.rosterOpen || {};
  const open = (u.email in ui.rosterOpen) ? ui.rosterOpen[u.email] : me;
  const sorted = s.chars.slice().sort((a,b)=>
    (!!a.lost - !!b.lost) || (b.level||0)-(a.level||0) || String(a.name).localeCompare(String(b.name)));
  const dead = db.chars.filter(c=>c.owner===u.email && c.lost).length;
  const counts = (s.chars.length ? s.chars.length + ' character' + (s.chars.length===1?'':'s') : 'no characters') + (dead ? ' &middot; ' + dead + ' fallen' : '');
  return `<div class="rost${me?' me':''}${open?' open':''}">
    <div class="rhead" data-a="rosterToggle" data-v="${esc(u.email)}">
      <span class="rtog">${open?'&#9662;':'&#9656;'}</span>
      <div class="rname">${esc(u.name)}${me?' <span class="muted small">(you)</span>':''}</div>
      <div class="rcount">${counts}</div>
    </div>
    ${open ? (sorted.length
      ? `<div class="chars">${sorted.map(c=>charCard(c)).join('')}</div>`
      : `<div class="rnone muted">No characters yet.</div>`) : ''}
  </div>`;
}
function charsView(){
  const allow = new Set((db.allowed || []).map(e => String(e).toLowerCase()));
  const players = db.users.filter(u => u.email !== CFG.gmEmail
    && (u.test || allow.has(String(u.email || '').toLowerCase())));
  const mine = players.filter(u=>u.email===db.session);
  const rest = players.filter(u=>u.email!==db.session)
    .sort((a,b)=>(!!a.test - !!b.test) || String(a.name).localeCompare(String(b.name)));
  const rows = [...mine, ...rest];
  const shown = new Set(rows.map(u=>u.email));
  const gmChars = (db.session===CFG.gmEmail)
    ? db.chars.filter(c=>c.owner===CFG.gmEmail).sort((a,b)=>(!!a.lost - !!b.lost)||String(a.name).localeCompare(String(b.name)))
    : [];
  const orphans = db.chars.filter(c=>c.owner!==CFG.gmEmail && !shown.has(c.owner) && !c.lost);
  const fallen = db.chars.filter(c=>c.lost && c.owner!==CFG.gmEmail);
  const sub = `<div class="subtabs"><button class="btn sm${ui.rtab!=='grave'?' on':''}" data-a="rtab" data-v="living">Party</button>`
    + `<button class="btn sm${ui.rtab==='grave'?' on':''}" data-a="rtab" data-v="grave">Graveyard${fallen.length?' ('+fallen.length+')':''}</button></div>`;
  if(ui.rtab==='grave') return sub + graveyardView(fallen);
  return `${sub}${isGM()
    ? `<div class="cal-head" style="justify-content:flex-end;gap:8px;flex-wrap:wrap"><select id="newOwner" style="max-width:55%">${players.map(u=>`<option value="${esc(u.email)}">${esc(u.name||u.email)}${u.test?' (test)':''}</option>`).join('')}</select><button class="btn" data-a="charNew">+ Add character</button></div>`
    : `<div class="small muted" style="margin:.2rem 0 .6rem">Your GM adds characters to the party. Ask them to add yours.</div>`}
  ${gmChars.length ? `<div class="rost"><div class="rhead" style="cursor:default"><div class="rname">On the GM account</div>
      <div class="rstats"><span><b>${gmChars.length}</b><i>left over</i></span></div><div class="rtog"></div></div>
    <div class="hpd" style="padding:.5rem .7rem">The GM does not play, so these are not in the party. Only you can see them.</div>
    <div class="chars">${gmChars.map(c=>charCard(c)).join('')}</div></div>` : ''}
  ${charPop()}
  ${(mine.length || gmChars.length || isGM()) ? '' : '<div class="card muted">No characters yet. Create one to sign up for sessions.</div>'}
  ${rows.map(u=>rosterRow(u)).join('')}
  ${orphans.length ? `<div class="rost"><div class="rhead"><div class="rname">Unclaimed</div>
      <div class="rstats"><span><b>${orphans.length}</b><i>characters</i></span></div><div class="rtog"></div></div>
    <div class="chars">${orphans.map(c=>charCard(c)).join('')}</div></div>` : ''}`;
}
function graveyardView(fallen){
  const list = fallen.slice().sort((a,b)=>(+b.lost||0)-(+a.lost||0));
  const when = c => { const t = +c.lost; return t > 1 ? new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : ''; };
  return `
    ${list.length ? `<div class="grave">${list.map(c => {
      const L = charLines(c);
      return `<div class="gr">
        <div class="chtop"><h3><s>${esc(c.name)||'Unnamed'}</s>${L.lvl}</h3>${isGM()?`<span class="chacts"><button class="btn sm danger" data-a="delChar" data-c="${esc(c.id)}">&times;</button></span>`:''}</div>
        <div class="grby">${esc(ownerName(c.owner))}${when(c) ? ' &middot; fell ' + esc(when(c)) : ''}</div>
        ${L.body}
        ${String(c.notes||'').trim() ? `<div class="chnote">${esc(c.notes).replace(/\n/g,'<br>')}</div>` : ''}
      </div>`; }).join('')}</div>` : '<div class="muted" style="padding:.4rem 0 .8rem">Nobody has fallen yet.</div>'}`;
}
const ownerName = em => { const u = db.users.find(x=>x.email===em); return u ? u.name : em; };
/* ============ RULES DATA (Shadowdark RPG v4.9.2) ============ */
const WEAPONS = {
  'Bastard sword':{t:'M',d:'1d8/1d10',s:2},'Club':{t:'M',d:'1d4',s:1},'Crossbow':{t:'R',d:'1d6',s:1},'Dagger':{t:'M/R',d:'1d4',s:1},
  'Greataxe':{t:'M',d:'1d8/1d10',s:2},'Greatsword':{t:'M',d:'1d12',s:2},'Javelin':{t:'M/R',d:'1d4',s:1},'Longbow':{t:'R',d:'1d8',s:1},
  'Longsword':{t:'M',d:'1d8',s:1},'Mace':{t:'M',d:'1d6',s:1},'Shortbow':{t:'R',d:'1d4',s:1},'Shortsword':{t:'M',d:'1d6',s:1},
  'Spear':{t:'M/R',d:'1d6',s:1},'Staff':{t:'M',d:'1d4',s:1},'Warhammer':{t:'M',d:'1d10',s:1}
};
const BASIC_GEAR = {'Arrows (20)':1,'Backpack':0,'Caltrops (one bag)':1,'Crossbow bolts (20)':1,'Crowbar':1,'Flask or bottle':1,'Flint and steel':1,
  'Grappling hook':1,'Iron spikes (10)':1,'Lantern':1,'Mirror':1,'Oil, flask':1,'Pole':1,'Rations (3)':1,'Rope, 60\'':1,'Torch':1};
const CRAWLING_KIT = [['Backpack',0],['Flint and steel',1],['Torch',1],['Torch',1],['Rations (3)',1],['Iron spikes (10)',1],['Grappling hook',1],['Rope, 60\'',1]];
const ARMORS = {'None':{ac:10,dex:1,slots:0,metal:0},'Leather armor':{ac:11,dex:1,slots:1,metal:0},'Chainmail':{ac:13,dex:1,slots:2,metal:1},'Plate mail':{ac:15,dex:0,slots:3,metal:1}};
const BACKGROUNDS = ['Urchin','Wanted','Cult Initiate',"Thieves' Guild",'Banished','Orphaned',"Wizard's Apprentice",'Jeweler','Herbalist','Barbarian','Mercenary','Sailor','Acolyte','Soldier','Ranger','Scout','Minstrel','Scholar','Noble','Chirurgeon'];
const DEITIES = {Lawful:['Saint Terragnis','Madeera the Covenant'],Neutral:['Gede','Ord'],Chaotic:['Memnon','Shune the Vile','Ramlaat','The Lost']};
const TALENT_LEVELS = [1,3,5,7,9];
const HD = {Fighter:8,Priest:6,Thief:4,Wizard:4};
const SPELLS = {
  Priest:{1:['Cure Wounds','Holy Weapon','Light','Protection From Evil','Shield of Faith','Turn Undead'],2:['Augury','Bless','Blind/Deafen','Cleansing Weapon','Smite','Zone of Truth'],
    3:['Command','Lay To Rest','Mass Cure','Rebuke Unholy','Restoration','Speak With Dead'],4:['Commune','Control Water','Flame Strike','Pillar of Salt','Regenerate','Wrath'],
    5:['Divine Vengeance','Dominion','Heal','Judgment','Plane Shift','Prophecy']},
  Wizard:{1:['Alarm','Burning Hands','Charm Person','Detect Magic','Feather Fall','Floating Disk','Hold Portal','Light','Mage Armor','Magic Missile','Protection From Evil','Sleep'],
    2:['Acid Arrow','Alter Self','Detect Thoughts','Fixed Object','Hold Person','Invisibility','Knock','Levitate','Mirror Image','Misty Step','Silence','Web'],
    3:['Animate Dead','Dispel Magic','Fabricate','Fireball','Fly','Gaseous Form','Illusion','Lightning Bolt','Magic Circle','Protection From Energy','Sending','Speak With Dead'],
    4:['Arcane Eye','Cloudkill','Confusion','Control Water','Dimension Door','Divination','Passwall','Polymorph','Resilient Sphere','Stoneskin','Telekinesis','Wall of Force'],
    5:['Antimagic Shell','Create Undead','Disintegrate','Hold Monster','Plane Shift','Power Word Kill','Prismatic Orb','Scrying','Shapechange','Summon Extraplanar','Teleport']}
};
const SPELLS_KNOWN = {
  Priest:[[2],[3],[3,1],[3,2],[3,2,1],[3,2,2],[3,3,2,1],[3,3,2,2],[3,3,2,2,1],[3,3,3,2,2]],
  Wizard:[[3],[4],[4,1],[4,2],[4,2,1],[4,3,2],[4,3,2,1],[4,4,2,2],[4,4,3,2,1],[4,4,4,2,2]]
};
const TITLES = {
  Fighter:{Lawful:['Squire','Cavalier','Knight','Thane','Lord/Lady'],Chaotic:['Knave','Bandit','Slayer','Reaver','Warlord'],Neutral:['Warrior','Barbarian','Battlerager','Warchief','Chieftain']},
  Priest:{Lawful:['Acolyte','Crusader','Templar','Champion','Paladin'],Chaotic:['Initiate','Zealot','Cultist','Scourge','Chaos Knight'],Neutral:['Seeker','Invoker','Haruspex','Mystic','Oracle']},
  Thief:{Lawful:['Footpad','Burglar','Rook','Underboss','Boss'],Chaotic:['Thug','Cutthroat','Shadow','Assassin','Wraith'],Neutral:['Robber','Outlaw','Rogue','Renegade','Bandit King/Queen']},
  Wizard:{Lawful:['Apprentice','Conjurer','Arcanist','Mage','Archmage'],Chaotic:['Adept','Channeler','Witch/Warlock','Diabolist','Sorcerer'],Neutral:['Shaman','Seer','Warden','Sage','Druid']}
};
const CLASS_INFO = {
  Fighter:{weapons:'All weapons',armor:'All armor and shields'},
  Priest:{weapons:'Club, crossbow, dagger, mace, longsword, staff, warhammer',armor:'All armor and shields'},
  Thief:{weapons:'Club, crossbow, dagger, shortbow, shortsword',armor:'Leather armor, mithral chainmail'},
  Wizard:{weapons:'Dagger, staff',armor:'None'}
};
const ANC_INFO = {
  Dwarf:{lang:'Common, Dwarvish',feat:'Stout: +2 HP, and you roll hit points per level with advantage.'},
  Elf:{lang:'Common, Elvish, Sylvan',feat:'Farsight: +1 to ranged attack rolls or +1 to spellcasting checks.'},
  Goblin:{lang:'Common, Goblin',feat:"Keen Senses: you can't be surprised."},
  Halfling:{lang:'Common',feat:'Stealthy: once per day, become invisible for 3 rounds.'},
  'Half-Orc':{lang:'Common, Orcish',feat:'Mighty: +1 to attack and damage rolls with melee weapons.'},
  Human:{lang:'Common plus one additional common language',feat:'Ambitious: one additional talent roll at 1st level.'}
};
const STAT_NAMES = {STR:'Strength',DEX:'Dexterity',CON:'Constitution',INT:'Intelligence',WIS:'Wisdom',CHA:'Charisma'};
const FREE_ROW = {id:'free',roll:'12',text:'Choose a talent or +2 points to distribute to stats',ch:{k:'free'}};
const statOpt = (list,amt) => ({k:'opt',o:list});
const TALENTS = {
  Fighter:[
    {id:'wm',roll:'2',text:'Gain Weapon Mastery with one additional weapon type',ch:{k:'weapon'},eff:v=>({wm:[v]})},
    {id:'atk',roll:'3-6',text:'+1 to melee and ranged attacks',eff:()=>({melee:1,ranged:1})},
    {id:'stat',roll:'7-9',text:'+2 to Strength, Dexterity, or Constitution',ch:statOpt(['STR','DEX','CON']),eff:v=>({stat:{[v]:2}})},
    {id:'arm',roll:'10-11',text:'+1 AC from one kind of armor',ch:{k:'opt',o:['Leather armor','Chainmail','Plate mail','Shield']},eff:v=>({armor:{[v]:1}})},
    FREE_ROW],
  Priest:[
    {id:'adv',roll:'2',text:'Gain advantage on casting one spell you know',ch:{k:'spell'},eff:v=>({adv:[v]})},
    {id:'atk',roll:'3-6',text:'+1 to melee or ranged attacks',ch:{k:'opt',o:['Melee','Ranged']},eff:v=>v==='Ranged'?{ranged:1}:{melee:1}},
    {id:'cast',roll:'7-9',text:'+1 to priest spellcasting checks',eff:()=>({cast:1})},
    {id:'stat',roll:'10-11',text:'+2 to Strength or Wisdom',ch:statOpt(['STR','WIS']),eff:v=>({stat:{[v]:2}})},
    FREE_ROW],
  Thief:[
    {id:'init',roll:'2',text:'Gain advantage on initiative rolls (cannot take twice)',unique:1,eff:()=>({init:1})},
    {id:'bs',roll:'3-5',text:'Your Backstab deals +1 dice of damage',eff:()=>({bs:1})},
    {id:'stat',roll:'6-9',text:'+2 to Strength, Dexterity, or Charisma',ch:statOpt(['STR','DEX','CHA']),eff:v=>({stat:{[v]:2}})},
    {id:'atk',roll:'10-11',text:'+1 to melee and ranged attacks',eff:()=>({melee:1,ranged:1})},
    FREE_ROW],
  Wizard:[
    {id:'item',roll:'2',text:'Make 1 random magic item of a type you choose',ch:{k:'text',ph:'item type'},eff:v=>({note:'Magic item (GM rolls): '+(v||'type TBD')})},
    {id:'ic',roll:'3-7',text:'+2 to Intelligence or +1 to wizard spellcasting checks',ch:{k:'opt',o:['+2 Intelligence','+1 spellcasting']},eff:v=>v==='+2 Intelligence'?{stat:{INT:2}}:{cast:1}},
    {id:'adv',roll:'8-9',text:'Gain advantage on casting one spell you know',ch:{k:'spell'},eff:v=>({adv:[v]})},
    {id:'xs',roll:'10-11',text:'Learn one additional wizard spell of any tier you know',ch:{k:'newspell'},eff:v=>({extra:v?[v]:[]})},
    FREE_ROW]
};
const smod = s => s<=3?-4 : s<=5?-3 : s<=7?-2 : s<=9?-1 : s<=11?0 : s<=13?1 : s<=15?2 : s<=17?3 : 4;
const sgn = n => (n>=0?'+':'')+n;
const tierOf = (cls,name) => { for(const t of Object.keys(SPELLS[cls]||{})) if(SPELLS[cls][t].includes(name)) return +t; return 0; };
const talentSlots = c => (c.class==='None'||!TALENTS[c.class]||c.level<1) ? 0 : TALENT_LEVELS.filter(l=>l<=c.level).length + (c.ancestry==='Human'?1:0);
const spellAllow = c => (SPELLS_KNOWN[c.class] && c.level>=1) ? SPELLS_KNOWN[c.class][Math.min(10,c.level)-1] : [];
const d6like = n => 1 + Math.floor(Math.random()*n);
function rollHd(c){ const hd = HD[c.class]||4; const a = d6like(hd); return c.ancestry==='Dwarf' ? Math.max(a, d6like(hd)) : a; }
const armorOptions = c => {
  if(c.level===0 || c.class==='None' || c.class==='Fighter' || c.class==='Priest') return Object.keys(ARMORS);
  if(c.class==='Thief') return ['None','Leather armor','Chainmail'];
  return ['None'];
};
const shieldAllowed = c => c.level===0 || c.class==='None' || c.class==='Fighter' || c.class==='Priest';

function ensureChar(c, inPlace){
  const o = inPlace ? c : JSON.parse(JSON.stringify(c));
  o.base = Object.assign({STR:10,DEX:10,CON:10,INT:10,WIS:10,CHA:10}, o.base || o.stats || {});
  o.talents = o.talents || []; o.hpRolls = o.hpRolls || []; o.choices = o.choices || {};
  o.armor = ARMORS[o.armor] ? o.armor : 'None'; o.shield = !!o.shield; o.mithral = !!o.mithral;
  o.spells = o.spells || []; o.gear = o.gear || [];
  o.level = Math.max(0, Math.min(10, o.level|0)); o.class = o.class || 'None'; o.ancestry = o.ancestry || 'Human'; o.alignment = o.alignment || 'Neutral';
  o.xp = o.xp|0; o.background = o.background || ''; o.notes = o.notes || ''; o.name = o.name || '';
  return o;
}

/* Normalise talent entries (defaults for dependent choices) */
function normTalents(c){
  const rows = TALENTS[c.class] || [], n = talentSlots(c), known = new Set((c.spells||[]));
  for(let i=0;i<n;i++){
    const e = c.talents[i] = c.talents[i] || {row:''};
    e.s1 = e.s1 || 'STR'; e.s2 = e.s2 || 'STR'; e.mode = e.mode || 'talent';
    const fix = (rowId, key) => {
      const r = rows.find(x=>x.id===rowId); if(!r || !r.ch) return;
      if(r.ch.k==='opt' && !r.ch.o.includes(e[key])) e[key] = r.ch.o[0];
      if(r.ch.k==='weapon' && !WEAPONS[e[key]]) e[key] = Object.keys(WEAPONS)[0];
      if(r.ch.k==='spell' && !e[key]) e[key] = [...(c.class==='Priest'?['Turn Undead']:[]), ...(c.spells||[])][0] || '';
    };
    if(e.row==='free'){ if(e.mode==='talent'){ const sub = rows.find(x=>x.id===e.sub && x.id!=='free'); if(!sub){ e.sub = ''; } else fix(e.sub,'c1'); } }
    else fix(e.row,'c1');
  }
}

function derive(c0){
  const c = ensureChar(c0), lvl = c.level, cls = lvl>0 ? c.class : 'None';
  const acc = {stat:{},melee:0,ranged:0,cast:0,bs:0,armor:{},wm:[],adv:[],extra:[],notes:[],init:0,mdmg:0,hp:0};
  const merge1 = f => { if(!f) return; ['melee','ranged','cast','bs','init'].forEach(k=>acc[k]+=f[k]||0);
    Object.entries(f.stat||{}).forEach(([k,v])=>acc.stat[k]=(acc.stat[k]||0)+v); Object.entries(f.armor||{}).forEach(([k,v])=>acc.armor[k]=(acc.armor[k]||0)+v);
    (f.wm||[]).forEach(x=>acc.wm.push(x)); (f.adv||[]).forEach(x=>x&&acc.adv.push(x)); (f.extra||[]).forEach(x=>acc.extra.push(x)); if(f.note) acc.notes.push(f.note); };
  // ancestry
  if(c.ancestry==='Dwarf') acc.hp += 2;
  if(c.ancestry==='Half-Orc'){ acc.melee++; acc.mdmg++; }
  if(c.ancestry==='Elf'){ if(c.choices.farsight==='Spellcasting') acc.cast++; else acc.ranged++; }
  // talents
  const rows = TALENTS[cls] || [], n = talentSlots({...c, class:cls}), lines = [];
  for(let i=0;i<n;i++){
    const e = c.talents[i]; if(!e || !e.row) { lines.push(null); continue; }
    const r = rows.find(x=>x.id===e.row); if(!r){ lines.push(null); continue; }
    if(r.id==='free'){
      if(e.mode==='stats'){ const s1=e.s1||'STR', s2=e.s2||'STR'; merge1({stat:{[s1]:1}}); merge1({stat:{[s2]:1}}); lines.push(s1===s2?`+2 ${s1}`:`+1 ${s1}, +1 ${s2}`); }
      else { const sub = rows.find(x=>x.id===e.sub && x.id!=='free'); if(sub){ merge1(sub.eff(e.c1)); lines.push(`${sub.text}${sub.ch&&e.c1?` (${e.c1})`:''}`); } else lines.push(null); }
    } else { merge1(r.eff(e.c1)); lines.push(`${r.text}${r.ch&&e.c1?` (${e.c1})`:''}`); }
  }
  // stats
  const stats = {}, bonus = {}; STATS.forEach(k=>{ bonus[k]=acc.stat[k]||0; stats[k] = c.base[k] + bonus[k]; });
  const mods = {}; STATS.forEach(k=>mods[k]=smod(stats[k]));
  // hit points
  let hp = Math.max(1, mods.CON);
  if(lvl>0 && HD[cls]){ hp = 0; for(let i=0;i<lvl;i++) hp += Math.max(1, (c.hpRolls[i]||1) + mods.CON); }
  hp += acc.hp;
  // armor class
  const A = ARMORS[c.armor], useShield = c.shield && (c.level===0||cls==='None'||cls==='Fighter'||cls==='Priest');
  const mith = (c.mithral || (cls==='Thief' && c.armor==='Chainmail')) && A.metal;
  const acBonus = (acc.armor[c.armor]||0) + (useShield ? (acc.armor['Shield']||0) : 0);
  const ac = A.ac + (A.dex?mods.DEX:0) + (useShield?2:0) + acBonus;
  // gear
  const gear = [];
  if(c.armor!=='None') gear.push({name:c.armor+(mith?' (mithral)':''),slots:Math.max(0,A.slots-(mith?1:0)),auto:1});
  if(useShield) gear.push({name:'Shield',slots:1,auto:1});
  c.gear.forEach(g=>gear.push({name:g.name,slots:Number(g.slots)||0}));
  const used = gear.reduce((a,g)=>a+g.slots,0);
  const cap = Math.max(10, stats.STR) + (cls==='Fighter' ? Math.max(0,mods.CON) : 0);
  // spells
  const castStat = cls==='Priest'?'WIS':cls==='Wizard'?'INT':'';
  const spells = []; const add = s => { if(s && !spells.includes(s)) spells.push(s); };
  if(cls==='Priest') add('Turn Undead'); c.spells.forEach(add); acc.extra.forEach(add);
  // weapon mastery
  const wm = [];
  if(cls==='Fighter'){ const w = c.choices.wm; if(w) wm.push(w); }
  acc.wm.forEach(w=>wm.push(w));
  const wmBonus = 1 + Math.floor(lvl/2);
  const title = lvl>0 && TITLES[cls] ? TITLES[cls][c.alignment][Math.min(4,Math.floor((lvl-1)/2))] : '';
  // features
  const feats = [];
  const ai = ANC_INFO[c.ancestry]; if(ai) feats.push(ai.feat.replace('Farsight: +1 to ranged attack rolls or +1 to spellcasting checks.', 'Farsight: +1 to '+(c.choices.farsight==='Spellcasting'?'spellcasting checks':'ranged attack rolls')+'.'));
  if(cls==='Fighter'){ feats.push('Hauler: add your positive CON modifier to your gear slots.'); feats.push(`Grit: advantage on ${c.choices.grit||'STR'} checks to overcome an opposing force.`); }
  if(cls==='Priest'){ feats.push('Turn Undead: you know the turn undead spell (doesn’t count toward spells known).'); feats.push('Languages: Celestial, Diabolic, or Primordial.'); }
  if(cls==='Thief'){ feats.push(`Backstab: on a hit against an unaware creature, +${1+Math.floor(lvl/2)+acc.bs} extra weapon dice of damage.`); feats.push('Thievery: advantage on climbing, sneaking and hiding, disguises, finding/disabling traps, and delicate tasks.'); }
  if(cls==='Wizard'){ feats.push('Languages: two extra common and two rare.'); feats.push('Learn spells from scrolls: DC 15 INT check, one day of study.'); }
  return {c, cls, lvl, stats, bonus, mods, hp, ac, mith, melee:mods.STR+acc.melee, ranged:mods.DEX+acc.ranged, mdmg:acc.mdmg, cast:castStat?mods[castStat]+acc.cast:null, castStat,
    bs:acc.bs, wm, wmBonus, adv:acc.adv, init:acc.init, notes:acc.notes, gear, used, cap, spells, title, feats, talentLines:lines, allow:spellAllow({...c,class:cls}), ancLang:ai?ai.lang:''};
}

function charCard(c0, preview){
  return plainCard(c0);
  const d = derive(c0), c = d.c, canEdit = c0.owner===db.session || isGM();
  const bullets = a => a.length ? `<ul class="tight">${a.map(x=>`<li>${x}</li>`).join('')}</ul>` : '';
  const talents = d.talentLines.filter(Boolean).map(esc);
  const wmL = d.wm.map(w=>`Weapon Mastery — ${esc(w)}: ${sgn(d.wmBonus)} attack and damage`);
  const spellList = d.spells.map(s=>esc(s)+(d.adv.includes(s)?' <span class="muted">(adv.)</span>':''));
  const F = (l, v, extra) => `<div class="cs-f${extra||''}"><label>${l}</label><b>${v||'&mdash;'}</b></div>`;
  const statBox = k => `<div class="cs-stat"><label>${k}</label><b>${d.stats[k]}</b><i>${fmtMod(d.mods[k])}</i>${d.bonus[k]?`<u>+${d.bonus[k]}</u>`:''}</div>`;
  const tab = (l, body, cls) => `<div class="cs-box${cls||''}"><span class="cs-tab">${l}</span><div class="cs-body">${body}</div></div>`;
  const atk = [`Melee ${sgn(d.melee)}${d.mdmg?` (dmg ${sgn(d.mdmg)})`:''}`, `Ranged ${sgn(d.ranged)}`]
    .concat(d.cast!==null?[`Spell check ${sgn(d.cast)} ${d.castStat}`]:[])
    .concat(d.wm.map(w=>`${esc(w)} ${sgn(d.wmBonus)}`))
    .concat(d.init?['Advantage on initiative']:[]);
  const tsLines = [...d.talentLines.filter(Boolean).map(esc), ...d.feats.map(esc), ...wmL, ...d.notes.map(esc)];
  const spL = d.spells.map(s=>esc(s)+(d.adv.includes(s)?' <span class="muted">(adv.)</span>':''));
  const carried = d.gear.filter(g=>(g.slots||0) > 0), free = d.gear.filter(g=>!(g.slots||0));
  const slotLines = [];
  for(let i=0;i<20;i++){
    const g = carried[i];
    slotLines.push(`<li><span class="n">${i+1}.</span><span class="g">${g?esc(g.name)+(g.slots>1?` <i class="muted">&times;${g.slots}</i>`:''):''}</span></li>`);
  }
  return `<div class="card char sheet${c0.lost?' lost':''}">
    <h3>${esc(c.name||'Unnamed')}${c0.lost?' <span class="losttag">lost</span>':''}</h3>
    ${c0.lost?`<div class="small muted">Lost ${esc(dayStr(c0.lost))}</div>`:''}
    ${c0.owner!==db.session?`<div class="small">User: ${esc(ownerName(c0.owner))}</div>`:''}
    <div class="csheet">

      <div class="cs-col">
        <div class="cs-stats">${STATS.map(statBox).join('')}</div>
        <div class="cs-two">
          ${tab('HP', `<b class="big">${d.hp}</b>`, ' mini')}
          ${tab('AC', `<b class="big">${d.ac}${d.mith?'<i class="muted"> mith.</i>':''}</b>`, ' mini')}
        </div>
        ${tab('Attacks', `<ul class="tight">${atk.map(x=>`<li>${x}</li>`).join('')}</ul>`, ' grow')}
      </div>

      <div class="cs-col">
        ${F('Ancestry', esc(c.ancestry))}
        ${F('Class', d.cls==='None'?'<span class="muted">None</span>':esc(d.cls))}
        <div class="cs-two">
          ${F('Level', d.lvl)}
          ${F('XP', `${c.xp} <i class="muted">/ ${d.lvl*10||10}</i>`)}
        </div>
        ${F('Title', d.title?esc(d.title):'<span class="muted">&mdash;</span>')}
        ${F('Alignment', esc(c.alignment))}
        ${F('Background', c.background?esc(c.background):'<span class="muted">&mdash;</span>')}
        ${F('Deity', c.choices&&c.choices.deity?esc(c.choices.deity):'<span class="muted">&mdash;</span>')}
      </div>

      <div class="cs-col wide">
        ${tab('Talents / Spells',
          (tsLines.length?`<ul class="tight">${tsLines.map(x=>`<li>${x}</li>`).join('')}</ul>`:'<p class="muted">None yet.</p>')
          + (spL.length?`<p class="cs-sp"><b>Spells:</b> ${spL.join(', ')}</p>`:''), ' grow')}
        ${tab('Gear',
          `<div class="cs-coin"><span>GP <b>${c.gp||0}</b></span><span>SP <b>${c.sp||0}</b></span><span>CP <b>${c.cp||0}</b></span>
             <span class="cs-slots${d.used>d.cap?' over':''}">${d.used} / ${d.cap} slots</span></div>
           <div class="cs-gear">
             <ul class="cs-list">${slotLines.slice(0,10).join('')}</ul>
             <ul class="cs-list">${slotLines.slice(10).join('')}</ul>
             <div class="cs-free"><span class="cs-tab sm">Free to carry</span>
               <ul class="tight">${free.length?free.map(g=>`<li>${esc(g.name)}</li>`).join(''):'<li class="muted">&mdash;</li>'}</ul>
             </div>
           </div>`)}
      </div>

    </div>
    ${c.notes?`<div class="small muted cs-notes">${esc(c.notes)}</div>`:''}







    ${canEdit && !preview?`<div style="margin-top:.7rem"><button class="btn ghost sm" data-a="editChar" data-c="${c0.id}">Edit</button>
    ${c0.lost
      ? `<button class="btn ghost sm" data-a="foundChar" data-c="${c0.id}">Not lost after all</button>`
      : `<button class="btn ghost sm" data-a="lostChar" data-c="${c0.id}">Mark as lost</button>`}
    <button class="btn danger sm" data-a="delChar" data-c="${c0.id}">Delete</button></div>`:''}</div>`;
}

function choiceUI(c, d, row, e, p){
  if(!row || !row.ch) return '';
  const k = row.ch.k, opt = (arr,v)=>arr.map(x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`).join('');
  const sel = (name, arr, v) => `<select name="${name}">${opt(arr,v)}</select>`;
  if(k==='opt') return sel(p+'_c1', row.ch.o, e.c1);
  if(k==='weapon') return sel(p+'_c1', Object.keys(WEAPONS), e.c1);
  if(k==='spell'){ const sp = d.spells; return sp.length ? sel(p+'_c1', sp, e.c1||sp[0]) : '<span class="small muted">Learn a spell first.</span>'; }
  if(k==='newspell'){ const maxT = d.allow.length, list = []; for(let t=1;t<=maxT;t++) (SPELLS.Wizard[t]||[]).forEach(s=>{ if(!d.spells.includes(s) || s===e.c1) list.push(s); });
    return `<select name="${p}_c1"><option value="">— choose a spell —</option>${list.map(s=>`<option ${s===e.c1?'selected':''}>${esc(s)}</option>`).join('')}</select>`; }
  if(k==='text') return `<input name="${p}_c1" placeholder="${esc(row.ch.ph||'')}" value="${esc(e.c1||'')}">`;
  return '';
}

function talentUI(c, d){
  const n = talentSlots(d.cls==='None'?{...c,class:'None'}:c);
  if(c.level<1) return '<p class="small muted">Talents unlock at level 1 (once you have a class).</p>';
  if(!n) return '';
  const rows = TALENTS[c.class] || [];
  let out = '';
  for(let i=0;i<n;i++){
    const e = c.talents[i], p = 't'+i;
    const lvlLabel = i < TALENT_LEVELS.filter(l=>l<=c.level).length ? `Level ${TALENT_LEVELS[i]} talent` : 'Human bonus talent';
    const usedUnique = id => c.talents.slice(0,n).some((x,j)=>j!==i && x && (x.row===id || (x.row==='free' && x.mode==='talent' && x.sub===id)));
    const mk = (r, cur) => `<option value="${r.id}" ${cur===r.id?'selected':''} ${r.unique&&usedUnique(r.id)?'disabled':''}>${r.roll}: ${esc(r.text)}</option>`;
    const row = rows.find(r=>r.id===e.row);
    let extra = '';
    if(row && row.id==='free'){
      extra = `<select name="${p}_mode"><option value="talent" ${e.mode==='talent'?'selected':''}>Choose any talent</option><option value="stats" ${e.mode==='stats'?'selected':''}>+2 stat points</option></select>`;
      if(e.mode==='stats'){ const so = x=>STATS.map(s=>`<option ${s===x?'selected':''}>${s}</option>`).join('');
        extra += `<div class="row"><div><span class="small muted">+1 to</span><select name="${p}_s1">${so(e.s1)}</select></div><div><span class="small muted">+1 to</span><select name="${p}_s2">${so(e.s2)}</select></div></div>`; }
      else { const subs = rows.filter(r=>r.id!=='free'); extra += `<select name="${p}_sub"><option value="">— choose a talent —</option>${subs.map(r=>mk(r,e.sub)).join('')}</select>`;
        const sr = subs.find(r=>r.id===e.sub); if(sr) extra += choiceUI(c,d,sr,e,p); }
    } else if(row) extra = choiceUI(c,d,row,e,p);
    out += `<div class="tal"><label>${lvlLabel}</label><select name="${p}_row"><option value="">— choose a talent —</option>${rows.map(r=>mk(r,e.row)).join('')}</select>${extra}</div>`;
  }
  return out;
}

function spellUI(c, d){
  if(!SPELLS_KNOWN[c.class] || c.level<1) return '';
  const allow = d.allow, cls = c.class;
  let out = `<div class="sect"><h3>Spells known</h3></div>`;
  if(cls==='Priest') out += '<p class="small muted">Turn Undead is always known and doesn’t count toward your spells.</p>';
  allow.forEach((cnt,i)=>{
    const t = i+1, list = SPELLS[cls][t].filter(s=>s!=='Turn Undead'), picked = c.spells.filter(s=>list.includes(s)).length;
    out += `<div class="small"><b>Tier ${t}</b> — ${picked}/${cnt} chosen${picked>cnt?' <span style="color:#d66">(too many)</span>':''}</div><div class="spgrid">${list.map(s=>{
      const on = c.spells.includes(s);
      return `<label class="chk"><input type="checkbox" name="sp" value="${esc(s)}" ${on?'checked':''} ${!on&&picked>=cnt?'disabled':''}> ${esc(s)}</label>`; }).join('')}</div>`;
  });
  return out;
}

const RC_NAMES = {
  'Dwarf': 'Hilde Torbin Marga Bruno Karina Naugrim Brenna Darvin Elga Alric Isolde Gendry Bruga Junnor Vidrid Torson Brielle Ulfgar Sarna Grimm'.split(' '),
  'Elf': 'Eliara Ryarn Sariel Tirolas Galira Varos Daeniel Axidor Hiralia Cyrwin Lothiel Zaphiel Nayra Ithior Amriel Elyon Jirwyn Natinel Fiora Ruhiel'.split(' '),
  'Goblin': 'Iggs Tark Nix Lenk Roke Fitz Tila Riggs Prim Zeb Finn Borg Yark Deeg Nibs Brak Fink Rizzo Squib Grix'.split(' '),
  'Halfling': 'Willow Benny Annie Tucker Marie Hobb Cora Gordie Rose Ardo Alma Norbert Jennie Barvin Tilly Pike Lydia Marlow Astrid Jasper'.split(' '),
  'Half-Orc': 'Vara Gralk Ranna Korv Zasha Hrogar Klara Tragan Brolga Drago Yelena Krull Ulara Tulk Shiraal Wulf Ivara Hirok Aja Zoraan'.split(' '),
  'Human': 'Zali Bram Clara Nattias Rina Denton Mirena Aran Morgan Giralt Tamra Oscar Ishana Rogar Jasmin Tarin Yuri Malchor Lienna Godfrey'.split(' '),
};
const RC_ANC = ['Human','Human','Human','Human','Elf','Elf','Dwarf','Dwarf','Halfling','Halfling','Half-Orc','Goblin'];
const RC_GEAR0 = ['Torch','Dagger','Pole','Shortbow and 5 arrows',"Rope, 60'",'Oil, flask','Crowbar','Iron spikes (10)','Flint and steel','Grappling hook','Club','Caltrops (one bag)'];
const RC_WEAPONS = {Priest:['Club','Crossbow','Dagger','Mace','Longsword','Staff','Warhammer'],Thief:['Club','Crossbow','Dagger','Shortbow','Shortsword'],Wizard:['Dagger','Staff']};
const RC_DEITY = ['Saint Terragnis','Saint Terragnis','Gede','Madeera the Covenant','Ord','Memnon','Shune the Vile','Ramlaat'];
const RC_PRIEST_SPELLS = ['Light','Cure Wounds','Holy Weapon','Protection From Evil','Shield of Faith'];
const RC_COMMON = ['Dwarvish','Elvish','Giant','Goblin','Merran','Orcish','Reptilian','Sylvan','Thanian'];
const RC_RARE = ['Celestial','Diabolic','Draconic','Primordial'];
const RC_ANC_LANG = {Dwarf:['Dwarvish'],Elf:['Elvish','Sylvan'],Goblin:['Goblin'],Halfling:[],'Half-Orc':['Orcish'],Human:[]};
const rcD = n => 1 + Math.floor(Math.random()*n);
const rcPick = a => a[rcD(a.length)-1];
/* Random characters follow the Shadowdark core rules (Random Characters pg 40-41, Names pg 38, Starting Gear pg 33). */
function rollRandomChar(level){
  const anc = RC_ANC[rcD(12)-1], base = {}; STATS.forEach(k => base[k] = rcD(6)+rcD(6)+rcD(6));
  const al = rcD(6);
  const c = {name:rcPick(RC_NAMES[anc]), ancestry:anc, class:'None', level:0, xp:0, alignment: al<=3?'Lawful':al<=5?'Neutral':'Chaotic', background:BACKGROUNDS[rcD(20)-1], base, notes:'', gear:[], hpRolls:[], talents:[], spells:[], choices:{}};
  if(level < 1){ for(let i = rcD(4); i > 0; i--) c.gear.push({name:RC_GEAR0[rcD(12)-1], slots:1}); return c; }
  c.class = ['Fighter','Priest','Thief','Wizard'][rcD(4)-1]; c.level = 1;
  if(c.class==='Priest'){ const dd = RC_DEITY[rcD(8)-1]; c.choices.deity = dd; c.alignment = Object.keys(DEITIES).find(a => DEITIES[a].includes(dd)); }
  const pick = (pool, n) => { const out = []; while(out.length < n && pool.length > out.length){ const s = rcPick(pool); if(!out.includes(s)) out.push(s); } return out; };
  if(c.class==='Priest') c.spells = pick(RC_PRIEST_SPELLS, 2);
  if(c.class==='Wizard') c.spells = pick(SPELLS.Wizard[1], 3);
  c.hpRolls = [rollHd(c)];
  const wl = c.class==='Fighter' ? Object.keys(WEAPONS) : RC_WEAPONS[c.class], w = rcPick(wl);
  CRAWLING_KIT.forEach(([n,s]) => c.gear.push({name:n, slots:s})); c.gear.push({name:w, slots:WEAPONS[w].s}); c.gear.push({name:'5 gp', slots:0});
  if(c.class !== 'Wizard') c.armor = 'Leather armor';
  if(c.class==='Fighter'){ c.choices.wm = w; c.choices.grit = rcPick(['STR','DEX']); }
  if(anc==='Elf') c.choices.farsight = (c.class==='Priest'||c.class==='Wizard') ? rcPick(['Ranged attacks','Spellcasting']) : 'Ranged attacks';
  const known = new Set(RC_ANC_LANG[anc]), langs = [];
  const addL = (list, skip, n) => { for(let t=0; t<40 && langs.length<n; t++){ const l = list[rcD(list.length)-1]; if(known.has(l) || l===skip) continue; known.add(l); langs.push(l); } };
  if(anc==='Human') addL(RC_COMMON, '', 1);
  if(c.class==='Wizard'){ const b = langs.length; addL(RC_COMMON, '', b+2); const b2 = langs.length; addL(RC_RARE, '', b2+2); }
  if(c.class==='Priest'){ const b = langs.length; addL(RC_RARE, 'Draconic', b+1); }
  if(langs.length) c.notes = 'Extra languages: ' + langs.join(', ');
  const rows = TALENTS[c.class], n = talentSlots(c), taken = [], used = [];
  for(let i=0; i<n; i++){
    let row = null; for(let t=0; t<12; t++){ const r2 = rcD(6)+rcD(6); row = rows.find(x => { const [a,b] = x.roll.split('-').map(Number); return r2>=a && r2<=(b||a); }); if(!(row.unique && used.includes(row.id))) break; }
    used.push(row.id);
    const e = {row:row.id, s1:'STR', s2:'STR', mode:'talent'};
    const fill = (r, key) => { if(!r.ch) return; const k = r.ch.k;
      if(k==='opt') e[key] = rcPick(r.ch.o);
      else if(k==='weapon'){ const ws = Object.keys(WEAPONS).filter(x => x !== c.choices.wm); e[key] = rcPick(ws); }
      else if(k==='spell') e[key] = rcPick([...(c.class==='Priest'?['Turn Undead']:[]), ...c.spells]);
      else if(k==='newspell'){ const s2 = rcPick(SPELLS.Wizard[1].filter(x => !c.spells.includes(x) && !taken.includes(x))); e[key] = s2; taken.push(s2); }
      else if(k==='text') e[key] = rcPick(['Potion','Scroll','Wand','Ring','Weapon','Armor']); };
    if(row.id==='free'){ const sub = rcPick(rows.filter(x => x.id !== 'free')); e.sub = sub.id; fill(sub, 'c1'); } else fill(row, 'c1');
    c.talents.push(e);
  }
  return c;
}
function editView(){
  const c = ensureChar(ui.editing, true); normTalents(c);
  const d = derive(c);
  const opt = (arr, v) => arr.map(x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`).join('');
  const isNew = !db.chars.some(x=>x.id===c.id);
  const hd = HD[c.class];
  const hpBlock = c.level<1 ? `<p class="small">Level 0 hit points: ${Math.max(1,d.mods.CON)}${c.ancestry==='Dwarf'?' + 2 (Stout)':''} = <b>${d.hp}</b></p>`
    : `<div class="small muted">Roll 1d${hd} per level${c.ancestry==='Dwarf'?' (dwarves roll with advantage)':''}; your CON modifier (${fmtMod(d.mods.CON)}) is added to each, minimum 1.</div>
       <div class="row">${Array.from({length:c.level},(_,i)=>`<div><span class="small muted">L${i+1} roll</span><div style="display:flex;gap:.2rem"><input name="hp_${i}" type="number" min="1" max="${hd}" value="${c.hpRolls[i]||1}"><button type="button" class="btn ghost sm" data-a="rollHp" data-i="${i}" style="flex:0;padding:0 .4rem">d${hd}</button></div></div>`).join('')}</div>
       <p class="small">Max HP: <b>${d.hp}</b></p>`;
  const classExtras = (c.class==='Fighter' && c.level>=1 ? `<div class="row"><div><label>Weapon Mastery (starting weapon type)</label><select name="ch_wm">${opt(Object.keys(WEAPONS), c.choices.wm || Object.keys(WEAPONS)[0])}</select></div>
      <div><label>Grit</label><select name="ch_grit">${opt(['STR','DEX'], c.choices.grit||'STR')}</select></div></div>` : '')
    + (c.class==='Priest' && c.level>=1 ? `<div><label>Deity (matches your alignment)</label><select name="ch_deity">${opt(DEITIES[c.alignment], DEITIES[c.alignment].includes(c.choices.deity)?c.choices.deity:DEITIES[c.alignment][0])}</select></div>` : '')
    + (c.ancestry==='Elf' ? `<div><label>Elf Farsight bonus</label><select name="ch_far">${opt(['Ranged attacks','Spellcasting'], c.choices.farsight==='Spellcasting'?'Spellcasting':'Ranged attacks')}</select></div>` : '');
  const armorOpts = armorOptions(c), canMith = ARMORS[c.armor].metal && c.class!=='Thief';
  return `<div class="card" style="max-width:760px">${artTitle(isNew?'New character':'Edit character')}
  <form data-f="char">
    ${isNew?`<div class="small muted" style="margin:.2rem 0 .5rem">Roll a random character (core rules):</div><div style="margin:0 0 .7rem"><button type="button" class="btn sm" data-a="rollRand" data-lv="0">Gauntlet character (level 0)</button> <button type="button" class="btn sm" data-a="rollRand" data-lv="1">Level 1 character</button></div>`:''}
    <label>Name</label><input name="name" required value="${esc(c.name)}">
    <div class="row"><div><label>Ancestry</label><select name="ancestry">${opt(ANCESTRIES,c.ancestry)}</select></div>
      <div><label>Class</label><select name="class">${opt(CLASSES,c.class)}</select></div>
      <div><label>Alignment</label><select name="alignment">${opt(ALIGNMENTS,c.alignment)}</select></div></div>
    <div class="row"><div><label>Level</label><select name="level">${Array.from({length:11},(_,i)=>`<option value="${i}" ${i===c.level?'selected':''}>${i}</option>`).join('')}</select></div>
      <div><label>XP <span class="small">(level up at ${Math.max(10,c.level*10)})</span></label><input name="xp" type="number" min="0" value="${c.xp}"></div>
      <div style="flex:0 0 auto;align-self:end"><button type="button" class="btn ghost sm" data-a="levelUp" ${c.level>=10?'disabled':''}>Level up ▲</button></div></div>
    ${d.title?`<p class="small">Title: <b>${esc(d.title)}</b></p>`:''}
    <label>Background</label><input name="background" list="bglist" value="${esc(c.background)}"><datalist id="bglist">${BACKGROUNDS.map(b=>`<option value="${esc(b)}">`).join('')}</datalist>
    ${c.class!=='None'&&c.level>=1?`<p class="small muted">Weapons: ${esc(CLASS_INFO[c.class].weapons)}<br>Armor: ${esc(CLASS_INFO[c.class].armor)}</p>`:'<p class="small muted">0-level characters can use all gear until they reach 1st level.</p>'}
    ${classExtras}
    <div class="sect"><h3>Ability scores</h3> <button type="button" class="btn ghost sm" data-a="rollStats">Roll 3d6 ×6</button></div>
    <div class="small muted">Enter your rolled scores. Talent bonuses are added automatically.</div>
    <div class="row">${STATS.map(k=>`<div><span class="small muted">${k}${d.bonus[k]?` ▲${d.bonus[k]} → ${d.stats[k]}`:''}</span><input name="s_${k}" type="number" min="1" max="20" value="${c.base[k]}"></div>`).join('')}</div>
    <div class="sect"><h3>Hit points</h3></div>${hpBlock}
    <div class="sect"><h3>Talents</h3></div>${talentUI(c,d)}
    ${spellUI(c,d)}
    <div class="sect"><h3>Equipment</h3></div>
    <div class="row"><div><label>Armor worn</label><select name="armor">${opt(armorOpts, c.armor)}</select></div>
      ${shieldAllowed(c)?`<div style="flex:0 0 auto;align-self:end"><label class="chk"><input type="checkbox" name="shield" ${c.shield?'checked':''}> Shield (+2 AC)</label></div>`:''}
      ${canMith?`<div style="flex:0 0 auto;align-self:end"><label class="chk"><input type="checkbox" name="mithral" ${c.mithral?'checked':''}> Mithral (-1 slot)</label></div>`:''}</div>
    <label>Inventory <span class="small">(one per line; add " | 2" for gear slots, default 1)</span></label>
    <textarea name="gear" style="min-height:110px">${esc(c.gear.map(g=>g.slots==1?g.name:`${g.name} | ${g.slots}`).join('\n'))}</textarea>
    <div class="row" style="align-items:end"><div><label>Add an item</label><select name="gearpick"><optgroup label="Weapons">${Object.entries(WEAPONS).map(([n,w])=>`<option value="${esc(n)}|${w.s}">${esc(n)} (${w.d}${w.s>1?', '+w.s+' slots':''})</option>`).join('')}</optgroup><optgroup label="Gear">${Object.entries(BASIC_GEAR).map(([n,s])=>`<option value="${esc(n)}|${s}">${esc(n)}</option>`).join('')}</optgroup></select></div>
      <div style="flex:0 0 auto"><button type="button" class="btn ghost sm" data-a="addGear">Add</button> <button type="button" class="btn ghost sm" data-a="addKit">Crawling kit</button></div></div>
    <label>Notes</label><textarea name="notes">${esc(c.notes)}</textarea>
    <div class="sect"><h3>Character sheet</h3></div>
    <div id="cpreview">${charCard(c,true)}</div>
    <p><button class="btn" type="submit">Save character</button> <button type="button" class="btn ghost" data-a="nav" data-v="chars">Cancel</button></p>
  </form></div>`;
}

/* ---- builder form <-> ui.editing ---- */
function syncEdit(f){
  const c = ensureChar(ui.editing, true), el = n => f.elements[n], val = (n, prev) => el(n) ? el(n).value : prev;
  const prevClass = c.class, prevLevel = c.level;
  c.name = val('name', c.name); c.ancestry = val('ancestry', c.ancestry); c.class = val('class', c.class); c.alignment = val('alignment', c.alignment);
  c.background = val('background', c.background); c.notes = val('notes', c.notes);
  c.level = Math.max(0, Math.min(10, +val('level', c.level)||0)); c.xp = Math.max(0, +val('xp', c.xp)||0);
  STATS.forEach(k => { if(el('s_'+k)) c.base[k] = Math.max(1, Math.min(20, +el('s_'+k).value || 10)); });
  // class / level changes
  if(c.class!==prevClass){ c.talents = []; c.spells = []; c.choices.wm = ''; c.hpRolls = []; if(c.class==='None') c.level = 0; }
  if(c.class==='None') c.level = 0;
  if(c.level>=1 && HD[c.class]) while(c.hpRolls.length<c.level) c.hpRolls.push(rollHd(c));
  for(let i=0;i<c.level;i++) if(el('hp_'+i)) c.hpRolls[i] = Math.max(1, Math.min(HD[c.class]||20, +el('hp_'+i).value || 1));
  if(el('ch_wm')) c.choices.wm = el('ch_wm').value;
  if(el('ch_grit')) c.choices.grit = el('ch_grit').value;
  if(el('ch_deity')) c.choices.deity = el('ch_deity').value;
  if(el('ch_far')) c.choices.farsight = el('ch_far').value==='Spellcasting' ? 'Spellcasting' : 'Ranged';
  // talents
  const n = talentSlots(c);
  for(let i=0;i<n;i++){
    const p = 't'+i, e = c.talents[i] = c.talents[i] || {row:''}, oldRow = e.row, oldSub = e.sub;
    if(el(p+'_row')) e.row = el(p+'_row').value;
    if(el(p+'_mode')) e.mode = el(p+'_mode').value;
    if(el(p+'_sub')) e.sub = el(p+'_sub').value;
    if(el(p+'_s1')) e.s1 = el(p+'_s1').value; if(el(p+'_s2')) e.s2 = el(p+'_s2').value;
    if(e.row!==oldRow || e.sub!==oldSub) e.c1 = ''; else if(el(p+'_c1')) e.c1 = el(p+'_c1').value;
  }
  // spells (only when the spell grid is on the form)
  if(f.querySelector('input[name=sp]')) c.spells = [...f.querySelectorAll('input[name=sp]:checked')].map(x=>x.value);
  if(el('armor')){ c.armor = el('armor').value; c.shield = !!(el('shield') && el('shield').checked); c.mithral = !!(el('mithral') && el('mithral').checked); }
  if(!armorOptions(c).includes(c.armor)) c.armor = 'None';
  if(!shieldAllowed(c)) c.shield = false;
  if(el('gear')) c.gear = el('gear').value.split('\n').map(s=>s.trim()).filter(Boolean).map(l=>{const [nm,s]=l.split('|'); return {name:nm.trim(), slots:s!==undefined&&s.trim()!==''&&!isNaN(+s)?+s:1};});
  normTalents(c);
}
function updatePreview(){ const p = document.getElementById('cpreview'); if(!p || !ui.editing) return; normTalents(ui.editing); p.innerHTML = charCard(ui.editing,true); frame(p); }


/* ============ MAP ============ */
const TERRAIN = {plains:['.','Plains'],forest:['♣︎','Forest'],hills:['n','Hills'],mountains:['▲','Mountains'],water:['~','Lake'],ocean:['~','Ocean'],river:['≈','River'],coast:[')','Coast'],swamp:['%','Swamp'],desert:[':','Desert'],jungle:['&','Jungle'],path:['=','Path/road'],salt:['_','Salt flat'],lava:['^','Lava'],ice:['≡','Arctic/ice'],tunnels:['#','Deep tunnels']};
const TCOST = {plains:'1',hills:'1',coast:'1',desert:'1',path:'1',salt:'1',tunnels:'1',forest:'2',mountains:'2',swamp:'2',jungle:'2',river:'2 (1 by boat)',water:'boat only',ocean:'boat only',ice:'boat only',lava:'impassable'};
const MARKERS = {town:['⌂','Town'],dungeon:['Ω','Dungeon'],danger:['!','Danger'],camp:['*','Camp'],treasure:['$','Treasure'],mystery:['?','Mystery'],ruins:['R','Ruins'],cave:['C','Cave'],tower:['T','Tower/keep'],shrine:['+','Shrine/temple'],port:['P','Port/dock'],lair:['M','Lair/monster'],faction:['F','Faction/NPC'],resource:['W','Water/resource']};
const MOVE_NOTE = 'Hexes cost 1 to enter (normal) or 2 (difficult). Walking 4 hexes/day, mounted 6, sailing 8; pushing x1.5.';
const HEXDIR = [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]];
const hexKey = (q,r) => q+','+r, hexQR = k => k.split(',').map(Number);
function mapView(){
  const H = MAP().hexes, live = Object.keys(H).filter(k=>!H[k].gone), liveSet = new Set(live), ghosts = new Set();
  live.forEach(k=>{ const [q,r] = hexQR(k); HEXDIR.forEach(([dq,dr])=>{ const nk = hexKey(q+dq,r+dr); if(!liveSet.has(nk)) ghosts.add(nk); }); });
  const FLAT = !!(MAP() && MAP().flat);
  const W = FLAT?38:34, HH = FLAT?33:38, RS = FLAT?0:29, CS = FLAT?28.5:0, PAD = 10;
  const pos = FLAT
    ? k => { const [q,r] = hexQR(k); return {x: CS*q, y: HH*(r + q/2)}; }
    : k => { const [q,r] = hexQR(k); return {x: W*(q+r/2), y: RS*r}; };
  const all = [...live, ...ghosts].map(k=>({k, ...pos(k)}));
  const xs = all.map(a=>a.x), ys = all.map(a=>a.y);
  const minX = Math.min(...xs) - W/2 - PAD, maxX = Math.max(...xs) + W/2 + PAD;
  const minY = Math.min(...ys) - HH/2 - PAD, maxY = Math.max(...ys) + HH/2 + PAD;
  const SW = Math.max(W*4, Math.ceil(maxX - minX)), SH = Math.max(HH*4, Math.ceil(maxY - minY));
  const S = Math.max(SW, SH);   // kept for anything that still wants one number
  const party = liveSet.has((MAP().party||{}).k) ? MAP().party.k : '0,0', sel = ui.mapSel && liveSet.has(ui.mapSel) ? ui.mapSel : null;
  const cells = all.map(a=>{
    const h = H[a.k], st = `left:${a.x-minX-W/2}px;top:${a.y-minY-HH/2}px`;
    if(!liveSet.has(a.k)) { const pap = paperFor(a.k), fog = fogFor(a.k);
      const inner = pap ? `<i class="tl" style="background-image:url(${pap})"></i>` + (fog?`<i class="tl fog" style="background-image:url(${fog})"></i>`:'') : '+';
      return `<button class="hx ghost${pap?' blank full':''}${fog?' fogged':''}${ui.hexNew===a.k?' aim':''}" data-a="hexAdd" data-k="${a.k}" style="${st}" title="Unexplored">${inner}</button>`; }
    const g = h.m && MARKERS[h.m] ? MARKERS[h.m][0] : (TERRAIN[h.t] ? TERRAIN[h.t][0] : '?');
    const art = tileOf(h.t), ent = art ? artEntry(art.id) : null;
    const ink  = !!(ent && ent.fam === 'ink');
    const painted = mapLayers().some(x => x.visible !== false && x.tiles && x.tiles[a.k]);
    const full = true;
    const artS = (art && !ink && !full) ? tileCss(art.id) : '';
    const symH = ink  ? `<i class="sym" style="background-image:url(${ent.img})"></i>` : '';
    const bEnt = (art && art.base) ? artEntry(art.base) : null;
    const baseH = (full && bEnt) ? `<i class="tl bs" style="background-image:url(${bEnt.img})"></i>` : '';
    const ovH = (full && Array.isArray(h.ov)) ? h.ov.map(id => {
        const e = artEntry(id); return e ? `<i class="tl ov" style="background-image:url(${e.img})"></i>` : ''; }).join('') : '';
    const icH = (full && Array.isArray(h.ic)) ? h.ic.map(id => {
        const e = artEntry(id); return e ? `<i class="tl ic" style="background-image:url(${e.img})"></i>` : ''; }).join('') : '';
    const LY = mapLayers();
    const layH = LY.filter(x => x.visible !== false).map(x => {
      const v = x.tiles && x.tiles[a.k]; if(!v) return '';
      const e = artEntry(tileSrc(v)); if(!e) return '';
      const xf = tileXf(v);
      return `<i class="tl f-${e.fam}" style="background-image:url(${e.img})${xf?';'+xf:''}"></i>`;
    }).join('');
    const pap = paperFor(a.k);
    const papH = pap ? `<i class="tl f-paint" style="background-image:url(${pap})"></i>` : '';
    // full is now true for every hex, so the old tile branch has to check ent
    // itself: a hex with no art chosen has none, and ent.img would throw
    const homeH = (a.k === HOME_KEY && homeIcon())
      ? `<i class="tl home" style="background-image:url(${homeIcon()})"></i>` : '';
    const tilH = papH + (layH || (ent ? baseH + `<i class="tl" style="background-image:url(${ent.img})"></i>` + ovH + icH : '')) + homeH;
    return `<button class="hx t-${TERRAIN[h.t]?h.t:'unk'}${h.m?' mk':''}${h.s?' seen':''}${h.u?' uns':''}${a.k===party?' pty':''}${a.k===sel?' sel':''}${artS&&art.mode==='tile'?' art':''}${ink?' inked':''}${ink&&art.mode==='tile'?' symbig':''}${full?' full':''}" data-a="hex" data-k="${a.k}" style="${st};${artS}${full?`;z-index:${Math.round(1000+a.y)}`:''}">${symH}${tilH}${(artS&&art.mode==='tile'&&!h.m)||(ink&&!h.m)||(full&&!h.m)?'':g}</button>`;
  }).join('');
  const h = sel ? H[sel] : null;
  const panel = h ? `<div class="hexpanel"><div class="small"><b>${esc(h.n||'Unnamed hex')}</b> <span class="muted">(${sel.replace(',',', ')})</span>${h.by?` · added by ${esc(userName(h.by))}`:''}</div>
      <div class="small">Move cost: <b>${esc(TCOST[h.t]||'?')}</b>${h.s?' · <span class="muted">seen, not entered</span>':''}${h.u?' · <span style="color:#e6e6e6">unsure</span>':''}${sel===party?' · <span style="color:#c4c4c4">party is here</span>':''}</div>
      <div class="hxrow"><button class="btn ghost sm${sel===party?' on':''}" data-a="hexParty">@ Party is here</button><button class="btn ghost sm${h.s?' on':''}" data-a="hexSeen">${h.s?'Mark entered':'Mark seen only'}</button><button class="btn ghost sm${h.u?' on':''}" data-a="hexUns">? Unsure</button></div>
      <form data-f="hexnote" class="row" style="align-items:center;margin-top:.5rem"><input name="n" maxlength="60" placeholder="name or note (e.g. Sunken Crypt, 2 survivors)" value="${esc(h.n||'')}"><button class="btn sm" style="flex:0" type="submit">Save</button></form>
      ${sel!=='0,0'?`<div style="margin-top:.5rem"><button class="btn danger sm" data-a="hexDel">Remove this hex</button></div>`:''}</div>`
    : `<p class="small muted">Click a hex to select it; click into the fog to explore a new one. Hold the pointer over a hex for its details.
       Drag to pan, <b>ctrl</b> + wheel to zoom where you are pointing.
       <b>Ctrl+Z</b> and <b>Ctrl+Y</b> undo and redo while you are over the map. Drag the bottom-right corner to resize.</p>`;
  return `<div class="card">${artTitle('Map')}
    ${isGM()?`<div class="maptabs">
      <button class="btn ghost sm${onGMMap()?'':' on'}" data-a="mapTab" data-v="">Shared map</button>
      <button class="btn ghost sm${onGMMap()?' on':''}" data-a="mapTab" data-v="gm">GM map</button>
    </div>`:''}
    ${onGMMap() ? '' : `<div class="savebar${mapDirty()?' dirty':''}">
      ${mapDirty()
        ? `<span><b>Unsaved changes.</b> Nobody else can see them yet.${mapStale()?' <span class="warn">Someone else has saved the map since you started - saving will replace theirs.</span>':''}</span>
           <span class="hxrow"><button class="btn sm" data-a="mapSave">Save map</button><button class="btn ghost sm" data-a="mapDiscard">Discard</button></span>`
        : `<span class="muted">Saved.${mapHist().length?` ${mapHist().length} earlier version${mapHist().length===1?'':'s'} kept.`:''}</span>
           ${mapHist().length?`<button class="btn ghost sm" data-a="mapHistOpen">${ui.histOpen?'Hide history':'History'}</button>`:''}`}
    </div>${(ui.histOpen && !mapDirty()) ? `<div class="maphist">${mapHist().map((e,i)=>
      `<div class="hrow"><span>${esc(userName(e.by)||'someone')} &middot; ${mapAgo(e.at)}${e.note?` &middot; <i>${esc(e.note)}</i>`:''}</span>${isGM()?`<button class="btn ghost sm" data-a="mapRestore" data-v="${i}">Restore this</button>`:'<span class="small muted">GM restores</span>'}</div>`
      ).join('')}</div>` : ''}`}
    <p class="small muted">${onGMMap()
      ? 'Yours alone. It is never part of a save, so no player ever receives it.' + (ui.gmLocalOnly ? ' Stored in this browser only - run gm_map.sql to sync it.' : '')
      : 'Drawn by the characters as they explore, so it may be wrong. Anyone can add or fix hexes. Hatched hexes were scouted but not entered; a small ? means unsure.'}</p>
    ${hexStyleView()}
    <div id="hexmap" class="sc-${mapScheme()} bg-${mapBg()}${FLAT?' fl':''}${onGMMap()?' gmmap':''}" data-s="${S}" data-sw="${SW}" data-sh="${SH}" style="${ui.mapW?`width:${ui.mapW}px;height:${ui.mapH}px;max-width:none;aspect-ratio:auto`:``}"><div class="hxw"><div class="hxin" style="width:${SW}px;height:${SH}px">${cells}</div></div></div><div class="hexpopw">${hexPop(liveSet)}</div>
    ${panel}
    <div class="hxrow" style="margin-top:.5rem"><button class="btn ghost sm" data-a="mapZoomOut" title="Zoom out">&minus;</button><button class="btn ghost sm" data-a="mapZoomFit" title="Fit the map to the window">${Math.round((ui.mapZoom||1)*100)}%</button><button class="btn ghost sm" data-a="mapZoomIn" title="Zoom in">+</button><button class="btn ghost sm" data-a="mapFit">Recentre</button>${isGM()?`<button class="btn ghost sm" data-a="mapClear">Clear map</button>`:``}</div>
    <div class="small muted" style="margin-top:.6rem">${live.filter(k=>!H[k].s).length} entered${live.some(k=>H[k].s)?`, ${live.filter(k=>H[k].s).length} seen`:''}</div>
    <details style="margin-top:.6rem"><summary class="small">Legend and move costs</summary><p class="small muted">${MOVE_NOTE}</p>
      <div class="legend">${Object.entries(TERRAIN).map(([k,[g,l]])=>`<div class="small"><span class="hx t-${k}" style="position:static;display:inline-block;vertical-align:middle;width:22px;height:25px;line-height:25px;font-size:.8rem">${g}</span> ${l}: ${esc(TCOST[k])}</div>`).join('')}</div>
      <div class="legend">${Object.entries(MARKERS).map(([k,[g,l]])=>`<div class="small">${g} ${l}</div>`).join('')}</div></details>
  </div>`;
}
const GMKEY = 'wm_gm_map';
let gmTimer = 0, gmLoaded = false;
function gmStash(){ try{ localStorage.setItem(GMKEY, JSON.stringify(db.gm||{})); }catch(e){} }
function gmLocal(){ try{ return JSON.parse(localStorage.getItem(GMKEY)||'null'); }catch(e){ return null; } }
async function gmPull(){
  if(gmLoaded || !isGM() || !net.token) return; gmLoaded = true;
  try{ const r = await rpc('wm_gm_load', { p_token: net.token });
       if(r && r.ok && r.data){ db.gm = r.data; gmStash(); render(); return; } }
  catch(e){ ui.gmLocalOnly = true; }
  const L = gmLocal(); if(L){ db.gm = L; render(); }
}
function gmSave(){
  if(!isGM()) return; gmStash();
  clearTimeout(gmTimer);
  gmTimer = setTimeout(async () => {
    try{ const r = await rpc('wm_gm_save', { p_token: net.token, p_data: db.gm || {} });
         ui.gmLocalOnly = !(r && r.ok); }
    catch(e){ ui.gmLocalOnly = true; }
    }, 600);
}
const MAPHIST_MAX = 12, MAPHIST_BYTES = 700000;
function mapAgo(ts){
  const s = Math.max(0, Math.round((Date.now() - ts)/1000));
  if(s < 90) return 'just now';
  const m = Math.round(s/60); if(m < 90) return m + ' minutes ago';
  const h = Math.round(m/60); if(h < 36) return h + ' hours ago';
  return Math.round(h/24) + ' days ago';
}
function mapNorm(m){
  if(!m.hexes || typeof m.hexes !== 'object') m.hexes = {};
  if(!Array.isArray(m.layers)) m.layers = LAYER_DEFAULTS.map(l => ({label:l, visible:true, tiles:{}}));
  // hexArt() lazily creates this on first read, which is not an edit either
  if(!m.art || typeof m.art !== 'object') m.art = {};
  return m;
}
function mapDraft(){
  if(!ui.draft){
    // normalise the copy, not db.map: the defaults mapLayers() would add are
    // not an edit, and baselining after them is what keeps a freshly opened
    // map from claiming it has unsaved changes
    ui.draft = mapNorm(JSON.parse(JSON.stringify(db.map || {})));
    ui.draftBase = JSON.stringify(ui.draft);
    ui.draftVer = net.version;
    // baseline the undo history here too, or the very first edit has nothing
    // to go back to and the map cannot be undone to how it started
    ui.undoLast = ui.draftBase; ui.undoStack = []; ui.redoStack = [];
  }
  return ui.draft;
}
function mapDirty(){ return !!(ui.draft && JSON.stringify(ui.draft) !== ui.draftBase); }
function mapStale(){ return !!(ui.draft && net.version !== ui.draftVer); }
function mapDiscard(){ ui.draft = null; ui.draftBase = ''; ui.mapSel = null;
  ui.undoStack = []; ui.redoStack = []; ui.undoLast = null; }
function mapHist(){ if(!Array.isArray(db.maphist)) db.maphist = []; return db.maphist; }
function mapFile(snap, note){
  const H = mapHist();
  H.unshift({ at: Date.now(), by: db.session, note: note || '', snap: snap });
  while(H.length > MAPHIST_MAX) H.pop();
  while(H.length > 1 && JSON.stringify(H).length > MAPHIST_BYTES) H.pop();
}
function mapCommit(){
  if(!mapDirty()) { mapDiscard(); return; }
  mapFile(ui.draftBase, mapStale() ? 'saved over a newer map' : '');
  db.map = ui.draft; ui.draft = null; ui.draftBase = '';
  ui.undoStack = []; ui.redoStack = []; ui.undoLast = null;
  save();
  ui.msg = 'Map saved. ' + mapHist().length + ' version' + (mapHist().length===1?'':'s') + ' kept.';
}
function mapRestore(i){
  const H = mapHist(), e = H[i]; if(!e) return;
  let snap; try{ snap = JSON.parse(e.snap); }catch(err){ ui.msg = 'That saved map could not be read.'; return; }
  mapFile(JSON.stringify(db.map || {}), 'before restoring an earlier map');
  db.map = snap; ui.draft = null; ui.draftBase = ''; ui.mapSel = null;
  save();
  ui.msg = 'Map restored to how it was ' + mapAgo(e.at) + '.';
}
function MAP(){
  if(ui.mapTab === 'gm' && isGM()){
    if(!db.gm || typeof db.gm !== 'object') db.gm = {};
    if(!db.gm.map || typeof db.gm.map !== 'object') db.gm.map = {};
    const m = db.gm.map;
    if(!m.hexes || typeof m.hexes !== 'object') m.hexes = {};
    if(!m.hexes['0,0']) m.hexes['0,0'] = {t:'plains', m:'', n:'Start', by:db.session, at:Date.now()};
    return m;
  }
  if(!db.map || typeof db.map !== 'object') db.map = {};
  if(!db.map.hexes || typeof db.map.hexes !== 'object') db.map.hexes = {};
  const d = mapDraft();
  if(!d.hexes || typeof d.hexes !== 'object') d.hexes = {};
  return d;
}
function onGMMap(){ return ui.mapTab === 'gm' && isGM(); }
function hexTouch(k, f){ const h = MAP().hexes[k]; f(h); h.by = db.session; h.at = Date.now(); }

/* ============ EVENTS ============ */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]'); if(!t) return;
  /* a tap inside a pop-up form lands on its backdrop's data-a: ignore it, or the redraw steals focus */
  if(t.classList.contains('pwrap') && e.target.closest('.pbox')) return;
  const a = t.dataset.a;
  if(t.tagName==='A') e.preventDefault();
  /* GM-only actions: map editing, scheduling and editing sessions, test members. Players only
     touch their own profile, availability, characters and their own session seat. */
  if(/^(hex|map|lyr|paint|art|tile|sched|calEdit|editEvent|cancelEvent|actAs|delTest|delAllTest|clearTestData)/.test(a) && !isGM() && a!=='unAct') return;
  if(a==='pviewOn'){ if(!isRealGM() || ui.actAs) return; clearTimeout(saveTimer); (async () => { try{ await push(); }catch(e){} try{ sessionStorage.setItem('sd-pview','1'); }catch(e){} location.href = 'home.html'; })(); return; }
  if(a==='pviewOff'){ try{ sessionStorage.removeItem('sd-pview'); }catch(e){} location.href = 'home.html'; return; }
  if(a==='resetPw'){
    const em=t.dataset.e;
    const pw=prompt('New temporary password for '+em+'\n\n'
      +'8+ characters, with a letter, a number and a symbol.\n'
      +'They will be made to change it when they next sign in.');
    if(pw===null) return;
    if(!pwOk(pw)){ alert('That does not meet all four rules.'); return; }
    rpc('wm_gm_reset_password',{p_token:net.token,p_email:em,p_new:pw}).then(r=>{
      alert(r && r.ok ? 'Done. Give '+em+' that password; they will be asked to change it.'
        : r && r.error==='nouser' ? 'That person has no password set yet.'
        : r && r.error==='weak'   ? 'That does not meet all four rules.'
        : 'Could not reset it.');
    });
    return;
  }
  if(a==='avMode'){ ui.avMode = t.dataset.v; ui.avWeek = 0; const y=scrollY; render(); scrollTo(0,y); return; }
  if(a==='avNav'){ ui.avWeek = (ui.avWeek|0) + (+t.dataset.v); const y=scrollY; render(); scrollTo(0,y); return; }
  if(a==='avCell'){ avSet(+t.dataset.d, +t.dataset.b, avWeekDates());
    const y=scrollY; render(); scrollTo(0,y); save(); return; }
  if(a==='avClear'){ if(ui.avMode==='usual'){ db.rec = db.rec||{}; db.rec[avMe()] = {}; }
    else { const dates=avWeekDates(), o=avOvr();
      for(let d=0;d<7;d++) for(let b=0;b<8;b++){ const k=avIso(dates[d])+','+b;
        if(avFree(d,b,dates)) o[k]=false; else delete o[k]; } }
    const y=scrollY; render(); scrollTo(0,y); save(); return; }
  if(['levelUp','rollHp','rollStats','addGear','addKit'].includes(a)){ const f = document.querySelector('form[data-f=char]'); if(f && ui.editing){ syncEdit(f); const c = ui.editing;
      if(a==='levelUp'){ if(c.class==='None'){ ui.msg = 'Pick a class first: level 1 needs a class.'; } else { c.level = Math.min(10, c.level+1); c.xp = 0; while(c.hpRolls.length<c.level) c.hpRolls.push(rollHd(c)); normTalents(c); ui.msg = 'Level '+c.level+'! Choose your new talent and spells below.'; } }
      else if(a==='rollHp'){ c.hpRolls[+t.dataset.i] = rollHd(c); }
      else if(a==='rollStats'){ STATS.forEach(k=>c.base[k] = d6like(6)+d6like(6)+d6like(6)); }
      else if(a==='addGear'){ const v = String(f.elements.gearpick.value).split('|'); c.gear.push({name:v[0], slots:+v[1]||0}); }
      else if(a==='addKit'){ CRAWLING_KIT.forEach(([n,s])=>c.gear.push({name:n,slots:s})); } }
    const y = scrollY; render(); scrollTo(0,y); return; }
  if(a==='nav'){ ui.view = t.dataset.v; ui.editing = null; ui.mapScroll = null; }
  else if(a==='hexAdd'){ const k = t.dataset.k;
    if(k && !MAP().hexes[k]) MAP().hexes[k] = {t:ui.lastTerrain||'plains', m:'', n:'', by:db.session, at:Date.now()};
    ui.hexNew = null; ui.hexPop = null; ui.mapSel = k; save(); }
  else if(a==='hexScout' || a==='hexEnter'){ const k = ui.hexNew; if(!k) return;
    MAP().hexes[k] = {t:ui.lastTerrain||'plains', m:'', n:'', by:db.session, at:Date.now()};
    if(a==='hexScout') MAP().hexes[k].s = 1;
    else MAP().party = {k:k, at:Date.now()};      // entering a hex takes the party with you
    ui.hexNew = null; ui.mapSel = k; ui.hexPop = k; }
  else if(a==='spClass'){ ui.spClass = t.dataset.v; }
  else if(a==='spTier'){ ui.spTier = t.dataset.v; }
  else if(a==='spClear'){ ui.spQ = ''; }
  else if(a==='artOpen'){ ui.artOpen = !ui.artOpen; }
  else if(a==='artTerr'){ ui.artTerr = t.dataset.v; }
  else if(a==='artGrp'){ ui.artGrp = t.dataset.v; }
  else if(a==='artPick'){ const k = ui.artTerr || Object.keys(TERRAIN)[0]; const A = hexArt();
    if(!t.dataset.v){ delete A[k]; } else { A[k] = {id:t.dataset.v, mode:(A[k]&&A[k].mode)||'tile'}; } }
  else if(a==='artMode'){ const k = ui.artTerr || Object.keys(TERRAIN)[0]; const A = hexArt();
    if(A[k]) A[k].mode = t.dataset.v; }
  else if(a==='mapSave'){ mapCommit(); }
  else if(a==='mapDiscard'){ mapDiscard(); ui.msg = 'Unsaved map changes discarded.'; }
  else if(a==='mapHistOpen'){ ui.histOpen = !ui.histOpen; }
  else if(a==='mapRestore'){ if(!isGM()) return; mapRestore(+t.dataset.v); }
  else if(a==='mapTab'){ if(!isGM()) return; ui.mapTab = t.dataset.v || ''; ui.mapSel = null; ui.mapScroll = null; if(ui.mapTab==='gm') gmPull(); render(); }
  else if(a==='mapScheme'){ if(!isGM()) return; MAP().scheme = t.dataset.v; }
  else if(a==='artBase'){ const k = ui.artTerr || Object.keys(TERRAIN)[0]; const A = hexArt();
    if(!A[k]) A[k] = {id:'', mode:'tile'};
    if(t.dataset.v) A[k].base = t.dataset.v; else delete A[k].base; }
  else if(a==='lyrPick'){ ui.layer = +t.dataset.i; }
  else if(a==='lyrVis'){ const x = layerAt(+t.dataset.i); if(x) x.visible = x.visible === false; }
  else if(a==='lyrAdd'){ const L = mapLayers(); const nm = prompt('Name for the new layer', 'Layer ' + (L.length+1));
    if(nm){ L.push({label:nm, visible:true, tiles:{}}); ui.layer = L.length-1; } }
  else if(a==='lyrRename'){ const x = layerAt(+t.dataset.i); if(x){ const nm = prompt('Rename layer', x.label); if(nm) x.label = nm; } }
  else if(a==='lyrDel'){ const L = mapLayers(), i = +t.dataset.i; const x = L[i];
    if(x && confirm(`Delete the layer "${x.label}" and everything painted on it?`)){ L.splice(i,1);
      if(!L.length) L.push({label:'Layer 1', visible:true, tiles:{}});
      ui.layer = Math.min(ui.layer, L.length-1); } }
  else if(a==='lyrUp'){ const L = mapLayers(), i = +t.dataset.i;
    if(i < L.length-1){ const x = L.splice(i,1)[0]; L.splice(i+1,0,x); if(ui.layer===i) ui.layer = i+1; } }
  else if(a==='lyrDown'){ const L = mapLayers(), i = +t.dataset.i;
    if(i > 0){ const x = L.splice(i,1)[0]; L.splice(i-1,0,x); if(ui.layer===i) ui.layer = i-1; } }
  else if(a==='paintToggle'){ ui.paint = !ui.paint; if(ui.paint) ui.paintErase = false; }
  else if(a==='paintErase'){ ui.paintErase = !ui.paintErase; if(ui.paintErase) ui.paint = true; }
  else if(a==='paintPick'){ ui.paintTile = t.dataset.v; ui.paint = true; ui.paintErase = false;
    const R = (ui.recent || []).filter(x => x !== t.dataset.v);
    R.unshift(t.dataset.v); ui.recent = R.slice(0, 10); }
  else if(a==='tileCat'){ ui.tileCat = t.dataset.v; ui.artGrp = null; }
  else if(a==='tileClear'){ ui.tileQ = ''; }
  else if(a==='paintRot'){ ui.paintRot = ((ui.paintRot|0) + (t.dataset.v==='-'?300:60)) % 360; }
  else if(a==='paintMir'){ ui.paintMir = !ui.paintMir; }
  else if(a==='paintReset'){ ui.paintRot = 0; ui.paintMir = false; }
  else if(a==='mapBg'){ if(!isGM()) return; MAP().bg = t.dataset.v; }
  else if(a==='mapOrient'){ if(!isGM()) return; MAP().flat = !!t.dataset.v; }
  else if(a==='hexPopClose'){ ui.hexNew = null; ui.hexPop = null; }
  else if(a==='hexPopMore'){ ui.hexPop = null; }
  else if(a==='hex'){
    if(ui.paint){ const k = t.dataset.k, x = layerAt(activeLayer());
      if(x){ x.tiles = x.tiles || {};
        if(ui.paintErase) delete x.tiles[k];
        else if(ui.paintTile){
          const r = ui.paintRot|0, m = !!ui.paintMir;
          x.tiles[k] = (r||m) ? {s:ui.paintTile, r:r, m:m} : ui.paintTile; } }
      ui.hexNew = null; ui.hexPop = null; }
    else { ui.hexNew = null; ui.hexPop = null; ui.mapSel = ui.mapSel===t.dataset.k ? null : t.dataset.k; } }
  else if(a==='hexT'){ if(ui.mapSel){ ui.lastTerrain = t.dataset.v; hexTouch(ui.mapSel, h=>{ h.t = t.dataset.v; }); } }
  else if(a==='schedToggle'){ ui.sched = !ui.sched; ui.schedDraft = null; }
  else if(a==='mapClear'){ if(!isGM()) return; if(!confirm('Clear the whole map? Every hex except the home hex is removed for everyone.')) return;
    const keep = MAP().hexes['0,0']; MAP().hexes = {'0,0': (keep && !keep.gone) ? keep : {t:'plains', m:'', n:'', by:db.session, at:Date.now()}};
    MAP().party = {k:'0,0', at:Date.now()}; ui.mapSel = null; ui.mapScroll = null; }
  else if(a==='mapFit'){ ui.mapScroll = null; ui.mapCenter = null; }
  else if(a==='mapZoomIn' || a==='mapZoomOut' || a==='mapZoomFit'){
    mapKeepCentre();
    ui.mapZoom = a==='mapZoomFit' ? 1 : Math.max(0.4, Math.min(4, (ui.mapZoom||1) * (a==='mapZoomIn' ? 1.25 : 0.8)));
    try{ localStorage.setItem('sd-mapzoom', String(ui.mapZoom)); }catch(_){}
  }
  else if(a==='hexParty'){ if(ui.mapSel) MAP().party = {k:ui.mapSel, at:Date.now()}; }
  else if(a==='hexUns'){ if(ui.mapSel) hexTouch(ui.mapSel, h=>{ h.u = h.u ? 0 : 1; }); }
  else if(a==='hexSeen'){ if(ui.mapSel) hexTouch(ui.mapSel, h=>{ h.s = h.s ? 0 : 1; }); }
  else if(a==='hexM'){ if(ui.mapSel) hexTouch(ui.mapSel, h=>{ h.m = h.m===t.dataset.v ? '' : t.dataset.v; }); }
  else if(a==='hexDel'){ if(ui.mapSel && ui.mapSel!=='0,0' && confirm('Remove this hex from the map?')){ const k = ui.mapSel; MAP().hexes[k] = {gone:1, by:db.session, at:Date.now()}; ui.mapSel = null; } }
  else if(a==='signout'){ const tk = net.token; net.token=''; localStorage.removeItem(TOKEN_KEY); db.session = null; ui.actAs = null; ssSet('sd-actas',null); rpc('wm_logout',{p_token:tk}).catch(()=>{}).finally(()=>{ location.href = '../'; }); return; }
  else if(a==='month'){ const n = +t.dataset.n;
    if(n===0){ ui.year = today.getFullYear(); ui.month = today.getMonth(); } else { const d = new Date(ui.year, ui.month+n, 1); ui.year = d.getFullYear(); ui.month = d.getMonth(); } }
  else if(a==='day'){ if(t.dataset.go){ ssSet('sd-day', t.dataset.d); go('calendar.html'); return; } ui.sel = t.dataset.d; ui.scrollDay = !t.dataset.go; const d = parseYmd(ui.sel); ui.year = d.getFullYear(); ui.month = d.getMonth(); }
  else if(a==='togPart'){ const d = t.dataset.d, k = t.dataset.p; if(d < todayStr()) return; const m = myAvailMap(); setPart(m, d, k, !has(m,d,k)); save(); }
  else if(a==='togDay'){ const d = t.dataset.d; if(d < todayStr()) return; const m = myAvailMap(); const all = PARTS.every(p=>has(m,d,p.k)); PARTS.forEach(p=>setPart(m,d,p.k,!all)); save(); }
  else if(a==='dowSet'){ const w = +t.dataset.w, m = myAvailMap(), n = new Date(ui.year, ui.month+1, 0).getDate(), ds = [];
    const ks = ui.qpart==='all' ? PARTS.map(p=>p.k) : [ui.qpart];
    for(let d=1; d<=n; d++){ const s = `${ui.year}-${pad(ui.month+1)}-${pad(d)}`; if(s >= todayStr() && new Date(ui.year,ui.month,d).getDay()===w) ds.push(s); }
    const allOn = ds.length && ds.every(s => ks.every(k => has(m,s,k))); ds.forEach(s => ks.forEach(k => setPart(m,s,k,!allOn))); save(); }
  else if(a==='clearMonth'){ const m = myAvailMap(), pre = `${ui.year}-${pad(ui.month+1)}-`, ks = ui.qpart==='all' ? PARTS.map(p=>p.k) : [ui.qpart];
    Object.keys(m).filter(d=>d.startsWith(pre)&&d>=todayStr()).forEach(d=>ks.forEach(k=>setPart(m,d,k,false))); save(); }
  else if(a==='actAs'){ if(!isGM()) return; const em = t.dataset.e; if(!db.users.some(u=>u.email===em&&u.test)) return; ui.actAs = em; ssSet('sd-actas',em); db.session = em; ui.editing = null; ui.sel = null; go('calendar.html'); return; }
  else if(a==='calEdit'){ ui.calEdit = !ui.calEdit; }
  else if(a==='reqOk'||a==='reqNo'){ resolveReq(t.dataset.r, a==='reqOk'); return; }
  else if(a==='unAct'){ if(!isRealGM()) return; ui.actAs = null; ssSet('sd-actas',null); db.session = net.real; ui.editing = null; ui.sel = null; go('profile.html?tab=users'); return; }
  else if(a==='clearTestData'){ if(!isGM()) return; clearTestData(); ui.msg = 'Test sessions and test availability cleared.'; }
  else if(a==='delTest'){ if(!isGM()) return; deleteTestUser(t.dataset.e); }
  else if(a==='delAllTest'){ if(!isGM()) return; db.users.filter(u=>u.test).map(u=>u.email).forEach(deleteTestUser); }
  else if(a==='removeMember'){ if(!isGM()) return; const em = t.dataset.e; if(em===CFG.gmEmail) return; db.allowed = db.allowed.filter(x=>x!==em); delete db.pavail[em]; }
  else if(a==='withdraw'){ const ev = db.events.find(x=>x.id===t.dataset.e); ev.signups = ev.signups.filter(x=>x.owner!==db.session); save(); }
  else if(a==='editEvent'){ ui.evEdit = (ui.evEdit===t.dataset.e) ? null : t.dataset.e; }
  else if(a==='editEventCancel'){ ui.evEdit = null; }
  else if(a==='cancelEvent'){ if(!confirm('Cancel this session for everyone?')) return; db.events = db.events.filter(x=>x.id!==t.dataset.e); db.tomb.events.push(t.dataset.e); save(); }
  else if(a==='newRolled'){ return; /* the GM adds characters, from Roster */ }
  else if(a==='rollRand'){ if(!ui.editing) return; const _k = ui.editing; ui.editing = ensureChar({...rollRandomChar(+t.dataset.lv), id:_k.id, owner:_k.owner}, true); }
  else if(a==='newChar'){ return; /* the GM adds characters, from Roster */ }
  else if(a==='editChar'){ const ch = charById(t.dataset.c); if(!ch || (ch.owner!==db.session && !isGM())) return; ui.pchar = JSON.parse(JSON.stringify(ch)); }
  else if(a==='rosterToggle'){ ui.rosterOpen = ui.rosterOpen || {}; const em = t.dataset.v; const cur = (em in ui.rosterOpen) ? ui.rosterOpen[em] : em===db.session; ui.rosterOpen[em] = !cur; }
  else if(a==='lostChar'){ if(!isGM()) return; const lc = charById(t.dataset.c);
    if(!lc || (lc.owner!==db.session && !isGM())) return;
    lc.lost = Date.now(); lc.lostBy = db.session;
    db.events.forEach(ev=>{ const now = Date.now();
      ev.signups = ev.signups.filter(s => s.charId!==t.dataset.c || (ev.when||0) < now); });
  }
  else if(a==='foundChar'){ return; const fc = charById(t.dataset.c);
    if(!fc || (fc.owner!==db.session && !isGM())) return;
    delete fc.lost; delete fc.lostBy;
  }
  else if(a==='delChar'){ const dc = charById(t.dataset.c); if(!dc || !isGM()) return; if(!confirm('Delete this character and remove them from any sessions?')) return;
    const id = t.dataset.c; db.tomb.chars.push(id); db.chars = db.chars.filter(c=>c.id!==id); db.events.forEach(ev=>ev.signups = ev.signups.filter(s=>s.charId!==id)); save(); }
  save(); render();
});
document.addEventListener('input', e => { const f = e.target.closest && e.target.closest('form[data-f=char]'); if(f && ui.editing) syncEdit(f); });
document.addEventListener('change', e => {
  const cf = e.target.closest && e.target.closest('form[data-f=char]');
  if(cf && ui.editing){ if(e.target.name==='gearpick') return; syncEdit(cf); const tg = e.target, soft = (tg.tagName==='INPUT'&&tg.type!=='checkbox') || tg.tagName==='TEXTAREA';
    if(soft) updatePreview(); else { const y = scrollY; render(); scrollTo(0,y); } return; }
  if(e.target.dataset.a==='qpart'){ ui.qpart = e.target.value; return; }
  if(e.target.dataset.a==='schedDate'){ const f = e.target.form, g = n => f.elements[n] ? f.elements[n].value : ''; ui.schedDate = e.target.value; ui.schedDraft = {title:g('title'), max:g('max'), location:g('location'), notes:g('notes'), char:g('char')}; render(); return; }
});
function closeCtx(){ const m = document.getElementById('ctxmenu'); if(m) m.remove(); }
function ctxSet(k, kind, v){
  let h = MAP().hexes[k];
  if(!h || h.gone){ h = MAP().hexes[k] = {t:ui.lastTerrain||'plains', m:'', n:'', by:db.session, at:Date.now()}; }
  if(kind==='t'){ h.t = v; ui.lastTerrain = v; } else if(kind==='m'){ h.m = (h.m===v || !v) ? '' : v; }
  h.by = db.session; h.at = Date.now(); save(); render();
}
document.addEventListener('contextmenu', e => {
  const t = e.target.closest && e.target.closest('.hx[data-k]'); closeCtx(); if(!t) return;
  e.preventDefault();
  { const k = t.dataset.k, x = layerAt(activeLayer());
    if(x && x.tiles && x.tiles[k]){
      const v = x.tiles[k], src = tileSrc(v);
      const r = (((typeof v === 'object' && v.r) ? v.r : 0) + 60) % 360;
      const m = (typeof v === 'object') ? !!v.m : false;
      x.tiles[k] = (r || m) ? {s:src, r:r, m:m} : src;
      save(); render();
    }
    return; }
  const k = t.dataset.k, h = MAP().hexes[k], live = h && !h.gone;
  const sub = (kind, list, cur) => `<div class="ctxsub">${Object.entries(list).map(([key,[g,l]])=>`<button type="button" data-ctx="${kind}" data-v="${key}" data-k="${k}"${cur===key?' class="cur"':''}><span class="g">${g}</span> ${esc(l)}${cur===key?' <span class="ck">✓</span>':''}</button>`).join('')}${kind==='m'?`<button type="button" data-ctx="m" data-v="" data-k="${k}"><span class="g">·</span> None</button>`:''}</div>`;
  const m = document.createElement('div'); m.id = 'ctxmenu'; m.setAttribute('role','menu');
  m.innerHTML = `<div class="ctxh">${live?esc(h.n||'Unnamed hex'):'Unexplored hex'} (${k.replace(',',', ')})</div>`
    + (live ? (k==='0,0' ? '<div class="ctxn">Home can\'t be removed</div>' : `<button type="button" data-ctx="del" data-k="${k}">Remove hex</button>`) : `<button type="button" data-ctx="add" data-k="${k}">Add hex</button>`)
    + `<div class="ctxrow"><button type="button" class="ctxp" data-ctx="sub">Terrain <span>&#9656;</span></button>${sub('t',TERRAIN,live?h.t:'')}</div>`
    + `<div class="ctxrow"><button type="button" class="ctxp" data-ctx="sub">Marker <span>&#9656;</span></button>${sub('m',MARKERS,live?h.m:'')}</div>`;
  document.body.appendChild(m);
  const r = m.getBoundingClientRect(); m.style.left = Math.max(4, Math.min(e.clientX, innerWidth - r.width - 4)) + 'px'; m.style.top = Math.max(4, Math.min(e.clientY, innerHeight - r.height - 4)) + 'px';
});
function ctxOpenSub(row){
  const m = document.getElementById('ctxmenu'); if(!m) return;
  m.querySelectorAll('.ctxrow.open').forEach(x=>{ if(x!==row) x.classList.remove('open'); });
  if(!row || row.classList.contains('open')) return; row.classList.add('open');
  const sb = row.querySelector('.ctxsub'); sb.style.left = '100%'; sb.style.right = 'auto'; sb.style.top = '-4px';
  let r = sb.getBoundingClientRect(); if(r.right > innerWidth - 4){ sb.style.left = 'auto'; sb.style.right = '100%'; }
  r = sb.getBoundingClientRect(); if(r.bottom > innerHeight - 4){ sb.style.top = (-4 - (r.bottom - innerHeight + 4)) + 'px'; r = sb.getBoundingClientRect(); if(r.top < 4) sb.style.top = (parseFloat(sb.style.top) + (4 - r.top)) + 'px'; }
}
let ctxT = 0;
document.addEventListener('mouseover', e => { const m = e.target.closest && e.target.closest('#ctxmenu'); if(!m) return; clearTimeout(ctxT); const row = e.target.closest('.ctxrow'); if(row) ctxOpenSub(row); else ctxT = setTimeout(() => { const mm = document.getElementById('ctxmenu'); if(mm) mm.querySelectorAll('.ctxrow.open').forEach(x=>x.classList.remove('open')); }, 280); });
document.addEventListener('mousedown', e => { if(!(e.target.closest && e.target.closest('#ctxmenu'))) closeCtx(); }, true);
document.addEventListener('keydown', e => { if(e.key==='Escape') closeCtx(); });
window.addEventListener('scroll', e => { const t = e.target; if(t && t.nodeType===1 && t.closest && t.closest('#ctxmenu')) return; closeCtx(); }, true); window.addEventListener('resize', closeCtx);
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('#ctxmenu button'); if(!b) return; e.stopPropagation(); e.preventDefault();
  const a = b.dataset.ctx, k = b.dataset.k;
  if(a==='sub'){ const row = b.closest('.ctxrow'), was = row.classList.contains('open'); if(was) row.classList.remove('open'); else ctxOpenSub(row); return; }
  closeCtx();
  if(a==='del' && k!=='0,0'){ MAP().hexes[k] = {gone:1, by:db.session, at:Date.now()}; if(ui.mapSel===k) ui.mapSel = null; save(); render(); }
  else if(a==='add'){ ctxSet(k,'',''); }
  else if(a==='t' || a==='m'){ ctxSet(k, a, b.dataset.v); }
}, true);
document.addEventListener('input', e => {
  if(e.target && e.target.name==='pw'){
    const box=document.getElementById('pwrules');
    if(box) box.innerHTML = pwChecklist(e.target.value);
  }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, kind = f.dataset.f, v = Object.fromEntries(new FormData(f));
  if(kind==='login'){ doLogin(String(v.email||'').trim().toLowerCase(), String(v.password||'')); return; }
  else if(kind==='newEvent'){ if(!isGM()) return;
    const [hh,mm] = String(v.time||'19:00').split(':').map(Number), pk = partOfHour(hh), dateStr = v.date || f.dataset.d, dd = parseYmd(dateStr);
    const when = new Date(dd.getFullYear(), dd.getMonth(), dd.getDate() + (pk==='n' && hh<6 ? 1 : 0), hh, mm||0);
    const ev = {id:uid(), date:dateStr, part:pk, ts:when.getTime(), tz:myTz(), title:v.title.trim(), location:v.location.trim(), max:Math.max(1,+v.max||5), notes:v.notes.trim(), creator:db.session, signups:[]};
    if(v.char) ev.signups.push({charId:v.char, owner:db.session});
    db.events.push(ev); ui.msg = 'Session created.'; ui.sched = false; ui.schedDraft = null;
  }
  else if(kind==='editEvent'){
    const ev = db.events.find(x=>x.id===f.dataset.e);
    if(!ev || !isGM()) return;
    const [hh,mm] = String(v.time||'19:00').split(':').map(Number), pk = partOfHour(hh);
    const dateStr = v.date || ev.date, dd = parseYmd(dateStr);
    const when = new Date(dd.getFullYear(), dd.getMonth(), dd.getDate() + (pk==='n' && hh<6 ? 1 : 0), hh, mm||0);
    const want = Math.max(1, +v.max || ev.max);
    if(want < ev.signups.length){ ui.msg = 'Max players cannot be below the number already signed up ('+ev.signups.length+').'; save(); render(); return; }
    ev.title = String(v.title||'').trim() || ev.title; ev.location = String(v.location||'').trim(); ev.notes = String(v.notes||'').trim();
    ev.max = want; ev.date = dateStr; ev.part = pk; ev.ts = when.getTime(); ev.tz = myTz();
    ev.editedBy = db.session; ev.editedAt = Date.now();
    ui.evEdit = null; ui.msg = 'Session updated.';
  }
  else if(kind==='signup'){
    const ev = db.events.find(x=>x.id===f.dataset.e);
    if(ev.signups.length<ev.max && !ev.signups.some(s=>s.owner===db.session))ev.signups.push({charId:v.char, owner:db.session});
  }
  else if(kind==='ownpw'){
    const pw=String(v.pw||''), pw2=String(v.pw2||'');
    if(!pwOk(pw)){ ui.pwMsg='that does not meet all four rules'; render(); return; }
    if(pw!==pw2){ ui.pwMsg='the two do not match'; render(); return; }
    rpc('wm_set_own_password',{p_token:net.token,p_old:String(v.old||''),p_new:pw}).then(r=>{
      if(r && r.ok){ db.mustChange=false; ui.pwMsg='done.'; }
      else ui.pwMsg = r && r.error==='wrong' ? 'current password is wrong'
                    : r && r.error==='weak'  ? 'that does not meet all four rules'
                    : 'could not change it';
      render();
    });
  }
  else if(kind==='setpw'){ rpc('wm_set_password',{p_token:net.token,p_new:String(v.pw||'')}).then(r=>{ ui.msg = r.ok ? 'Password changed.' : 'Could not change the password.'; render(); }).catch(()=>{ ui.msg='Could not reach the server.'; render(); }); return; }
  else if(kind==='settings'){ const u = me(); u.name = v.name.trim() || u.name; u.phone = (v.phone||'').trim().slice(0,30); u.showPhone = !!v.showPhone && !!u.phone; u.showEmail = !!v.showEmail; ui.msg = 'Saved.'; }
  else if(kind==='spq'){ ui.spQ = String(v.q||'').trim().slice(0,40); }
  else if(kind==='hexnote'){ if(isGM() && ui.mapSel) hexTouch(ui.mapSel, h=>{ h.n = String(v.n||'').trim().slice(0,60); }); }
  else if(kind==='rndAvail'){ if(!isGM()) return; randomTestAvail(+v.d||.45); ui.msg = 'Random availability set for test users.'; }
  else if(kind==='rndEvents'){ if(!isGM()) return; ui.msg = randomTestEvents(Math.max(1,Math.min(10,+v.n||3))); }
  else if(kind==='mkTest'){ if(!isGM()) return; makeTestUsers(Math.max(1,Math.min(5,+v.n||1)), Math.max(0,Math.min(3,+v.k||0))); ui.msg = 'Test users created.'; }
  else if(kind==='addMember'){ if(!isGM()) return; const em = v.email.trim().toLowerCase();
    if(db.allowed.includes(em)) ui.msg = 'Already on the list.'; else { db.allowed.push(em); ui.msg = em + ' added.'; } }
  else if(kind==='char'){
    syncEdit(f); const c = ensureChar(ui.editing, true);
    if(c.level>=1 && c.class==='None'){ ui.msg = 'Pick a class for a level 1+ character.'; render(); return; }
    const al = derive(c).allow; // trim spell picks to what the level allows
    if(c.class==='Priest'||c.class==='Wizard'){ const keep = []; al.forEach((cnt,i)=>{ const L = SPELLS[c.class][i+1]; keep.push(...c.spells.filter(s=>L.includes(s)).slice(0,cnt)); }); c.spells = keep; }
    c.name = c.name.trim() || 'Unnamed'; c.talents = c.talents.slice(0, talentSlots(c));
    const d = derive(c); c.stats = d.stats; c.hp = d.hp; c.ac = d.ac; c.at = Date.now();
    const i = db.chars.findIndex(x=>x.id===c.id); if(i<0 && !isGM()){ ui.editing = null; ui.msg = 'Only the GM can add characters.'; return; }
    if(i>=0) db.chars[i]=c; else db.chars.push(c);
    ui.editing = null; ui.view='chars'; ui.msg='Character saved.';
  }
  save(); render();
});
boot();

let _tipT = 0, _tipEl = null, _tipK = null;
const TIP_DELAY = 450;
function tipHide(){ clearTimeout(_tipT); _tipT = 0; _tipK = null;
  if(_tipEl){ _tipEl.remove(); _tipEl = null; } }
function tipHTML(k){
  const h = MAP().hexes[k];
  const rows = [];
  if(!h) {
    rows.push('<div class="tq">Unexplored</div>');
    rows.push('<div class="tr"><span>Click</span><b>explore this hex</b></div>');
  } else {
    const tn = TERRAIN[h.t] ? TERRAIN[h.t][1] : '&mdash;';
    rows.push(`<div class="tq">${h.s ? 'Scouted, not entered' : 'Entered'}</div>`);
    rows.push(`<div class="tr"><span>Terrain</span><b>${esc(tn)}</b></div>`);
    rows.push(`<div class="tr"><span>Move cost</span><b>${esc(TCOST[h.t] || '&mdash;')}</b></div>`);
    if(h.m && MARKERS[h.m]) rows.push(`<div class="tr"><span>Marker</span><b>${esc(MARKERS[h.m][1])}</b></div>`);
    if(h.by) rows.push(`<div class="tr"><span>Found by</span><b>${esc(userName(h.by) || 'someone')}</b></div>`);
    if(h.n) rows.push(`<div class="tn">${esc(h.n)}</div>`);
  }
  return `<div class="tk">${esc(k.replace(',', ', '))}</div>` + rows.join('');
}
function tipShow(k, x, y){
  tipHide(); _tipK = k;
  const d = document.createElement('div');
  d.className = 'hxtip'; d.innerHTML = tipHTML(k);
  document.body.appendChild(d); _tipEl = d;
  const b = d.getBoundingClientRect();
  // flip to the other side of the cursor rather than letting it leave the window
  let L = x + 14, T = y + 16;
  if(L + b.width  > innerWidth  - 8) L = x - b.width  - 14;
  if(T + b.height > innerHeight - 8) T = y - b.height - 16;
  d.style.left = Math.max(8, L) + 'px';
  d.style.top  = Math.max(8, T) + 'px';
}
let _ptr = null, _overMap = false;
addEventListener('mousemove', e => {
  _ptr = { x: e.clientX, y: e.clientY };
  _overMap = !!(e.target && e.target.closest && e.target.closest('#hexmap'));
  const cell = e.target && e.target.closest && e.target.closest('#hexmap .hx[data-k]');
  if(!cell){ tipHide(); return; }
  const k = cell.dataset.k;
  if(k === _tipK) return;                     // already showing this one
  clearTimeout(_tipT);
  if(_tipEl){ _tipEl.remove(); _tipEl = null; _tipK = null; }
  const x = e.clientX, y = e.clientY;
  _tipT = setTimeout(() => tipShow(k, x, y), TIP_DELAY);
}, { passive: true });
addEventListener('mousedown', tipHide, true);
addEventListener('wheel', tipHide, { passive: true, capture: true });
addEventListener('scroll', tipHide, { passive: true, capture: true });

addEventListener('keydown', e => {
  if(!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = (e.key || '').toLowerCase();
  if(k !== 'z' && k !== 'y') return;
  const el = e.target;
  if(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '')) return;
  // Latched on real pointer movement rather than hit-tested here: an undo
  // re-renders, which moves the map under a stationary cursor, and a held
  // ctrl+z would then stop after the first step.
  if(!_overMap) return;
  e.preventDefault();
  if(undoStep(k === 'z' && !e.shiftKey)) render();
}, true);

let _wzRAF = 0, _wzAnchor = null;
addEventListener('wheel', e => {
  if(!e.ctrlKey) return;
  const hm = e.target && e.target.closest && e.target.closest('#hexmap');
  if(!hm) return;
  e.preventDefault();
  const SW = +hm.dataset.sw || +hm.dataset.s, SH = +hm.dataset.sh || +hm.dataset.s;
  if(!SW || !SH) return;
  const inn = hm.querySelector('.hxin'); if(!inn) return;
  // Measure rather than model. The artwork's own box already carries the
  // scroll, the centring margin and the scale, so reading it is exact where
  // recomputing those three was not. The correction is applied after the
  // redraw, against the box as it actually ended up.
  const sc0 = inn.getBoundingClientRect().width / SW;
  if(!(sc0 > 0)) return;
  const ir = inn.getBoundingClientRect();
  const fit = Math.max(.2, Math.min(3, Math.min((hm.clientWidth - 2) / SW, (hm.clientHeight - 2) / SH)));
  const zLo = Math.max(0.4, 0.2 / fit), zHi = Math.min(4, 4 / fit);
  const z0 = ui.mapZoom || 1;
  const z1 = Math.max(zLo, Math.min(zHi, z0 * Math.exp(-e.deltaY * 0.0015)));
  if(z1 === z0) return;
  // keep the first anchor of a burst: it is the point the user aimed at
  if(!_wzAnchor) _wzAnchor = { px: (e.clientX - ir.left) / sc0,
                               py: (e.clientY - ir.top) / sc0,
                               cxA: e.clientX, cyA: e.clientY };
  ui.mapZoom = z1;
  if(!_wzRAF) _wzRAF = requestAnimationFrame(() => {
    _wzRAF = 0;
    const A = _wzAnchor; _wzAnchor = null;
    render();
    const hm2 = document.getElementById('hexmap'); if(!hm2 || !A) return;
    const in2 = hm2.querySelector('.hxin'); if(!in2) return;
    const sc2 = in2.getBoundingClientRect().width / (+hm2.dataset.sw || +hm2.dataset.s);
    const r2 = in2.getBoundingClientRect();
    hm2.scrollLeft += (r2.left + A.px * sc2) - A.cxA;
    hm2.scrollTop  += (r2.top  + A.py * sc2) - A.cyA;
    ui.mapScroll = { l: hm2.scrollLeft, t: hm2.scrollTop };
  });
}, { passive: false });

/* drag to pan the map, and remember the size it is resized to */
function mapPan(el){
  if(el._pan) return; el._pan = 1;
  var down=false, moved=false, sx=0, sy=0, cl=0, ct=0;
  function move(e){
    if(!down) return; var dx=e.clientX-sx, dy=e.clientY-sy;
    if(!moved){ if(Math.abs(dx)+Math.abs(dy) < 6) return; moved=true; el.classList.add('panning'); }
    el.scrollLeft = cl-dx; el.scrollTop = ct-dy;
    if(e.cancelable) e.preventDefault();
  }
  function up(){
    removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    if(moved) el._blockClick = Date.now();
    down=false; el.classList.remove('panning');
  }
  el.addEventListener('pointerdown', function(e){
    if(e.button) return; if(e.target.closest && e.target.closest('.hexpop')) return; down=true; moved=false; sx=e.clientX; sy=e.clientY; cl=el.scrollLeft; ct=el.scrollTop;
    addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  });
  el.addEventListener('click', function(e){ if(el._blockClick && Date.now()-el._blockClick < 300){ e.stopPropagation(); e.preventDefault(); } }, true);
  if(window.ResizeObserver && !el._ro){ el._ro = new ResizeObserver(function(){ var r=el.getBoundingClientRect();
      if(r.width>60){ ui.mapW=Math.round(r.width); ui.mapH=Math.round(r.height); try{ localStorage.setItem('sd-mapsz', ui.mapW+'x'+ui.mapH); }catch(_){} } }); el._ro.observe(el); }
}
try{ var _ms=(localStorage.getItem('sd-mapsz')||'').split('x'); if(_ms.length===2 && +_ms[0]>60){ ui.mapW=+_ms[0]; ui.mapH=+_ms[1]; } }catch(_){}

/* remember where the reader was, ignoring the scroll resets a re-render causes */
var keepY = {y:0, hold:0};
addEventListener('scroll', function(){ if(Date.now() < keepY.hold) return; keepY.y = window.scrollY || 0; }, {passive:true});

/* zoom keeps whatever is in the middle of the window in the middle */
function mapKeepCentre(){
  const e = document.getElementById('hexmap'); if(!e || !e.scrollWidth) return;
  ui.mapCenter = {x:(e.scrollLeft + e.clientWidth/2)/e.scrollWidth, y:(e.scrollTop + e.clientHeight/2)/e.scrollHeight};
}
try{ const _mz = parseFloat(localStorage.getItem('sd-mapzoom')); if(_mz > 0.3 && _mz < 5) ui.mapZoom = _mz; }catch(_){}
addEventListener('wheel', function(ev){
  const e = document.getElementById('hexmap'); if(!e || !(ev.ctrlKey || ev.metaKey)) return;
  if(!e.contains(ev.target)) return;
  ev.preventDefault(); mapKeepCentre();
  ui.mapZoom = Math.max(0.4, Math.min(4, (ui.mapZoom||1) * (ev.deltaY < 0 ? 1.12 : 0.89)));
  try{ localStorage.setItem('sd-mapzoom', String(ui.mapZoom)); }catch(_){}
  render();
}, {passive:false});

function upcomingBox(){
  const evs = db.events.filter(e=>e.date>=todayStr()).sort(cmpEv);
  if(!evs.length) return '';
  const rows = evs.map((e,i)=>{
    const d = parseYmd(e.date), mine = e.signups.some(x=>x.owner===db.session), left = e.max - e.signups.length;
    const seats = left<=0 ? '<span class="ups full">full</span>' : `<span class="ups">${e.signups.length}/${e.max}</span>`;
    return `<div class="upr">
      <a class="upd" href="#" data-a="day" data-d="${e.date}">${esc(d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}))}</a>
      <span class="upt">${esc(evTime(e,true))}</span>${seats}
      <span class="upn">${esc(e.title)}${e.location?` <span class="muted">· ${esc(e.location)}</span>`:''}${mine?' <span class="badge">you</span>':''}${i===0?' <span class="upnx">next</span>':''}</span></div>`;
  }).join('');
  return `<div class="card upc"><h3>Upcoming sessions</h3><div class="upl">${rows}</div>
    <p class="small muted" style="margin:.5rem 0 0">${evs.length} scheduled. Times are in your time zone — tap a date to open it.</p></div>`;
}

function hexPop(liveSet){
  const k = ui.hexNew || ui.hexPop; if(!k) return '';
  const label = k.replace(',',', ');
  if(ui.hexNew){
    return `<div class="hexpop" data-k="${k}">
      <div class="hpt">New hex <span class="muted">(${label})</span></div>
      <div class="hxrow"><button class="btn sm" data-a="hexScout">Scout hex</button><button class="btn sm" data-a="hexEnter">Enter hex</button><button class="btn ghost sm" data-a="hexPopClose">&times;</button></div>
      <div class="hpd">Scout: seen from next door. Enter: you went in.</div></div>`;
  }
  if(!liveSet.has(k)){ return ''; }
  const h = MAP().hexes[k];
  const grid = (obj, cur, act) => `<div class="gq">${Object.entries(obj).map(([ik,[g,l]])=>`<button class="${cur===ik?'on':''}" data-a="${act}" data-v="${ik}" title="${esc(l)}">${g}</button>`).join('')}</div>`;
  return `<div class="hexpop" data-k="${k}">
    <div class="hpt">${h.s?'Scouted':'Entered'} <span class="muted">(${label})</span></div>
    <div class="hpbody"><div class="hpd">Paint this hex from the tile palette.</div></div>
    <div class="hpfoot hxrow"><button class="btn sm" data-a="hexPopClose">Done</button><button class="btn ghost sm" data-a="hexPopMore">More options</button></div></div>`;
}
function placeHexPop(hm){
  const pop = document.querySelector('.hexpop'); if(!pop) return;
  const cell = hm.querySelector('[data-k="'+pop.dataset.k.replace(/"/g,'')+'"]');
  if(!cell){ pop.style.display = 'none'; return; }
  const mb = hm.getBoundingClientRect(), bb = cell.getBoundingClientRect(), wb = pop.parentElement.getBoundingClientRect();
  // the hex has been panned out of sight: hide until it comes back
  if(bb.bottom < mb.top + 2 || bb.top > mb.bottom - 2 || bb.right < mb.left + 2 || bb.left > mb.right - 2){ pop.style.display = 'none'; return; }
  pop.style.display = '';
  pop.style.visibility = 'hidden'; pop.style.left = '0px'; pop.style.top = '0px';
  const pw = pop.offsetWidth, ph = pop.offsetHeight, GAP = 6, EDGE = 4;
  let L = bb.left - wb.left + bb.width/2 - pw/2;
  L = Math.max(mb.left - wb.left + EDGE, Math.min(L, mb.right - wb.left - pw - EDGE));
  let T = bb.bottom - wb.top + GAP;
  const topLimit = mb.top - wb.top + EDGE;
  if(T + ph > innerHeight - wb.top - 8 && bb.top - wb.top - GAP - ph >= topLimit) T = bb.top - wb.top - GAP - ph;
  pop.style.left = L + 'px'; pop.style.top = T + 'px'; pop.style.visibility = '';
}
function hexPopFollow(hm){
  if(hm._popf) return; hm._popf = 1;
  let t = 0;
  hm.addEventListener('scroll', () => { if(t) return; t = requestAnimationFrame(() => { t = 0; placeHexPop(hm); }); }, {passive:true});
}
addEventListener('keydown', e => { if(e.key==='Escape' && (ui.hexNew||ui.hexPop)){ ui.hexNew = null; ui.hexPop = null; render(); } });

function hexArt(){ return (MAP().art = MAP().art || {}); }
function tileOf(t){ const a = hexArt()[t]; return a && a.id ? a : null; }
function artEntry(id){ return ((typeof HEXART !== 'undefined') && HEXART.find(h=>h.id===id)) || null; }
function mapScheme(){ return (MAP() && MAP().scheme) || 'grey'; }
function mapBg(){ return (MAP() && MAP().bg) || 'fine-lt-faint-md'; }

const LAYER_DEFAULTS = ['Paper', 'Terrain', 'Rivers & roads', 'Icons'];
function mapLayers(){
  if(!MAP()) return [];
  if(!Array.isArray(MAP().layers)){
    MAP().layers = LAYER_DEFAULTS.map(l => ({label:l, visible:true, tiles:{}}));
  }
  return MAP().layers;
}
function layerAt(i){ const L = mapLayers(); return (i>=0 && i<L.length) ? L[i] : null; }
function activeLayer(){ const L = mapLayers();
  if(typeof ui.layer !== 'number' || ui.layer < 0 || ui.layer >= L.length) ui.layer = Math.min(1, L.length-1);
  return ui.layer; }
/* a placed tile is either an id or {s:id, r:rotation, m:mirrored} */
const CATS = [['land','Land'],['water','Water'],['paths','Paths & rivers'],
              ['icons','Icons'],['paper','Paper'],['fog','Fog']];
const CAT_OF = {
  'blank paper':'paper', 'water stained paper':'paper', 'blank places':'paper',
  'fog':'fog',
  'water':'water', 'dark water':'water', 'where water touches land':'water',
  'water lines':'paths', 'winding river':'paths', 'two paths':'paths',
  'travelin lines':'paths', 'roads':'paths',
  'fantasyland icons':'icons', 'dangerous icons':'icons',
  'markers and notes':'icons', 'unsafe places':'icons'
};
function niceGroup(g){
  // strip the three-letter pack prefix the extractor left on the folder name
  const s = String(g || '').replace(/^(spt|dgr|fan|wug)\s+/i, '').replace(/\s+/g, ' ').trim();
  return s.replace(/\b([a-z])/g, m => m.toUpperCase());
}
function catOf(g){ return CAT_OF[niceGroup(g).toLowerCase()] || 'land'; }
function paperTiles(){
  if(!window.__PAPER){ window.__PAPER = (typeof HEXART!=='undefined'?HEXART:[]).filter(h=>h.fam==='paint' && /blank paper/i.test(h.g||'')); }
  return window.__PAPER; }
const HOME_KEY = '0,0';
function homeIcon(){
  if(window.__HOME === undefined){
    const e = (typeof HEXART !== 'undefined' ? HEXART : [])
      .find(h => h.fam === 'paint' && /danger-things-0*23$/.test(h.n || ''));
    window.__HOME = e ? e.img : '';
  }
  return window.__HOME;
}
function fogTiles(){
  if(!window.__FOG){ window.__FOG = (typeof HEXART!=='undefined'?HEXART:[]).filter(h=>h.fam==='paint' && /\bfog\b/i.test(h.g||'')); }
  return window.__FOG; }
function fogFor(k){
  const F = fogTiles(); if(!F.length) return '';
  let n = 0; for(let i=0;i<k.length;i++) n = (n*17 + k.charCodeAt(i)*7) >>> 0;
  return F[n % F.length].img; }
function paperFor(k){
  const P = paperTiles(); if(!P.length) return '';
  let n = 0; for(let i=0;i<k.length;i++) n = (n*31 + k.charCodeAt(i)) >>> 0;
  return P[n % P.length].img; }
function tileSrc(v){ return (v && typeof v === 'object') ? v.s : v; }
function tileXf(v){
  if(!v || typeof v !== 'object' || (!v.r && !v.m)) return '';
  return `transform:translate(-50%,-50%) rotate(${v.r||0}deg) scaleX(${v.m?-1:1})`;
}
function tileCss(id){ const x = (typeof HEXART !== 'undefined') && HEXART.find(h=>h.id===id); if(!x) return '';
  if(x.img) return `background-image:url(${x.img});background-size:contain;background-repeat:no-repeat;background-position:center`;
  return x.css ? `background-image:${x.css};background-size:${x.sz}` : ''; }
function hexStyleView(){
  if(typeof HEXART === 'undefined') return '';
  const open = ui.artOpen, sel = ui.artTerr;
  const credit = `<p class="small muted" style="margin:.4rem 0 0"></p>`;
  const baseRow = (() => {
    if(!isGM() || typeof HEXART === 'undefined') return '';
    const k = (ui.artTerr && TERRAIN[ui.artTerr]) ? ui.artTerr : Object.keys(TERRAIN)[0];
    const cur = (hexArt()[k] || {}).base || '';
    const papers = HEXART.filter(h => h.fam === 'paint' && /Blank Paper|Water Stained|Blank/i.test(h.g)).slice(0, 14);
    if(!papers.length) return '';
    return `<div class="cap">Base under the tile</div><div class="tiles">
      <button class="tile${cur?'':' on'}" data-a="artBase" data-v="" title="No base">&times;</button>
      ${papers.map(h=>`<button class="tile${cur===h.id?' on':''}" data-a="artBase" data-v="${h.id}" title="${esc(h.n)}"><i style="background-image:url(${h.img});background-size:cover"></i></button>`).join('')}
    </div>`; })();
  const LY = mapLayers(), act = activeLayer();
  const layerList = `<div class="cap">Layers <span class="muted">(top of the list draws on top)</span></div>
    <div class="lyrs">${LY.map((x,i)=>i).reverse().map(i=>{ const x = LY[i];
      const n = Object.keys(x.tiles||{}).length;
      return `<div class="lyr${i===act?' on':''}">
        <button class="lv" data-a="lyrVis" data-i="${i}" title="${x.visible===false?'Show':'Hide'} this layer">${x.visible===false?'\u00b7':'\u25cf'}</button>
        <button class="ln" data-a="lyrPick" data-i="${i}" title="Paint on this layer">${esc(x.label)}<span class="muted"> ${n}</span></button>
        <button class="lb" data-a="lyrUp" data-i="${i}" title="Move up">&uarr;</button>
        <button class="lb" data-a="lyrDown" data-i="${i}" title="Move down">&darr;</button>
        <button class="lb" data-a="lyrRename" data-i="${i}" title="Rename">\u270e</button>
        <button class="lb" data-a="lyrDel" data-i="${i}" title="Delete this layer">&times;</button>
      </div>`; }).join('')}</div>
    <div class="hxrow"><button class="btn ghost sm" data-a="lyrAdd">+ Add layer</button>
      <button class="btn ghost sm${ui.paint?' on':''}" data-a="paintToggle">${ui.paint?'Painting on':'Painting off'}</button>
      <button class="btn ghost sm${ui.paintErase?' on':''}" data-a="paintErase">Eraser</button></div>
    <div class="hxrow">
      <button class="btn ghost sm" data-a="paintRot" data-v="-" title="Turn the tile anticlockwise">&#8634;</button>
      <button class="btn ghost sm" data-a="paintRot" data-v="+" title="Turn the tile clockwise">&#8635;</button>
      <span class="small muted" style="min-width:3.4rem">${(ui.paintRot|0)}&deg;</span>
      <button class="btn ghost sm${ui.paintMir?' on':''}" data-a="paintMir" title="Flip the tile left to right">Mirror</button>
      ${((ui.paintRot|0)||ui.paintMir)?`<button class="btn ghost sm" data-a="paintReset">Reset</button>`:''}
      ${ui.paintTile?`<span class="rotprev"><i style="background-image:url(${(artEntry(ui.paintTile)||{}).img});transform:rotate(${ui.paintRot|0}deg) scaleX(${ui.paintMir?-1:1})"></i></span>`:''}
    </div>`;
  const schemes = [['grey','Greyscale'],['dark','Colour'],['parch','Parchment']];
  const orientRow = isGM() ? `<div class="cap">Hex orientation</div><div class="hxrow">
    <button class="btn ghost sm${(MAP()&&MAP().flat)?'':' on'}" data-a="mapOrient" data-v="">Pointy top</button>
    <button class="btn ghost sm${(MAP()&&MAP().flat)?' on':''}" data-a="mapOrient" data-v="1">Flat top</button></div>` : '';
  const bgs = [['off','None'],['fine-lt-faint-md','Fine'],['fine-lt-soft-md','Fine+'],
               ['bold-lt-faint-md','Bold'],['bold-lt-soft-lg','Bold+'],
               ['marks-lt-soft-md','Marks'],['sparse-lt-soft-lg','Sparse']];
  const schemeRow = isGM() ? `<div class="cap">Map colour</div><div class="hxrow">${schemes.map(([v,l])=>
    `<button class="btn ghost sm${mapScheme()===v?' on':''}" data-a="mapScheme" data-v="${v}">${l}</button>`).join('')}</div>` : '';
  const bgRow = isGM() ? `<div class="cap">Map background</div><div class="hxrow">${bgs.map(([v,l])=>
    `<button class="btn ghost sm${mapBg()===v?' on':''}" data-a="mapBg" data-v="${v}">${l}</button>`).join('')}</div>` : '';
  if(!open) return `<div class="hxrow" style="margin-top:.5rem"><button class="btn ghost sm" data-a="artOpen">Hex style</button></div>${credit}`;
  const terr = Object.entries(TERRAIN).map(([k,[g,l]])=>{
    const a = hexArt()[k] || {};
    return `<button class="btn ghost sm${k===sel?' on':''}" data-a="artTerr" data-v="${k}">${g} ${l}</button>`;
  }).join('');
  const t = sel && TERRAIN[sel] ? sel : Object.keys(TERRAIN)[0];
  const cur = hexArt()[t] || {};
  const PAL = h => h.fam==='paint' || h.fam==='road';
  const groups = [...new Set(HEXART.filter(PAL).map(h=>h.g))].sort();
  const cat = CATS.some(c=>c[0]===ui.tileCat) ? ui.tileCat : CATS[0][0];
  const q = (ui.tileQ || '').trim().toLowerCase();
  const inCat = groups.filter(g => catOf(g) === cat);
  const hits  = q ? groups.filter(g => niceGroup(g).toLowerCase().includes(q) || g.toLowerCase().includes(q)) : [];
  const grp = q ? null : (inCat.includes(ui.artGrp) ? ui.artGrp : inCat[0]);
  const crow = CATS.map(([k,l])=>`<button class="btn ghost sm${k===cat&&!q?' on':''}" data-a="tileCat" data-v="${k}">${l}</button>`).join('');
  const grow = q
    ? `<span class="small muted">${hits.length} group${hits.length===1?'':'s'} match &ldquo;${esc(q)}&rdquo;</span>`
    : inCat.map(g=>`<button class="btn ghost sm${g===grp?' on':''}" data-a="artGrp" data-v="${esc(g)}">${esc(niceGroup(g))}</button>`).join('');
  const shown = q ? HEXART.filter(h=>PAL(h) && hits.includes(h.g)).slice(0,160)
                  : HEXART.filter(h=>PAL(h) && h.g===grp);
  const swatch = h => `<button class="tile${ui.paintTile===h.id?' on':''}" data-a="paintPick" data-v="${h.id}" title="${esc(niceGroup(h.g))}"><i style="background-image:url(${h.img||''});background-size:cover"></i></button>`;
  const paintTiles = shown.map(swatch).join('');
  const recentIds = (ui.recent || []).filter(id => artEntry(id));
  const recentRow = recentIds.length
    ? `<div class="cap">Recent</div><div class="tiles recent">${recentIds.map(id=>swatch(artEntry(id))).join('')}</div>` : '';
  const tiles = HEXART.filter(h=>(h.fam==='paint'||h.fam==='road') && h.g===grp).map(h=> h.fam==='ink'
      ? `<button class="tile ink${cur.id===h.id?' on':''}" data-a="artPick" data-v="${h.id}" title="${esc(h.n)}"><i style="background-image:url(${h.img})"></i></button>`
      : `<button class="tile${cur.id===h.id?' on':''}" data-a="artPick" data-v="${h.id}" title="${esc(h.n)}"
      style="${tileCss(h.id)}"></button>`).join('');
  return `<div class="artpick">
    <div class="hxrow" style="justify-content:space-between"><b>Hex style</b><button class="btn ghost sm" data-a="artOpen">Close</button></div>
    <div class="small muted">Pick a layer, pick a tile, then click hexes. ${onGMMap()?'This is your private map.':'Everyone sees the same map.'}</div>
    ${layerList}
    <div class="hxrow tsearch">
      <input id="tileq" type="search" placeholder="Search tiles &mdash; mountain, water, road&hellip;" value="${esc(ui.tileQ||'')}" autocomplete="off">
      ${q?`<button class="btn ghost sm" data-a="tileClear">Clear</button>`:''}
    </div>
    ${q?'':`<div class="hxrow">${crow}</div>`}
    <div class="hxrow artg">${grow}</div>
    ${recentRow}

    <div class="cap">Tiles \u2014 click one, then click hexes to paint${q?` &mdash; matching &ldquo;${esc(q)}&rdquo;`:''}</div>
    <div class="tiles">${paintTiles}</div>${credit}</div>`;
}

const CH_STATS = ['STR','DEX','CON','INT','WIS','CHA'];

function blankChar(){
  return { id: uid(), owner: db.session, plain: true, lost: false,
           name:'', ancestry:'', class:'', level:'1', alignment:'', deity:'', background:'', hp:'', ac:'', xp:'', st:{}, notes:'' };
}

/* Shadowdark's modifier is a plain function of the score, so typing the score
   fills it in. Overwrite it by hand and it stays put. */
function modOf(n){ const m = Math.floor((n - 10) / 2); return (m >= 0 ? '+' : '') + m; }

const chDeity = c => c.deity || (c.choices && c.choices.deity) || '';
const CH_DEITIES = [].concat(...Object.values(DEITIES));
/* Lawful and Chaotic characters follow a god of their own alignment; Neutral
   characters (and anyone who hasn't picked an alignment yet) may follow any. */
const deitiesFor = al => (al === 'Lawful' || al === 'Chaotic') ? DEITIES[al] : CH_DEITIES;
function deityOpts(al, cur){
  return '<option value="">None</option>' + deitiesFor(al).map(d =>
    `<option value="${esc(d)}"${d===cur?' selected':''}>${esc(d)}</option>`).join('');
}
/* A character: name, race, class, level, alignment, deity, background, the six scores, HP, AC, XP and a note. */
const STAT_KEYS = ['STR','DEX','CON','INT','WIS','CHA'];
/* Name - lvl N / Race Class / Alignment - Deity */
function charLines(c){
  const cls = c.class==='None' ? '' : c.class;
  const lvl = String(c.level==null?'':c.level).trim();
  const l2 = [c.ancestry, cls].filter(x=>String(x||'').trim()).join(' ');
  const l3 = [c.alignment, chDeity(c)].filter(x=>String(x||'').trim()).join(' - ');
  const st = (c.st && typeof c.st === 'object') ? c.st : {};
  const stl = STAT_KEYS.filter(k => st[k] && String(st[k][0]).trim()).map(k => k + ' ' + esc(st[k][0]) + (String(st[k][1] || '').trim() ? ' (' + esc(st[k][1]) + ')' : '')).join(' &middot; ');
  const vit = [['HP', c.hp], ['AC', c.ac], ['XP', c.xp]].filter(x => String(x[1] == null ? '' : x[1]).trim()).map(x => x[0] + ' ' + esc(x[1])).join(' &middot; ');
  return { lvl: lvl ? ' <span class="chlvl">- lvl ' + esc(lvl) + '</span>' : '',
           body: (l2 ? `<div class="chline">${esc(l2)}</div>` : '') + (l3 ? `<div class="chline">${esc(l3)}</div>` : '')
             + (String(c.background || '').trim() ? `<div class="chline">Background: ${esc(c.background)}</div>` : '')
             + (stl ? `<div class="chline chst">${stl}</div>` : '') + (vit ? `<div class="chline">${vit}</div>` : '') };
}
/* Manual lock: the GM sets a "locked until" real date on a character. It only informs; it never blocks a sign-up. */
const lockActive = c => !!c.lockUntil && !c.lost && String(c.lockUntil) > todayYmd();
const lockDays = c => Math.round((parseYmd(c.lockUntil) - parseYmd(todayYmd())) / 86400000);
const lockWhen = c => 'locked until ' + shortDate(c.lockUntil) + ' (' + lockDays(c) + (lockDays(c) === 1 ? ' day' : ' days') + ')';
function lockRow(c){
  if(!isGM() || ui.lockEdit !== c.id) return '';
  return `<div class="lockrow"><label>Locked until</label>
    <input type="date" data-lockdate value="${esc(c.lockUntil || '')}" min="${esc(todayYmd())}">
    <button class="btn sm" data-a="lockSave" data-v="${esc(c.id)}">Set</button>
    ${c.lockUntil ? `<button class="btn sm ghost" data-a="lockClear" data-v="${esc(c.id)}">Unlock</button>` : ''}
    <button class="btn sm ghost" data-a="lockCancel">Cancel</button></div>`;
}
function plainCard(c){
  const mine = c.owner === db.session;
  const L = charLines(c);
  return `<div class="card char simple${c.lost?' lost':''}" data-cid="${esc(c.id)}">
    <div class="chtop"><h3>${esc(c.name) || 'Unnamed'}${L.lvl}${c.lost ? ' <span class="losttag">lost</span>' : ''}${lockActive(c) ? ' <span class="locktag">locked until ' + esc(shortDate(c.lockUntil)) + '</span>' : ''}</h3>
    ${(mine || isGM()) ? `<span class="chacts">
      <button class="btn sm" data-a="charEdit" data-v="${esc(c.id)}">Edit</button>
      ${isGM() && !c.lost ? `<button class="btn sm ghost" data-a="lockEdit" data-v="${esc(c.id)}">${lockActive(c) ? 'Lock&hellip;' : 'Lock'}</button>` : ''}
      ${isGM() && !c.lost ? `<button class="btn sm ghost" data-a="charLost" data-v="${esc(c.id)}">Lost</button>` : ''}
      ${isGM() ? `<button class="btn sm danger" data-a="delChar" data-c="${esc(c.id)}">&times;</button>` : ''}</span>` : ''}</div>
    ${L.body}
    ${String(c.notes||'').trim() ? `<div class="chnote">${esc(c.notes).replace(/\n/g,'<br>')}</div>` : ''}
    ${lockRow(c)}
  </div>`;
}

function charField(l, k, c, ph, list){
  return `<div class="cs-f"><label>${l}</label>`
    + `<input name="${k}" value="${esc(c[k] == null ? '' : c[k])}" placeholder="${ph||''}" autocomplete="off"${list?` list="${list}"`:''}></div>`;
}
function charForm(c){
  if(!c.deity && c.choices && c.choices.deity) c.deity = c.choices.deity;
  if(c.deity && !deitiesFor(c.alignment).includes(c.deity)) c.deity = '';
  const dl = (id, a) => `<datalist id="${id}">${a.map(x=>`<option value="${esc(x)}">`).join('')}</datalist>`;
  if(!c.st || typeof c.st !== 'object') c.st = {};
  return `<form class="card char simple" data-f="pchar">
    <h3>${c.name ? esc(c.name) : 'New character'}</h3>
    ${isGM() && c.owner ? `<div class="small muted" style="margin:-.2rem 0 .5rem">Player: ${esc(((db.users||[]).find(u=>u.email===c.owner)||{}).name || c.owner)}</div>` : ''}
    ${charField('Name','name',c)}
    <div class="chgrid">
      ${charField('Race','ancestry',c,'','dl-race')}${charField('Class','class',c,'','dl-class')}
      ${charField('Level','level',c,'1')}
      <div class="cs-f"><label>Alignment</label><select name="alignment"><option value="">—</option>${
        (ALIGNMENTS.includes(c.alignment) || !c.alignment ? ALIGNMENTS : ALIGNMENTS.concat([c.alignment]))
        .map(a=>`<option value="${esc(a)}"${a===c.alignment?' selected':''}>${esc(a)}</option>`).join('')}</select></div>
      <div class="cs-f wide"><label>Deity</label><select name="deity">${deityOpts(c.alignment, c.deity)}</select></div>
    </div>
    <div class="chgrid">
      <div class="cs-f wide"><label>Background</label><input name="background" value="${esc(c.background||'')}" list="dl-bg" autocomplete="off"></div>
      ${charField('HP','hp',c)}${charField('AC','ac',c)}${charField('XP','xp',c)}
    </div>
    <div class="cs-stats">${STAT_KEYS.map(k => { const v = c.st[k] || ['','']; return `<div class="cs-stat"><label>${k}</label><input class="t" name="st.${k}.0" inputmode="numeric" maxlength="2" value="${esc(v[0])}"><input class="m" name="st.${k}.1" maxlength="3" value="${esc(v[1])}" ${String(v[1]||'').trim()?'data-touched="1"':''}></div>`; }).join('')}</div>
    <div class="cs-f"><label>Note</label><textarea name="notes" placeholder="Anything worth knowing about them">${esc(c.notes||'')}</textarea></div>
    ${dl('dl-bg',BACKGROUNDS)}${dl('dl-race',ANCESTRIES)}${dl('dl-class',CLASSES.filter(x=>x!=='None'))}
    <div class="cs-acts">
      <button type="button" class="btn" data-a="charSave">Save character</button>
      <button type="button" class="btn ghost" data-a="charCancel">Cancel</button>
    </div>
  </form>`;
}

function charPop(){
  if(!ui.pchar) return '';
  return `<div class="pwrap" data-a="charCancel"><div class="pbox" data-stop>${charForm(ui.pchar)}</div></div>`;
}

function setCharField(c, n, v){
  if(n.startsWith('st.')){ const p = n.split('.'); (c.st[p[1]] = c.st[p[1]] || ['',''])[+p[2]] = v; }
  else if(n.startsWith('gear.')){ c.gear[+n.split('.')[1]] = v; }
  else c[n] = v;
}
function readCharForm(){
  const f = document.querySelector('form[data-f=pchar]');
  if(!f || !ui.pchar) return;
  f.querySelectorAll('input[name],textarea[name],select[name]').forEach(el => setCharField(ui.pchar, el.name, el.value));
}
/* The app re-renders on every click, which would rebuild this form from
   ui.pchar and throw away whatever had been typed. So each keystroke is
   written straight into the record instead of being read back at save time. */
document.addEventListener('input', e => {
  const el = e.target;
  if(!ui.pchar || !el.name || !el.closest || !el.closest('form[data-f=pchar]')) return;
  setCharField(ui.pchar, el.name, el.value);
  if(el.name === 'alignment'){
    /* swap the deity list to what this alignment allows; a god that no longer fits is cleared */
    const dsel = el.form && el.form.querySelector('select[name=deity]');
    if(!deitiesFor(el.value).includes(ui.pchar.deity)) ui.pchar.deity = '';
    if(dsel) dsel.innerHTML = deityOpts(el.value, ui.pchar.deity);
  }
  if(el.classList.contains('t')){
    const m = el.closest('.cs-stat').querySelector('input.m');
    if(m && !m.dataset.touched){
      const n = parseInt(el.value, 10);
      m.value = Number.isFinite(n) ? modOf(n) : '';
      setCharField(ui.pchar, m.name, m.value);
    }
  }
  if(el.classList.contains('m')) el.dataset.touched = '1';
  const box = document.querySelector('[data-slots]');
  if(box) box.textContent = (ui.pchar.gear||[]).filter(g=>String(g).trim()).length + ' / 20 filled';
}, true);

(function(){
  const prev = window.__charActs;
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-a]'); if(!t) return;
    const a = t.dataset.a;
    if(a === 'charNew'){
      if(!isGM()) return;   // only the GM adds characters
      const sel = document.getElementById('newOwner');
      ui.pchar = blankChar(); if(sel && sel.value) ui.pchar.owner = sel.value;
      render(); return;
    }
    if(a === 'charEdit'){
      const c = (db.chars||[]).find(x => x.id === t.dataset.v);
      if(c) { ui.pchar = JSON.parse(JSON.stringify(c)); render(); }
      return;
    }
    if(a === 'charCancel'){
      /* the backdrop carries charCancel: a click anywhere inside the form box must not close it */
      if(t.classList.contains('pwrap') && e.target.closest('.pbox')) return;
      ui.pchar = null; render(); return;
    }
    if(a === 'charSave'){
      readCharForm();
      const c = ui.pchar;
      if(!String(c.name||'').trim()){ ui.msg = 'Give the character a name before saving.'; render(); return; }
      db.chars = db.chars || [];
      const i = db.chars.findIndex(x => x.id === c.id);
      if(i < 0 && !isGM()){ ui.pchar = null; ui.msg = 'Only the GM can add characters.'; render(); return; }
      if(i >= 0) db.chars[i] = c; else db.chars.push(c);
      ui.pchar = null; save(); render(); return;
    }
    if(a === 'lockEdit'){ if(!isGM()) return; ui.lockEdit = (ui.lockEdit === t.dataset.v) ? null : t.dataset.v; render(); return; }
    if(a === 'lockCancel'){ ui.lockEdit = null; render(); return; }
    if(a === 'lockSave' || a === 'lockClear'){
      if(!isGM()) return;
      const c = (db.chars||[]).find(x => x.id === t.dataset.v); if(!c) return;
      if(a === 'lockClear') delete c.lockUntil;
      else {
        const el = document.querySelector('[data-lockdate]'), v = el ? el.value : '';
        if(!/^\d{4}-\d{2}-\d{2}$/.test(v) || v <= todayYmd()){ ui.msg = 'Pick a date after today, or press Unlock.'; render(); return; }
        c.lockUntil = v;
      }
      c.at = Date.now();   /* the merge keeps whichever copy of a character is newer */
      ui.lockEdit = null; save(); render(); return;
    }
    if(a === 'charLost'){
      /* only the GM marks a character lost, and it can't be undone here */
      if(!isGM()) return;
      const c = (db.chars||[]).find(x => x.id === t.dataset.v);
      if(c && !c.lost && confirm('Mark '+(c.name||'this character')+' as lost? This cannot be undone.')){ c.lost = Date.now(); save(); render(); }
      return;
    }
  });
})();


/* ============ RUMORS ============
   The GM posts rumors; every session starts from one. Scheduling happens on the
   calendar (calendar.html?rumor=ID), in slots the GM has marked free. */
const todayYmd = () => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const rumorLive = r => !r.retired && !(r.expires && r.expires < todayYmd());
function blankRumor(){ return { id: uid(), title:'', text:'', where:'', max:'6', expires:'', retired:false, at: Date.now() }; }
function rumorCrawls(id){
  const ev = db.ev2 || {}, t = todayYmd();
  return Object.keys(ev).filter(k => ev[k] && ev[k].rumor === id && k.split(',')[0] >= t).sort();
}
const RBLOCKS = [570,660,750,840,930,1020,1110,1200];
const rHHMM = m => String(Math.floor(m/60)).padStart(2,'0')+String(m%60).padStart(2,'0');
function rumorCard(r){
  const gm = isGM(), live = rumorLive(r), ev = db.ev2 || {};
  const crawls = rumorCrawls(r.id).map(k => { const [d,b] = k.split(','), e = ev[k], n = (e.seats||[]).length;
    const mine = (e.seats||[]).includes(db.session);
    return `<li><span>${esc(shortDate(d))} &middot; ${rHHMM(RBLOCKS[+b])}</span><i>${mine?'you &middot; ':''}${n}/${e.max||6}</i></li>`; }).join('');
  const tags = [r.where ? esc(r.where) : '', 'party of ' + esc(r.max || 6),
    r.expires ? (r.expires < todayYmd() ? 'expired' : 'until ' + esc(shortDate(r.expires))) : ''].filter(Boolean).map(t => `<span class="nw">${t}</span>`);
  let ro = {}; try{ ro = JSON.parse(ssGet('sd-ropen') || '{}'); }catch(e){}
  const isOpen = !!ro[r.id];
  return `<div class="card rumor rfold${live?'':' stale'}${isOpen?' open':''}">
    <h3><button type="button" class="khead rhead" data-a="rumFold" data-v="${esc(r.id)}" aria-expanded="${isOpen}"><span class="kcar"></span>${esc(r.title) || 'Untitled rumor'}${r.retired?' <span class="losttag">retired</span>':''}</button></h3>
    <div class="rbody"><div class="chline">${tags.join(' <i>&middot;</i> ')}</div>
    ${String(r.text||'').trim() ? `<div class="rtext">${esc(r.text).replace(/\[\[(.+?)\]\]/g,'$1').replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g,'$1<em>$2</em>').replace(/\n/g,'<br>')}</div>` : ''}
    ${crawls ? `<ul class="rcrawls">${crawls}</ul>` : ''}
    <div class="cs-acts">${live ? `<a class="btn" href="calendar.html?rumor=${encodeURIComponent(r.id)}">Schedule a session</a>` : ''}
      ${gm ? `<button class="btn sm ghost" data-a="rumEdit" data-v="${esc(r.id)}">Edit</button>
        ${r.retired ? '' : `<button class="btn sm ghost" data-a="rumRetire" data-v="${esc(r.id)}">Retire</button>`}` : ''}</div></div>
  </div>`;
}
function rumorForm(r){
  const f = (l, k, attrs) => `<div class="cs-f"><label>${l}</label><input name="${k}" value="${esc(r[k]==null?'':r[k])}" autocomplete="off" ${attrs||''}></div>`;
  return `<form class="card rumor" data-f="prumor">
    <h3>${r.title ? esc(r.title) : 'New rumor'}</h3>
    ${f('Title','title')}
    <div class="cs-f"><label>The rumor</label><textarea name="text" placeholder="What the players hear">${esc(r.text||'')}</textarea></div>
    ${f('Where','where','placeholder="A place or hex"')}
    <div class="chgrid">
      <div class="cs-f"><label>Party size</label><select name="max">${[2,3,4,5,6].map(n=>`<option ${String(n)===String(r.max||6)?'selected':''}>${n}</option>`).join('')}</select></div>
      ${f('Expires','expires','type="date"')}
    </div>
    <div class="cs-acts"><button type="button" class="btn" data-a="rumSave">${r.retired?'Save and repost':'Post rumor'}</button>
      <button type="button" class="btn ghost" data-a="rumCancel">Cancel</button></div>
  </form>`;
}
/* Push notifications (GM only for now). Works from the installed app; on iPhone only after Add to Home Screen. */
const pushOK = () => ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
const b64u = v => { const p = '='.repeat((4 - v.length % 4) % 4), r = atob((v + p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
async function pushRefresh(){
  try{
    if(!pushOK()){ ui.pushState = 'unsupported'; }
    else if(Notification.permission === 'denied'){ ui.pushState = 'denied'; }
    else { const reg = await navigator.serviceWorker.ready; ui.pushState = (await reg.pushManager.getSubscription()) ? 'on' : 'off'; }
  }catch(e){ ui.pushState = 'unsupported'; }
  render();
}
function notifyCard(){
  if(ui.pushState === undefined){ ui.pushState = 'checking'; pushRefresh(); }
  const s = ui.pushState;
  const line = s === 'on' ? 'On for this device.'
    : s === 'off' ? 'Off for this device.'
    : s === 'denied' ? 'Blocked. Allow notifications for this app in your phone settings, then come back.'
    : s === 'unsupported' ? 'Not available here. On iPhone, add the site to your Home Screen first and open it from there.'
    : 'Checking...';
  return `<div class="card" style="margin-top:1rem">${artTitle('Notifications')}
    <p class="small muted">${isRealGM() ? 'Push alerts for this device: new access requests, and sessions going on, full, short of players or cancelled, plus reminders.' : 'Push alerts for this device: when a session you joined goes on, fills, falls short of players or is cancelled, plus reminders 24 hours and 2 hours before.'}</p>
    <p class="small" id="pushnote">${ui.pushNote ? esc(ui.pushNote) : esc(line)}</p>
    <div class="row">${s === 'off' ? '<div style="flex:0 0 auto"><button class="btn" data-a="pushOn">Turn on</button></div>' : ''}
    ${s === 'on' ? '<div style="flex:0 0 auto"><button class="btn" data-a="pushTest">Send test</button></div><div style="flex:0 0 auto"><button class="btn ghost" data-a="pushOff">Turn off</button></div>' : ''}</div></div>`;
}
async function pushOn(){
  try{
    if(!pushOK()){ ui.pushNote = 'Not available here.'; return render(); }
    if(await Notification.requestPermission() !== 'granted'){ ui.pushNote = 'Permission was not given.'; ui.pushState = undefined; return render(); }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey: b64u(CFG.vapidKey) });
    const j = sub.toJSON();
    const r = await rpc('wm_push_subscribe', { p_token: net.token, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    if(!r || !r.ok){ await sub.unsubscribe(); ui.pushNote = 'Could not save this device. Try again.'; }
    else ui.pushNote = 'Turned on. Press Send test to check it.';
  }catch(e){ ui.pushNote = 'Could not turn on: ' + (e && e.message ? e.message : 'error'); }
  ui.pushState = undefined; render();
}
async function pushOff(){
  try{
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if(sub){ await rpc('wm_push_unsubscribe', { p_token: net.token, p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    ui.pushNote = 'Turned off.';
  }catch(e){ ui.pushNote = 'Could not turn off.'; }
  ui.pushState = undefined; render();
}
async function pushTest(){
  try{ const r = await rpc('wm_push_test', { p_token: net.token }); ui.pushNote = (r && r.ok) ? 'Sent. It should arrive in a few seconds.' : 'Could not send.'; }
  catch(e){ ui.pushNote = 'Could not send.'; }
  render();
}
function nextCrawlBlock(){
  const ev = db.ev2 || {}, t = todayYmd();
  const k = Object.keys(ev).filter(x => ev[x] && x.split(',')[0] >= t).sort()[0];
  if(!k) return '';
  const e = ev[k], [d,b] = k.split(','), seats = e.seats || [], max = e.max || 6;
  const r = (db.rumors||[]).find(x => x.id === e.rumor);
  const names = seats.map(em => { const u = db.users.find(x => x.email === em); return u ? u.name : String(em).split('@')[0]; });
  const mine = seats.includes(db.session), full = seats.length >= max;
  const status = seats.length < 3 ? 'needs ' + (3 - seats.length) + ' more to run' : full ? 'full' : 'on';
  return `<div class="card nextcrawl"><div class="lab">NEXT SESSION</div>
    <b>${esc(shortDate(d))} &middot; ${rHHMM(RBLOCKS[+b])}</b>
    <div class="nct">${esc(r ? r.title : e.title || 'Session')}${r && r.where ? ' <i>&middot; ' + esc(r.where) + '</i>' : ''}</div>
    ${e.online ? '<div class="chline">Online</div>' : e.place ? '<div class="chline">Meet at ' + esc(e.place) + '</div>' : ''}
    <div class="chline">${seats.length}/${max} &middot; ${status}${names.length ? ' &middot; ' + esc(names.join(', ')) : ''}</div>
    ${isGM() ? '' : `<div class="cs-acts">${mine ? `<button class="btn sm ghost" data-a="rumSeat" data-k="${esc(k)}">Leave</button> <span class="muted small">you're on it</span>`
      : full ? '' : `<button class="btn sm" data-a="rumSeat" data-k="${esc(k)}">Join</button>`}</div>`}
  </div>`;
}
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => !!navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
/* A nudge on Home until this device has push on (or the person says not now). */
function pushPrompt(){
  if(ui.pushState === undefined){ ui.pushState = 'checking'; pushRefresh(); return ''; }
  const s = ui.pushState;
  if(s === 'on' && ui.pushNote) return `<div class="card pushcard"><div class="lab">NOTIFICATIONS</div><div class="chline">${esc(ui.pushNote)}</div>
    <div class="cs-acts"><button class="btn sm" data-a="pushTest">Send test</button></div></div>`;
  let skipped = !!ui.pushSkipped; try{ skipped = skipped || localStorage.getItem('sd-push-skip') === '1'; }catch(e){}
  if(skipped) return '';
  if(s === 'off') return `<div class="card pushcard"><div class="lab">NOTIFICATIONS</div>
    <b>Get session alerts on this device</b>
    <div class="chline">We ping you when a session you joined goes on, fills up or is cancelled, and 24 hours and 2 hours before it starts.</div>
    <div class="cs-acts"><button class="btn sm" data-a="pushOn">Turn on</button><button class="btn sm ghost" data-a="pushSkip">Not now</button></div></div>`;
  if(s === 'unsupported' && isIOS() && !isStandalone()) return `<div class="card pushcard"><div class="lab">NOTIFICATIONS</div>
    <b>Add this to your Home Screen first</b>
    <div class="chline">On iPhone, alerts only work from the app icon. Tap the Share button in Safari, choose Add to Home Screen, then open Shadowdark from there and turn notifications on.</div>
    <div class="cs-acts"><button class="btn sm ghost" data-a="pushSkip">Got it</button></div></div>`;
  return '';
}
function lockBlock(){
  const gm = isGM(), me = db.session;
  const living = (db.chars||[]).filter(c => !c.lost && (gm ? c.owner !== CFG.gmEmail : true));
  const rows = living.filter(c => (c.owner === me && !gm) || lockActive(c))
    .sort((a,b) => ((b.owner===me)-(a.owner===me)) || (lockActive(b)-lockActive(a)) || String(a.name).localeCompare(String(b.name)));
  if(!rows.length) return gm ? `<div class="card lockcard"><div class="lab">CHARACTERS</div><div class="chline">No one is locked out.</div></div>` : '';
  const who = c => c.owner === me ? '' : ' <i>&middot; ' + esc(userName(c.owner)) + '</i>';
  return `<div class="card lockcard"><div class="lab">CHARACTERS</div>
    <ul class="lockl">${rows.map(c => `<li><span>${esc(c.name) || 'Unnamed'}${who(c)}</span>${lockActive(c)
      ? `<em class="lk">${esc(lockWhen(c))}</em>` : '<em class="av">available</em>'}</li>`).join('')}</ul></div>`;
}
const SKY_PIX = {"full": "M2 0h1v1h-1zM3 0h1v1h-1zM4 0h1v1h-1zM5 0h1v1h-1zM6 0h1v1h-1zM1 1h1v1h-1zM2 1h1v1h-1zM3 1h1v1h-1zM4 1h1v1h-1zM5 1h1v1h-1zM6 1h1v1h-1zM7 1h1v1h-1zM0 2h1v1h-1zM1 2h1v1h-1zM2 2h1v1h-1zM3 2h1v1h-1zM4 2h1v1h-1zM5 2h1v1h-1zM6 2h1v1h-1zM7 2h1v1h-1zM8 2h1v1h-1zM0 3h1v1h-1zM1 3h1v1h-1zM2 3h1v1h-1zM3 3h1v1h-1zM4 3h1v1h-1zM5 3h1v1h-1zM6 3h1v1h-1zM7 3h1v1h-1zM8 3h1v1h-1zM0 4h1v1h-1zM1 4h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM5 4h1v1h-1zM6 4h1v1h-1zM7 4h1v1h-1zM8 4h1v1h-1zM0 5h1v1h-1zM1 5h1v1h-1zM2 5h1v1h-1zM3 5h1v1h-1zM4 5h1v1h-1zM5 5h1v1h-1zM6 5h1v1h-1zM7 5h1v1h-1zM8 5h1v1h-1zM0 6h1v1h-1zM1 6h1v1h-1zM2 6h1v1h-1zM3 6h1v1h-1zM4 6h1v1h-1zM5 6h1v1h-1zM6 6h1v1h-1zM7 6h1v1h-1zM8 6h1v1h-1zM1 7h1v1h-1zM2 7h1v1h-1zM3 7h1v1h-1zM4 7h1v1h-1zM5 7h1v1h-1zM6 7h1v1h-1zM7 7h1v1h-1zM2 8h1v1h-1zM3 8h1v1h-1zM4 8h1v1h-1zM5 8h1v1h-1zM6 8h1v1h-1z", "new": "M2 0h1v1h-1zM3 0h1v1h-1zM4 0h1v1h-1zM5 0h1v1h-1zM6 0h1v1h-1zM1 1h1v1h-1zM7 1h1v1h-1zM0 2h1v1h-1zM8 2h1v1h-1zM0 3h1v1h-1zM8 3h1v1h-1zM0 4h1v1h-1zM8 4h1v1h-1zM0 5h1v1h-1zM8 5h1v1h-1zM0 6h1v1h-1zM8 6h1v1h-1zM1 7h1v1h-1zM7 7h1v1h-1zM2 8h1v1h-1zM3 8h1v1h-1zM4 8h1v1h-1zM5 8h1v1h-1zM6 8h1v1h-1z", "hol": "M4 0h1v1h-1zM4 1h1v1h-1zM3 2h1v1h-1zM4 2h1v1h-1zM5 2h1v1h-1zM1 3h1v1h-1zM2 3h1v1h-1zM3 3h1v1h-1zM4 3h1v1h-1zM5 3h1v1h-1zM6 3h1v1h-1zM7 3h1v1h-1zM0 4h1v1h-1zM1 4h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM5 4h1v1h-1zM6 4h1v1h-1zM7 4h1v1h-1zM8 4h1v1h-1zM1 5h1v1h-1zM2 5h1v1h-1zM3 5h1v1h-1zM4 5h1v1h-1zM5 5h1v1h-1zM6 5h1v1h-1zM7 5h1v1h-1zM3 6h1v1h-1zM4 6h1v1h-1zM5 6h1v1h-1zM4 7h1v1h-1zM4 8h1v1h-1z"};   /* 9x9 pixel marks: full moon, new moon, holiday */
/* Coming up: holidays and new/full moons for the next 21 days (Denver dates, from skycal.js) */
function comingUpBlock(){
  const S = window.SkyCal; if(!S) return '';
  S.setSpecial(db.trig);
  const t = todayYmd(), list = S.upcoming(t, 21);
  const WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const when = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days';
  const glyph = k => `<svg class="mg ${k}" viewBox="0 0 9 9" aria-hidden="true"><path d="${SKY_PIX[k]}"/></svg>`;
  const rows = list.map(x => {
    const dd = x.date, label = WD[S.weekday(dd)] + ' ' + S.MONTHS[+dd.slice(5,7)-1] + ' ' + (+dd.slice(8));
    return `<li><span class="cl"><b>${glyph(x.kind === 'moon' ? x.phase : 'hol')}${esc(x.name)}${x.of ? ' <small>day ' + x.day + ' of ' + x.of + '</small>' : ''}</b>`
      + `<span>${label}${x.whose ? ' &middot; <i>' + esc(x.whose) + '</i>' : ''}</span></span><em${x.inDays < 2 ? ' class="now"' : ''}>${when(x.inDays)}</em></li>`;
  }).join('');
  return `<div class="card comingup"><div class="lab">COMING UP &middot; NEXT 21 DAYS</div>${rows ? '<ul>' + rows + '</ul>' : '<div class="none">Nothing in the next 21 days.</div>'}</div>`;
}
function homeView(){
  const t = new Date();
  const today = `<div class="card gamedate"><div class="lab">TODAY</div>
    <b>${esc(t.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}</b>
    <div class="chline">${window.SkyCal ? SkyCal.seasonOn(todayYmd()) : ''}</div></div>`;
  const next = nextCrawlBlock() || `<div class="card nextcrawl"><div class="lab">NEXT SESSION</div>
    <div class="chline">None scheduled yet. Check Rumors to book one.</div></div>`;
  return pushPrompt() + today + next + comingUpBlock() + lockBlock() + pviewCard();
}
function rumorsView(){
  const all = (db.rumors || []).slice().sort((a,b) => (b.at||0) - (a.at||0));
  const live = all.filter(rumorLive), old = all.filter(r => !rumorLive(r));
  return `<div class="lab sect">RUMORS</div>
    ${isGM() ? `<div class="cs-acts" style="margin:0 0 .6rem"><button class="btn" data-a="rumNew">+ New rumor</button><button class="btn ghost" data-a="rumImport">Import from Obsidian</button></div>` : ''}
    ${ui.prumor ? `<div class="pwrap" data-a="rumCancel"><div class="pbox" data-stop>${rumorForm(ui.prumor)}</div></div>` : ''}
    ${all.length ? `<input class="ksearch" id="rsearch" placeholder="Search rumors" autocomplete="off">` : ''}
    <div id="rlist">${live.length ? live.map(rumorCard).join('') : `<div class="card muted">${isGM() ? 'No rumors posted. Post one and players can schedule a session from it.' : 'No rumors right now. When the GM posts one, you can schedule a session from it here.'}</div>`}
    ${isGM() && old.length ? `<div class="lab rret" style="margin:1rem 0 .3rem">RETIRED &amp; EXPIRED</div>${old.map(rumorCard).join('')}` : ''}</div>
    <div class="card muted" id="rnone" style="display:none">No rumors match.</div>`;
}
/* ---- What Everyone Knows: a small wiki of general information. Everyone reads it; only the GM writes it.
   Entries have a title, an optional category and text. [[Another title]] in the text links to that entry. ---- */
function blankKnown(){ return { id: uid(), title:'', cat:'', text:'', at: Date.now(), upd: 0 }; }
function knownDate(ms){ return new Date(ms).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}); }
/* the Info tab keeps two wikis in the same shape: What Everyone Knows (db.known) and Rules (db.rules) */
const KS = () => ui.wtab === 'rules' ? 'rules' : 'known';
const knownBy = t => (db[KS()]||[]).find(x => String(x.title||'').trim().toLowerCase() === String(t||'').trim().toLowerCase());
function knownBody(k, depth){ depth = depth || 0;
  const fmt = s => s.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g,'$1<em>$2</em>');
  const link = s => fmt(s).replace(/\[\[(.+?)\]\]/g, (m,t) => {
    const e = knownBy(t.replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"'));
    return e ? `<a class="klink" href="#" data-a="knOpen" data-v="${esc(e.id)}">${t}</a>` : `<span class="${isGM() ? 'klink miss' : ''}">${t}</span>`;
  });
  /* notes written in Obsidian: "- item" lines (indented by tabs) become bullets, blank lines become gaps */
  /* numbered headings like "1. **Title**" become tap-to-open sections; the indented lines under each are the answer */
  let out = '', emb = '', st = [], tb = null, first = true, lead = true;
  const open = () => st.length > 0;
  const closeOne = () => { const t = st.pop(); out += (t.emb || '') + '</div></details>'; };
  const close = () => { while(st.length) closeOne(); };
  const cells = r => r.trim().replace(/^\|/,'').replace(/\|\s*$/,'').split('|').map(c => c.trim());
  const flushTb = () => { if(!tb) return; const rows = tb.filter(r => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r) || !/-/.test(r)).map(cells);
    if(rows.length) out += `<div class="ktabw"><table class="ktab"><thead><tr>${rows[0].map(c => `<th>${link(esc(c))}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${link(esc(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    tb = null; };
  String(k.text||'').split('\n').forEach(raw => {
    if(/^\s*\|.*\|\s*$/.test(raw)){ (tb = tb || []).push(raw); return; }
    flushTb();
    const h = /^\s*(\d+)\.\s+\*\*(.+?)\*\*\s*$/.exec(raw);
    if(h){ first = false; close(); out += `<details class="kdet"><summary><b>${h[1]}.</b> ${link(esc(h[2]))}</summary><div class="kdbody">`; st.push({num:true, lvl:99}); return; }
    const hd = /^\s*(#{1,6})\s+(.+)$/.exec(raw);
    if(hd && first && hd[1].length === 1){ first = false; return; }   /* a leading # line is the note's own title */
    if(hd && lead && hd[2].trim().toLowerCase() === String(k.title||'').trim().toLowerCase()) return;   /* a heading that just repeats the note's title */
    if(raw.trim()) first = lead = false;
    if(hd && !depth){
      const lvl = hd[1].length;
      while(st.length && (st[st.length-1].num || st[st.length-1].lvl >= lvl)) closeOne();
      const raw2 = hd[2].trim(); const lk = /\[\[(.+?)\]\]/.exec(raw2);
      const title = raw2.replace(/\[\[(.+?)\]\]/g,'$1').replace(/\*\*/g,'').trim();
      const e = lk ? knownBy(lk[1]) : null; emb = (e && e.id !== k.id) ? `<div class="kemb">${knownBody(e, 1)}</div>` : '';
      out += `<details class="kdet"><summary>${esc(title)}</summary><div class="kdbody">`; st.push({lvl, emb}); emb = ''; return; }
    /* Rules: a line that is only bold (**CAMPFIRE**, **Bed Down.**) is a heading too. Caps are sections, mixed case sits inside them. */
    const bd = KS() === 'rules' && !depth && /^\s*\*\*([^*]+?)\*\*[\s.:]*$/.exec(raw);
    if(bd){ const bt = bd[1].trim().replace(/[.:]+$/,''), lvl = (bt === bt.toUpperCase() && /[A-Z]/.test(bt)) ? 7 : 8;
      while(st.length && (st[st.length-1].num || st[st.length-1].lvl >= lvl)) closeOne();
      out += `<details class="kdet"><summary>${esc(bt)}</summary><div class="kdbody">`; st.push({lvl}); return; }
    /* a bold bullet on its own line ("- **Six-Lash**", closing ** optional) is a tap-to-open section; the indented lines under it are the answer */
    const bb = !depth && /^[ \t]{0,4}[-*] +\*\*([^*]+?)(?:\*\*)?[\s.:]*$/.exec(raw);
    if(bb){ while(st.length && (st[st.length-1].num || st[st.length-1].lvl >= 9)) closeOne();
      out += `<details class="kdet"><summary>${link(esc(bb[1].trim().replace(/[.:]+$/,'')))}</summary><div class="kdbody">`; st.push({lvl:9, bul:true}); return; }
    if(st.length && st[st.length-1].bul && raw.trim() && !/^[ \t]/.test(raw)) closeOne();   /* back at the left margin: the section is over */
    const im = /^\s*!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/.exec(raw);
    if(im){ close(); const src = 'wiki/' + encodeURIComponent(im[1].trim()); out += `<a class="kimgl" href="#" data-a="imgOpen" data-v="${src}"><img class="kimg" src="${src}" alt="${esc(k.title||'')}" loading="lazy"></a><div class="kcap">Tap the map to open it full size.</div>`; return; }
    const hd2 = /^\s*#{1,6}\s+(.+)$/.exec(raw);
    if(hd2){ out += `<div class="kp kh"><strong>${link(esc(hd2[1].trim()))}</strong></div>`; return; }
    const m = /^([ \t]*)[-*] +(.*)$/.exec(raw);
    if(m && open() && m[1].replace(/ {4}/g,'\t').length <= 1){ out += `<div class="kp">${link(esc(m[2]))}</div>`; return; }
    if(m){ const lvl = m[1].replace(/ {4}/g,'\t').length; out += `<div class="kbul" style="margin-left:${lvl*1.1}rem">${link(esc(m[2]))}</div>`; return; }
    const ind = (/^\t*/.exec(raw)[0].length);
    if(st.length && st[st.length-1].num && raw.trim() && !ind) close();
    out += raw.trim() ? `<div class="kp"${ind && !open() ? ` style="margin-left:${Math.min(ind,2)*.9}rem"` : ''}>${link(esc(raw.trim()))}</div>` : (lead ? '' : '<div class="kgap"></div>');
  });
  flushTb();
  close();
  /* a dropdown with nothing inside (a heading still waiting for its text) is left out, so nobody opens an empty one */
  const empty = /<details class="kdet"><summary>[^<]*<\/summary><div class="kdbody">(?:<div class="kgap"><\/div>)*<\/div><\/details>/g;
  for(let p = ''; p !== out; ){ p = out; out = out.replace(empty, ''); }
  return out;
}
/* full-screen picture viewer for wiki images: its own Close button, tap outside, Esc, or the phone's Back button */
let imgZ = 1;
function openImgView(src){
  closeImgView(false);
  imgZ = 1;
  const d = document.createElement('div'); d.id = 'imgview';
  d.innerHTML = `<div class="ivbar"><button type="button" class="btn" data-a="imgZoom" data-v="-1">&minus;</button><button type="button" class="btn" data-a="imgZoom" data-v="1">+</button><button type="button" class="btn ivx" data-a="imgClose">Close &times;</button></div><div class="ivscroll"><img src="${src}" alt=""></div>`;
  d.addEventListener('click', ev => { if(ev.target === d || ev.target.classList.contains('ivscroll')) closeImgView(true); });
  document.body.appendChild(d); document.body.classList.add('ivopen');
  try{ history.pushState({iv:1}, ''); }catch(e){}
}
function closeImgView(viaButton){
  const d = document.getElementById('imgview'); if(!d) return;
  d.remove(); document.body.classList.remove('ivopen');
  if(viaButton){ try{ if(history.state && history.state.iv) history.back(); }catch(e){} }
}
function imgZoom(dir){
  imgZ = Math.max(1, Math.min(4, imgZ + dir)); const i = document.querySelector('#imgview img'); if(i) i.style.width = (imgZ * 100) + '%';
}
window.addEventListener('popstate', () => closeImgView(false));
document.addEventListener('keydown', ev => { if(ev.key === 'Escape') closeImgView(true); });
/* A category overview note that lists places or groups as bold lines ("**Alkesh**" then a short description) is shown as an overview
   dropdown plus one dropdown per bold line, just like the pantheons. Only the display splits it; the stored note stays whole. */
function splitSections(k){
  const cat = String(k.cat||'').trim();
  if(!cat || !String(k.title||'').toLowerCase().startsWith(cat.toLowerCase())) return [k];
  const lines = String(k.text||'').split('\n'), isB = l => /^\s*\*\*[^*]+\*\*\s*$/.test(l);
  if(!lines.some(isB)) return [k];
  const out = []; let cur = { id:k.id, title:k.title, cat:k.cat, at:k.at, upd:k.upd, _o:0, lines:[] }; let n = 0;
  lines.forEach(l => { if(isB(l)){ out.push(cur); cur = { id:k.id + ':' + (++n), title:l.replace(/\*\*/g,'').trim(), cat:k.cat, at:k.at, upd:k.upd, _o:n, _v:true, lines:[] }; } else cur.lines.push(l); });
  out.push(cur);
  return out.map(e => { const body = e._v ? e.lines.map(l => l.trim().replace(/^[-*]\s+/, '')).join('\n').trim() : e.lines.join('\n').trim();
    const emb = e._v ? knownBy(e.title) : null;
    return { id:e.id, title:e.title, cat:e.cat, at:e.at, upd:e.upd, _o:e._o, _v:e._v, text: body + (emb && emb.text && emb.id !== k.id ? '\n\n' + emb.text : '') }; }).filter(e => e.text.trim() || !e._v);
}
function knownIndex(){
  const all = (db[KS()] || []).slice().sort((a,b) => String(a.title).localeCompare(String(b.title))).flatMap(splitSections);
  if(!all.length) return `<div class="card muted">${KS()==='rules' ? (isGM() ? 'No rules posted yet. Add one, or import your Rules notes from Obsidian.' : 'No rules here yet. When the GM posts house rules, they will appear here.') : isGM() ? 'Nothing posted yet. Write down what everyone in the world knows, and keep it up to date as the game goes on.' : 'Nothing here yet. When the GM writes down common knowledge about the world, it will appear here.'}</div>`;
  const groups = {}, top = []; all.forEach(k => { const c = String(k.cat||'').trim(); if(!c || c.toLowerCase()==='general'){ top.push(k); return; } (groups[c] = groups[c] || []).push(k); });
  const names = Object.keys(groups).sort((x,y) => x.localeCompare(y));
  /* inside a category: the overview note (named like the category) first, then the others in the order the overview mentions them.
     A note that another note in the same category links from a heading (a god under its pantheon) lives inside that note, not in the list. */
  const headLinks = k => String(k.text||'').split('\n').filter(l => /^\s*#{1,6}\s/.test(l)).map(l => (/\[\[(.+?)\]\]/.exec(l)||[])[1]).filter(Boolean).map(t => knownBy(t)).filter(Boolean);
  const arrange = (n, list) => {
    const inside = new Set(); list.forEach(k => headLinks(k).forEach(e => { if(e.id !== k.id && String(e.cat||'').trim() === n) inside.add(e.id); }));
    const rest = list.filter(k => !inside.has(k.id));
    const head = rest.find(k => String(k.title||'').toLowerCase().startsWith(n.toLowerCase()));
    const pos = k => { if(!head) return -1; const i = String(head.text||'').toLowerCase().indexOf('[[' + String(k.title).toLowerCase() + ']]'); return i < 0 ? 1e9 : i; };
    return rest.sort((x,y) => x===head ? -1 : y===head ? 1 : (pos(x) - pos(y)) || ((x._o != null && y._o != null) ? x._o - y._o : 0) || String(x.title).localeCompare(String(y.title)));
  };
  /* an overview note named exactly like its category (Civilizations > Civilizations) is that category's intro text, not a dropdown of its own */
  const parts = n => { const l = arrange(n, groups[n]); const f = l[0]; return (f && String(f.title||'').trim().toLowerCase() === n.toLowerCase()) ? { intro: f, list: l.slice(1) } : { intro: null, list: l }; };
  let eo = {}; try{ eo = JSON.parse(ssGet('sd-eopen') || '{}'); }catch(e){}
  const entry = k => {
    const back = (db[KS()]||[]).filter(x => x.id !== k.id && new RegExp('\\[\\[\\s*' + String(k.title||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '\\s*\\]\\]','i').test(x.text||''));
    return `<details class="kdet kentry" data-id="${esc(k.id)}"${eo[k.id] ? ' open' : ''} data-s="${esc((k.title+' '+(k.cat||'')+' '+(k.text||'')+' '+headLinks(k).map(e => e.title+' '+(e.text||'')).join(' ')).toLowerCase())}"><summary>${esc(k.title)||'Untitled'}</summary><div class="kdbody">${knownBody(k)}
      ${back.length ? `<div class="chline" style="margin-top:.5rem">See also: ${back.map(x => `<a class="klink" href="#" data-a="knOpen" data-v="${esc(x.id)}">${esc(x.title)}</a>`).join(', ')}</div>` : ''}
      ${isGM() && !k._v ? `<div class="cs-acts"><button class="btn sm ghost" data-a="knEdit" data-v="${esc(k.id)}">Update</button><button class="btn sm ghost" data-a="knDel" data-v="${esc(k.id)}">Remove</button></div>` : ''}</div></details>`;
  };
  let opened = {}; try{ opened = JSON.parse(ssGet('sd-kopen') || '{}'); }catch(e){}
  return `<input class="ksearch" id="ksearch" placeholder="Search ${KS()==='rules'?'rules':'what everyone knows'}" autocomplete="off">
    <div id="kgroups">${top.map(k => `<div class="kinline" data-s="${esc((k.title+' '+(k.text||'')).toLowerCase())}"><details class="ktopd"><summary class="ktops"><span class="kcar"></span>${esc(k.title).toUpperCase()||'UNTITLED'}</summary><div class="ktopb">${knownBody(k)}${isGM() ? `<div class="cs-acts"><button class="btn sm ghost" data-a="knEdit" data-v="${esc(k.id)}">Update</button></div>` : ''}</div></details></div>`).join('')}${names.map(n => `<div class="kgroup${opened[n] ? '' : ' fold'}" data-n="${esc(n)}"><button type="button" class="khead" data-a="knFold" aria-expanded="${opened[n] ? 'true' : 'false'}"><span class="kcar"></span>${esc(n).toUpperCase()} <i>(${parts(n).list.length})</i></button>
      ${parts(n).intro ? `<div class="kgintro">${knownBody(parts(n).intro)}</div>` : ''}${parts(n).list.map(entry).join('')}</div>`).join('')}</div>
    <div class="card muted" id="knone" style="display:none">No entry matches that.</div>`;
}
function knownPage(k){
  const back = (db[KS()]||[]).filter(x => x.id !== k.id && new RegExp('\\[\\[\\s*' + String(k.title||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '\\s*\\]\\]','i').test(x.text||''));
  return `<a class="klink" href="#" data-a="knBack">&larr; All entries</a>
    <div class="card rumor known">
      <h3>${esc(k.title)||'Untitled'}</h3>
      ${k.cat ? `<div class="chline"><span class="nw">${esc(k.cat)}</span></div>` : ''}
      <div class="rtext">${knownBody(k)}</div>
      ${back.length ? `<div class="chline" style="margin-top:.6rem">See also: ${back.map(x => `<a class="klink" href="#" data-a="knOpen" data-v="${esc(x.id)}">${esc(x.title)}</a>`).join(', ')}</div>` : ''}
      ${isGM() ? `<div class="cs-acts"><button class="btn sm ghost" data-a="knEdit" data-v="${esc(k.id)}">Update</button>
        <button class="btn sm ghost" data-a="knDel" data-v="${esc(k.id)}">Remove</button></div>` : ''}
    </div>`;
}
function knownForm(k){
  const cats = [...new Set((db[KS()]||[]).map(x => String(x.cat||'').trim()).filter(Boolean))].sort();
  return `<form class="card rumor known" data-f="pknown">
    <h3>${k.title ? esc(k.title) : 'New entry'}</h3>
    <div class="cs-f"><label>Title</label><input name="title" value="${esc(k.title||'')}" autocomplete="off" placeholder="e.g. The Sunken Road"></div>
    <div class="cs-f"><label>Category (optional)</label><input name="cat" list="dl-kcat" value="${esc(k.cat||'')}" autocomplete="off" placeholder="Places, Factions, Customs&hellip;"><datalist id="dl-kcat">${cats.map(c=>`<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="cs-f"><label>${KS()==='rules' ? 'The rule' : 'What everyone knows'}</label><textarea name="text" rows="8" placeholder="${KS()==='rules' ? 'The rule. Write [[Another title]] to link to another entry.' : 'Common knowledge. Write [[Another title]] to link to another entry.'}">${esc(k.text||'')}</textarea></div>
    <div class="cs-acts"><button type="button" class="btn" data-a="knSave">${(db[KS()]||[]).some(x=>x.id===k.id)?'Save update':'Post'}</button>
      <button type="button" class="btn ghost" data-a="knCancel">Cancel</button></div>
  </form>`;
}
/* Wiki: Rumors and What Everyone Knows on one tab, switched by two buttons (old rumors.html / known.html links still land here) */
function wikiView(){
  const w = ui.wtab === 'known' ? 'known' : ui.wtab === 'rules' ? 'rules' : 'rumors';
  const inner = (w === 'rumors' ? rumorsView() : knownView()).replace(/^<div class="lab sect">[^<]*<\/div>/, '');
  return `<div class="lab sect">INFO</div>
    <div class="cs-acts wtabs"><button class="btn${w==='rumors'?' on':' ghost'}" data-a="wikiTab" data-v="rumors">Rumors</button><button class="btn${w==='known'?' on':' ghost'}" data-a="wikiTab" data-v="known">What Everyone Knows</button><button class="btn${w==='rules'?' on':' ghost'}" data-a="wikiTab" data-v="rules">Rules</button></div>${inner}`;
}
function knownView(){
  const open = ui.kopen && (db[KS()]||[]).find(x => x.id === ui.kopen);
  return `<div class="lab sect">${KS()==='rules' ? 'RULES' : 'WHAT EVERYONE KNOWS'}</div>
    ${open ? knownPage(open) : `${isGM() ? `<div class="cs-acts" style="margin:0 0 .6rem"><button class="btn" data-a="knNew">+ New entry</button><button class="btn ghost" data-a="knImport">Import from Obsidian</button></div>` : ''}${knownIndex()}`}
    ${ui.pknown ? `<div class="pwrap" data-a="knCancel"><div class="pbox" data-stop>${knownForm(ui.pknown)}</div></div>` : ''}`;
}
document.addEventListener('input', e => {
  const el = e.target;
  if(el.id === 'rsearch'){
    const q = el.value.trim().toLowerCase(); let any = false;
    document.querySelectorAll('#rlist .card.rumor').forEach(c => { const m = !q || c.textContent.toLowerCase().includes(q); c.style.display = m ? '' : 'none'; if(m) any = true; });
    const rl = document.querySelector('#rlist .rret'); if(rl){ let s = rl.nextElementSibling, vis = false; while(s){ if(s.style.display !== 'none') vis = true; s = s.nextElementSibling; } rl.style.display = vis ? '' : 'none'; }
    const n = document.getElementById('rnone'); if(n) n.style.display = any ? 'none' : '';
    return;
  }
  if(el.id === 'ksearch'){
    const q = el.value.trim().toLowerCase(); let any = false;
    const kg = document.getElementById('kgroups'); if(kg) kg.classList.toggle('searching', !!q);
    document.querySelectorAll('#kgroups .kinline').forEach(r => { const m = !q || r.dataset.s.includes(q); r.style.display = m ? '' : 'none'; if(m) any = true; });
    document.querySelectorAll('#kgroups .kentry').forEach(r => { const m = !q || r.dataset.s.includes(q); r.style.display = m ? '' : 'none'; if(m) any = true; });
    document.querySelectorAll('#kgroups .kgroup').forEach(g => { g.style.display = [...g.querySelectorAll('.kentry')].some(r => r.style.display !== 'none') ? '' : 'none'; });
    const n = document.getElementById('knone'); if(n) n.style.display = any ? 'none' : '';
    return;
  }
  if(!ui.pknown || !el.name || !el.closest || !el.closest('form[data-f=pknown]')) return;
  ui.pknown[el.name] = el.value;
}, true);
document.addEventListener('toggle', e => { const d = e.target; if(!d.classList || !d.classList.contains('kentry')) return;
  let eo = {}; try{ eo = JSON.parse(ssGet('sd-eopen') || '{}'); }catch(x){}
  if(d.open) eo[d.dataset.id] = 1; else delete eo[d.dataset.id]; ssSet('sd-eopen', JSON.stringify(eo)); }, true);
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]'); if(!t) return;
  const a = t.dataset.a;
  if(a === 'knOpen'){ e.preventDefault(); const k = (db[KS()]||[]).find(x => x.id === t.dataset.v); if(!k) return;
    let eo = {}, go = {}; try{ eo = JSON.parse(ssGet('sd-eopen') || '{}'); go = JSON.parse(ssGet('sd-kopen') || '{}'); }catch(x){}
    eo[k.id] = 1; const c = String(k.cat||'').trim(); if(c && c.toLowerCase() !== 'general') go[c] = 1;
    ssSet('sd-eopen', JSON.stringify(eo)); ssSet('sd-kopen', JSON.stringify(go)); ui.kopen = null; render();
    const el = document.querySelector('.kentry[data-id="' + k.id + '"]'); if(el) el.scrollIntoView({block:'center'}); return; }
  if(a === 'wikiTab'){ e.preventDefault(); ui.wtab = t.dataset.v; ui.kopen = null; ssSet('sd-wtab', ui.wtab); render(); window.scrollTo(0,0); return; }
  if(a === 'rumFold'){ e.preventDefault(); let st = {}; try{ st = JSON.parse(ssGet('sd-ropen') || '{}'); }catch(x){}
    if(st[t.dataset.v]) delete st[t.dataset.v]; else st[t.dataset.v] = 1; ssSet('sd-ropen', JSON.stringify(st));
    render(); return; }
  if(a === 'imgOpen'){ e.preventDefault(); openImgView(t.dataset.v); return; }
  if(a === 'imgClose'){ e.preventDefault(); closeImgView(true); return; }
  if(a === 'imgZoom'){ e.preventDefault(); imgZoom(+t.dataset.v); return; }
  if(a === 'knFold'){ e.preventDefault(); const g = t.closest('.kgroup'); if(!g) return;
    let st = {}; try{ st = JSON.parse(ssGet('sd-kopen') || '{}'); }catch(x){}
    if(st[g.dataset.n]) delete st[g.dataset.n]; else st[g.dataset.n] = 1;
    ssSet('sd-kopen', JSON.stringify(st)); render(); return; }
  if(a === 'knBack'){ e.preventDefault(); ui.kopen = null; render(); return; }
  if(a === 'knImport'){
    if(!isGM()) return;
    fetch(KS() + '.json?' + Date.now(), {cache:'no-store'}).then(r => r.json()).then(raw => {
      const list = Array.isArray(raw) ? raw : (raw.entries || []), prev = Array.isArray(raw) ? [] : (raw.prev || []);
      db[KS()] = db[KS()] || [];
      const norm = s => String(s||'').trim();
      const add = [], chg = [], names = new Set(list.map(n => norm(n.title).toLowerCase()));
      list.forEach(n => {
        const cur = knownBy(n.title);
        if(!cur) add.push(n);
        else if(norm(cur.text) !== norm(n.text) || norm(cur.title) !== norm(n.title) || (n.cat && norm(cur.cat) !== norm(n.cat))) chg.push([cur, n]);
      });
      /* an entry that came from Obsidian but whose note is gone (renamed or deleted) goes too, so the site matches the vault */
      const prevSet = new Set(prev.map(x => norm(x).toLowerCase()));
      const gone = db[KS()].filter(k => !names.has(norm(k.title).toLowerCase()) && (k.src === 'obs' || prevSet.has(norm(k.title).toLowerCase())));
      if((add.length || chg.length || gone.length) && !confirm('Import from Obsidian?\n\n' + add.length + ' new, ' + chg.length + ' changed, ' + gone.length + ' removed.\nThe site is made to match the Obsidian notes.' +
        (add.length ? '\nNew: ' + add.map(n => n.title).join(', ') : '') +
        (chg.length ? '\nChanged: ' + chg.map(c => c[1].title).join(', ') : '') +
        (gone.length ? '\nRemoved (no longer in Obsidian): ' + gone.map(k => k.title).join(', ') : ''))) return;
      const now = Date.now();
      add.forEach(n => db[KS()].push({ id: uid(), title: n.title, cat: n.cat || '', text: n.text, at: now, upd: 0, src: 'obs' }));
      chg.forEach(([cur, n]) => { if(norm(cur.text) !== norm(n.text) || norm(cur.title) !== norm(n.title)) cur.upd = now; cur.text = n.text; cur.title = n.title; if(n.cat) cur.cat = n.cat; cur.src = 'obs'; });
      list.forEach(n => { const c = knownBy(n.title); if(c) c.src = 'obs'; });
      if(gone.length){ const ids = new Set(gone.map(k => k.id)); db[KS()] = db[KS()].filter(k => !ids.has(k.id)); if(ui.kopen && ids.has(ui.kopen)) ui.kopen = null; }
      ui.msg = (add.length || chg.length || gone.length) ? 'Imported ' + add.length + ' new, updated ' + chg.length + ', removed ' + gone.length + '.' : 'Already matched the Obsidian notes, saved again anyway.';
      save(); render();
    }).catch(() => { ui.msg = 'Could not load the Obsidian notes.'; render(); });
    return;
  }
  if(a === 'knNew'){ if(!isGM()) return; ui.pknown = blankKnown(); render(); return; }
  if(a === 'knEdit'){ if(!isGM()) return; const k = (db[KS()]||[]).find(x => x.id === t.dataset.v);
    if(k){ ui.pknown = JSON.parse(JSON.stringify(k)); render(); } return; }
  if(a === 'knCancel'){ if(t.classList.contains('pwrap') && e.target.closest('.pbox')) return; ui.pknown = null; render(); return; }
  if(a === 'knSave'){
    if(!isGM() || !ui.pknown) return;
    const f = document.querySelector('form[data-f=pknown]');
    if(f) f.querySelectorAll('[name]').forEach(el => ui.pknown[el.name] = el.value);
    const k = ui.pknown;
    if(!String(k.title||'').trim()){ ui.msg = 'Give the entry a title.'; render(); return; }
    db[KS()] = db[KS()] || [];
    const i = db[KS()].findIndex(x => x.id === k.id);
    if(i >= 0){ const was = db[KS()][i]; if(was.title !== k.title || was.text !== k.text || (was.cat||'') !== (k.cat||'')) k.upd = Date.now(); db[KS()][i] = k; }
    else db[KS()].push(k);
    ui.pknown = null; ui.kopen = k.id; save(); render(); return;
  }
  if(a === 'knDel'){
    if(!isGM()) return;
    const k = (db[KS()]||[]).find(x => x.id === t.dataset.v);
    if(k && confirm('Remove "' + (k.title||'this entry') + '"? Players will stop seeing it.')){ db[KS()] = db[KS()].filter(x => x.id !== k.id); ui.kopen = null; save(); render(); }
    return;
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if(!ui.prumor || !el.name || !el.closest || !el.closest('form[data-f=prumor]')) return;
  ui.prumor[el.name] = el.value;
}, true);
document.addEventListener('change', e => {
  const el = e.target;
  if(!ui.prumor || !el.name || !el.closest || !el.closest('form[data-f=prumor]')) return;
  ui.prumor[el.name] = el.value;
}, true);
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]'); if(!t) return;
  const a = t.dataset.a;
  if(a === 'rumImport'){
    if(!isGM()) return;
    fetch('rumors.json?' + Date.now(), {cache:'no-store'}).then(r => r.json()).then(raw => {
      const list = Array.isArray(raw) ? raw : (raw.entries || []), norm = s => String(s||'').trim();
      db.rumors = db.rumors || [];
      const by = t => db.rumors.find(r => norm(r.title).toLowerCase() === norm(t).toLowerCase());
      const names = new Set(list.map(n => norm(n.title).toLowerCase()));
      const FIELDS = ['text','where','max','expires'];
      const add = [], chg = [];
      list.forEach(n => { const cur = by(n.title); if(!cur) add.push(n);
        else if(FIELDS.some(f => n[f] !== undefined && norm(cur[f]) !== norm(n[f])) || (cur.retired && cur.auto)) chg.push([cur, n]); });
      /* a rumor whose note is gone is retired, not deleted: sessions already booked from it point at it */
      const gone = db.rumors.filter(r => r.src === 'obs' && !r.retired && !names.has(norm(r.title).toLowerCase()));
      if(!(add.length || chg.length || gone.length)){ ui.msg = 'Rumors already match the Obsidian notes.'; render(); return; }
      if(!confirm('Import rumors from Obsidian?\n\n' + add.length + ' new, ' + chg.length + ' changed, ' + gone.length + ' retired.' +
        (add.length ? '\nNew: ' + add.map(n => n.title).join(', ') : '') +
        (chg.length ? '\nChanged: ' + chg.map(c => c[1].title).join(', ') : '') +
        (gone.length ? '\nRetired (note no longer in Obsidian): ' + gone.map(r => r.title).join(', ') : ''))) return;
      const now = Date.now();
      add.forEach(n => { const r = blankRumor(); r.title = n.title; FIELDS.forEach(f => { if(n[f] !== undefined) r[f] = String(n[f]); }); r.src = 'obs'; r.at = now; db.rumors.push(r); });
      chg.forEach(([cur, n]) => { FIELDS.forEach(f => { if(n[f] !== undefined) cur[f] = String(n[f]); }); cur.src = 'obs'; if(cur.retired && cur.auto){ cur.retired = false; cur.auto = false; } });
      gone.forEach(r => { r.retired = true; r.auto = true; });
      ui.msg = 'Imported ' + add.length + ' new, updated ' + chg.length + ', retired ' + gone.length + '.';
      save(); render();
    }).catch(() => { ui.msg = 'Could not load the Obsidian rumors.'; render(); });
    return;
  }
  if(a === 'rumNew'){ if(!isGM()) return; ui.prumor = blankRumor(); render(); return; }
  if(a === 'rumEdit'){ if(!isGM()) return; const r = (db.rumors||[]).find(x => x.id === t.dataset.v);
    if(r){ ui.prumor = JSON.parse(JSON.stringify(r)); render(); } return; }
  if(a === 'spAdd'){
    if(!isRealGM()) return;
    const h = SkyCal.SPECIAL[+t.dataset.i], v = (ui.spv || {})[t.dataset.i] || (document.querySelector('[data-spin="' + t.dataset.i + '"]') || {}).value;
    if(!h || !/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return;
    db.trig = db.trig || {}; db.trig[h.name] = db.trig[h.name] || [];
    if(!db.trig[h.name].includes(v)) db.trig[h.name].push(v);
    if(ui.spv) delete ui.spv[t.dataset.i];
    save(); render(); return;
  }
  if(a === 'spDel'){
    if(!isRealGM()) return;
    const h = SkyCal.SPECIAL[+t.dataset.i]; if(!h || !db.trig || !db.trig[h.name]) return;
    db.trig[h.name] = db.trig[h.name].filter(x => x !== t.dataset.d);
    save(); render(); return;
  }
  if(a === 'rumCancel'){ if(t.classList.contains('pwrap') && e.target.closest('.pbox')) return; ui.prumor = null; render(); return; }
  if(a === 'ptab'){ ui.ptab = t.dataset.v; render(); return; }
  if(a === 'rtab'){ ui.rtab = t.dataset.v; render(); return; }
  if(a === 'pushOn'){ pushOn(); return; }
  if(a === 'pushSkip'){ try{ localStorage.setItem('sd-push-skip','1'); }catch(e){} ui.pushSkipped = true; render(); return; }
  if(a === 'pushOff'){ pushOff(); return; }
  if(a === 'pushTest'){ pushTest(); return; }
  if(a === 'rumSeat'){
    if(isGM()) return;
    const e = (db.ev2||{})[t.dataset.k]; if(!e) return; e.seats = e.seats || [];
    const i = e.seats.indexOf(db.session);
    if(i >= 0) e.seats.splice(i,1);
    else if(e.seats.length >= (e.max||6)){ ui.msg = 'That session is full.'; render(); return; }
    else e.seats.push(db.session);
    save(); render(); return;
  }
  if(a === 'rumSave'){
    if(!isGM() || !ui.prumor) return;
    const f = document.querySelector('form[data-f=prumor]');
    if(f) f.querySelectorAll('[name]').forEach(el => ui.prumor[el.name] = el.value);
    const r = ui.prumor;
    if(!String(r.title||'').trim()){ ui.msg = 'Give the rumor a title.'; render(); return; }
    r.retired = false;
    db.rumors = db.rumors || [];
    const i = db.rumors.findIndex(x => x.id === r.id);
    if(i >= 0) db.rumors[i] = r; else db.rumors.push(r);
    ui.prumor = null; save(); render(); return;
  }
  if(a === 'rumRetire'){
    if(!isGM()) return;
    const r = (db.rumors||[]).find(x => x.id === t.dataset.v);
    if(r && confirm('Retire "' + (r.title||'this rumor') + '"? Players will stop seeing it. Sessions already booked stay on the calendar.')){ r.retired = true; save(); render(); }
    return;
  }
});
