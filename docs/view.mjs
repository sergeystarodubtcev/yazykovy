import {branches} from './family.mjs';
import {renderRich,photoUrl} from './rich.mjs';
import {registerLinks} from './register.mjs';

const ru = new Intl.Collator('ru', {sensitivity:'base',numeric:true});
const byName=(a,b)=>ru.compare(a,b);
const text=value=>typeof value==='string'?value.trim():'';
const list=value=>Array.isArray(value)?value:[];
const words=s=>s.split(/\s+/u).filter(Boolean);
const first=s=>Array.from(s)[0]?.toLocaleUpperCase('ru')||'·';
const join=xs=>xs.filter(Boolean).join(' · ');
const formatYear=s=>Number(text(s).match(/(?:^|\D)([1-9]\d{3})(?!\d)/u)?.[1]||0);
const Q=s=>document.querySelector(s);

function rich(value) {
 if(!value)return '';
 try {
  const html=renderRich(value);
  if(!html)return '';
  const tmp=document.createElement('template');
  tmp.innerHTML=html;
  if(!tmp.content.textContent.trim()&&!tmp.content.querySelector('img,video,hr,table'))return '';
  return '<div class="rich-body">'+html+'</div>';
 } catch {return ''}
}

export function createView({archive,people,P,main,rawName,full,norm,esc,count,plural,button,ic,art,era,gen,tag,go}){
 const normalized=s=>norm(String(s||'')).replace(/[‐‑–—«»'"’]/gu,' ').replace(/\s+/gu,' ').trim();
 const ids=arr=>[...new Set(list(arr).filter(i=>P[i]))];
 const families=branches(archive,people).filter(f=>!f.hidden&&text(f.id)&&text(f.title)).map(f=>{
  const surnames=list(f.surnames).map(text).filter(Boolean);
  const members=ids(f.members);
  const roots=ids(f.roots).filter(i=>members.includes(i));
  const letter=first(f.title);
  const query=normalized([f.title,...surnames].join(' '));
  return {...f,members,roots,surnames,letter,query};
 }).sort((a,b)=>Number(Boolean(b.pinned))-Number(Boolean(a.pinned))||byName(a.title,b.title));
 const key=f=>encodeURIComponent(f.id);
 const byId=new Map(families.map(f=>[key(f),f]));
 const familySet=new Map();
 for(const f of families)for(const id of f.members){
  if(!familySet.has(id))familySet.set(id,[]);
  familySet.get(id).push(f);
 }
 const familiesOf=id=>familySet.get(id)||[];
 const aliases={
  724:'Никифор Микишка Микифорко',727:'Федос Федоска',180:'Алимпей Алимпий',725:'Оксен Оксенка'
 };
 function entries(p) {
  return Object.entries(p.extra||{}).map(([title,lines])=>[text(title),list(lines).map(text).filter(Boolean)])
   .filter(([title,lines])=>title&&lines.length);
 }
 function alternatives(p){
  return entries(p).filter(([t])=>/имена|прозви|фамили|имя|вариант|написани|псевдоним/iu.test(t)).flatMap(([,lines])=>lines);
 }
 const records=new Map(people.map(p=>{
  const own=normalized([p.n,p.t,p.f,p.m,p.l,p.deathPlace,aliases[p.i],...alternatives(p),!p.n?'Имя неизвестно':''].join(' '));
  const all=normalized([own,...familiesOf(p.i).map(f=>f.query)].join(' '));
  return [p.i,{own,all,b:formatYear(p.b),d:formatYear(p.death)}];
 }));
 const imageURL=id=>{try{return text(id)?text(photoUrl(id)):''}catch{return ''}};
 function image(id,alt,cls='',eager=false) {
  const src=imageURL(id);
  return src?'<img class="'+cls+'" loading="'+(eager?'eager':'lazy')+'" decoding="async" src="'+esc(src)+'" alt="'+esc(alt)+'">':'';
 }
 function thumbnail(id,caption,cls){
  return '<button type="button" class="open-image '+cls+'" aria-label="Увеличить изображение, '+esc(caption)+'">'+image(id,caption,'',true)+'</button>';
 }
 function dates(p){
  const birth=text(p.b),death=text(p.death);
  if(birth&&death)return birth+' — '+death;
  if(birth)return 'Рожд. '+birth;
  if(death)return 'Ум. '+death;
  return era(p);
 }
 function period(id){return esc(dates(P[id]))}
 function familyLink(f,label=f.title){
  return '<button type="button" class="surname-link" data-go="family-'+esc(key(f))+'">'+esc(label)+ic('next')+'</button>';
 }
 function linkify(line){
  return String(line).split(/(https?:\/\/[^\s<>"]+)/giu).map((chunk,n)=>{
   if(n%2===0)return esc(chunk);
   try{
    const url=new URL(chunk);
    if(!['https:','http:'].includes(url.protocol))return esc(chunk);
    return '<a href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">'+esc(chunk)+'</a>';
   }catch{return esc(chunk)}
  }).join('');
 }
 function media(p){
  const gallery=list(p.gallery).filter(a=>text(a?.id)&&imageURL(a.id));
  const cover=gallery.find(a=>a.id===p.portrait);
  const portrait=cover||(imageURL(p.portrait)?{id:p.portrait,caption:rawName(p.i)}:null);
  return{gallery,portrait};
 }
 function caption(item,fallback){return text(item?.caption)||fallback}
 function detailsFor(p){
  const parts=[];
  function part(title,body){
   if(body)parts.push({title,body});
  }
  if(text(p.bio))part('Биография','<p class="memo">'+linkify(text(p.bio))+'</p>');
  part('Семейная история',rich(p.story));
  const {gallery}=media(p);
  if(gallery.length)part(gallery.some(a=>a.imported)?'Фотографии и документы':'Фотографии','<div class="gallery">'+gallery.map((a,i)=>{
   const label=caption(a,rawName(p.i)+' · '+(i+1));
   return '<figure><button type="button" class="open-image" aria-label="Увеличить изображение, '+esc(label)+'">'+image(a.id,label)+'</button>'+(text(a.caption)?'<figcaption>'+esc(a.caption)+'</figcaption>':'')+'</figure>';
  }).join('')+'</div>');
  for(const [title,lines] of entries(p)){
   const timeline=/событи|хронолог|даты жизни|рождение детей|брак|крещение|служба|погребение/iu.test(title);
   part(title,'<ul class="archive-lines'+(timeline?' time-list':'')+'">'+lines.map(line=>'<li>'+linkify(line)+'</li>').join('')+'</ul>');
  }
  for(const section of list(p.sections))if(section)part(text(section.title)||'Из семейного архива',rich(section.body));
  return parts;
 }
 function identity(p,title){
  const photos=media(p),parts=detailsFor(p);
  const portrait=photos.portrait;
  const maiden=p.f&&p.m?'Урождённая '+esc(p.m):'';
  const fact=(label,value)=>value?'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>':'';
  const data=fact('Рождение',join([text(p.b)||era(p),text(p.l)]))+fact('Смерть',join([text(p.death),text(p.deathPlace)]))+fact('Занятие',text(p.j));
  const family= familiesOf(p.i).map(f=>familyLink(f)).join('');
  const hasDetails=Boolean(portrait||parts.length||p.b||p.death||p.j||p.l||p.deathPlace);
  const thumb=portrait?thumbnail(portrait.id,caption(portrait,rawName(p.i)),'portrait'):'';
  const lead=parts.find(part=>part.title==='Биография'||part.title==='Семейная история');
  let summary='';
  if(lead){
   const tmp=document.createElement('template');tmp.innerHTML=lead.body;
   for(const node of tmp.content.querySelectorAll('figure'))node.remove();
   for(const node of tmp.content.querySelectorAll('p,h2,h3,br,hr,blockquote,li'))node.before(' ');
   const t=tmp.content.textContent.replace(/\s+/gu,' ').trim();
   summary=t?'<p class="biopreview">'+esc(t.length>190?t.slice(0,185).replace(/\s+\S*$/u,'')+'…':t)+'</p>':'';
  }
  const shortcuts=parts.length?'<button class="more-bio" data-jump="chronicle">'+(lead?'Биография и материалы':parts.length>1?'Материалы архива':esc(parts[0].title))+ic('arrow')+'</button>':'';
  const picCount=photos.gallery.length>1?'<button data-jump="photo-collection" class="photo-count">'+plural(photos.gallery.length,'снимок','снимка','снимков')+'</button>':'';
  return '<div class="identity'+(hasDetails?' has-details':'')+'"><div class="kicker">'+esc(title)+'</div>'+
    '<div class="identity-top">'+thumb+'<div><h2>'+full(p.i)+'</h2>'+(maiden?'<p class="sub">'+maiden+'</p>':'')+
    (p.r?'<p class="note">Совпадение ФИО, '+tag(p)+'</p>':'')+picCount+'</div></div>'+
    (data?'<dl class="facts">'+data+'</dl>':'')+(family?'<div class="surname-links">'+family+'</div>':'')+(summary||overview(p))+shortcuts+
    '<nav class="person-maps" aria-label="Положение в родословной">'+
      '<button data-go="all-'+p.i+'">Общая схема '+ic('arrow')+'</button>'+
      (p.a?'<button data-go="kirey-'+p.i+'">Потомки Кирея '+ic('arrow')+'</button>':'')+
    '</nav><a href="./admin.html#'+p.i+'" class="edit">Редактировать карточку</a></div>';
 }
 function chronicle(p){
  const parts=detailsFor(p);
  if(!parts.length)return '';
  return '<section class="chronicle" id="chronicle"><header class="bio-contents"><div class="kicker">Из семейного архива</div><h2>'+full(p.i)+'</h2>'+
   '<nav aria-label="Содержание карточки">'+parts.map(({title},j)=>'<button data-jump="item-'+j+'">'+esc(title)+ic('next')+'</button>').join('')+'</nav>'+
   '<button class="startLink" data-jump="content">'+ic('bud')+'Вернуться к древу</button></header>'+
   '<div class="biography">'+parts.map(({title,body},j)=>'<section class="chapter" id="item-'+j+'"><h3>'+esc(title)+'</h3>'+(body.includes('class="gallery"')?'<span id="photo-collection"></span>':'')+body+'</section>').join('')+'</div></section>';
 }

 // The directory is sorted by Russian spelling. Selected families keep their own opening row.
 const letters=[...new Set(families.map(f=>f.letter))].sort(byName);
 let letter='',directoryQuery='',memberQuery='',lastFamily='';
 const check=(string,query)=>words(normalized(query)).every(w=>string.includes(w));
 function familySearch(query){return families.filter(f=>check(f.query,query))}
 function familyCard(f){
  const monogram='<span class="family-initial">'+art('palm','family-twig')+'<span>'+esc(f.letter)+'</span></span>';
  const img=image(f.cover,'','family-cover');
  const variety=f.surnames.filter(x=>normalized(x)!==normalized(f.title));
  return '<button class="featured-name" data-go="family-'+esc(key(f))+'"><span class="featured-visual">'+(img||monogram)+'</span><span class="featured-copy"><span class="featured-title">'+esc(f.title)+'</span><small>'+
   count(f.members.length)+'</small>'+(variety.length?'<span class="related-names">'+esc(variety.slice(0,3).join(', '))+(variety.length>3?'…':'')+'</span>':'')+'</span>'+ic('next')+'</button>';
 }
 function familyRow(f){
  return '<button class="family-row" data-go="family-'+esc(key(f))+'"><span>'+esc(f.title)+'</span><small>'+f.members.length+'</small>'+ic('next')+'</button>';
 }
 function directoryList(){
  const matches=familySearch(directoryQuery).filter(f=>!letter||f.letter===letter);
  let featured=matches.filter(f=>f.pinned);
  if(!featured.length&&!letter&&!directoryQuery)featured=[...matches].sort((a,b)=>Number(Boolean(b.cover))-Number(Boolean(a.cover))||b.members.length-a.members.length).slice(0,3);
  const ordinary=matches.filter(f=>!featured.includes(f));
  Q('#familyMatches').textContent=matches.length===families.length?plural(matches.length,'раздел','раздела','разделов'):'Найдено '+plural(matches.length,'раздел','раздела','разделов');
  Q('#directoryList').innerHTML=matches.length?
   (featured.length?'<div class="featured">'+featured.map(familyCard).join('')+'</div>':'')+
   letters.map(k=>{
    const rows=ordinary.filter(f=>f.letter===k);
    return rows.length?'<section class="alphabet-block"><h2>'+esc(k)+'</h2><div class="surname-grid">'+rows.map(familyRow).join('')+'</div></section>':'';
   }).join(''):'<p class="empty">По этому запросу фамилий нет. Попробуйте другую форму или часть фамилии.</p>';
  document.querySelectorAll('[data-letter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.letter===letter)));
 }
 function renderDirectory(){
  main.innerHTML='<section class="page family-page"><div class="directory-head"><div><div class="kicker">Алфавитный указатель</div><h1>Фамилии</h1></div>'+
   '<div class="directory-search"><label class="archive-input">'+ic('loupe')+'<input type="search" id="familyQuery" aria-label="Поиск по фамилиям и вариантам написания" placeholder="Найти фамилию" value="'+esc(directoryQuery)+'" autocomplete="off"></label><span id="familyMatches" aria-live="polite"></span></div></div>'+
   '<div class="alphabet" role="group" aria-label="Первая буква фамилии"><button data-letter="">Все</button>'+letters.map(k=>'<button data-letter="'+esc(k)+'">'+esc(k)+'</button>').join('')+'</div><div id="directoryList"></div></section>';
  Q('#familyQuery').oninput=e=>{directoryQuery=e.target.value;letter='';directoryList()};
  Q('.alphabet').onclick=e=>{const b=e.target.closest('[data-letter]');if(!b)return;letter=b.dataset.letter;directoryQuery='';Q('#familyQuery').value='';directoryList()};
  directoryList();
 }
 function member(i){
  const p=P[i],stamp=join([dates(p),p.l,gen(p),tag(p)]);
  const photo=image(p.portrait,'','mini-portrait');
  const label=photo||'<span aria-hidden="true" class="letter-mark">'+esc(first(p.n||p.f||p.m||''))+'</span>';
  return button(i,'member',label+'<span>'+full(i,true)+(stamp?'<small>'+esc(stamp)+'</small>':'')+'</span>'+ic('next'));
 }
 function renderFamily(k){
  const f=byId.get(k);
  if(!f){renderDirectory();return}
  if(k!==lastFamily)memberQuery='';
  lastFamily=k;
  const members=[...f.members].sort((i,j)=>byName(rawName(i),rawName(j)));
  const nameSet=new Set(f.surnames.filter(x=>normalized(x)!==normalized(f.title)));
  // Rank the longest continuing lines first, not the largest individual households.
  const inFamily=new Set(f.members),reach=new Map();
  function lineage(i){
   if(reach.has(i))return reach.get(i);
   const members=new Set([i]);
   for(const id of P[i].k)if(inFamily.has(id))for(const d of lineage(id))members.add(d);
   reach.set(i,members);
   return members;
  }
  const roots=[...f.roots].sort((a,b)=>lineage(b).size-lineage(a).size||(records.get(a).b||Infinity)-(records.get(b).b||Infinity)||byName(rawName(a),rawName(b)));
  const artwork=imageURL(f.cover)?thumbnail(f.cover,f.title,'family-art'):art('village','land family-art');
  const lead=rich(f.body);
  const extended=byId.get('greznevy');
  const book=extended&&members.length&&f.surnames.some(n=>/^Грязн[ое]ва?$/iu.test(n))&&
   members.every(i=>extended.members.includes(i))?'greznevy':f.id;
  main.innerHTML='<section class="page family-page"><button class="crumb" data-go="families">'+ic('backIcon')+'Все фамилии</button>'+
   '<header class="family-hero"><div><div class="kicker">Семейная ветвь · '+count(members.length)+'</div><h1>'+esc(f.title)+'</h1>'+
   (nameSet.size?'<p class="other-names">'+esc([...nameSet].join(', '))+'</p>':'')+
   '<div class="family-tools"><button data-go="all-family-'+esc(key(f))+'">Показать на общей схеме '+ic('arrow')+'</button>'+registerLinks(book,ic)+
   (roots.length?'<button data-jump="branchHeads">Начала ветвей '+ic('arrow')+'</button>':'')+
   '<button data-jump="familyMembers">Все имена '+ic('arrow')+'</button></div><a class="edit" href="./admin.html#family-'+esc(key(f))+'">Редактировать раздел</a></div>'+artwork+'</header>'+
   (lead?'<div class="family-history">'+lead+'</div>':'')+
   (roots.length?'<section class="branch-heads" id="branchHeads"><h2>Начала ветвей</h2><div class="members">'+roots.slice(0,6).map(member).join('')+'</div>'+
    (roots.length>6?'<details><summary>Остальные ветви · '+(roots.length-6)+ic('next')+'</summary><div class="members">'+roots.slice(6).map(member).join('')+'</div></details>':'')+'</section>':'')+
   '<section id="familyMembers"><div class="directory-head"><h2>Все имена</h2><label class="archive-input">'+ic('loupe')+'<input type="search" id="memberQuery" value="'+esc(memberQuery)+'" autocomplete="off" aria-label="Найти человека в этом разделе" placeholder="Имя, отчество или место"></label></div><div class="members" id="memberList"></div></section></section>';
  const update=()=>{
   const matches=members.filter(i=>check(records.get(i).all,memberQuery));
   Q('#memberList').innerHTML=matches.length?matches.map(member).join(''):'<p class="empty">В этом разделе совпадений нет.</p>';
  };
  Q('#memberQuery').oninput=e=>{memberQuery=e.target.value;update()};update();
 }

 function overview(p){
  if(text(p.bio)||p.story)return '';
  const grandkids=new Set(p.k.flatMap(id=>P[id].k));
  const siblings=new Set(p.p.flatMap(id=>P[id].k).filter(id=>id!==p.i));
  const boys=p.k.filter(id=>P[id].g===1).length;
  const girls=p.k.length-boys;
  const children=[boys&&plural(boys,'сын','сына','сыновей'),girls&&plural(girls,'дочь','дочери','дочерей')].filter(Boolean);
  const clauses=[];
  if(children.length&&grandkids.size){
   const counts=[...children,plural(grandkids.size,'внук','внука','внуков')];
   clauses.push('В этой ветви записаны '+counts.slice(0,-1).join(', ')+' и '+counts.at(-1)+'.');
  }else if(siblings.size&&p.p.length===2){
   const fullSiblings=[...siblings].filter(id=>p.p.every(pid=>P[id].p.includes(pid)));
   if(fullSiblings.length){
    const n=fullSiblings.length+1;
    clauses.push('В записях об этой семье '+plural(n,'ребёнок','ребёнка','детей')+' с общими родителями.');
   }
  }
  if(!clauses.length&&p.k.length>=2){
   const places=[...new Set(p.k.map(id=>text(P[id].l)).filter(Boolean))];
   if(places.length>1)clauses.push('В записях о рождении детей встречаются '+new Intl.ListFormat('ru').format(places)+'.');
  }
  if(!clauses.length&&p.p.length){
   const older=[...new Set(p.p.flatMap(id=>P[id].p))];
   if(older.length){
    const label=older.length===1?(P[older[0]].g===1?'Дед':'Бабушка'):older.every(i=>P[i].g===1)?'Дедушки':older.every(i=>P[i].g===2)?'Бабушки':'Дедушки и бабушки';
    clauses.push(label+' по семейным записям — '+new Intl.ListFormat('ru').format(older.map(i=>rawName(i)))+'.');
   }
  }
  return clauses.length?'<p class="biopreview short-note">'+esc(clauses.join(' '))+'</p>':'';
 }

 function scopedSearch(){
  const fields=[...document.querySelectorAll('.year-range input')];
  const hits=Q('#results'),dialog=Q('#search'),term=Q('#term');
  const clean=Q('#resetYears');
  const saved=[726,724,727,310,188,180,176,108,105,28,2,1,3,650].filter(i=>P[i]);
  let current=-1,mode='people';
  function hit(id){
   const p=P[id];
   const about=join([gen(p),dates(p),p.l,tag(p)]);
   const parents=p.r&&p.p.length?'Родители — '+p.p.map(x=>full(x)).join(', '):'';
   const portrait=image(p.portrait,'','mini-portrait');
   return button(id,'hit',portrait+'<span>'+full(id,true)+(about?'<small>'+esc(about)+'</small>':'')+(parents?'<small>'+parents+'</small>':'')+'</span>'+ic('next'));
  }
  function familyHit(f){
   return '<button class="hit" data-go="family-'+esc(key(f))+'"><span>'+esc(f.title)+'<small>'+esc(join([count(f.members.length),f.surnames.join(', ')]))+'</small></span>'+ic('next')+'</button>';
  }
  function search(){
   const value=normalized(term.value),filters=fields.map(el=>el.value.trim()),active=filters.some(Boolean);
   const [b1,b2,d1,d2]=filters.map(Number);
   const summary=Q('#summary');
   const invalid=mode==='people'&&(
    filters.some(v=>v&&!/^\d{1,4}$/u.test(v))||
    (b1&&b2&&b1>b2)||(d1&&d2&&d1>d2)
   );
   clean.hidden=!active;
   current=-1;
   hits.scrollTop=0;
   if(invalid){
    summary.textContent='Проверьте годы и порядок границ периода.';
    hits.replaceChildren();return;
   }
   if(mode==='families'){
    const matches=familySearch(value);
    summary.textContent='Найдено '+plural(matches.length,'раздел','раздела','разделов');
    hits.innerHTML=matches.length?matches.map(familyHit).join(''):'<p class="empty">Попробуйте другую форму фамилии.</p>';
    return;
   }
   let rows=saved;
   const query=words(value);
   if(value||active){
    const scores=[];
    for(const p of people){
     const {own,all,b,d}=records.get(p.i);
     if((b1||b2)&&(!b||(b1&&b<b1)||(b2&&b>b2)))continue;
     if((d1||d2)&&(!d||(d1&&d<d1)||(d2&&d>d2)))continue;
     if(!query.every(w=>all.includes(w)))continue;
     const exact=query.filter(w=>own.split(' ').includes(w)).length;
     const score=exact*50+(own.startsWith(value)?20:0)+(query.every(w=>own.includes(w))?40:0)+(p.a?10:0);
     scores.push({i:p.i,score});
    }
    rows=scores.sort((a,b)=>b.score-a.score||byName(rawName(a.i),rawName(b.i))).map(x=>x.i);
   }
   summary.textContent=value||active?'Найдено '+plural(rows.length,'запись','записи','записей'):'В архиве '+plural(people.length,'запись','записи','записей')+'. Несколько имён из древа Языковых';
   hits.innerHTML=rows.length?rows.map(hit).join(''):'<p class="empty">Совпадений нет. '+(active?'Фильтр учитывает только опубликованные годы. Попробуйте изменить период.':'Проверьте написание имени или введите часть фамилии.')+'</p>';
  }
  function setMode(next){
   mode=next;
   Q('#lifeFilters').hidden=mode!=='people';
   document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
   term.placeholder=mode==='people'?'Имя, фамилия или место':'Фамилия или её вариант';
   term.setAttribute('aria-label',term.placeholder);
   search();
  }
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{setMode(b.dataset.mode);term.focus()});
  Q('#find').onclick=()=>{
   fields.forEach(el=>el.value='');term.value='';
   setMode('people');dialog.showModal();term.focus()
  };
  Q('#close').onclick=()=>dialog.close();
  clean.onclick=()=>{fields.forEach(el=>el.value='');search();fields[0].focus()};
  term.addEventListener('input',search);
  fields.forEach(el=>el.addEventListener('input',search));
  dialog.addEventListener('keydown',e=>{
   if(e.target!==term&&!fields.includes(e.target))return;
   if(!hits.querySelector('.hit'))return;
   if(e.key==='Enter'){e.preventDefault();hits.children[Math.max(0,current)]?.click();return}
   if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
   e.preventDefault();hits.children[current]?.classList.remove('active');
   current=Math.max(0,Math.min(hits.childElementCount-1,current+(e.key==='ArrowDown'?1:-1)));
   hits.children[current].classList.add('active');hits.children[current].scrollIntoView({block:'nearest'});
  });
 }
 function lightbox(){
  const dlg=Q('#photoViewer'),pic=Q('#largePicture'),description=Q('#pictureTitle');
  let photos=[],index=0;
  function show(n){
   if(!photos.length)return;
   index=(n+photos.length)%photos.length;
   const img=photos[index];
   const title=img.closest('figure')?.querySelector('figcaption')?.textContent.trim()||img.alt||'Фотография';
   pic.alt=title;pic.src=img.currentSrc||img.src;
   pic.classList.remove('is-full');
   pic.parentElement.scrollTo(0,0);
   description.textContent=title;
   Q('#pictureCount').textContent=photos.length>1?(index+1)+' из '+photos.length:'';
   Q('#previousPhoto').hidden=Q('#nextPhoto').hidden=photos.length<2;
   Q('#fullPhoto').href=pic.src;
  }
  main.addEventListener('click',e=>{
   const button=e.target.closest('.open-image');
   const img=button?.querySelector('img')||e.target.closest('.rich-body img[data-photo]');
   if(!img||!img.src)return;
   e.preventDefault();
   photos=[];const sources=new Set();
   for(const node of main.querySelectorAll('.open-image img,.rich-body img[data-photo]')){
    if(!node.src||sources.has(node.src))continue;
    sources.add(node.src);photos.push(node);
   }
   show(photos.findIndex(n=>n.src===img.src));
   dlg.showModal();
  });
  main.addEventListener('keydown',e=>{
   if(e.target.matches('.rich-body img[data-photo]')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.target.click()}
  });
  Q('#previousPhoto').onclick=()=>show(index-1);
  Q('#nextPhoto').onclick=()=>show(index+1);
  Q('#closePhoto').onclick=()=>dlg.close();
  pic.onclick=()=>pic.classList.toggle('is-full');
  dlg.addEventListener('keydown',e=>{
   if(e.key==='ArrowLeft')show(index-1);
   if(e.key==='ArrowRight')show(index+1);
  });
  dlg.addEventListener('close',()=>{photos=[];pic.removeAttribute('src')});
  for(const el of [dlg,Q('#search')])el.addEventListener('click',e=>{
   if(e.target!==el)return;
   const r=el.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close();
  });
 }
 function afterRender(){
  for(const img of main.querySelectorAll('.rich-body img[data-photo]')){
   img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label','Увеличить изображение, '+(img.alt||'фотография'));
  }
 }
 scopedSearch();lightbox();
 main.addEventListener('click',e=>{
  const jump=e.target.closest('[data-jump]');
  if(jump){
   const anchor=document.getElementById(jump.dataset.jump);
   if(anchor){anchor.tabIndex=-1;anchor.focus({preventScroll:true});anchor.scrollIntoView({block:'start'})}
   return;
  }
  const a=e.target.closest('.rich-body a[href]');
  if(a&&!e.defaultPrevented&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){
   const u=new URL(a.href,location.href);
   if(u.origin===location.origin&&u.pathname===location.pathname&&/^#(?:p-\d+|families|family-[^/]+)$/u.test(u.hash)){
    e.preventDefault();go(u.hash.slice(1));
   }
  }
 });
 return {identity,chronicle,afterRender,period,renderFamily,renderDirectory,family:k=>byId.get(k)};
}
