import {branches} from './family.mjs';
import {CARD,HEIGHT,layout,scopeFor,foldState,toggleBranch,reveal} from './atlas-model.mjs';
import {strokes,viewport} from './atlas-viewport.mjs';
const icons={
 filters:'M3 6h6m4 0h8M3 18h11m4 0h3M3 12h2m4 0h12M9 4v4m-4 2v4m9 2v4',
 size:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
 shrink:'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6',
 fold:'M12 3v18M5 8l7 5 7-5M4 3l8 5 8-5',
 expand:'M12 3v18M5 16l7-5 7 5M4 21l8-5 8 5',
 locate:'M12 2v5m0 10v5M2 12h5m10 0h5M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0M11 12h2',
 all:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M7 9h10v6H7Z',
 close:'M5 5l14 14m0-14L5 19',
 rings:'M13 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0m8 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
 family:'M12 3v8M4 19v-8h16v8'
};
const icon=k=>'<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[k]+'"/></svg>';
const action=(k,label,body,cls='')=>'<button type="button" class="at-action '+cls+'" data-tool="'+k+'" title="'+label+'" aria-label="'+label+'">'+body+'</button>';
const number=n=>n.toLocaleString('ru-RU');
export function createAtlas({archive,people,P,main,rawName,full,norm,esc,count,plural,ic,art,era,gen,go}){
 let dispose;
 function leave(){dispose?.();dispose=undefined}
 function render({person=0,family=''}) {
  leave();
  const controller=new AbortController(),signal=controller.signal;
  const families=branches(archive,people).filter(f=>!f.hidden&&f.members.length).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.title.localeCompare(b.title,'ru'));
  const byFamily=new Map(families.map(f=>[f.id,f]));
  const saved=history.state?.familyMap;
  const valid=arr=>new Set((arr||[]).filter(i=>P[i]));
  let filters=new Set((saved?.filters||(family?[family]:[])).filter(id=>byFamily.has(id)));
  let relatives=!!saved?.relatives,folded=valid(saved?.folded),focus=saved?.focus||person||726;
  let model,positions,scope,fold,selected,events=0,lastUrl=location.hash;
  main.innerHTML=`<section class="atlas" aria-label="Общая схема родословной">
   <div class="at-toolbar">
    <div class="at-title"><div class="kicker" id="at-count" aria-live="polite"></div><h1>Общая схема</h1></div>
    <div class="at-controls">
     ${action('search','Найти на схеме',ic('loupe')+'<span>Найти на схеме</span>','at-find')}
     ${action('filters','Фильтр по фамилиям',icon('filters')+'<span>Фамилии</span>','at-filter')}
     ${action('fold','Свернуть ветви',icon('fold')+'<span>Свернуть ветви</span>','at-fold')}
     ${action('size','На весь экран',icon('size'),'at-size')}
    </div>
   </div>
   <div class="at-chips" hidden></div>
   <div class="at-frame">
    <div class="at-pane" tabindex="0" role="region" aria-label="Перемещайтесь стрелками или перетащите схему. Плюс и минус меняют масштаб.">
     <div class="at-plane"></div>
    </div>
    <div class="at-float">
     ${action('out','Уменьшить','−','at-zoom')}
     ${action('read','Масштаб 100%','<span class="at-scale">100%</span>')}
     ${action('in','Увеличить','+','at-zoom')}
     ${action('fit','Показать всю схему',icon('all')+'<span>Вся схема</span>','at-fit')}
     ${action('locate','К выбранному человеку',icon('locate'))}
    </div>
    <button class="at-mini" aria-label="Перейти к участку схемы" title="Перейти к участку схемы"><canvas width="540" height="198"></canvas><i></i></button>
    <button type="button" data-tool="islands" class="at-islands" hidden></button>
   </div>
   <div class="at-foot">
    <div><span>${icon('family')}Родители и дети</span><span>${icon('rings')}Супруги</span></div>
    <p>Потяните схему для перемещения. Нажмите на имя, чтобы открыть карточку.</p>
   </div>
   <dialog class="at-dialog" aria-labelledby="at-caption">
    <header><h2 id="at-caption"></h2>${action('close','Закрыть',icon('close'))}</header>
    <label class="at-input">${ic('loupe')}<input type="search" autocomplete="off" autofocus></label>
    <div class="at-tally" role="status"></div>
    <div class="at-results"></div>
    <div class="at-submit"></div>
   </dialog>
  </section>`;
  const shell=main.querySelector('.atlas'),q=s=>shell.querySelector(s),tool=t=>q('[data-tool="'+t+'"]');
  const box=q('.at-pane'),plane=q('.at-plane'),dialog=q('.at-dialog'),term=q('.at-input input'),results=q('.at-results'),tally=q('.at-tally'),submit=q('.at-submit');
  const on=(el,n,fn,opts={})=>el.addEventListener(n,fn,{...opts,signal});
  function save(){
   if(lastUrl!==location.hash||!model||!shell.isConnected)return;
   history.replaceState({...history.state,familyMap:{filters:[...filters],folded:[...folded],relatives,focus,pan:cam.read()}},'');
  }
  function changed(){
   clearTimeout(events);events=setTimeout(save,100);
  }
  const cam=viewport(shell,changed,signal);
  function cleanup(){
   clearTimeout(events);controller.abort();dialog.close();document.body.classList.remove('atlas-full');
  }
  dispose=cleanup;
  function setRoute(hash){
   if(hash!==location.hash)history.replaceState({...history.state,familyMap:null},'',hash);
   lastUrl=hash;
  }
  function card(n){
   const p=P[n.id],id=p.i;
   const title=rawName(id,true)+' · № '+id;
   const surname=p.f||p.m||'',name=[p.n,p.t].filter(Boolean).join(' ')||(!surname?'Имя неизвестно':'');
   const line=[era(p),gen(p),p.r?'№ '+id:''].filter(Boolean).join(' · ');
   const children=fold.kids.get(id),closed=folded.has(id)||children?.every(k=>fold.hidden.has(k));
   const folding=children?'<button type="button" class="at-toggle" data-fold="'+id+'" aria-expanded="'+!closed+'" aria-label="'+(closed?'Развернуть':'Свернуть')+' ветвь · '+esc(title)+'" title="'+(closed?'Развернуть':'Свернуть')+' ветвь · '+plural(children.length,'ребёнок','ребёнка','детей')+'">'+(closed?'+ '+children.length:'−')+'</button>':'';
   const cls=[id===focus?'at-focus':'',selected&&!selected.has(id)?'at-context':'',name.length>27||surname.length>18?'at-long':'',id===726?'at-root':''].join(' ');
   const branches=id===726&&!p.s.length?art('palm','at-frond')+art('palm','at-frond at-flip'):'';
   return '<div class="at-card '+cls+'" data-node="'+id+'" style="left:'+(n.x-CARD/2)+'px;top:'+(n.y-HEIGHT/2)+'px">'+branches+
    '<button type="button" class="at-person" data-go="p-'+id+'" title="'+esc(title)+'" aria-label="Карточка, '+esc(title)+'">'+
    (surname?'<span class="at-surname">'+esc(surname)+'</span>':'')+(name?'<span class="at-name">'+esc(name)+'</span>':'')+
    (line?'<small>'+esc(line)+'</small>':'')+'</button>'+folding+'</div>';
  }
  function updateInfo(){
   q('#at-count').textContent=positions.size===people.length?'Семейный архив · '+count(people.length):'На схеме '+number(positions.size)+' из '+number(people.length);
   const toggle=tool('fold');
   const label=folded.size?'Раскрыть всё':'Свернуть ветви';
   toggle.innerHTML=icon(folded.size?'expand':'fold')+'<span>'+label+'</span>';toggle.title=label;toggle.setAttribute('aria-label',label);
   toggle.disabled=!fold.kids.size;
   const chips=q('.at-chips');chips.hidden=!filters.size;
   tool('filters').setAttribute('aria-pressed',String(!!filters.size));
   tool('filters').querySelector('span').textContent=filters.size?'Фамилии · '+filters.size:'Фамилии';
   chips.innerHTML=[...filters].slice(0,4).map(id=>'<button data-unset="'+esc(id)+'" title="Убрать из фильтра">'+esc(byFamily.get(id).title)+icon('close')+'</button>').join('')+
    (filters.size>4?'<span>Ещё '+(filters.size-4)+'</span>':'')+(filters.size&&relatives?'<span>С близкими родственниками</span>':'')+
    (filters.size?'<button class="at-clear" data-unset="">Сбросить фильтр</button>':'');
   const more=tool('islands');more.hidden=model.blocks.length<=1;
   if(!more.hidden)more.innerHTML=ic('bud')+'<span>Отдельные группы · '+number(model.blocks.length-1)+'</span>'+ic('next');
  }
  function draw({restore,anchor,initial=false}={}){
   const old=positions?.get(anchor);
   const [z,x,y]=cam.read();
   selected=filters.size?scopeFor(people,families,filters):null;
   scope=scopeFor(people,families,filters,relatives);
   fold=foldState(P,scope,folded);
   model=layout(P,fold.visible);
   positions=new Map(model.nodes.map(n=>[n.id,n]));
   if(!positions.has(focus)){
    focus=filters.size?[...filters].flatMap(k=>byFamily.get(k).roots).find(i=>positions.has(i)):0;
    focus=focus||(positions.has(726)?726:model.nodes.find(n=>!selected||selected.has(n.id))?.id)||model.nodes[0]?.id;
   }
   plane.style.width=Math.ceil(model.width)+'px';plane.style.height=Math.ceil(model.height)+'px';
   plane.innerHTML=strokes(model)+model.nodes.map(card).join('');
   updateInfo();
   const now=positions.get(anchor);
   const keep=old&&now?[z,x+now.x-old.x,y+now.y-old.y,false]:restore;
   cam.set(model,positions,focus,keep);
   if(!keep&&!initial)cam.locate(focus);
   if(!keep&&cam.fitZoom()>=.56&&model.nodes.length<28)cam.fitAll();
   save();
  }
  function locate(i){
   if(!P[i])return;
   const prev=focus;focus=i;
   if(!scope.has(i)){filters.clear();relatives=false}
   if(!positions.has(i)){
    reveal(P,folded,i);draw();
   }else{
    q('[data-node="'+prev+'"]')?.classList.remove('at-focus');
    q('[data-node="'+i+'"]')?.classList.add('at-focus');cam.focusAt(i);
   }
   setRoute(filters.size===1?'#all-family-'+[...filters][0]:'#all-'+i);
   save();
  }
  function apply(next,include=false){
   filters=next;relatives=include&&!!next.size;folded.clear();focus=filters.size?0:726;
   setRoute(filters.size===1?'#all-family-'+[...filters][0]:'#all');
   draw({initial:true});
  }
  const records=people.map(p=>{
   const title=rawName(p.i,true);
   return {id:p.i,title,query:norm([p.f,p.m,p.n,p.t,p.l].filter(Boolean).join(' ')),name:norm(p.f||p.m||p.n||'')};
  });
  const sortNames=(a,b)=>a.name.localeCompare(b.name,'ru')||a.title.localeCompare(b.title,'ru')||a.id-b.id;
  const query=t=>norm(t).split(' ').filter(Boolean);
  function open(mode){
   const picker=mode==='filters',islands=mode==='islands';
   const next=new Set(filters);
   const list=islands?new Set(model.blocks.slice(1).map(b=>b.first)):null;
   const lookup=islands?new Map(model.blocks.slice(1).map(b=>[b.first,b])):null;
   const source=islands?model.nodes.filter(p=>list.has(p.id)).map(p=>p.id):[];
   q('#at-caption').textContent=picker?'Фамилии':islands?'Отдельные группы':'Найти на схеме';
   term.value='';term.placeholder=picker?'Фамилия или вариант написания':'Фамилия, имя, место или номер';term.setAttribute('aria-label',term.placeholder);
   submit.hidden=!picker;
   submit.innerHTML=picker?'<label><input id="at-near" type="checkbox" '+(relatives?'checked':'')+'> Добавить родителей, супругов и детей</label><div><button id="at-clear">Снять выбор</button><button id="at-done"></button></div>':'';
   const updateSelection=()=>{
    const size=scopeFor(people,families,next,q('#at-near').checked).size;
    q('#at-done').textContent='Показать · '+number(size);
    tally.textContent=next.size?'Выбрано фамилий — '+next.size:'Выберите одну или несколько фамилий';
   };
   const showList=()=>{
    const tokens=query(term.value);
    results.scrollTop=0;
    if(picker){
     const rows=families.filter(f=>{
      const s=norm([f.title,...f.surnames].join(' '));
      return tokens.every(t=>s.includes(t));
     }).sort((a,b)=>Number(filters.has(b.id))-Number(filters.has(a.id)));
     results.innerHTML=rows.map(f=>'<label class="at-option"><input type="checkbox" value="'+esc(f.id)+'" '+(next.has(f.id)?'checked':'')+'><span>'+esc(f.title)+'</span><small>'+number(f.members.length)+'</small></label>').join('');
     updateSelection();
    }else{
     const rows=records.filter(r=>(!islands||list.has(r.id))&&tokens.every(t=>/^#?\d+$/.test(t)?Number(t.replace('#',''))===r.id:r.query.includes(t)));
     rows.sort((a,b)=>{
      if(islands)return lookup.get(b.id).count-lookup.get(a.id).count||sortNames(a,b);
      return Number(scope.has(b.id))-Number(scope.has(a.id))||sortNames(a,b);
     });
     tally.textContent=islands?'Группы без связи с основной частью схемы · '+number(source.length):'Найдено · '+number(rows.length);
     let start=0;results.replaceChildren();
     const more=()=>{
      const batch=rows.slice(start,start+75);
      results.insertAdjacentHTML('beforeend',batch.map(r=>{
       const p=P[r.id];
       const note=[islands?count(lookup.get(r.id).count):'',era(p),p.l,'№ '+r.id,!scope.has(r.id)?'Вне фильтра · показать всех':!positions.has(r.id)?'В свёрнутой ветви':''].filter(Boolean).join(' · ');
       return '<button class="at-person-hit" data-hit="'+r.id+'"><span>'+esc(r.title)+'<small>'+esc(note)+'</small></span>'+ic('next')+'</button>';
      }).join(''));
      start+=batch.length;
      if(start<rows.length){
       const btn=document.createElement('button');btn.className='at-next';btn.textContent='Показать ещё';btn.onclick=()=>{btn.remove();more()};results.append(btn);
      }
     };
     more();
    }
    if(!results.childElementCount)results.innerHTML='<p class="at-none">Совпадений нет. Попробуйте другую часть имени.</p>';
   };
   term.oninput=showList;
   term.onkeydown=e=>{
    if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('input,button')?.focus()}
    if(e.key==='Enter'){e.preventDefault();results.querySelector('input,button')?.click()}
   };
   results.onchange=e=>{if(picker){const el=e.target;if(el.checked)next.add(el.value);else next.delete(el.value);updateSelection()}};
   results.onclick=e=>{
    const hit=e.target.closest('[data-hit]');
    if(!hit)return;
    const i=+hit.dataset.hit;
    dialog.close();locate(i);
   };
   if(picker){
    q('#at-clear').onclick=()=>{next.clear();term.value='';showList()};
    q('#at-done').onclick=()=>{dialog.close();apply(next,q('#at-near').checked)};
    q('#at-near').onchange=updateSelection;
   }
   showList();dialog.showModal();term.focus();
  }
  function fullscreen(value){
   document.body.classList.toggle('atlas-full',value);
   const b=tool('size'),txt=value?'Выйти из полноэкранного режима':'На весь экран';
   b.innerHTML=icon(value?'shrink':'size');b.title=txt;b.setAttribute('aria-label',txt);b.setAttribute('aria-pressed',String(value));
  }
  on(document,'keydown',e=>{
   if(e.key==='Escape'&&!document.querySelector('dialog[open]'))fullscreen(false);
  });
  on(shell,'click',e=>{
   const a=e.target.closest('button');
   if(!a)return;
   if(a.dataset.go){save();return}
   if(a.hasAttribute('data-unset')){
    if(a.dataset.unset)filters.delete(a.dataset.unset);else filters.clear();
    apply(filters,relatives);return;
   }
   if(a.dataset.fold){
    const i=+a.dataset.fold;
    if(a.getAttribute('aria-expanded')==='false')folded.add(i);
    toggleBranch(P,fold.kids,folded,i);focus=i;
    draw({anchor:i});
    if(!e.detail)q('[data-fold="'+i+'"]')?.focus({preventScroll:true});
    return;
   }
   const t=a.dataset.tool;
   if(['search','filters','islands'].includes(t))open(t);
   if(t==='close')dialog.close();
   if(t==='size')fullscreen(!document.body.classList.contains('atlas-full'));
   if(t==='out'||t==='in')cam.scale(t==='out'?1/1.4:1.4);
   if(t==='read'){if(cam.read()[3])cam.locate(focus);cam.scale(1/cam.read()[0])}
   if(t==='fit')cam.fitAll();
   if(t==='locate')cam.locate(focus);
   if(t==='fold'){
    const opening=!!folded.size;
    folded=opening?new Set():new Set(fold.kids.keys());
    draw({initial:true});
   }
  });
  let lit=null;
  function highlight(card){
   if(lit===card)return;
   for(const node of plane.querySelectorAll('.at-lit'))node.classList.remove('at-lit');
   lit=card;
   if(!lit)return;
   const p=P[+lit.dataset.node];
   for(const path of plane.querySelectorAll('.r'+p.i))path.classList.add('at-lit');
   for(const i of [...p.p,...p.k,...p.s])q('[data-node="'+i+'"]')?.classList.add('at-lit');
  }
  on(plane,'pointerover',e=>{if(!e.buttons&&e.pointerType==='mouse')highlight(e.target.closest('.at-card'))});
  on(plane,'pointerleave',()=>highlight(null));
  on(plane,'focusin',e=>{
   const card=e.target.closest('.at-card');highlight(card);
   if(!card||!card.querySelector(':focus-visible'))return;
   const r=card.getBoundingClientRect(),b=box.getBoundingClientRect();
   if(r.left<b.left||r.right>b.right||r.top<b.top||r.bottom>b.bottom)cam.locate(+card.dataset.node);
  });
  on(box,'scroll',()=>{box.scrollLeft=0;box.scrollTop=0});
  draw({restore:saved?.pan,initial:!person});
 }
 return {render,leave};
}
