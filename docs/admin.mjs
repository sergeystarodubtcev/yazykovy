import {sessionKey,savedSession,rememberSession,forgetSession,endSession} from './admin-session.mjs';
import {openArchive,publish,importAtdb} from './transport.mjs';
import {materialize,editPerson,branches} from './family.mjs';
import {clearPhotos} from './rich.mjs';
import {setupRequests} from './admin-requests.mjs';
import {node,button,visibilityKeys,visibilityView,contentView,preview} from './admin-content.mjs';

const $=id=>document.getElementById(id);
const form=$('edit'),modal=$('confirm'),picker=$('picker');
const fields=['f','n','t','m','g','c','b','death','l','deathPlace','j','bio'];
const labels={
 f:'Фамилия',n:'Имя',t:'Отчество',m:'Девичья фамилия',g:'Пол',c:'Век рождения',b:'Дата рождения',death:'Дата смерти',l:'Место рождения',deathPlace:'Место смерти',j:'Занятие',
 p:'Родители',s:'Супруги',bio:'Биография',story:'История жизни',portrait:'Портрет',gallery:'Фото и документы',extra:'События',sections:'Разделы',hidden:'Скрытые поля',published:'Показанные поля',
 title:'Название ветви',surnames:'Фамилии',body:'История семьи',cover:'Обложка',roots:'Основатели',include:'Дополнительные участники',pinned:'Закрепление'
};
const roman=' I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX XXI'.split(' ');
for(let n=21;n>0;n--)$('c').add(new Option(roman[n]+' век',n));
$('b').addEventListener('change',()=>{
 const year=Number($('b').value.match(/(?:^|\D)(1\d{3}|20\d{2}|2100)(?!\d)/u)?.[1]);
 if(year&&$('b').value.trim()!==original?.b){$('c').value=String(Math.ceil(year/100));refresh()}
});
$('g').required=true;
$('g').options[0].text='Выберите';
$('g').options[0].disabled=true;
for(const key of fields)if($(key).tagName==='INPUT')$(key).maxLength=500;
let password='';
const requests=setupRequests(()=>password,message);
const count=n=>n.toLocaleString('ru-RU');
const join=bits=>bits.filter(Boolean).join(' ');
const name=p=>join([p.f||p.m,p.n,p.t])||'Имя не указано';
const norm=v=>v.trim().toLowerCase().replaceAll('ё','е');
function message(e,secret=password){
 if(secret?.session)secret=secret.session;
 const text=String(e?.message||'Произошла ошибка. Повторите попытку.');
 if(secret&&[secret,JSON.stringify(secret).slice(1,-1),encodeURIComponent(secret)].some(s=>text.includes(s))){
  return 'Не удалось выполнить запрос. Проверьте пароль и повторите попытку.';
 }
 return text;
}
const sorted=a=>[...a].sort((a,b)=>a-b);
const narrow=matchMedia('(max-width:780px)');

let archive,table,all,people,families,keys;
let mode,active,original,links,content,permissions,staged,pickType,branchId;
let busy=false,mounting=false;
const tabs=[...document.querySelectorAll('[data-mode]')];
const pages=[...document.querySelectorAll('[data-page]')];
const last={people:726,family:'',visibility:''};
const isFamily=()=>mode==='family';
const isPerson=()=>mode==='people';
const pending=()=>busy||content?.busy();
function status(text,fail=false){
 $('status').classList.toggle('error',fail);
 $('status').textContent=text;
}

