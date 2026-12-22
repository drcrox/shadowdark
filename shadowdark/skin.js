/* Which look this device uses. Chosen on Profile, saved per device. */
(function(){
  var LIST={tvs:['TV wall','#070707'],terminal:['Vault terminal','#04110a'],
    onebit:['One-bit computer','#e9e6dc'],dos:['DOS','#000000']};
  var s='tvs'; try{s=localStorage.getItem('sd-skin')||'tvs'}catch(e){}
  var q=/[?&]skin=(\w+)/.exec(location.search); if(q) s=q[1];
  if(!LIST.hasOwnProperty(s)) s='tvs';
  var h=document.documentElement;
  function apply(v){
    s=v; if(v==='tvs') h.removeAttribute('data-skin'); else h.setAttribute('data-skin',v);
    var off=false; try{off=localStorage.getItem('sd-crt')==='off'}catch(e){}
    h.classList.toggle('nocrt', off||v==='onebit'||v==='dos');
    var m=document.querySelector('meta[name=theme-color]'); if(m) m.content=LIST[v][1];
  }
  apply(s);
  window.SD_SKIN={list:LIST,get:function(){return s},set:function(v){
    if(!LIST.hasOwnProperty(v)) return; try{localStorage.setItem('sd-skin',v)}catch(e){} apply(v); }};
})();
