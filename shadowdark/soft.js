/* SVG filter that gives calendar cells a faint hand-drawn wobble (no effect on text). */
(function(){function add(){if(document.getElementById('sd-wob-svg'))return;var s=document.createElementNS('http://www.w3.org/2000/svg','svg');
s.id='sd-wob-svg';s.setAttribute('width','0');s.setAttribute('height','0');s.style.cssText='position:absolute;pointer-events:none';
s.innerHTML='<filter id="sd-wob" x="-8%" y="-8%" width="116%" height="116%"><feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="9" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="0.3"/></filter>';
document.body.appendChild(s)}
if(document.body)add();else document.addEventListener('DOMContentLoaded',add)})();
