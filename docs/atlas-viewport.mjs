import {CARD,HEIGHT,ROW} from './atlas-model.mjs';
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const round=v=>Math.round(v*10)/10;
const mean=a=>a.reduce((s,n)=>s+n,0)/a.length;
const line=(x,y,u,v)=>'M'+round(x)+' '+round(y)+'L'+round(u)+' '+round(v);

// A shared horizontal run belongs to one exact set of parents. Long edges
// travel in reserved spaces between cards, never through an intervening node.
export function strokes(model){
 let ink='';
 for(const l of model.links){
  const y=l.row*ROW+HEIGHT,merge=y+26;
  const center=mean(l.from)+(l.offset||0);
  const links=l.to.map(c=>[...c.via,{x:c.x,row:c.row}]);
  const start=[center,...links.map(chain=>chain[0].x)];
  let path='';
  if(l.from.length===2){
   for(const x of l.from)path+=line(x,y,x,merge);
   path+=line(l.from[0],merge,l.from[1],merge);
  }
  path+=line(center,l.from.length===2?merge:y,center,l.mid);
  path+=line(Math.min(...start),l.mid,Math.max(...start),l.mid);
  for(const chain of links){
   let prev=l.mid;
   for(const [j,end] of chain.entries()){
    if(j){
     const x=chain[j-1].x;
     path+=line(x,prev,end.x,prev);
    }
    const next=end.row*ROW+(j===chain.length-1?0:HEIGHT+42);
    path+=line(end.x,prev,end.x,next);prev=next;
   }
  }
  const who=[...l.parents,...l.children].map(id=>'r'+id).join(' ');
  ink+='<g class="'+who+'" transform="translate('+l.dx+' '+l.dy+')"><path class="at-bridge" d="'+path+'"/><path d="'+path+'"/></g>';
 }
 for(const s of model.couples){
  const mid=(s.x1+s.x2)/2,y=s.y;
  let d=line(s.x1,y,mid-7,y)+line(mid+7,y,s.x2,y);
  if(s.across){
   const h=y-HEIGHT/2-9;
   d=line(s.x1-13,y-HEIGHT/2,s.x1-13,h)+line(s.x1-13,h,mid-7,h)+line(mid+7,h,s.x2+13,h)+line(s.x2+13,h,s.x2+13,y-HEIGHT/2);
  }
  const cy=s.across?y-HEIGHT/2-9:y;
  ink+='<g class="at-wed r'+s.a+' r'+s.b+'"><path d="'+d+'"/><circle cx="'+(mid-3)+'" cy="'+cy+'" r="4.3"/><circle cx="'+(mid+3)+'" cy="'+cy+'" r="4.3"/></g>';
 }
 return '<svg class="at-links" aria-hidden="true" width="'+Math.ceil(model.width)+'" height="'+Math.ceil(model.height)+'">'+ink+'</svg>';
}

