(function(){
  var el, tries=0;
  function ref(){
    var c=document.querySelectorAll('pre.bn,pre.bn-d,pre.bn-m');
    for(var i=0;i<c.length;i++){ if(c[i].offsetParent!==null && c[i].getBoundingClientRect().width>0) return c[i]; }
    return null;
  }
  function build(){
    var r=ref();
    if(!r){ if(el){ el.parentNode.removeChild(el); el=null; } if(tries<60){ tries++; setTimeout(build,200); } return; }
    tries=0;
    var cs=getComputedStyle(r), fs=parseFloat(cs.fontSize);
    var box=r.getBoundingClientRect();
    var p=document.createElement('span');
    p.style.cssText='position:fixed;top:-9999px;visibility:hidden;white-space:pre;letter-spacing:'+cs.letterSpacing+';font-family:'+cs.fontFamily+';font-size:'+fs+'px;font-weight:'+cs.fontWeight;
    var probe=''; for(var i=0;i<100;i++) probe+='$';
    p.textContent=probe; document.body.appendChild(p);
    var cw=p.getBoundingClientRect().width/100; p.parentNode.removeChild(p);
    if(!(cw>0)) return;
    if(!el){ el=document.createElement('div'); el.id='bgfield'; el.setAttribute('aria-hidden','true'); document.body.appendChild(el); }
    el.style.fontFamily=cs.fontFamily; el.style.fontSize=fs+'px'; el.style.letterSpacing=cs.letterSpacing; el.style.fontWeight=cs.fontWeight;
    var off=((box.left%cw)+cw)%cw; el.style.left=(off-cw)+'px';
    var lh=parseFloat(cs.lineHeight)||fs; var offY=((box.top%lh)+lh)%lh; el.style.top=(offY-lh)+'px'; el.style.lineHeight=lh+'px';
    var cols=Math.ceil(innerWidth/cw)+4, rows=Math.ceil(innerHeight/lh)+3;
    var line=''; for(var j=0;j<cols;j++) line+='$';
    var out=[]; for(var k=0;k<rows;k++) out.push(line);
    el.textContent=out.join('\n');
  }
  var t; function later(){ clearTimeout(t); t=setTimeout(build,120); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',build); else build();
  addEventListener('resize',later); addEventListener('orientationchange',later);
  window.__field=build;
})();
