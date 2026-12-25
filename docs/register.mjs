import {familyRegister} from './register-model.mjs';
import {branchTales} from './branch-stories.mjs';

const books = {
 yazykovy: {name:'Языковы',of:'Языковых'},
 nevzorovy: {name:'Невзоровы',of:'Невзоровых'},
 greznevy: {name:'Грезневы',of:'Грезневых'}
};
const route=(tab,key)=>key==='yazykovy'?tab:tab+'-'+key;

export function registerLinks(key,ic){
 if(!Object.hasOwn(books,key))return '';
 return '<button data-go="'+route('index',key)+'">Поколенная роспись '+ic('arrow')+'</button>'+
        '<button data-go="'+route('stories',key)+'">Истории '+ic('arrow')+'</button>';
}

export function createRegisters({view,P,main,grouping,anchor,tales,ordinals,roman,esc,count,plural,button,ic,art,era,tag,full}){
 const available=Object.keys(books).filter(key=>key==='yazykovy'||view.family(key));
 const models=new Map();
 // Keep the original register of descendants, including people with other surnames.
 models.set('yazykovy',{
  generations:grouping.slice(1).map((ids,index)=>({number:index+1,people:ids.map(i=>P[i])})),
  lines:[],unplaced:[],lineById:new Map()
 });
 function model(key){
  if(!models.has(key))models.set(key,familyRegister(view.family(key).members.map(i=>P[i]).filter(Boolean)));
  return models.get(key);
 }
 function read(hash){
  const m=hash.match(/^index(?:-(nevzorovy|greznevy))?(?:-(\d+))?$/)||hash.match(/^stories(?:-(nevzorovy|greznevy))?$/);
  if(!m)return null;
  const key=available.includes(m[1])?m[1]:'yazykovy';
  return hash.startsWith('index')?['index',Math.min(+m[2]||0,model(key).generations.length),key]:['stories',0,key];
 }
 function tabs(tab,key,caption){
  const other=tab==='stories'?'index':'stories';
  const names=available.map(k=>'<button data-go="'+route(tab,k)+'"'+(k===key?' aria-current="page"':'')+'>'+books[k].name+'</button>');
  return '<div class="book-switch"><nav aria-label="Выбор фамилии">'+names.join('')+'</nav>'+
   '<div class="kicker">'+caption+'</div>'+
   '<button class="book-other" data-go="'+route(other,key)+'">'+ic(other==='index'?'bud':'book')+
   (other==='index'?'Поколенная роспись':'Истории семьи')+ic('arrow')+'</button></div>';
 }

 const collections=new Map(),byPerson=new Map();
 for(const key of available){
  const rows=key==='yazykovy'?tales.map(([id,place,title,body,source])=>({id,place,title,body,source})):branchTales[key]||[];
  const stories=[];
  for(const t of rows){
   const ids=[...new Set([t.id,...(t.ids||[])].filter(i=>Number.isSafeInteger(i)&&P[i]))];
   if(!ids.length)continue;
   const tale={key,ids,label:[t.place,t.century].filter(Boolean).join(', '),title:t.title,body:t.body,
    sources:(t.sources||[t.source]).filter(Boolean),first:!stories.length};
   stories.push(tale);
   for(const i of ids){
    const prev=byPerson.get(i);
    if(!prev||(prev.ids[0]!==i&&ids[0]===i))byPerson.set(i,tale);
   }
  }
  collections.set(key,stories);
 }
 function article(t,page){
  if(!t)return '';
  const links=page?t.ids.map(i=>button(i,'go',full(i,true)+ic('arrow'))).join(''):
   '<button class="go" data-go="'+route('stories',t.key)+'">'+ic('book')+' Все истории '+books[t.key].of+'</button>';
  return '<article class="story">'+(t.first?art('village','land headland'):'')+
   '<div class="label">'+esc(t.label)+'</div><h3>'+esc(t.title)+'</h3><p>'+esc(t.body)+'</p>'+
   t.sources.map(s=>'<span class="source">'+esc(s)+'</span>').join('')+links+'</article>';
 }
 function renderStories(key){
  const stories=collections.get(key);
  const lead=key==='yazykovy'?'От писцовых книг Козлова до семейных записей о Воронеже. ':'';
  main.innerHTML='<section class="page book-page">'+tabs('stories',key,'<span>Из семейного архива · </span>'+plural(stories.length,'история','истории','историй'))+
   '<h1>Истории '+books[key].of+'</h1><p class="intro">'+lead+'Под каждой историей указаны источники. Нажмите на имя, чтобы открыть семейную ветвь.</p>'+
   '<div class="stories">'+stories.map(t=>article(t,true)).join('')+'</div></section>';
 }

 function person(p){
  return button(p.i,'entry','<span>'+full(p.i,true)+(p.r?' <small>· '+tag(p)+'</small>':'')+'</span><small>'+era(p)+'</small>'+ic('next'));
 }
 const linked=p=>button(p.i,'',full(p.i));
 const lineName=line=>line.roots.map(p=>full(p.i)).join(' и ')||'Линия '+roman(line.id);
 function houses(members,key,data,unplaced){
  if(unplaced)return members.map(p=>'<div class="house">'+person(p)+'</div>').join('');
  const sets=new Map();
  for(const p of members){
   const line=data.lineById.get(p.i);
   const parents=key==='yazykovy'?[anchor(p.i)].filter(Boolean):p.p.filter(i=>data.lineById.get(i)===line).sort((a,b)=>a-b);
   const group=[line,...parents].join('.');
   if(!sets.has(group))sets.set(group,{parents,people:[],line});
   sets.get(group).people.push(p);
  }
  return [...sets.values()].map(({parents,people,line})=>{
   const role=parents.length>1?'Родители':P[parents[0]]?.g===1?'Отец':P[parents[0]]?.g===2?'Мать':'Родитель';
   const family=parents.length?role+' — '+parents.map(i=>linked(P[i])).join(' и '):'';
   const label=data.lines.length>1?'Линия '+roman(line):'';
   const title=[label,family].filter(Boolean).join(' · ');
   return '<div class="house">'+(title?'<h3>'+title+'</h3>':'')+people.map(person).join('')+'</div>';
  }).join('');
 }
 function group(data,key,people,n,open){
  const title=n?(ordinals[n]||n+'-е')+' поколение':'Поколение не установлено';
  return '<details id="gen-'+n+'" data-number="'+n+'"'+(open?' open':'')+'><summary><span class="roman">'+(n?roman(n):'—')+
   '</span><span class="gen">'+title+'</span><span class="count">'+count(people.length)+'</span>'+ic('next')+'</summary>'+
   '<div class="genlist">'+houses(people,key,data,!n)+'</div></details>';
 }
 function lineFilters(lines){
  if(lines.length<=1)return '';
  const options=lines.map(line=>'<button data-line="'+line.id+'"><small>Линия '+roman(line.id)+' · '+count(line.size)+'</small>'+lineName(line)+'</button>');
  return '<div class="book-lines" role="group" aria-label="Выбор родственной линии"><button data-line="0">Все линии</button>'+options.join('')+'</div>';
 }
 function renderIndex(key,n){
  const data=model(key),{generations,lines,unplaced,lineById}=data;
  const original=key==='yazykovy';
  const title=original?'От Кирея до наших дней':'Поколения '+books[key].of;
  const levels=length=>plural(length,'поколение','поколения','поколений');
  const total=generations.reduce((sum,g)=>sum+g.people.length,0);
  const intro=original?'Кирей Языков и его потомки — '+count(total)+', '+levels(generations.length)+'. Супругов и других родственников можно найти в карточках и через поиск по архиву.':
   (lines.length===1?'Первое поколение — '+lines[0].roots.map(linked).join(' и ')+'. ':'В каждой линии поколения отсчитываются от её старейших известных предков. ')+
   (key==='greznevy'&&view.family(key).surnames.includes('Грязнов')?'В эту ветвь входят также Грязновы и Грязневы. ':'')+
   'Супруги относятся к одному поколению.'+(lines.length>1?' Одинаковые номера в разных линиях могут относиться к разным векам.':'');
  main.innerHTML='<section class="page book-page">'+tabs('index',key,'Поколенная роспись')+'<h1>'+title+
   '</h1><p class="intro">'+intro+'</p>'+lineFilters(lines)+
   '<div class="book-tools"><div id="book-total" role="status"></div><div class="actions"><button id="openAll">Раскрыть всё</button>'+
   '<button id="closeAll">Свернуть всё</button></div></div><div id="book-list"></div></section>';
  const list=main.querySelector('#book-list'),filters=[...main.querySelectorAll('[data-line]')];
  const filter=lines.length>1?lines.find(l=>l.id===history.state?.line)?.id:0;
  function display(line,expanded){
   for(const b of filters)b.setAttribute('aria-pressed',String(+b.dataset.line===line));
   const groups=line?generations.map(g=>({...g,people:g.people.filter(p=>lineById.get(p.i)===line)})).filter(g=>g.people.length):generations;
   const start=groups.some(g=>g.number===n)?n:0;
   const entries=groups.reduce((sum,g)=>sum+g.people.length,0);
   const extra=!line&&unplaced.length;
   main.querySelector('#book-total').innerHTML=original?'':
    count(entries+(extra||0))+' · '+levels(groups.length)+(extra?' <button class="book-jump">Из них без номера поколения · '+unplaced.length+'</button>':'');
   list.innerHTML=groups.map(g=>group(data,key,g.people,g.number,expanded?expanded.includes(g.number):start?g.number===start:g.number<=3)).join('')+
    (extra?group(data,key,unplaced,0,expanded?.includes(0)):'');
   const set=[...list.querySelectorAll('details')];
   const save=()=>history.replaceState({...history.state,line,open:set.filter(el=>el.open).map(el=>+el.dataset.number)},'');
   main.querySelector('#openAll').onclick=()=>set.forEach(el=>el.open=true);
   main.querySelector('#closeAll').onclick=()=>set.forEach(el=>el.open=false);
   set.forEach(el=>el.ontoggle=()=>{if(el.isConnected)save()});
   if(extra)main.querySelector('.book-jump').onclick=()=>{
    const last=set.at(-1);last.open=true;last.querySelector('summary').focus({preventScroll:true});last.scrollIntoView({block:'start'});
   };
   save();
  }
  for(const b of filters)b.onclick=()=>{if(b.getAttribute('aria-pressed')!=='true')display(+b.dataset.line)};
  display(filter||0,history.state?.open);
 }
 return {read,renderIndex,renderStories,story:i=>article(byPerson.get(i),false),
  title:(tab,key)=>(tab==='index'?'Поколения ':'Истории ')+books[key].of,route};
}