export function viewport(shell,changed,signal){
 const find=s=>shell.querySelector(s),box=find('.at-pane'),plane=find('.at-plane'),mini=find('.at-mini'),canvas=mini.querySelector('canvas'),lens=mini.querySelector('i'),out=find('.at-scale');
 let model,positions,focus,zoom=1,cx=0,cy=0,fit=false,frame=0;
 const dim=()=>[box.clientWidth,box.clientHeight];
 const fitZoom=()=>Math.min(1,(box.clientWidth-48)/Math.max(1,model.width),(box.clientHeight-94)/Math.max(1,model.height));
 function drawMini(){
  const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  g.clearRect(0,0,w,h);
  const sx=w/model.width,sy=h/model.height;
  g.fillStyle='#61806c';
  for(const p of model.nodes){
   g.fillRect((p.x-CARD/2)*sx,(p.y-HEIGHT/2)*sy,Math.max(1.7,CARD*sx),Math.max(2,HEIGHT*sy));
  }
  const current=positions.get(focus);
  if(current){
   g.beginPath();g.arc(current.x*sx,current.y*sy,6,0,Math.PI*2);g.fillStyle='#b14723';g.fill();
  }
 }
 function paint(){
  frame=0;
  if(!model||!model.width)return;
  const [w,h]=dim();
  if(!w||!h)return;
  if(fit){zoom=fitZoom();cx=model.width/2;cy=model.height/2}
  const min=fitZoom();
  zoom=clamp(zoom,min,2.4);
  const ww=w/zoom,hh=h/zoom;
  if(!fit){cx=clamp(cx,0,model.width);cy=clamp(cy,Math.min(0,(86-h/2)/zoom),model.height)}
  plane.style.transform='matrix('+zoom+',0,0,'+zoom+','+(w/2-cx*zoom)+','+(h/2-cy*zoom)+')';
  box.classList.toggle('at-far',zoom<.29);
  box.classList.toggle('at-tiny',zoom<.071);
  out.textContent=(zoom<.099?(zoom*100).toFixed(1):Math.round(zoom*100))+'%';
  find('[data-tool="out"]').disabled=zoom<=min+.00001;
  find('[data-tool="in"]').disabled=zoom>=2.399;
  const a=clamp((cx-ww/2)/model.width,0,1),b=clamp((cy-hh/2)/model.height,0,1);
  const right=clamp((cx+ww/2)/model.width,0,1),bottom=clamp((cy+hh/2)/model.height,0,1);
  lens.style.cssText='left:'+100*a+'%;top:'+100*b+'%;width:'+100*(right-a)+'%;height:'+100*(bottom-b)+'%';
  mini.hidden=model.nodes.length<10||fit;
  changed();
 }
 function requestPaint(){if(!frame)frame=requestAnimationFrame(paint)}
 function scale(factor,px=0,py=0){
  const next=clamp(zoom*factor,fitZoom(),2.4);
  cx+=px*(1/zoom-1/next);cy+=py*(1/zoom-1/next);
  zoom=next;fit=false;requestPaint();
 }
 function locate(id,initial=false){
  const n=positions.get(id);
  if(!n)return;
  const [w,h]=dim();
  fit=false;
  zoom=initial?clamp(Math.min((w-20)/530,(h-159)/502),.5,1.05):clamp(Math.min(w/336,(h-100)/480),.76,.97);
  cx=n.x;cy=n.y;
  if(n.row===0||id===726){
   const cap=initial?Math.min(h*.30,74+HEIGHT*zoom/2):Math.min(h*.31,155);
   cy=n.y+(h/2-cap)/zoom;
  }
  paint();
 }
 function fitAll(){fit=true;paint()}
 function set(data,byId,id,state){
  model=data;positions=byId;focus=id;
  if(!model.width){mini.hidden=true;return}
  drawMini();
  if(state){[zoom,cx,cy,fit]=state;paint()}
  else locate(id,true);
 }
 function focusAt(id){
  focus=id;drawMini();locate(id);
 }
 const on=(el,n,fn,opts={})=>el.addEventListener(n,fn,{...opts,signal});
 const offset=e=>{
  const r=box.getBoundingClientRect();return [e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2];
 };
 on(box,'wheel',e=>{
  if(!model?.width)return;
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode===1?17:1);
  scale(Math.exp(-clamp(delta,-200,200)*.0025),...offset(e));
 },{passive:false});
 const pointers=new Map();
 let moved=false;
 function gesture(){
  const [a,b]=[...pointers.values()];
  if(!b)return [...a,0];
  return [(a[0]+b[0])/2,(a[1]+b[1])/2,Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))];
 }
 on(box,'pointerdown',e=>{
  if(e.button!==0||!model?.width)return;
  if(!pointers.size)moved=false;
  pointers.set(e.pointerId,offset(e));
  if(pointers.size>=2)moved=true;
 });
 on(box,'pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const [x,y,d]=gesture(),at=offset(e);
  if(!moved&&Math.hypot(at[0]-x,at[1]-y)<4)return;
  moved=true;
  if(!box.hasPointerCapture(e.pointerId))box.setPointerCapture(e.pointerId);
  box.classList.add('at-dragging');
  pointers.set(e.pointerId,at);
  const [u,v,span]=gesture();
  const next=d?clamp(zoom*span/d,fitZoom(),2.4):zoom;
  cx+=x/zoom-u/next;cy+=y/zoom-v/next;zoom=next;fit=false;requestPaint();
 });
 function finish(e){
  pointers.delete(e.pointerId);
  if(!pointers.size)box.classList.remove('at-dragging');
 }
 for(const ev of ['pointerup','pointercancel'])on(box,ev,finish);
 on(box,'lostpointercapture',e=>{if(e.target===box&&!box.hasPointerCapture(e.pointerId))finish(e)});
 on(box,'pointerleave',e=>{if(!box.hasPointerCapture(e.pointerId))finish(e)});
 on(box,'click',e=>{
  if(e.detail&&moved){e.preventDefault();e.stopImmediatePropagation();return}
  if(e.detail&&zoom<.43&&model?.width){
   e.stopImmediatePropagation();
   const [x,y]=offset(e);
   cx+=x/zoom;cy+=y/zoom;zoom=.92;fit=false;paint();
  }
 },{capture:true});
 on(box,'keydown',e=>{
  const step=(e.shiftKey?360:105)/zoom;
  if(e.key==='ArrowLeft')cx-=step;
  else if(e.key==='ArrowRight')cx+=step;
  else if(e.key==='ArrowUp')cy-=step;
  else if(e.key==='ArrowDown')cy+=step;
  else if(e.key==='+'||e.key==='=')scale(1.3);
  else if(e.key==='-')scale(1/1.3);
  else if(e.key==='Home'){locate(focus);e.preventDefault();return}
  else return;
  fit=false;requestPaint();e.preventDefault();
 });
 function pointMini(e){
  const r=canvas.getBoundingClientRect();
  cx=clamp((e.clientX-r.left)/r.width,0,1)*model.width;
  cy=clamp((e.clientY-r.top)/r.height,0,1)*model.height;
  zoom=Math.max(zoom,.56);fit=false;requestPaint();
 }
 on(mini,'pointerdown',e=>{mini.setPointerCapture(e.pointerId);pointMini(e)});
 on(mini,'pointermove',e=>{if(mini.hasPointerCapture(e.pointerId))pointMini(e)});
 on(mini,'click',e=>{if(!e.detail)locate(focus)});
 const ro=new ResizeObserver(requestPaint);ro.observe(box);
 signal.addEventListener('abort',()=>{ro.disconnect();cancelAnimationFrame(frame)});
 return {set,locate,focusAt,fitAll,fitZoom,scale,read:()=>[zoom,cx,cy,fit],paint};
}