function fail(err){
 $('error').textContent=typeof err==='string'?err:message(err);
 $('error').scrollIntoView({block:'nearest'});
}
function setArchive(a){
 all=materialize(a);
 table=new Map(all.map(p=>[p.i,p]));
 people=all.map(p=>({id:p.i,item:p,title:name(p),note:brief(p),text:norm(join([p.f,p.m,p.n,p.t,p.l,p.j]))}))
  .sort((a,b)=>a.title.localeCompare(b.title,'ru')||a.id-b.id);
 families=branches(a,all).map(p=>({id:p.id,item:p,title:p.title,note:join([count(p.members.length),'чел.',p.pinned&&' · Закреплено',p.hidden&&' · Скрыто']),text:norm(join([p.title,...p.surnames]))}));
 const selected=$('chooseFamily').value;
 $('chooseFamily').replaceChildren(new Option('Все фамилии',''),...[...families].sort((a,b)=>a.title.localeCompare(b.title,'ru')).map(f=>new Option(f.title,f.id)));
 if(families.some(f=>f.id===selected))$('chooseFamily').value=selected;
 keys=visibilityKeys(all,a);
 const names=[...new Set(all.flatMap(p=>[p.f,p.m]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
 $('surnameChoices').replaceChildren(...names.map(n=>new Option(n,n)));
 archive=a;
}
function brief(p){
 return [p.f&&p.m&&p.m!==p.f?p.m:'',p.c&&roman[p.c]+' век',p.l,'№ '+p.i].filter(Boolean).join(' · ');
}

function display(id){
 const p=table.get(id);
 return p?name(p)+(p.r?' · № '+id:''):'№ '+id;
}
const filters={
 people:[['','Все записи'],['branch','Потомки Кирея'],['photos','С фотографиями'],['story','С биографией или историями'],['modified','С ручными правками']],
 family:[['','Все фамилии'],['pinned','Закреплённые'],['hidden','Скрытые'],['modified','Изменённые вручную']]
};
function matches(item,filter){
 switch(filter){
  case 'branch':return item.a;
  case 'photos':return item.portrait||item.gallery?.length;
  case 'story':return item.story?.length||item.bio||item.sections?.length;
  case 'modified':return isPerson()?archive.edits?.[item.i]||item.i>=1e9:Object.hasOwn(archive.branches||{},item.id);
  case 'hidden':case 'pinned':return item[filter];
  default:return true;
 }
}
function renderList(pick=false){
 if(!pick&&mode==='visibility')return;
 const el=$(pick?'matches':'results');
 const terms=norm($(pick?'pickSearch':'search').value).split(/\s+/).filter(Boolean);
 const exclude=new Set(!pick?[]:isFamily()?links[pickType]:[active,...links.p,...links.s]);
 const items=pick||isPerson()?people:families;
 const constrained=!pick&&isPerson();
 const years=constrained?yearInputs.map(el=>el.value.trim()):[];
 const [b1,b2,d1,d2]=years.map(Number);
 const family=constrained&&$('chooseFamily').value;
 const subset=family?new Set(families.find(f=>f.id===family)?.item.members):null;
 const activeFilters=years.some(Boolean)||!!family;
 if(constrained)$('applied').textContent=activeFilters?' · выбрано':'';
 const invalid=years.some(s=>s&&!/^[1-9]\d{0,3}$/.test(s))||(b2&&b1>b2)||(d2&&d1>d2);
 if(invalid){el.replaceChildren();$('amount').textContent='Проверьте годы и порядок границ.';return}
 function period(date,from,to){
  if(!from&&!to)return true;
  const year=Number(date?.match(/(?:^|\D)([1-9]\d{3})(?!\d)/u)?.[1]);
  return year&&(!from||year>=from)&&(!to||year<=to);
 }
 const inRange=({id,item})=>!activeFilters||((!subset||subset.has(id))&&period(item.b,b1,b2)&&period(item.death,d1,d2));
 const list=items.filter(inRange).filter(({id,text,item})=>!exclude.has(id)&&(pick||matches(item,$('filter').value))&&terms.every(s=>/^#?\d+$/.test(s)?String(id)===s.replace('#',''):text.includes(s)));
 el.replaceChildren();el.scrollTop=0;
 if(!pick){
  $('amount').textContent=activeFilters||terms.length||$('filter').value?'Найдено '+count(list.length)+' из '+count(items.length):'Всего записей — '+count(items.length);
  const index=list.findIndex(p=>p.id===active);
  if(!terms.length&&index>0)list.unshift(...list.splice(index,1));
 }
 if(!list.length){el.append(node('p','Совпадений нет'));return}
 let start=0;
 function more(){
  const cards=document.createDocumentFragment();
  for(const {id,title,note} of list.slice(start,start+70)){
   const b=button('',()=>pick?choose(id):go(mode,id));
   if(!pick&&id===active)b.setAttribute('aria-current','true');
   b.append(node('span',title),node('em',note));
   cards.append(b);
  }
  start+=70;
  if(start<list.length){
   const b=button('Показать ещё',()=>{b.remove();more()},'more');
   cards.append(b);
  }
  el.append(cards);
 }
 more();
}
function toggle(open){
 $('results').classList.toggle('shown',open);
 $('toggle').textContent=open?'Свернуть список':'Показать список';
 $('toggle').setAttribute('aria-expanded',String(open));
}
$('toggle').setAttribute('aria-controls','results');
$('toggle').onclick=()=>toggle(!$('results').classList.contains('shown'));
$('search').oninput=()=>{toggle(true);renderList()};
$('search').onfocus=()=>toggle(true);
$('pickSearch').oninput=()=>renderList(true);

const yearInputs=['bornAfter','bornBefore','diedAfter','diedBefore'].map($);
function updateSearch(){toggle(true);renderList()}
$('filter').onchange=$('chooseFamily').onchange=updateSearch;
for(const el of yearInputs)el.oninput=updateSearch;
$('clearConstraints').onclick=()=>{
 for(const el of yearInputs)el.value='';
 $('chooseFamily').value='';updateSearch();
};
$('create').onclick=()=>go(mode,isPerson()?0:'');
function variants(){
 return [...new Set($('surnames').value.split(/[,;\n]/u).map(s=>s.trim()).filter(Boolean))];
}
function row(){
 if(mode==='visibility')return permissions.getValue();
 if(isFamily())return {
  title:$('branchTitle').value.trim(),surnames:variants(),hidden:!$('visible').checked,pinned:$('pinned').checked,
  roots:links.roots.slice(),include:links.include.slice(),...content.getValue()
 };
 const r={i:active};
 for(const k of fields)r[k]=['g','c'].includes(k)?Number($(k).value)||null:$(k).value.trim();
 return {...r,p:sorted(links.p),s:sorted(links.s),...content.getValue(),...permissions.getValue()};
}
function changes(after=row()){
 if(!original)return [];
 return Object.keys(after).filter(k=>JSON.stringify(original[k])!==JSON.stringify(after[k]));
}
function dirty(){
 if(!original)return false;
 try{return changes().length>0}catch{return true}
}
function refresh(){
 if(mounting||!original)return;
 let n;
 try{n=changes().length}catch(err){
  $('error').textContent=message(err);$('undo').disabled=false;$('save').disabled=true;return;
 }
 if(isPerson())$('bioHint').textContent=permissions.visible('bio')?'Биография видна посетителям сайта.':'Биография скрыта. Чтобы её опубликовать, на вкладке «Показ» выберите «Показывать» для краткой биографии.';
 $('error').textContent='';
 $('undo').disabled=$('save').disabled=!n;
 $('pending').textContent=n?'Изменений — '+n:'';
}
form.oninput=refresh;
form.onchange=refresh;
function relations(){
 const groups=isFamily()?[['roots','roots'],['include','include']]:[['p','parents'],['s','spouses']];
 for(const [k,id] of groups){
  const el=$(id);el.replaceChildren();
  for(const i of links[k]){
   const tag=node('div','','tag'),title=display(i);
   const clear=button('✕',()=>{links[k]=links[k].filter(j=>j!==i);relations();refresh()},'remove');
   clear.setAttribute('aria-label','Убрать связь с записью «'+title+'»');
   tag.append(button(title,()=>go('people',i)),clear);el.append(tag);
  }
 }
 if(isFamily())members();else $('addP').hidden=links.p.length>=2;
}
function select(k){
 pickType=k;
 $('pickTitle').textContent={p:'Выберите родителя',s:'Выберите супруга',roots:'Основатель ветви',include:'Добавить в ветвь'}[k];
 $('pickSearch').value='';renderList(true);picker.showModal();$('pickSearch').focus();
}
function choose(id){
 links[pickType].push(id);picker.close();relations();refresh();
}
$('addP').onclick=()=>select('p');
$('addS').onclick=()=>select('s');
$('addRoot').onclick=()=>select('roots');
$('addMember').onclick=()=>select('include');
$('newChild').onclick=()=>{
 const parent=active;
 if(go('people',0)){
  links.p=[parent];relations();refresh();
 }
};
function branchChanges(data,remove=false){
 const next={...archive,branches:{...archive.branches},updatedAt:new Date().toISOString()};
 if(remove)delete next.branches[branchId];
 else next.branches[branchId]={...data,id:branchId};
 return next;
}
function members(){
 const proposed={title:$('branchTitle').value.trim()||'Новая ветвь',surnames:variants(),include:links.include,roots:links.roots};
 let current;
 try{current=branches(branchChanges(proposed),all).find(v=>v.id===branchId)}
 catch(e){$('memberCount').textContent=message(e);$('memberList').replaceChildren();return}
 const ids=current?.members||[];
 $('memberCount').textContent='В составе ветви — '+count(ids.length);
 if($('members').open)$('memberList').replaceChildren(...ids.map(i=>button(display(i),()=>go('people',i))));
}
$('surnames').oninput=members;
$('appendVariant').onclick=()=>{
 const name=$('variant').value.trim();
 if(!name)return $('variant').focus();
 const options=variants();
 if(!options.some(s=>norm(s)===norm(name)))options.push(name);
 $('surnames').value=options.join(', ');
 $('variant').value='';members();refresh();
};
$('variant').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('appendVariant').click()}};
$('members').ontoggle=()=>{if(isFamily()&&$('members').open)members()};
function page(key){
 if(key==='privacy'){
  for(const [title] of content.groups())permissions.addExtra(title);
 }
 for(const b of pages){
  const on=b.dataset.page===key;
  b.setAttribute('aria-pressed',String(on));
  $(b.dataset.page).hidden=!on;
 }
}
pages.forEach(b=>b.onclick=()=>page(b.dataset.page));
$('newStory').onclick=()=>{page('events');$('addSection').click()};
function setupScope(next){
 const switched=next!==mode;mode=next;
 tabs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
 $('catalog').hidden=$('create').hidden=mode==='visibility';
 $('workspace').classList.toggle('settings',mode==='visibility');
 $('constraints').hidden=!isPerson();
 $('personView').hidden=!isPerson();
 $('familyView').hidden=!isFamily();
 $('visibilityView').hidden=mode!=='visibility';
 if(switched&&mode!=='visibility'){
  $('listTitle').textContent=isFamily()?'Ветви рода':'Родственники';
  $('create').textContent=isFamily()?'＋ Создать ветвь':'＋ Добавить человека';
  $('search').value='';
  const hint=isFamily()?'Название или вариант фамилии':'ФИО, место или номер';
  $('search').placeholder=hint;
  $('search').setAttribute('aria-label',hint);
  $('filter').replaceChildren(...filters[mode].map(([id,t])=>new Option(t,id)));
 }
}
function path(){
 return isPerson()?'#'+(active||'new'):isFamily()?'#family-'+(active?encodeURIComponent(active):'new'):'#visibility';
}
function locate(replace){
 if(location.hash!==path())history[replace?'replaceState':'pushState'](null,'',path());
}
function fromPath(){
 const hash=location.hash.slice(1);
 if(hash==='visibility')return ['visibility',''];
 if(hash.startsWith('family-')){
  let id='';
  try{id=decodeURIComponent(hash.slice(7))}catch{}
  return ['family',id==='new'?'':families.find(b=>b.id===id)?.id||families[0]?.id||''];
 }
 return ['people',hash==='new'?0:table.has(Number(hash))?Number(hash):726];
}
function show(next,id,replace=false){
 mounting=true;
 original=null;permissions=null;content=null;
 for(const id of ['gallery','portrait','cover','story','branchBody','sections','extra','perPerson','globalFields','memberList'])$(id).replaceChildren();
 setupScope(next);
 active=id;
 if(id)last[mode]=id;
 $('visit').hidden=!active;
 $('progress').textContent='';
 const activeCard=isPerson()?table.get(id):isFamily()?families.find(v=>v.id===id)?.item:null;
 const p=activeCard||{};
 if(mode!=='visibility'){
  content=contentView({family:isFamily(),p,password,all,refresh,fail});
 }
 if(isPerson()){
  $('identity').textContent=id?['Запись № '+p.i,p.a&&'Поколение '+(roman[p.a]||p.a)].filter(Boolean).join(' · '):'Семейный архив';
  $('heading').textContent=id?name(p):'Новый родственник';
  $('visit').href='./#p-'+id;
  for(const k of fields)$(k).value=p[k]??'';
  links={p:[...p.p||[]],s:[...p.s||[]]};
  $('kids').hidden=!id;
  $('children').replaceChildren(...(p.k||[]).map(i=>button(display(i),()=>go('people',i))));
  permissions=visibilityView(false,archive,keys,p);
  $('datesHint').textContent='Подойдут и приблизительные даты. Век подставится по году рождения, его можно поправить. Видимость дат задаётся на вкладке «Показ».';
  $('photoHint').textContent='Для сканов из базы и загруженных фотографий действуют разные настройки показа.';
  page('facts');relations();
 }else if(isFamily()){
  branchId=id||'custom-'+crypto.randomUUID();
  $('identity').textContent=branchId.startsWith('custom-')?'Собственная ветвь':'Ветвь по фамилии';
  $('heading').textContent=p.title||'Новая ветвь';
  $('visit').href='./#family-'+encodeURIComponent(id);
  $('branchTitle').value=p.title||'';
  $('variant').value='';
  $('surnames').value=(p.surnames||[]).join(', ');
  $('visible').checked=!p.hidden;$('pinned').checked=!!p.pinned;
  links={include:[...p.include||[]],roots:[...archive.branches?.[branchId]?.roots||[]]};
  $('resetBranch').hidden=!id||!Object.hasOwn(archive.branches||{},id);
  $('resetBranch').textContent=branchId.startsWith('custom-')?'Удалить ветвь':'Вернуть исходную ветвь';
  $('members').open=false;relations();
 }else{
  $('identity').textContent='Настройки сайта';
  $('heading').textContent='Что видно в дереве';
  permissions=visibilityView(true,archive,keys);
 }
 original=structuredClone(row());
 mounting=false;
 toggle(false);refresh();renderList();locate(replace);
 $('save').textContent=isPerson()&&!id?'Добавить в дерево':'Сохранить';
}
function discard(){
 if(pending()){fail('Дождитесь окончания загрузки.');return false}
 return !dirty()||window.confirm('Покинуть запись без сохранения изменений?');
}
function go(next,id,replace=false){
 if(modal.open||picker.open||requests.open()||!discard()){locate(true);return false}
 status('');show(next,id,replace);
 if(!id&&mode!=='visibility')$(isFamily()?'branchTitle':'f').focus();
 else if(narrow.matches)$('identity').scrollIntoView({block:'start'});
 return true;
}
for(const b of tabs)b.onclick=()=>{
 const next=b.dataset.mode;if(mode===next)return;
 go(next,next==='family'?families.find(v=>v.id===last.family)?.id||families[0]?.id||'':last[next]);
};
$('undo').onclick=()=>{if(discard())show(mode,active,true)};
$('resetVisibility').onclick=()=>{permissions.reset();refresh()};
window.addEventListener('hashchange',()=>{if(password)go(...fromPath(),true)});
window.addEventListener('beforeunload',event=>{
 if(dirty()||pending()||requests.dirty()){event.preventDefault();event.returnValue=true}
});
$('backup').onclick=()=>{
 const link=document.createElement('a');
 const url=URL.createObjectURL(new Blob([JSON.stringify(archive,null,2)],{type:'application/json'}));
 link.href=url;link.download='Языковы — архив '+new Date().toISOString().slice(0,10)+'.json';
 link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};

function lock(value){
 busy=value;
 $('file').disabled=$('proceed').disabled=$('cancel').disabled=value;
 modal.setAttribute('aria-busy',String(value));
}
function detail(...texts){$('summary').replaceChildren(...texts.map(s=>node('p',s)))}
function openModal(title,mode){
 staged=null;
 modal.dataset.mode=mode;
 $('notice').textContent='';
 $('file').value='';
 $('task').textContent=title;
 $('proceed').textContent='Опубликовать';
 $('drop').hidden=mode!=='upload';
 $('proceed').hidden=mode==='upload';
 detail();
 modal.showModal();
}
modal.oncancel=e=>{if(busy)e.preventDefault()};
modal.onclose=()=>{staged=null;$('file').value=''};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();

function compare(data){
 const review=node('div','','review');
 const titles=mode==='visibility'?keys:{...labels,...(isFamily()?{hidden:'Показ ветви'}:{})};
 for(const key of changes(data)){
  const part=node('section');part.append(node('strong',titles[key]||key));
  if(isPerson()&&Object.hasOwn(keys,key)){
   const mark=key==='extra'?'Показ зависит от настроек отдельных групп':key==='gallery'?'Снимки и сканы настраиваются отдельно':permissions.visible(key)?'Видно на сайте':'Скрыто на сайте';
   part.append(node('span',mark,'visibility-mark'));
  }
  const values=node('div','','values');
  for(const [label,entry] of [['Было',original[key]],['Станет',data[key]]]){
   const column=node('div'),body=node('div','','preview');
   column.append(node('small',label),body);
   preview(body,key,entry,keys,display,password);values.append(column);
  }
  part.append(values);review.append(part);
 }
 $('summary').append(review);
}
function validate(){
 if(!isPerson())return;
 if(!$('g').value){page('facts');$('g').focus();throw Error('Выберите пол.')}
 const seen=new Set();
 for(const [title,rows] of content.groups()){
  if(!title||!rows.length||rows.some(t=>!t)||seen.has(title)||['__proto__','constructor','prototype'].includes(title)){
   page('events');
   throw Error('Дайте каждой группе уникальное название и заполните пустые записи либо уберите их.');
  }
  seen.add(title);
 }
}
form.onsubmit=e=>{
 e.preventDefault();
 if(pending())return fail('Дождитесь окончания загрузки.');
 if(!dirty())return;
 try{
  validate();
  const input=row();
  let next,id=active;
  if(isPerson()){
   if(input.sections.some(s=>!s.title)){page('events');throw Error('Заполните заголовки разделов.')}
   next=editPerson(archive,input);id=active||next.nextId-1;
  }else if(isFamily()){
   if(!input.title){$('branchTitle').focus();throw Error('Укажите название ветви.')}
   next=branchChanges(input);id=branchId;branches(next,all);
  }else{
   next={...archive,visibility:input,updatedAt:new Date().toISOString()};
  }
  openModal('Проверить изменения','save');
  staged={next,id};
  detail(isPerson()?name(input):isFamily()?input.title:'Показ в общем дереве');
  compare(input);
 }catch(err){if(modal.open)modal.close();fail(err)}
};
$('resetBranch').onclick=()=>{
 if(!active||!discard())return;
 const custom=branchId.startsWith('custom-');
 const next=branchChanges(null,true);
 openModal(custom?'Удалить ветвь?':'Сбросить настройки?','save');
 detail($('heading').textContent,custom?'Ветвь исчезнет из перечня фамилий. Карточки людей останутся в архиве.':'Название, обложка, история и ручной подбор людей вернутся к исходному состоянию.');
 staged={next,id:custom?branches(next,all)[0]?.id||'':active};
};
$('upload').onclick=()=>{
 if(pending()||dirty()){
  status('Перед импортом дождитесь загрузки и сохраните или отмените правки.',true);
  $('status').scrollIntoView({block:'nearest'}); return;
 }
 openModal('Обновить из базы','upload');
 detail('Ручные правки сохранятся. Перед публикацией можно проверить число изменений.');
};
async function readFile(file){
 if(!file||busy)return;
 staged=null;$('notice').textContent='';$('proceed').hidden=true;
 lock(true);detail('Проверяем файл…');
 try{
  if(!/\.atdb$/i.test(file.name))throw new Error('Выберите файл с расширением .atdb');
  const {archive:next,added,updated,retained}=await importAtdb(archive,file,password,text=>detail(text));
  detail(file.name,'Новых записей — '+count(added)+'. Обновлений — '+count(updated)+'.',
    'Сохранено записей, отсутствующих в файле, — '+count(retained)+'.',
    added||updated?'Ручные правки останутся в дереве. Публикация изменит общий архив.':'Изменений нет.');
  if(added||updated){
   staged={next,id:active};$('proceed').hidden=false;
  }
 }catch(err){detail();$('notice').textContent=message(err)}
 finally{lock(false);$('file').value=''}
}
$('file').onchange=e=>readFile(e.target.files[0]);
const drop=$('drop');
for(const type of ['dragover','drop'])window.addEventListener(type,event=>{
 if(event.dataTransfer?.types.includes('Files'))event.preventDefault();
});
drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
drop.ondragleave=()=>drop.classList.remove('over');
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');readFile(e.dataTransfer.files[0])};
$('proceed').onclick=async()=>{
 if(busy||!password||!staged)return;
 const importing=modal.dataset.mode==='upload';
 const normal=$('proceed').textContent;
 $('proceed').textContent='Публикуем…';
 $('notice').textContent='';lock(true);
 try{
  const {next,id}=staged;
  await publish(next,password);
  setArchive(next);
  $('search').value='';
  show(mode,id,importing);
  status('Изменения опубликованы.');
  modal.close();
  $('status').scrollIntoView({block:'nearest'});
 }catch(err){$('notice').textContent=message(err)}
 finally{lock(false);$('proceed').textContent=normal}
};
const login=$('login'), field=$('password'), enter=$('enter');
async function enterEditor(candidate,restoring=false){
 enter.disabled=field.disabled=true;
 enter.textContent='Проверяем пароль…';
 if(restoring)status('Открываем редактор…');
 $('loginError').textContent='';
 try{
  const result=await openArchive(candidate);
  if(restoring&&candidate.session!==savedSession()?.session){
   location.reload();
   return;
  }
  setArchive(result.archive);
  password=result.credential;
  show(...fromPath(),true);
  if(!restoring)rememberSession(password);
  login.hidden=true;
  document.body.classList.remove('locked');
  $('modes').hidden=$('tools').hidden=$('workspace').hidden=$('editorBar').hidden=false;
  status('');
  requests.refresh();
 }catch(err){
  if(restoring&&err.expired)forgetSession(candidate);
  password='';status('');login.hidden=false;
  $('loginError').textContent=message(err,candidate);
 }finally{
  enter.disabled=field.disabled=false;
  enter.textContent='Войти';
  if(!login.hidden)field.focus();
 }
}
login.onsubmit=event=>{
 event.preventDefault();
 if(enter.disabled||!field.value)return;
 const candidate=field.value;
 field.value='';
 enterEditor(candidate);
};
function clearAccess(){
 clearPhotos();
 requests.clear();
 password='';field.value='';
 $('modes').hidden=$('tools').hidden=$('workspace').hidden=$('editorBar').hidden=true;
}
function closeEditor(){
 original=null;
 clearAccess();
 document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
 document.body.classList.add('locked');
}
$('logout').onclick=async()=>{
 if(busy||!discard())return;
 if(requests.dirty()&&!window.confirm('Выйти без отправки заявки? Черновик будет удалён.'))return;
 const credential=password;
 closeEditor();
 status('Выходим…');
 try{
  await endSession(credential);
  location.reload();
 }catch{
  status('Вход на устройстве сброшен. Сервер не подтвердил завершение сеанса. Проверьте соединение.',true);
  login.hidden=false;
 }
};
window.addEventListener('storage',event=>{
 if(event.key!==sessionKey&&event.key!==null)return;
 const current=savedSession();
 if(password?.session&&!current){
  closeEditor();
  location.reload();
 }else if(!password&&!enter.disabled&&current){
  login.hidden=true;
  enterEditor(current,true);
 }
});
window.addEventListener('pagehide',clearAccess);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
const stored=savedSession();
if(stored)enterEditor(stored,true);
else{login.hidden=false;field.focus()}
