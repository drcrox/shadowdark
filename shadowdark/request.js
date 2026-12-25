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
/* ---------- page ---------- */
const st = { step:'form', busy:false, err:'', done:false,
             email:'', name:'', phone:'', pw:'', pw2:'', code:'', rec:{} };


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
  if(st.done) return st.joined ? `<div class="card">
    <h2 class="ptitle">You are in</h2>
    <p>Your account for <b>${esc(st.email)}</b> is ready. Log in with that email
       and the password you just chose.</p>
    <p class="small muted">Your phone number is visible only to the GM.</p>
    <p class="small muted">Once you are in, Home asks you to turn on notifications for session alerts. On iPhone,
       first tap Share, then Add to Home Screen, and open Shadowdark from that icon.</p>
    <p><a class="btn" href="index.html">Go to login</a></p></div>` : `<div class="card">
    <h2 class="ptitle">Request sent</h2>
    <p>The GM has your request for <b>${esc(st.email)}</b>. Once it is approved you
       can log in with that email and the password you just chose.</p>
    <p class="small muted">Your phone number and availability go to the GM with
       this request, and onto your profile when you are approved.</p>
    <p class="small muted">Once you are in, Home asks you to turn on notifications for session alerts. On iPhone,
       first tap Share, then Add to Home Screen, and open Shadowdark from that icon.</p>
    <p><a class="btn" href="index.html">Back to login</a></p></div>`;

  if(st.step==='verify') return `<div class="card">
    <h2 class="ptitle">Check your details</h2>
    <p class="small">Make sure this is right, then send it to the GM.</p>
    <dl class="vfy">
      <dt>Username (your email)</dt><dd>${esc(st.email)}</dd>
      <dt>Display name</dt><dd>${esc(st.name)}</dd>
      <dt>Phone number</dt><dd>${st.phone?esc(st.phone):'<span class="muted">not given</span>'}</dd>
      <dt>Password</dt><dd>set</dd>
      <dt>Join code</dt><dd>${st.code?'entered':'<span class="muted">none &mdash; the GM will approve you</span>'}</dd>
      <dt>Availability</dt><dd>${avCount()?avCount()+' slot'+(avCount()===1?'':'s')+' a week':'<span class="muted">none set</span>'}</dd>
    </dl>
    ${st.err?`<p class="err">${esc(st.err)}</p>`:''}
    <p><button class="btn" data-a="send" ${st.busy?'disabled':''}>${st.busy?'Sending...':'Send request'}</button>
       <button class="btn ghost" data-a="back">Go back and edit</button></p></div>`;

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
      <input name="pw" type="${st.showpw?'text':'password'}" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="72"
             value="${esc(st.pw)}">
      <div id="pwrules">${pwChecklist(st.pw)}</div>
      <label>Type it again</label>
      <input name="pw2" type="${st.showpw?'text':'password'}" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="72"
             value="${esc(st.pw2)}">
      <label class="chk" style="display:flex;align-items:center;margin:.5rem 0"><input type="checkbox" id="showpw" ${st.showpw?'checked':''}> Show password</label>
      <p class="small muted">Passwords are case sensitive.</p>
      <label>Join code <span class="muted">(optional)</span></label>
      <input name="code" autocapitalize="none" autocorrect="off" spellcheck="false"
             maxlength="40" value="${esc(st.code)}" placeholder="if the GM gave you one">
      <p class="small muted">With a join code you are in straight away. Without one your
         request waits for the GM to approve it.</p>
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
  if(f.code) st.code=f.code.value;
}
document.addEventListener('change', e => {
  if(e.target.id!=='showpw') return;
  st.showpw = e.target.checked;
  document.querySelectorAll('form[data-f=req] input[name=pw],form[data-f=req] input[name=pw2]')
    .forEach(i => { i.type = st.showpw ? 'text' : 'password'; });
});
document.addEventListener('input', e => {
  if(e.target.name==='pw'){
    st.pw = e.target.value;
    const box = document.getElementById('pwrules');
    if(box) box.innerHTML = pwChecklist(st.pw);
  }
  if(e.target.name==='pw2') st.pw2 = e.target.value;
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
                   p_gauntlet: false, p_chars: [] };
    let r;
    try{
      r = await rpc('wm_request_access', Object.assign({}, base,
            { p_phone: st.phone, p_avail: st.rec, p_password: st.pw, p_code: st.code }));
    }catch(sigErr){
     try{
      r = await rpc('wm_request_access', Object.assign({}, base,
            { p_phone: st.phone, p_avail: st.rec, p_password: st.pw }));
     }catch(sigErr2){
      /* server without migration 02: fall back so signup still works */
      try{
        r = await rpc('wm_request_access',
              Object.assign({}, base, { p_phone: st.phone, p_avail: st.rec }));
      }catch(e2){ r = await rpc('wm_request_access', base); }
     }
    }
    st.busy=false;
    if(r && r.ok){
      /* The server carries these now. The device copy stays only as a fallback
         for requests made before the migration landed; claimSignup fills empty
         fields only, so it quietly stops mattering. */
      try{ localStorage.setItem(SIGNUP, JSON.stringify(
        { email: st.email, phone: st.phone, rec: st.rec })); }catch(_){}
      st.joined = !!(r && r.joined);
      st.done=true;
    } else st.err =
        r && r.error==='full'    ? 'The GM has too many open requests right now. Try again later.'
      : r && r.error==='weak'    ? 'That password does not meet all four rules.'
      : r && r.error==='exists'  ? 'There is already an account for that email. Try logging in instead.'
      : r && r.error==='invalid' ? 'Check the email address and display name.'
      : r && r.error==='badcode' ? 'That join code is not right. Leave it blank to ask the GM instead.'
      : r && r.error           ? 'The server refused that (' + r.error + '). Tell the GM.'
      : 'Could not send that. Try again, and tell the GM if it keeps failing.';
  }catch(err){ st.busy=false; st.err='Could not reach the server. Try again in a moment.'; }
  render();
}
render();
