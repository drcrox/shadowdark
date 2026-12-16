/* Request access page (public: no login). Standalone; shares only banner.js and style.css. */
const CFG = {
  supabaseUrl: 'https://lyfgkcmhaeyxhpgtewpv.supabase.co',
  supabaseKey: 'sb_publishable_G9tQqx4R5cdANwr09b5Y9A_uDpc8_6E',
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function rpc(fn, body){
  const r = await fetch(CFG.supabaseUrl + '/rest/v1/rpc/' + fn, { method:'POST', headers:{ apikey: CFG.supabaseKey, 'Content-Type':'application/json' }, body: JSON.stringify(body) });
  if(!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
/* ---------- level 0 character rolling ---------- */
const STATS = ['STR','DEX','CON','INT','WIS','CHA'];
const BACKGROUNDS = ['Urchin','Wanted','Cult Initiate',"Thieves' Guild",'Banished','Orphaned',"Wizard's Apprentice",'Jeweler','Herbalist','Barbarian','Mercenary','Sailor','Acolyte','Soldier','Ranger','Scout','Minstrel','Scholar','Noble','Chirurgeon'];
const ALIGNMENTS = ['Lawful','Neutral','Chaotic'];
/* Shadowdark core rules, Random Characters (pg 40-41), Character Names (pg 38), Starting Gear (pg 33) */
const ANC_D12 = ['Human','Human','Human','Human','Elf','Elf','Dwarf','Dwarf','Halfling','Halfling','Half-Orc','Goblin'];
const GEAR_D12 = ['Torch','Dagger','Pole','Shortbow and 5 arrows','Rope, 60\'','Oil, flask','Crowbar','Iron spikes (10)','Flint and steel','Grappling hook','Club','Caltrops (one bag)'];
const NAMES = {
  'Dwarf': 'Hilde Torbin Marga Bruno Karina Naugrim Brenna Darvin Elga Alric Isolde Gendry Bruga Junnor Vidrid Torson Brielle Ulfgar Sarna Grimm'.split(' '),
  'Elf': 'Eliara Ryarn Sariel Tirolas Galira Varos Daeniel Axidor Hiralia Cyrwin Lothiel Zaphiel Nayra Ithior Amriel Elyon Jirwyn Natinel Fiora Ruhiel'.split(' '),
  'Goblin': 'Iggs Tark Nix Lenk Roke Fitz Tila Riggs Prim Zeb Finn Borg Yark Deeg Nibs Brak Fink Rizzo Squib Grix'.split(' '),
  'Halfling': 'Willow Benny Annie Tucker Marie Hobb Cora Gordie Rose Ardo Alma Norbert Jennie Barvin Tilly Pike Lydia Marlow Astrid Jasper'.split(' '),
  'Half-Orc': 'Vara Gralk Ranna Korv Zasha Hrogar Klara Tragan Brolga Drago Yelena Krull Ulara Tulk Shiraal Wulf Ivara Hirok Aja Zoraan'.split(' '),
  'Human': 'Zali Bram Clara Nattias Rina Denton Mirena Aran Morgan Giralt Tamra Oscar Ishana Rogar Jasmin Tarin Yuri Malchor Lienna Godfrey'.split(' '),
};
const dN = n => 1 + Math.floor(Math.random()*n);
const pick = a => a[Math.floor(Math.random()*a.length)];
const roll3d6 = () => dN(6)+dN(6)+dN(6);
const modOf = v => v<=3?-4 : v<=5?-3 : v<=7?-2 : v<=9?-1 : v<=11?0 : v<=13?1 : v<=15?2 : v<=17?3 : 4;
const fmt = m => (m>=0?'+':'')+m;
function rollChar(){
  const ancestry = ANC_D12[dN(12)-1], base = {};
  STATS.forEach(k => base[k] = roll3d6());
  const hp = Math.max(1, modOf(base.CON)) + (ancestry==='Dwarf'?2:0);
  const gear = []; for(let i = dN(4); i > 0; i--) gear.push(GEAR_D12[dN(12)-1]);
  const al = dN(6);
  return { name: pick(NAMES[ancestry]), ancestry, class:'None', level:0, alignment: al<=3?'Lawful':al<=5?'Neutral':'Chaotic', base, background:BACKGROUNDS[dN(20)-1], hp, ac:10+modOf(base.DEX), gear };
}
function rollFour(){ const out = []; while(out.length < 4){ const c = rollChar(); if(!out.some(x => x.name === c.name)) out.push(c); } return out; }
/* ---------- page ---------- */
const KEY = 'wm-gauntlet-v1';
const sget = () => { try{ return JSON.parse(sessionStorage.getItem(KEY)||'null'); }catch(e){ return null; } };
const sset = v => { try{ sessionStorage.setItem(KEY, JSON.stringify(v)); }catch(e){} };
const st = { step:'form', exp:'new', busy:false, err:'', done:false,
             email:'', name:'', phone:'', pw:'', pw2:'', rec:{} };
if(st.chars) st.exp = 'new';

function frame(root){ /* ASCII card frames retired - ui.css draws .card */ }
(function(){ const s=document.createElement('style'); s.textContent=`.bl:before,.br:before{content:"${'|\\A'.repeat(300)}"}`; document.head.appendChild(s); })();

function charCard(c, i){
  const sts = STATS.map(k=>`${k} ${c.base[k]} (${fmt(modOf(c.base[k]))})`);
  return `<div class="rq-char"><div class="rq-cn">${i+1}. ${esc(c.name)} <span class="muted">the ${esc(c.ancestry)}</span></div>
    <div class="small muted">${esc(c.background)} · ${esc(c.alignment)} · level 0</div>
    <div class="small">Gear: ${esc((c.gear||[]).join(', '))}</div>
    <div class="rq-st">${sts.map(x=>`<span>${esc(x)}</span>`).join('')}</div>
    <div class="small">HP <b>${c.hp}</b> · AC <b>${c.ac}</b></div></div>`;
}
const SIGNUP='wm-signup-v1';
const AV_DAYS=["mon","tue","wed","thu","fri","sat","sun"];
const AV_BLOCKS=[570,660,750,840,930,1020,1110,1200];
const avHHMM=m=>String(Math.floor(m/60)).padStart(2,"0")+String(m%60).padStart(2,"0");
const avH12 =m=>{let h=Math.floor(m/60),x=m%60,ap=h>=12?"pm":"am";
                 h=h%12||12;return h+":"+String(x).padStart(2,"0")+ap;};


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
    + (r[1](p||'') ? '&#10003;' : '&middot;') + ' ' + r[0] + '</li>').join('') + '</ul>';
}

function availGrid(){
  let h='<table class="avgrid"><tr><th></th>';
  for(let d=0;d<7;d++) h+='<th>'+AV_DAYS[d]+'</th>';
  h+='</tr>';
  for(let b=0;b<8;b++){
    h+='<tr><td class="avt" title="'+avH12(AV_BLOCKS[b])+'">'+avHHMM(AV_BLOCKS[b])+'</td>';
    for(let d=0;d<7;d++){
      const on=!!st.rec[d+','+b];
      h+='<td><button type="button" class="avc'+(on?' on':'')+'" data-av="'+d+','+b
        +'" aria-pressed="'+(on?'true':'false')+'"></button></td>';
    }
    h+='</tr>';
  }
  return h+'</table>';
}
const avCount=()=>Object.keys(st.rec).length;

function view(){
  if(st.done) return `<div class="card">
    <h2 class="ptitle">Request sent</h2>
    <p>The GM has your request for <b>${esc(st.email)}</b>. Once it is approved you
       can log in with that email and the password you just chose.</p>
    <p class="small muted">Your phone number and availability go to the GM with
       this request, and onto your profile when you are approved.</p>
    <p><a class="btn" href="index.html">Back to login</a></p></div>`;

  if(st.step==='verify') return `<div class="card">
    <h2 class="ptitle">Check your details</h2>
    <p class="small">Make sure this is right, then send it to the GM.</p>
    <dl class="vfy">
      <dt>Username (your email)</dt><dd>${esc(st.email)}</dd>
      <dt>Display name</dt><dd>${esc(st.name)}</dd>
      <dt>Phone number</dt><dd>${st.phone?esc(st.phone):'<span class="muted">not given</span>'}</dd>
      <dt>Password</dt><dd>set</dd>
      <dt>Played Shadowdark before</dt><dd>${st.exp==='new'?'No &mdash; run me through the gauntlet':'Yes'}</dd>
      <dt>Availability</dt><dd>${avCount()?avCount()+' slot'+(avCount()===1?'':'s')+' a week':'<span class="muted">none set</span>'}</dd>
    </dl>
    ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
    <p><button class="btn" data-a="send" ${st.busy?'disabled':''}>${st.busy?'Sending...':'Send request'}</button>
       <button class="btn ghost" data-a="back">Go back and edit</button></p></div>`;

  const nw = st.exp==='new';
  return `<div class="card">
    <h2 class="ptitle">Request access</h2>
    <p class="small">Ask the GM for a seat in the Western Reaches. You will be able to
       log in once the GM approves you.</p>
    <form data-f="req" autocomplete="off">
      <label>Username (your email)</label>
      <input name="email" type="text" inputmode="email" autocapitalize="none" autocorrect="off"
             spellcheck="false" autocomplete="email" maxlength="120" required value="${esc(st.email)}">
      <label>Display name</label>
      <input name="name" maxlength="40" required value="${esc(st.name)}" placeholder="What should we call you?">
      <label>Phone number</label>
      <input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30"
             placeholder="555-123-4567" value="${esc(st.phone)}">
      <p class="small muted rq-priv">Only the GM can see your phone number and your email.
         Other players never see either one unless you turn that on yourself later.</p>
      <label>Choose a password</label>
      <input name="pw" type="password" autocomplete="new-password" maxlength="72"
             value="${esc(st.pw)}">
      <div id="pwrules">${pwChecklist(st.pw)}</div>
      <label>Type it again</label>
      <input name="pw2" type="password" autocomplete="new-password" maxlength="72"
             value="${esc(st.pw2)}">
      <p class="small muted">Passwords are case sensitive.</p>
      <label>Have you played Shadowdark before?</label>
      <div class="rq-opts">
        <label class="rq-o"><input type="radio" name="exp" value="veteran" ${nw?'':'checked'}> Yes</label>
        <label class="rq-o"><input type="radio" name="exp" value="new" ${nw?'checked':''}> No, I am new: run me through the gauntlet</label>
      </div>
      <label>When are you usually free to play?</label>
      <p class="small muted">Tap the times that normally work. You can change this any
         time on your profile.</p>
      ${availGrid()}
      <p class="small muted">${avCount()} slot${avCount()===1?'':'s'} selected</p>
      ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
      <p><button class="btn" type="submit">Review</button>
         <a class="btn ghost" href="../">Cancel</a></p>
    </form></div>`;
}
function render(){ document.getElementById('app').innerHTML = `<main>${view()}</main>`; }
function grab(){
  const f=document.querySelector('form[data-f=req]'); if(!f) return;
  st.email=f.email.value; st.name=f.name.value; st.phone=f.phone.value;
  if(f.pw) st.pw=f.pw.value; if(f.pw2) st.pw2=f.pw2.value;
  const e=f.querySelector('input[name=exp]:checked'); if(e) st.exp=e.value;
}
document.addEventListener('input', e => {
  if(e.target.name==='pw'){
    st.pw = e.target.value;
    const box = document.getElementById('pwrules');
    if(box) box.innerHTML = pwChecklist(st.pw);
  }
  if(e.target.name==='pw2') st.pw2 = e.target.value;
});
document.addEventListener('change', e => {
  if(e.target.name==='exp'){ grab(); st.err=''; render(); }
});
document.addEventListener('click', e => {
  const av=e.target.closest('[data-av]');
  if(av){ grab(); const k=av.dataset.av;
    if(st.rec[k]) delete st.rec[k]; else st.rec[k]=true; render(); return; }
  if(e.target.closest('[data-a=back]')){ st.step='form'; st.err=''; render(); return; }
  const snd=e.target.closest('[data-a=send]'); if(snd) submit();
});
document.addEventListener('submit', e => {
  const f=e.target.closest('form[data-f=req]'); if(!f) return; e.preventDefault();
  grab(); st.email=st.email.trim(); st.name=st.name.trim(); st.phone=st.phone.trim(); st.err='';
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(st.email)){ st.err='Please enter a valid email address.'; render(); return; }
  if(!st.name){ st.err='Please enter a display name.'; render(); return; }
  if(!pwOk(st.pw)){ st.err='That password does not meet all four rules yet.'; render(); return; }
  if(st.pw !== st.pw2){ st.err='The two passwords do not match.'; render(); return; }
  st.step='verify'; render();
});
async function submit(){
  if(st.busy) return;
  st.busy=true; st.err=''; render();
  try{
    /* Six-argument form needs the migration. If the server has not had it yet,
       PostgREST cannot resolve the signature, so fall back to the four-argument
       one rather than failing the request. The device stash still carries the
       phone and availability in that case. */
    const base = { p_email: st.email, p_name: st.name,
                   p_gauntlet: st.exp==='new', p_chars: [] };
    let r;
    try{
      r = await rpc('wm_request_access', Object.assign({}, base,
            { p_phone: st.phone, p_avail: st.rec, p_password: st.pw }));
    }catch(sigErr){
      /* server without migration 02: fall back so signup still works */
      try{
        r = await rpc('wm_request_access',
              Object.assign({}, base, { p_phone: st.phone, p_avail: st.rec }));
      }catch(e2){ r = await rpc('wm_request_access', base); }
    }
    st.busy=false;
    if(r && r.ok){
      /* The server carries these now. The device copy stays only as a fallback
         for requests made before the migration landed; claimSignup fills empty
         fields only, so it quietly stops mattering. */
      try{ localStorage.setItem(SIGNUP, JSON.stringify(
        { email: st.email, phone: st.phone, rec: st.rec })); }catch(_){}
      st.done=true;
    } else st.err =
        r && r.error==='full'    ? 'The GM has too many open requests right now. Try again later.'
      : r && r.error==='weak'    ? 'That password does not meet all four rules.'
      : r && r.error==='exists'  ? 'There is already an account for that email. Try logging in instead.'
      : r && r.error==='invalid' ? 'Check the email address and display name.'
      : r && r.error           ? 'The server refused that (' + r.error + '). Tell the GM.'
      : 'Could not send that. Try again, and tell the GM if it keeps failing.';
  }catch(err){ st.busy=false; st.err='Could not reach the server. Try again in a moment.'; }
  render();
}
render();
