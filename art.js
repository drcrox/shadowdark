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
  var host = pre.closest('.bw') || pre.parentNode;
  var btns = [].slice.call(host.querySelectorAll('a.b, .fld, .lrow'));   // splash buttons and the login fields ride the same grid
  var btnTop = btns.map(function(b){ return parseFloat(getComputedStyle(b).top); });
  function rep(s,n){ var o=''; while(n-- > 0) o += s; return o; }
  var need = Math.round(W * cw / ASPECT / ch);          // whole picture, full width
  var lap  = -8;     // blank rows between the art and the lettering, so the wordmark clears the bone pile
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
  btns.forEach(function(b,i){ b.style.top = (btnTop[i] + dy) + 'px';
    if(b.tagName === 'A'){ b.style.left = '50%'; b.style.width = 'auto'; b.style.transform = 'translateX(-50%)'; b.style.textAlign = 'center'; b.style.whiteSpace = 'pre'; } });
  var VIG = 'radial-gradient(118% 112% at 50% 46%, #000 52%, rgba(0,0,0,.7) 73%, rgba(0,0,0,.25) 88%, transparent 100%)';
  var im = document.createElement('img');            // no wrapper: a wrapper would isolate the blend
  im.src = '/art.png';
  im.style.cssText = 'position:absolute;left:0;top:'+(head.length*ch)+'px;width:'+(W*cw)+'px;height:'+(need*ch)+'px;'
    + 'object-fit:fill;pointer-events:none;z-index:-1;mix-blend-mode:screen;'
    + '-webkit-mask-image:'+VIG+';mask-image:'+VIG+';filter:grayscale(1) contrast(1.05) brightness(1.08)';
  pre.appendChild(im);
 }
 function run(){ [].slice.call(document.querySelectorAll('pre.bn')).forEach(build); }
 var t = setInterval(run, 150); setTimeout(function(){ clearInterval(t); }, 6000);
 addEventListener('load', run);
})();
