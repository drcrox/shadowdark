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
/* ancestry weights follow the Western Reaches population table (half-elf and kobold folded in) */
const ANC_W = [['Human',54],['Elf',10],['Dwarf',10],['Halfling',10],['Goblin',5],['Half-Orc',5]];
const NAMES = {
  Dwarf:    [['Den','Mel','Bol','Rog','Tor','Bal','Gan','Teg','Dan','Gim'], ['dor','grim','ror','ek','dak','dren','wen','in','den','drol']],
  Halfling: [['Tro','Wil','Pel','Sam','Tul','Ro','Sal','Jer','Til','Bib'], ['bin','do','ana','by','lin','berly','ry','ly','son','ra']],
  Elf:      [['Syl','Ael','Fen','Lor','Thal','Ys','Cae','Eri','Nim','Vael'], ['wen','ris','dor','iel','anor','ith','ael','una','ion','eth']],
  Goblin:   [['Grik','Snag','Nib','Mog','Zik','Rat','Skiv','Gob','Pok','Wit'], ['nak','let','bit','zug','fang','nik','tik','rot','ka','snot']],
  'Half-Orc':[['Gor','Mar','Krag','Uth','Brok','Dur','Shag','Hroth','Ug','Ruk'], ['ak','gash','mok','ra','thar','nug','ush','gar','dul','tash']],
  Human:    [['Brann','Mirel','Dun','Ysol','Gor','Tam','Osk','Hal','Sab','Wren','Cobb','Rook','Ori','Fenn','Isol','Maer'], ['oc','le','stan','de','m','a','ric','le','la','th','in','ea','n','is','ia','ek']],
};
const dN = n => 1 + Math.floor(Math.random()*n);
const pick = a => a[Math.floor(Math.random()*a.length)];
const roll3d6 = () => dN(6)+dN(6)+dN(6);
const modOf = v => v<=3?-4 : v<=5?-3 : v<=7?-2 : v<=9?-1 : v<=11?0 : v<=13?1 : v<=15?2 : v<=17?3 : 4;
const fmt = m => (m>=0?'+':'')+m;
function rollAncestry(){ let r = dN(ANC_W.reduce((a,x)=>a+x[1],0)); for(const [n,w] of ANC_W){ if((r-=w)<=0) return n; } return 'Human'; }
function rollName(anc){
  const [a,b] = NAMES[anc] || NAMES.Human;
  if(anc==='Human'){ const i = Math.floor(Math.random()*a.length); return a[i]+b[i]; }
  return pick(a)+pick(b);
}
function rollChar(){
  const ancestry = rollAncestry(), base = {};
  STATS.forEach(k => base[k] = roll3d6());
  const hp = Math.max(1, modOf(base.CON)) + (ancestry==='Dwarf'?2:0);
  return { name: rollName(ancestry), ancestry, class:'None', level:0, alignment:pick(ALIGNMENTS), base, background:pick(BACKGROUNDS), hp, ac:10+modOf(base.DEX) };
}
function rollFour(){ const out = []; while(out.length < 4){ const c = rollChar(); if(!out.some(x => x.name === c.name)) out.push(c); } return out; }
/* ---------- page ---------- */
const KEY = 'wm-gauntlet-v1';
const sget = () => { try{ return JSON.parse(sessionStorage.getItem(KEY)||'null'); }catch(e){ return null; } };
const sset = v => { try{ sessionStorage.setItem(KEY, JSON.stringify(v)); }catch(e){} };
const st = { exp:'veteran', chars: sget(), busy:false, err:'', done:false, email:'', name:'' };
if(st.chars) st.exp = 'new';

function frame(root){
  root.querySelectorAll('.card').forEach(card=>{
    const w=document.createElement('div'); w.className='box'; w.style.cssText=card.style.cssText; card.removeAttribute('style');
    const dashes='-'.repeat(400);
    w.innerHTML=`<div class="bt"><i>${dashes}</i></div><div class="bm"><b class="bl"></b><div class="bc"></div><b class="br"></b></div><div class="bb"><i>${dashes}</i></div>`;
    card.replaceWith(w); w.querySelector('.bc').appendChild(card);
  });
}
(function(){ const s=document.createElement('style'); s.textContent=`.bl:before,.br:before{content:"${'|\\A'.repeat(300)}"}`; document.head.appendChild(s); })();

