(function(){
 var ASPECT = 1363/1154, TRIM = 4;   // rows of frame taken out so the title rides up onto the art
 function build(pre){
  if(pre.dataset.done) return;
  var box = pre.getBoundingClientRect(); if(!box.width) return;
  var clone = pre.cloneNode(true);
  var ovEl = clone.querySelector('span[style*="absolute"]'); if(ovEl) ovEl.parentNode.removeChild(ovEl);
  var parts = clone.innerHTML.replace(/\n$/,'').split('\n');
  var lines = clone.textContent.replace(/\n$/,'').split('\n');
  if(parts.length !== lines.length) return;
  var W = Math.max.apply(null, lines.map(function(l){ return l.length; }));
  var cw = box.width / W, ch = pre.scrollHeight / lines.length;
  var r0 = -1, r1 = -1;
  for(var i=1;i<lines.length;i++){
    var core = lines[i].replace(/[$ ]/g,'');
    if(r0 < 0 && core.length > 3) r0 = i;
    else if(r0 >= 0 && core.length === 0){ r1 = i; break; }
  }
  if(r0 < 0 || r1 < 0) return;
  pre.dataset.done = 1;
  var real = pre.querySelector('span[style*="absolute"]');
  var ovTop = real ? parseFloat(getComputedStyle(real).top) : null;
  var ovHTML = real ? real.outerHTML : '';
  var btns = [].slice.call(pre.parentNode.querySelectorAll('a.b'));
  var btnTop = btns.map(function(b){ return parseFloat(getComputedStyle(b).top); });
  function rep(s,n){ var o=''; while(n-- > 0) o += s; return o; }
  var need = Math.round(W * cw / ASPECT / ch);          // whole picture, full width
  var lap  = 2;      // rows of lettering that ride on the art
  var tail = parts.slice(r1 + TRIM);
  var over = lap + 1;           // tail rows that land on the art
  for(var k=0;k<tail.length;k++){
    tail[k] = tail[k].replace(/>[$:.\u2591\u2592\u2593]</g, '> <');   // the whole border treatment goes
  }
  var pres = -1;
  for(var k=0;k<tail.length;k++){ if(tail[k].replace(/<[^>]*>/g,'').replace(/\s/g,'').indexOf('presents') >= 0){ pres = k; break; } }
  var head = [];
  if(pres >= 0){ head = [tail.splice(pres,1)[0].replace(/>-</g, '> <'), rep(' ', W)]; }
  var rows = []; for(var k=0;k<need-lap;k++) rows.push(rep(' ', W));
  pre.innerHTML = head.concat(rows, tail).join('\n') + ovHTML;
  var dy = (need - lap - r1 - TRIM + head.length) * ch;
  if(real){ var moved = pre.querySelector('span[style*="absolute"]'); if(moved) moved.style.top = (ovTop + dy) + 'px'; }
  btns.forEach(function(b,i){ b.style.top = (btnTop[i] + dy) + 'px'; b.style.left = '50%'; b.style.width = 'auto'; b.style.transform = 'translateX(-50%)'; b.style.textAlign = 'center'; b.style.whiteSpace = 'pre'; });
  var d = document.createElement('div');
  d.style.cssText = 'position:absolute;left:0;top:'+(head.length*ch)+'px;width:'+(W*cw)+'px;height:'+(need*ch)+'px;overflow:hidden;pointer-events:none;z-index:-1;';
  d.style.webkitMaskImage = d.style.maskImage = 'linear-gradient(to bottom,#000 88%,rgba(0,0,0,.72) 96%,rgba(0,0,0,.45) 100%)';
  d.style.webkitMaskImage = d.style.maskImage = 'linear-gradient(to right,transparent 0,#000 7%,#000 93%,transparent 100%),linear-gradient(to bottom,transparent 0,#000 5%,#000 94%,transparent 100%)';
  d.style.webkitMaskComposite = 'source-in'; d.style.maskComposite = 'intersect';
  d.innerHTML = '<img src="/art.png" style="width:100%;height:100%;object-fit:fill;mix-blend-mode:screen;filter:grayscale(1) contrast(1.05) brightness(1.06)">';
  var tl = pre.querySelectorAll('span'); for(var q=0;q<tl.length;q++){ var el=tl[q]; var c=getComputedStyle(el).color;    if(el.textContent.indexOf('$')<0 && el.textContent.trim() && c && c.indexOf('rgba(0, 0, 0, 0)')<0 && (el.getAttribute('style')||'').indexOf('transparent')<0) el.style.color='#f2f2f2'; }
  pre.appendChild(d);
 }
 function run(){ [].slice.call(document.querySelectorAll('pre.bn')).forEach(build); }
 var t = setInterval(run, 150); setTimeout(function(){ clearInterval(t); }, 6000);
 addEventListener('load', run);
})();
