/* Links inside a desk. Works alone and inside the site's desk page. */
(function(){var F=window!==window.top;
function tell(m){if(F)try{parent.postMessage(m,'*')}catch(e){}}
function to(el,smooth){var n=document.querySelector('nav'),s=n&&getComputedStyle(n).position==='sticky'&&n.getBoundingClientRect().height||0;
  scrollTo({top:Math.max(0,el.getBoundingClientRect().top+scrollY-s-10),behavior:smooth?'smooth':'auto'});tell({kg:'align'})}
if(F)Element.prototype.scrollIntoView=function(o){to(this,o&&o.behavior==='smooth')};
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return;var h=a.getAttribute('href'),m;
  if(h.charAt(0)==='#'){var t=document.getElementById(h.slice(1));if(t){e.preventDefault();to(t);if(!F)history.replaceState(null,'',h)}return}
  if(m=/^\.\.\/(sector|funds|options)\/index\.html/.exec(h)){if(F){e.preventDefault();tell({kg:'open',id:'d-'+m[1]})}return}
  if(/^https?:/.test(h)){a.target='_blank';a.rel='noopener'}},true)})();