function charCard(c, i){
  const sts = STATS.map(k=>`${k} ${c.base[k]} (${fmt(modOf(c.base[k]))})`);
  return `<div class="rq-char"><div class="rq-cn">${i+1}. ${esc(c.name)} <span class="muted">the ${esc(c.ancestry)}</span></div>
    <div class="small muted">${esc(c.background)} · ${esc(c.alignment)} · level 0</div>
    <div class="rq-st">${sts.map(x=>`<span>${esc(x)}</span>`).join('')}</div>
    <div class="small">HP <b>${c.hp}</b> · AC <b>${c.ac}</b></div></div>`;
}
function view(){
  if(st.done) return `<div class="card" style="max-width:640px;margin:0 auto">
    <h2 class="ptitle">Request sent</h2>
    <p>The GM has your request for <b>${esc(st.email)}</b>. Once it is approved you can log in with that username and the shared password.</p>
    ${st.chars?`<p class="small muted">Your four level 0 crawlers are saved with your request and will be waiting on your account.</p>`:''}
    <p><a class="btn" href="index.html">Back to login</a></p></div>`;
  const nw = st.exp==='new';
  return `<div class="card" style="max-width:640px;margin:0 auto">
    <h2 class="ptitle">Request access</h2>
    <p class="small">Ask the GM for a seat in the Western Reaches. You will be able to log in once the GM approves you.</p>
    <form data-f="req" autocomplete="off">
      <label>Username (your email)</label>
      <input name="email" type="text" inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="email" maxlength="120" required value="${esc(st.email)}">
      <label>Display name</label>
      <input name="name" maxlength="40" required value="${esc(st.name)}" placeholder="What should we call you?">
      <label>Have you played Shadowdark before?</label>
      <div class="rq-opts">
        <label class="rq-o"><input type="radio" name="exp" value="veteran" ${nw?'':'checked'}> Yes, I will make my own crawler</label>
        <label class="rq-o"><input type="radio" name="exp" value="new" ${nw?'checked':''}> No, I am new: run me through the gauntlet</label>
      </div>
      ${nw?`<div class="rq-g">
        <p class="small">New crawlers start the gauntlet with <b>four level 0 characters</b>. You play one at a time and replace them from your pool as they die. Survivors who bring home treasure graduate to level 1.</p>
        ${st.chars ? st.chars.map(charCard).join('') + `<p class="small muted">Rolled once and kept with your request. Roll high and don't die.</p>`
                   : `<p><button type="button" class="btn" data-a="roll">Roll my 4 crawlers</button></p>`}
      </div>`:''}
      ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
      <p><button class="btn" type="submit" ${st.busy?'disabled':''}>${st.busy?'Sending...':'Send request'}</button> <a class="btn ghost" href="../">Cancel</a></p>
    </form></div>`;
}
function render(){
  const app = document.getElementById('app');
  app.innerHTML = `<div class="rq-ban"><pre class="bn bn-d" role="img" aria-label="Shadowdark - The Western Reaches">${BN_FULL}</pre><pre class="bn bn-m" role="img" aria-label="Shadowdark - The Western Reaches">${BN_PHONE}</pre></div><main>${view()}</main>`;
  frame(app);
}
document.addEventListener('change', e => {
  if(e.target.name==='exp'){ const f=e.target.form; st.email=f.email.value; st.name=f.name.value; st.exp=e.target.value; st.err=''; render(); }
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a=roll]'); if(!b) return;
  const f = document.querySelector('form[data-f=req]'); st.email=f.email.value; st.name=f.name.value;
  if(!st.chars){ st.chars = rollFour(); sset(st.chars); } render();
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-f=req]'); if(!f) return; e.preventDefault();
  if(st.busy) return;
  st.email = f.email.value.trim(); st.name = f.name.value.trim(); st.err='';
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(st.email)){ st.err='Please enter a valid email address.'; render(); return; }
  const g = st.exp==='new';
  if(g && !st.chars){ st.err='Roll your four crawlers first.'; render(); return; }
  st.busy = true; render();
  try{
    const r = await rpc('wm_request_access', { p_email: st.email, p_name: st.name, p_gauntlet: g, p_chars: g ? st.chars : [] });
    st.busy = false;
    if(r && r.ok){ st.done = true; if(!g) st.chars = null; try{ sessionStorage.removeItem(KEY); }catch(_){} }
    else st.err = r && r.error==='full' ? 'The GM has too many open requests right now. Try again later.' : 'Something was not valid. Check your email and name.';
  }catch(err){ st.busy = false; st.err = 'Could not reach the server. Try again in a moment.'; }
  render();
});
render();
