/* Plays the number films and the guided tour. Content is in films.js, built from the workbooks. */
(function(){
  var D=window.KG_FILMS; if(!D) return;
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sound=false, cur=null;
  try{ sound=localStorage.getItem('kg-sound')==='1'; }catch(e){}
  function setSound(v){ sound=v; try{ localStorage.setItem('kg-sound',v?'1':'0'); }catch(e){} }
  function el(t,c,x){ var e=document.createElement(t); if(c) e.className=c; if(x!=null) e.textContent=x; return e; }
  function btn(x,lab,fn){ var b=el('button','',x); b.type='button'; if(lab) b.setAttribute('aria-label',lab); b.addEventListener('click',fn); return b; }

  /* A clock that follows the narration when sound is on, and the wall clock when it is off. */
  function Clock(src,dur,onTick,onEnd,shared){
    var a=null,t=0,last=0,run=false,raf=0,me={};
    function audio(){ if(shared){ a=shared; if(a.getAttribute('data-s')!==src){ a.src=src; a.setAttribute('data-s',src); } return a; } if(!a){ a=new Audio(src); a.preload='auto'; a.addEventListener('error',function(){ a=null; me.bad=true; }); } return a; }
    function step(now){
      if(!run) return;
      if(a&&!a.paused&&!a.ended&&a.currentTime>0) t=a.currentTime; else t+=Math.min(.25,(now-last)/1000);
      last=now; if(t>=dur){ t=dur; run=false; if(a) a.pause(); onTick(t); onEnd(); return; }
      onTick(t); raf=requestAnimationFrame(step);
    }
    function voice(){ if(sound&&!me.bad){ var x=audio(); if(x){ try{ x.currentTime=Math.min(t,dur-.05); }catch(e){} var p=x.play(); if(p&&p.catch) p.catch(function(){ if(me.onblock) me.onblock(); }); } } else if(a) a.pause(); }
    me.play=function(){ if(t>=dur) t=0; run=true; last=performance.now(); voice(); cancelAnimationFrame(raf); raf=requestAnimationFrame(step); };
    me.pause=function(){ run=false; if(a) a.pause(); };
    me.seek=function(x){ t=Math.max(0,Math.min(dur-.01,x)); if(a) try{ a.currentTime=t; }catch(e){} onTick(t); };
    me.running=function(){ return run; }; me.sound=function(){ if(run) voice(); }; me.time=function(){ return t; };
    me.kill=function(){ me.pause(); cancelAnimationFrame(raf); if(a){ if(shared) a.pause(); else a.removeAttribute('src'); a=null; } };
    return me;
  }

  /* Scene builders: each returns a node and a list of [element, time share, optional action] */
  var B={
    src:function(s,n,k){ var d=el('div','fm-doc'); d.appendChild(el('b','',s.doc)); d.appendChild(el('i','',s.sub));
      s.lines.forEach(function(l,i){ var r=el('div','fm-ln'); r.appendChild(el('span','',l[0])); r.appendChild(el('span','',l[1])); d.appendChild(r); k.push([r,.3+.5*i/s.lines.length]); }); n.appendChild(d); },
    sheet:function(s,n,k,live){ var x=el('div','fm-x'+(s.rows.length>6?' n7':s.rows.length<5?' few':'')),t=el('div','fm-xt'); t.appendChild(el('span','',s.file)); t.appendChild(el('span','','Sheet: '+s.sh)); x.appendChild(t);
      var f=el('div','fm-fx'),fc=el('b',''),ft=el('span',''); f.appendChild(fc); f.appendChild(ft); x.appendChild(f); var rs=[];
      s.rows.forEach(function(r,i){ var e=el('div','fm-r'); e.appendChild(el('i','',r[0])); e.appendChild(el('span','',r[1])); e.appendChild(el('em','',r[2])); x.appendChild(e); rs.push(e); k.push([e,.06+.8*i/s.rows.length]); });
      live.push(function(p){ var at=-1; s.rows.forEach(function(r,i){ if(p>=.06+.8*i/s.rows.length) at=i; }); rs.forEach(function(e,i){ e.classList.toggle('act',i===at); }); fc.textContent=at<0?'':s.rows[at][0]; ft.textContent=at<0?'':s.rows[at][3]; });
      n.appendChild(x); },
    bars:function(s,n,k){ n.appendChild(el('p','fm-h',s.title)); var b=el('div','fm-b n'+(s.items.length>4?6:s.items.length)),lo=0,hi=0; s.items.forEach(function(i){ lo=Math.min(lo,i[1]); hi=Math.max(hi,i[1]); });
      var pad=lo<0&&hi>0?.16:0, W=.80, z=lo<0?(hi>0?Math.max(.2,-lo/(hi-lo)*W):W):0, sc=lo<0?Math.min((hi>0?(1-z-.2)/hi:9e9),(z-.02-(hi>0?.17:.17))/-lo):W/hi;
      if(lo<0&&hi<=0){ z=.98; sc=.8/-lo; }
      s.items.forEach(function(i,j){ var r=el('div','fm-br'); r.appendChild(el('span','',i[0])); var t=el('div','fm-bt'),u=el('u','t-'+i[3]),v=el('s','',i[2]),w=Math.max(.006,Math.abs(i[1])*sc)*100;
        if(i[1]>=0){ u.style.left=z*100+'%'; v.style.left='calc('+(z*100+w)+'% + 9px)'; } else { u.style.right=(1-z)*100+'%'; v.style.right='calc('+((1-z)*100+w)+'% + 9px)'; }
        t.appendChild(u); t.appendChild(v); r.appendChild(t); b.appendChild(r); k.push([r,.08+.6*j/s.items.length,function(on){ u.style.width=on?w+'%':'0'; }]); });
      n.appendChild(b); if(s.note) n.appendChild(el('p','fm-note',s.note)); },
    fall:function(s,n,k){ n.appendChild(el('p','fm-h',s.title)); var w=el('div','fm-w'),run=0,st=[],lo=0,hi=0;
      s.items.forEach(function(i){ var a,b; if(i[2]==='t'){ a=0; b=i[1]; } else { a=run; b=run+i[1]; } run=b; st.push([a,b]); lo=Math.min(lo,a,b); hi=Math.max(hi,a,b); });
      var H=272,top=32,bot=46,h=H-top-bot-(lo<0?26:0),sc=h/(hi-lo),c=584/s.items.length,y=function(v){ return top+(hi-v)*sc; };
      s.items.forEach(function(i,j){ var a=st[j][0],b=st[j][1],up=Math.max(a,b),dn=Math.min(a,b),q=el('div','b t-'+i[2]); q.style.cssText='left:'+(j*c+c*.14)+'px;width:'+c*.72+'px;top:'+y(up)+'px;height:'+Math.max(3,(up-dn)*sc)+'px;transform-origin:'+(b>=a?'bottom':'top');
        var dec=s.items.every(function(m){ return Math.abs(m[1])<100; })?(/%/.test(s.title)?2:1):0, txt=Math.abs(i[1]).toLocaleString('en-IN',{minimumFractionDigits:dec,maximumFractionDigits:dec}); if(i[1]<0) txt='-'+txt; else if(i[2]==='u') txt='+'+txt;
        var neg=i[2]==='t'&&b<0, v=el('div','v fm-k',txt); v.style.cssText='left:'+j*c+'px;width:'+c+'px;top:'+(neg?y(dn)+3:y(up)-31)+'px';
        var m=el('div','n fm-k',i[0]); m.style.cssText='left:'+j*c+'px;width:'+c+'px;bottom:0;height:44px;top:auto;display:grid;place-items:center';
        w.appendChild(q); w.appendChild(v); w.appendChild(m); var at=.06+.68*j/s.items.length; k.push([m,at]); k.push([q,at]); k.push([v,at+.04]); });
      w.style.height=H+'px'; w.style.flex='none'; n.appendChild(w); },
    line:function(s,n,k){ n.appendChild(el('p','fm-h',s.title)); var l=el('div','fm-l'),X=function(v){ return (v-s.lo)/(s.hi-s.lo)*100; };
      s.bands.forEach(function(b,i){ var z=el('div','z t-'+b[3],b[2]); if(b[3]==='m') z.style.color='#0E1B2E'; z.style.left=X(b[0])+'%'; z.style.width=X(b[1])-X(b[0])+'%'; l.appendChild(z); if(i){ var e=el('span','e',(b[0]>0&&s.lo<0?'+':'')+b[0]+(s.lo<0?'%':'x')); e.style.left=X(b[0])+'%'; l.appendChild(e); } });
      s.marks.forEach(function(m){ var p=el('div','p fm-k',m[1]); p.style.left=X((s.lo+s.hi)/2)+'%'; l.appendChild(p); k.push([p,.3,function(on){ p.style.left=X(on?m[0]:(s.lo+s.hi)/2)+'%'; }]); }); n.appendChild(l); },
    mul:function(s,n,k){ n.appendChild(el('p','fm-h',s.title)); var m=el('div','fm-m'); s.items.forEach(function(i,j){ if(j) m.appendChild(el('span','','x')); var d=el('div','fm-k',i[1]); d.insertBefore(el('b','',i[0]),d.firstChild); m.appendChild(d); k.push([d,.06+.6*j/s.items.length]); }); n.appendChild(m);
      var r=el('div','fm-mr fm-k'); r.appendChild(el('b','',s.res[0])); r.appendChild(document.createTextNode(s.res[1])); n.appendChild(r); k.push([r,.72]); },
    flow:function(s,n,k){ n.appendChild(el('p','fm-h',s.title)); var f=el('div','fm-f'); s.steps.forEach(function(x,i){ var d=el('div','fm-k'); d.appendChild(el('b','',i+1)); d.appendChild(el('span','',x)); f.appendChild(d); k.push([d,.05+.72*i/s.steps.length]); }); n.appendChild(f); },
    end:function(s,n,k){ var e=el('div','fm-e'),b=el('b',s.big.length>9?'md':'',s.big); e.appendChild(b); var p=el('p','fm-k',s.text),i=el('i','fm-k',s.proof); e.appendChild(p); e.appendChild(i); n.appendChild(e); k.push([p,.2]); k.push([i,.55]); }
  };
  function pieces(say){ var s=say.match(/[^.?!]+(?:\.\d+[^.?!]*)*[.?!]+/g)||[say], o=[]; s.forEach(function(x){ x=x.trim(); if(o.length&&(o[o.length-1]+' '+x).length<118) o[o.length-1]+=' '+x; else o.push(x); }); return o; }

  function Film(host,key,auto){
    var f=D.films[key]; if(!f) return null; if(cur) cur.kill();
    host.textContent=''; var box=el('div','fm'),st=el('div','fm-stage'),inn=el('div','fm-in'),cap=el('div','fm-cap'),bar=el('div','fm-bar'); box.setAttribute('role','group'); box.setAttribute('aria-label','Short film: '+f.title);
    st.appendChild(inn); box.appendChild(st); box.appendChild(cap); box.appendChild(bar); host.appendChild(box);
    var sc=f.s.map(function(s){ var n=el('div','fm-sc'+(s.t==='sheet'||s.t==='src'?' c':'')),k=[],live=[]; B[s.t](s,n,k,live); inn.appendChild(n);
      var ps=pieces(s.say),tot=s.say.length,c=0,caps=ps.map(function(p){ var r=[c/tot,p]; c+=p.length+1; return r; }); return {n:n,k:k,live:live,caps:caps,a:s.a,d:s.d}; });
    function draw(t){ var i=0; sc.forEach(function(s,j){ if(t>=s.a) i=j; }); var s=sc[i],p=Math.max(0,(t-s.a)/s.d);
      sc.forEach(function(q,j){ q.n.classList.toggle('on',j===i); if(j!==i) set(q,j<i?1:0); }); set(s,p);
      var tx=s.caps[0][1]; s.caps.forEach(function(c){ if(p>=c[0]-.01) tx=c[1]; }); if(cap.textContent!==tx) cap.textContent=tx; fill.style.width=t/f.d*100+'%'; sk.setAttribute('aria-valuenow',Math.round(t)); }
    function set(s,p){ if(reduce) p=1; s.k.forEach(function(x){ var on=p>=x[1]; if(x.on!==on){ x.on=on; x[0].classList.toggle('on',on); if(x[2]) x[2](on); } }); s.live.forEach(function(g){ g(p); }); }
    var big=el('button','fm-big'),bs=el('span','fplay','Play again'); big.type='button'; big.appendChild(bs); big.hidden=true; st.appendChild(big);
    var ck=Clock('audio/'+f.f,f.d,draw,function(){ bs.textContent='Play again'; big.hidden=false; label(); });
    function label(){ pb.textContent=ck.running()?'Pause':'Play'; sb.textContent=sound?'Sound on':'Sound off'; sb.setAttribute('aria-pressed',sound?'true':'false'); }
    function toggle(){ if(ck.running()){ ck.pause(); bs.textContent='Play'; big.hidden=false; } else { big.hidden=true; ck.play(); } label(); }
    var pb=btn('Play','',toggle), sb=btn('','Narration',function(){ setSound(!sound); ck.sound(); label(); }); sb.removeAttribute('aria-label');
    var sk=el('div','fm-sk'),fill=el('i',''); sk.appendChild(fill); sk.tabIndex=0; sk.setAttribute('role','slider'); sk.setAttribute('aria-label','Position in seconds'); sk.setAttribute('aria-valuemin',0); sk.setAttribute('aria-valuemax',Math.round(f.d));
    function at(e){ var r=sk.getBoundingClientRect(); big.hidden=ck.running(); ck.seek((e.clientX-r.left)/r.width*f.d); }
    sk.addEventListener('pointerdown',function(e){ sk.setPointerCapture(e.pointerId); at(e); }); sk.addEventListener('pointermove',function(e){ if(e.buttons) at(e); });
    sk.addEventListener('keydown',function(e){ var d=e.key==='ArrowRight'?3:e.key==='ArrowLeft'?-3:0; if(d){ e.preventDefault(); ck.seek(ck.time()+d); } });
    bar.appendChild(pb); bar.appendChild(sk); bar.appendChild(sb); st.addEventListener('click',toggle);
    function fit(){ inn.style.transform='scale('+st.clientWidth/640+')'; } fit(); var ro=window.ResizeObserver?new ResizeObserver(fit):null; if(ro) ro.observe(st);
    draw(0); if(auto) toggle(); else { bs.textContent='Play'; big.hidden=false; label(); }
    cur={kill:function(){ ck.kill(); if(ro) ro.disconnect(); cur=null; },seek:function(t){ ck.pause(); big.hidden=true; ck.seek(t); label(); },dur:f.d};
    return cur;
  }
  window.KG={Film:Film,now:function(){ return cur; }};
  function stop(){ if(cur) cur.kill(); }

  /* Theatre for project films */
  var th=el('div','th'); th.hidden=true; th.setAttribute('role','dialog'); th.setAttribute('aria-modal','true'); document.body.appendChild(th); var back=null;
  function closeTh(){ if(th.hidden) return; stop(); th.hidden=true; th.textContent=''; if(back) back.focus(); }
  function openTh(key,from,links){
    back=from; th.textContent=''; var b=el('div','th-b'),h=el('div','th-h'),x=btn('Close','',closeTh); x.className='rdx'; h.appendChild(el('h3','',D.films[key].title)); h.appendChild(x); b.appendChild(h); var m=el('div',''); b.appendChild(m);
    if(links&&links.length){ var l=el('div','th-l'); links.forEach(function(a){ var c=a.cloneNode(true); c.addEventListener('click',function(e){ if(/^reports\//.test(a.getAttribute('href')||'')){ e.preventDefault(); closeTh(); a.click(); } }); l.appendChild(c); }); b.appendChild(l); }
    th.appendChild(b); th.hidden=false; Film(m,key,true); x.focus();
  }
  th.addEventListener('click',function(e){ if(e.target===th) closeTh(); });

  function filmChip(key,links,txt){ var b=el('button','chip-link film',txt||'Watch, '+Math.round(D.films[key].d)+' seconds'); b.type='button'; b.setAttribute('data-film',key); b.addEventListener('click',function(){ openTh(key,b,links); }); return b; }
  [['#lib-srf','p-srf'],['#lib-icici','p-icici'],['#lib-piramal','p-piramal'],['#lib-banks','p-banks'],['#lib-bdcredit','p-bdcredit'],['#lib-ipo','p-ipo'],['#lib-ews','p-ews']].forEach(function(p){
    var c=document.querySelector(p[0]+' .chips'); if(c) c.insertBefore(filmChip(p[1],[].slice.call(c.querySelectorAll('a'))),c.firstChild); });
  document.querySelectorAll('[data-film-slot]').forEach(function(s){ var k=s.getAttribute('data-film-slot'); if(D.films[k]) s.insertBefore(filmChip(k,[].slice.call(s.querySelectorAll('a'))),s.firstChild); });

  /* Number panel: put the film on top */
  var wd=document.getElementById('wdrawer');
  if(wd){ var slot=el('div','wd-film'); wd.insertBefore(slot,wd.querySelector('.wd-sec'));
    document.querySelectorAll('[data-w]').forEach(function(n){ var go=function(){ slot.textContent=''; var k=n.getAttribute('data-w'); slot.hidden=!D.films[k]; if(D.films[k]){ wd.scrollTop=0; Film(slot,k,true); } };
      n.addEventListener('click',go); n.addEventListener('keydown',function(e){ if(e.key==='Enter'||e.key===' ') go(); }); });
    new MutationObserver(function(){ if(wd.hidden){ stop(); slot.textContent=''; } }).observe(wd,{attributes:true,attributeFilter:['hidden']}); }

  /* Note reader: the film sits in its bar */
  var rd=document.getElementById('rd'),RM=[['Blue Dart Express: equity','p-bd'],['SRF','p-srf'],['ICICI','p-icici'],['Piramal','p-piramal'],['Six Indian','p-banks'],['Blue Dart Express: corp','p-bdcredit'],['Four IPOs','p-ipo']];
  if(rd){ var rb=btn('Watch the film','',function(){ openTh(rb.getAttribute('data-k'),rb); }); rb.className='rdx'; var rx=document.getElementById('rd-x'); var rg=el('div',''); rg.style.cssText='display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end'; rx.parentNode.insertBefore(rg,rx); rg.appendChild(rb); rg.appendChild(rx);
    new MutationObserver(function(){ if(rd.hidden) return; var t=document.getElementById('rd-t').textContent,k=null; RM.forEach(function(r){ if(t.indexOf(r[0])===0) k=r[1]; }); rb.hidden=!k; if(k) rb.setAttribute('data-k',k); }).observe(rd,{attributes:true,attributeFilter:['hidden']}); }

  /* Guided tour */
  var ring=el('div','tr-ring'),dk=el('div','tr'); ring.hidden=dk.hidden=true; dk.setAttribute('role','region'); dk.setAttribute('aria-label','Summary of the site'); document.body.appendChild(ring); document.body.appendChild(dk);
  var tt=el('div','tr-t'),ts=el('span',''),tn=el('span',''),hh=el('h3',''),tp=el('p',''),nx=el('div','tr-n'),dots=el('div','tr-d'),ct=el('div','tr-c');
  tt.appendChild(ts); tt.appendChild(tn); [tt,hh,tp,nx,dots,ct].forEach(function(n){ dk.appendChild(n); });
  var done=false,cta=el('div','tr-cta'); cta.hidden=true; [['Email me','mailto:KunnjGanatraa@gmail.com'],['WhatsApp','wa'],['Call','tel:+919033524953']].forEach(function(c){ var a=el('a','',c[0]),w=document.querySelector('[data-wa]'); a.href=c[1]==='wa'?(w?w.href:'https://wa.me/919033524953'):c[1]; if(c[1]==='wa'){ a.target='_blank'; a.rel='noopener'; } cta.appendChild(a); }); dk.insertBefore(cta,dots);
  var ta=new Audio(),blocked=false; ta.preload='auto'; window.KG._ta=ta;
  function unlock(e){ if(on&&blocked&&sound&&tc&&!(e.target&&e.target.closest&&e.target.closest('.tr'))){ blocked=false; tc.sound(); tl(); } }
  document.addEventListener('pointerup',unlock,true); document.addEventListener('keydown',unlock,true);
  var ti=0,tc=null,on=false,undo=[],fills=[],timers=[],raf=0;
  D.tour.forEach(function(t,i){ var b=btn('','Go to '+t.h,function(){ go(i,true); }),f=el('i',''); b.appendChild(f); fills.push(f); dots.appendChild(b); });
  var bBack=btn('Back','',function(){ go(Math.max(0,ti-1),true); }),bPlay=btn('Pause','',function(){ if(done){ go(0,true); return; } if(tc.running()) tc.pause(); else tc.play(); tl(); }),bNext=btn('Next','',function(){ if(ti<D.tour.length-1) go(ti+1,true); else end(); }),bS=btn('','',function(){ if(blocked){ blocked=false; setSound(true); } else setSound(!sound); if(!sound) ta.pause(); tc.sound(); tl(); }),bX=btn('Close','',end);
  [bBack,bPlay,bNext].forEach(function(b){ ct.appendChild(b); }); ct.appendChild(el('span','sp')); ct.appendChild(bS); ct.appendChild(bX);
  function tl(){ bPlay.textContent=tc&&tc.running()?'Pause':'Play'; var au=sound&&!blocked; bS.textContent=au?'Sound on':'Unmute'; bS.classList.toggle('hot',!au); ring.style.opacity=tc&&tc.running()?1:0; bS.setAttribute('aria-pressed',sound?'true':'false'); bNext.textContent=ti===D.tour.length-1?'Finish':'Next'; }
  function targets(){ return D.tour[ti].sel.split(',').map(function(s){ return document.querySelector(s); }).filter(Boolean); }
  function rect(){ var r=null; targets().forEach(function(n){ var q=n.getBoundingClientRect(); r=r?{l:Math.min(r.l,q.left),t:Math.min(r.t,q.top),r:Math.max(r.r,q.right),b:Math.max(r.b,q.bottom)}:{l:q.left,t:q.top,r:q.right,b:q.bottom}; }); return r; }
  function place(){ if(!on) return; var r=rect(); if(r){ var p=8,l=Math.max(4,r.l-p),w=Math.min(innerWidth-4,r.r+p)-l; ring.style.left=l+'px'; ring.style.top=r.t-p+'px'; ring.style.width=w+'px'; ring.style.height=r.b-r.t+2*p+'px'; } raf=requestAnimationFrame(place); }
  function scroll(){ var r=rect(); if(!r) return; var nav=72,free=innerHeight-dk.offsetHeight-30-nav,h=r.b-r.t,y=scrollY+r.t-nav-(h<free?(free-h)/2:10); y=Math.max(0,y); window.scrollTo({top:y,behavior:reduce||Math.abs(y-scrollY)>2600?'instant':'smooth'}); }
  /* A section taller than the screen is panned while it is being explained. */
  var pn=null;
  function pan(x,t){ if(x<2.6||reduce||t.act==='slider') return; if(!pn){ var r=rect(),free=dk.getBoundingClientRect().top-84,o=r?r.b-r.t-free:0; pn=o>40&&Math.abs(r.t-82)<60?{y:scrollY,o:Math.min(o+10,(t.d-3.4)*170),a:x,d:t.d-.8-x}:{o:0}; } if(!pn.o||!tc||!tc.running()) return; var q=Math.min(1,(x-pn.a)/pn.d); window.scrollTo({top:pn.y+pn.o*(q*q*(3-2*q)),behavior:'instant'}); }
  function clean(){ pn=null; timers.forEach(clearTimeout); timers=[]; undo.forEach(function(f){ f(); }); undo=[]; }
  function later(f,ms){ timers.push(setTimeout(f,ms)); }
  var ACT={
    tabs:function(){ var b=[].slice.call(document.querySelectorAll('.tabs [role=tab]')),was=b.filter(function(x){ return x.getAttribute('aria-selected')==='true'; })[0]; [1,2,0].forEach(function(k,i){ later(function(){ press(b[k]); },3500+i*2600); }); undo.push(function(){ if(was) press(was); }); },
    demo:function(){ later(function(){ var p=document.getElementById('gba-play'); if(p) p.click(); },700); },
    slider:function(){ var s=document.getElementById('sim-range'); if(!s) return; function set(v){ s.value=v; s.dispatchEvent(new Event('input',{bubbles:true})); } var n=0,N=90; function up(){ n++; var q=n/N,e=q<.5?2*q*q:1-Math.pow(-2*q+2,2)/2; set(9.85-.75*e); if(n<N) later(up,45); } later(up,2600); undo.push(function(){ set(9.85); }); }
  };
  function press(b){ var h=location.hash,y=scrollY; b.click(); try{ history.replaceState(null,'',h||location.pathname+location.search); }catch(e){} if(Math.abs(scrollY-y)>2) window.scrollTo(0,y); }
  function go(i,user){ clean(); done=false; cta.hidden=i!==D.tour.length-1; nx.hidden=!cta.hidden; if(tc) tc.kill(); ti=i; var t=D.tour[i]; ts.textContent=t.sec; tn.textContent=(i+1)+' of '+D.tour.length; hh.textContent=t.h; nx.textContent=i<D.tour.length-1?'Next: '+D.tour[i+1].h:'End of the summary'; fills.forEach(function(f,j){ f.style.width=j<i?'100%':'0'; });
    var ps=pieces(t.say),tot=t.say.length,c=0,cs=ps.map(function(p){ var r=[c/tot,p]; c+=p.length+1; return r; }); tp.textContent=ps[0];
    tc=Clock('audio/'+t.f,t.d,function(x){ fills[i].style.width=x/t.d*100+'%'; var q=cs[0][1]; cs.forEach(function(k){ if(x/t.d>=k[0]-.01) q=k[1]; }); if(tp.textContent!==q) tp.textContent=q; pan(x,t); },function(){ if(i<D.tour.length-1) go(i+1); else { done=true; tl(); bPlay.textContent='Replay'; } },ta); tc.onblock=function(){ blocked=true; tl(); };
    scroll(); later(function(){ var r=rect(); if(r&&(r.t<40||r.t>innerHeight*.6)) scroll(); },1700); if(t.act&&ACT[t.act]&&!reduce) ACT[t.act](); tc.play(); tl(); }
  function start(i){ closeTh(); on=true; ring.hidden=dk.hidden=false; document.body.classList.add('touring'); go(i||0); place(); bPlay.focus({preventScroll:true}); }
  function end(){ clean(); if(tc) tc.kill(); tc=null; on=false; cancelAnimationFrame(raf); ring.hidden=dk.hidden=true; document.body.classList.remove('touring'); if(location.hash==='#tour') try{ history.replaceState(null,'',location.pathname); }catch(e){} }
  window.KG.tour=start; window.KG.endTour=end;
  document.querySelectorAll('[data-tour]').forEach(function(b){ b.addEventListener('click',function(e){ e.preventDefault(); sound=true; start(0); }); });
  window.addEventListener('wheel',function(){ if(on&&tc&&tc.running()){ tc.pause(); tl(); } },{passive:true});
  document.addEventListener('touchmove',function(e){ if(on&&tc&&tc.running()&&!dk.contains(e.target)){ tc.pause(); tl(); } },{passive:true});
  document.addEventListener('keydown',function(e){ if(e.key==='Escape'){ if(!th.hidden) closeTh(); else if(on) end(); } });
  document.addEventListener('visibilitychange',function(){ if(document.hidden&&on&&tc){ tc.pause(); tl(); } });
  var first=false; try{ first=!localStorage.getItem('kg-toured'); }catch(e){}
  if(false&&(!reduce&&(!location.hash||location.hash==='#top'))) setTimeout(function(){ if(location.hash==='#tour'||scrollY<200){ try{ localStorage.setItem('kg-toured','1'); }catch(e){} sound=true; start(0); } },1400);
})();
