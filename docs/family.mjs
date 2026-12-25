// Source numbers belong to the .atdb file. Use a separate range for family additions.
export const FIRST_MANUAL=1_000_000_000;
export const visibilityFields={
 b:'Дата рождения',death:'Дата смерти',deathPlace:'Место смерти',c:'Век рождения',
 l:'Место рождения',j:'Занятие',m:'Девичья фамилия',bio:'Краткая биография',
 story:'История',portrait:'Портрет',gallery:'Альбом',sections:'Авторские разделы',
 scans:'Изображения из «Древа»',extra:'Дополнительные сведения'
};
export const defaultVisibility=Object.fromEntries(Object.keys(visibilityFields).map(k=>[k,!['b','death','deathPlace','bio','scans'].includes(k)]));
const words=['n','t','f','m','l','j','b','death','deathPlace','bio'];
const mediaFields=['portrait','gallery','story','sections','extra','hidden','published'];
const fields=['g',...words,'c','p','s',...mediaFields];
export const archiveFields=['i',...fields];
export const photoId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
function limited(v,max=500){
 check(typeof v==='string'&&v.length<=max&&!/[\x00-\x08\x0e-\x1f]/.test(v),'Некорректный текст или превышен лимит '+max+' символов');
 return v;
}
function list(a,max=200){
 check(Array.isArray(a)&&a.length<=max,'Проверьте список, максимум записей — '+max);return a;
}
function object(v){
 check(v&&typeof v==='object'&&!Array.isArray(v),'Неверный формат раздела');
 return Object.entries(v);
}
function label(t){
 const v=limited(t,120).trim();
 check(v&&!['__proto__','prototype','constructor'].includes(v),'Укажите название');return v;
}
function img(id){check(photoId(id),'Неизвестный формат фотографии');return id}
export function safeLink(v){
 if(typeof v!=='string'||v.length>3000||/[\x00-\x20\\]/.test(v))return '';
 if(/^#(?:p-\d+|family-[a-z0-9_-]+|families)$/.test(v))return v;
 try{const u=new URL(v);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password)return u.href}catch{}
 return '';
}
export const richTags=['p','h2','h3','blockquote','strong','em','u','s','ul','ol','li','a','br','sub','sup','hr'];
export function cleanRich(a,depth=0){
 check(depth<25,'Слишком много вложенных элементов в тексте');
 return list(a,6000).map(v=>{
  if(typeof v==='string')return limited(v,200000);
  const t=v?.t;
  if(t==='img')return {t,id:img(v.id),caption:limited(v.caption||'',1000),align:['left','right','wide'].includes(v.align)?v.align:'center'};
  check(richTags.includes(t),'Неизвестное форматирование текста');
  const r={t};
  if(t==='a'){r.href=safeLink(v.href);check(r.href,'Проверьте адрес ссылки')}
  if(['left','right','center','justify'].includes(v.align))r.align=v.align;
  if(t!=='br'&&t!=='hr')r.v=cleanRich(v.v||[],depth+1);
  return r;
 });
}
function visibilityKey(k){
 check(Object.hasOwn(visibilityFields,k)||typeof k==='string'&&k.startsWith('extra:')&&label(k.slice(6)),'Неизвестное поле видимости');
 return k;
}
function details(x,r){
 if(x.portrait)r.portrait=img(x.portrait);
 if(x.gallery&&list(x.gallery).length)r.gallery=x.gallery.map(g=>({
  id:img(g.id),caption:limited(g.caption||'',1000),...(g.imported?{imported:true}:{})
 }));
 if(x.story&&list(x.story,6000).length)r.story=cleanRich(x.story);
 if(x.sections&&list(x.sections,100).length)r.sections=x.sections.map(s=>({title:label(s.title),body:cleanRich(s.body)}));
 if(x.extra){
  const entries=object(x.extra);
  if(entries.length)r.extra=Object.fromEntries(list(entries).map(([k,lines])=>[label(k),list(lines,1000).map(s=>limited(s,10000))]));
 }
 for(const k of ['hidden','published'])if(x[k]&&list(x[k],250).length)r[k]=[...new Set(x[k].map(visibilityKey))];
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function check(ok,message){if(!ok)throw new Error(message)}
function number(i){check(Number.isSafeInteger(i)&&i>0&&i<2_000_000_000,'Некорректный номер записи');return i}
function ids(a){
 check(Array.isArray(a),'В списке родственников ошибка');
 return [...new Set(a.map(number))].sort((a,b)=>a-b);
}
function row(x){
 const r={i:number(x.i),g:Number(x.g)};
 check([1,2].includes(r.g),'Проверьте пол в записи № '+x.i);
 for(const k of words){
  const a=x[k];
  if(a==null||a==='')continue;
  check(typeof a==='string'&&a.length<=(k==='bio'?100000:500)&&!/[\x00-\x08\x0e-\x1f]/.test(a),'Проверьте текст записи № '+x.i);
  if(a.trim())r[k]=a.trim();
 }
 if(x.c){
  r.c=Number(x.c);
  check(Number.isInteger(r.c)&&r.c>0&&r.c<=21,'Нужен век рождения от I до XXI');
 }
 details(x,r);
 r.p=ids(x.p||[]); r.s=ids(x.s||[]);
 check(r.p.length<=2,'Можно указать не больше двух родителей');
 check(!r.p.includes(x.i)&&!r.s.includes(x.i),'Нельзя выбрать себя в качестве родственника');
 return r;
}
function index(a){
 check(a.version===1&&Array.isArray(a.base)&&a.nextId>=FIRST_MANUAL&&a.edits&&a.aliases,'Неизвестный формат архива');
 const m=new Map();
 for(const x of a.base){
  check(!m.has(x.i)&&x.i<a.nextId,'Повторный или неверный номер записи № '+x.i);
  const rec=row({...x,...a.edits[x.i],i:x.i});
  m.set(x.i,{...rec,k:[]});
 }
 for(const v of m.values()){
  for(const i of v.p){
   check(m.has(i),'Нет родителя № '+i);
   check(!v.s.includes(i),'Родитель не может быть супругом');
   m.get(i).k.push(v.i);
  }
  for(const i of v.s)check(m.get(i)?.s.includes(v.i),'Несогласованная запись о браке № '+v.i+' и № '+i);
 }
 const done=new Set(),pending=new Set();
 function visit(id){
  if(done.has(id))return;
  check(!pending.has(id),'Человек не может быть собственным предком. Проверьте запись № '+id);
  check(pending.size<128,'Слишком много уровней родства');
  pending.add(id);m.get(id).p.forEach(visit);pending.delete(id);done.add(id);
 }
 for(const id of m.keys())visit(id);
 check(m.has(726),'В файле нет корневой записи Кирея Языкова');
 return m;
}
export function materialize(a){
 const m=index(a);
 const queue=[726];m.get(726).a=1;
 for(const i of queue){
  const v=m.get(i);
  for(const child of v.k){
   const t=m.get(child);
   if(!t.a){t.a=v.a+1;queue.push(child)}
  }
 }
 for(const id of queue.reverse()){
  const x=m.get(id);
  x.d=x.k.reduce((n,k)=>n+1+(m.get(k).d||0),0);
 }
 const groups=new Map();
 for(const v of m.values()){
  const key=[v.n,v.t,v.f,v.m].filter(Boolean).join(' ');
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(v);
 }
 for(const list of groups.values())if(list.length>1)list.forEach((v,j)=>{v.u=j+1;v.r=list.length});
 return Array.from(m.values());
}
function patch(a,base,before,after){
 const delta={...a.edits[before.i]};
 for(const k of fields){
  if(same(before[k],after[k]))continue;
  if(same(base[k],after[k]))delete delta[k];else delta[k]=after[k]??null;
 }
 if(Object.keys(delta).length)a.edits[before.i]=delta;
 else delete a.edits[before.i];
}
export function editPerson(a,fieldsIn){
 const next=structuredClone(a),m=index(a);
 const i=fieldsIn.i?number(fieldsIn.i):next.nextId++;
 const existing=m.get(i);
 check(existing||!fieldsIn.i,'Запись не найдена');
 const after=row({...existing,...fieldsIn,i});
 check(after.n||after.f||after.m||existing,'Укажите имя или фамилию');
 const bases=new Map(next.base.map(v=>[v.i,v]));
 if(existing)patch(next,bases.get(i),existing,after);
 else next.base.push(after);
 const old=existing?.s||[];
 for(const mate of new Set([...old,...after.s])){
  const v=m.get(mate);
  check(v,'Супруг не найден');
  const s=v.s.filter(j=>j!==i);
  if(after.s.includes(mate))s.push(i);
  patch(next,bases.get(mate),v,{...v,s:ids(s)});
 }
 next.updatedAt=new Date().toISOString();
 index(next);
 return next;
}
const normalized=x=>String(x||'').trim().toLowerCase().replaceAll('ё','е');
const key=x=>[x.g,x.f||x.m,x.n,x.t].map(normalized).join('|');
export function mergeImport(a,rows){
 check(Array.isArray(rows)&&rows.length>0,'В файле нет персон');
 const next=structuredClone(a),m=index(a);
 const incoming=new Map();
 for(const x of rows){
  check(x.i<FIRST_MANUAL&&!incoming.has(x.i),'В файле повторяются номера или используются служебные номера');
  incoming.set(x.i,row(x));
 }
 const root=incoming.get(726);
 check(root&&normalized(root.n)==='кирей'&&normalized(root.f)==='языков'&&[724,727].every(i=>incoming.get(i)?.p.includes(726)),'Это другое древо. Нужна обновлённая база Языковых с исходной нумерацией.');
 const old=new Map(a.base.map(x=>[x.i,x]));
 const shared=[...incoming.values()].filter(x=>old.has(x.i));
 check(shared.length>=Math.min(50,old.size-1)&&shared.filter(x=>key(old.get(x.i))===key(x)).length>=shared.length*.75,'Нумерация не совпадает с этой родословной. Импорт остановлен.');
 const mapId=i=>next.aliases[i]??i;
 const manual=[...m.values()].filter(x=>x.i>=FIRST_MANUAL);
 const used=new Set(Object.values(next.aliases));
 // Reconcile additions from the editor when later recorded in the desktop file.
 for(const x of incoming.values()){
  if(old.has(x.i)||next.aliases[x.i]||!x.n||!(x.f||x.m))continue;
  const matches=manual.filter(v=>!used.has(v.i)&&key(v)===key(x)&&x.p.some(j=>v.p.includes(mapId(j))));
  if(matches.length===1){next.aliases[x.i]=matches[0].i;used.add(matches[0].i)}
 }
 let added=0,updated=0;
 const combined=new Map(next.base.map(x=>[x.i,x]));
 const seen=new Set();
 for(const x of incoming.values()){
  const i=mapId(x.i);
  check(!seen.has(i),'Дублирующиеся идентификаторы');seen.add(i);
  const oldRow=old.get(i);
  const v=row({...x,i,p:x.p.map(mapId),s:x.s.map(mapId)});
  if(!oldRow)added++;
  else if(i>=FIRST_MANUAL){
   for(const k of [...words,'c',...mediaFields])if(k!=='gallery'&&oldRow[k])v[k]=oldRow[k];
   if(oldRow.gallery)v.gallery=[...oldRow.gallery,...(v.gallery||[]).filter(g=>!oldRow.gallery.some(h=>h.id===g.id))];
   v.p=ids([...oldRow.p,...v.p]);v.s=ids([...oldRow.s,...v.s]);
  }
  // A new scan should appear even when an existing album has manual captions.
  const edit=next.edits[i];
  if(edit&&Object.hasOwn(edit,'gallery')&&v.gallery){
   const known=new Set([...(oldRow?.gallery||[]),...(edit.gallery||[])].map(g=>g.id));
   const fresh=v.gallery.filter(g=>g.imported&&!known.has(g.id));
   if(fresh.length)edit.gallery=[...(edit.gallery||[]),...fresh];
  }
  if(oldRow&&!same(row(oldRow),row(v)))updated++;
  combined.set(i,row(v));
 }
 const retained=[...old.keys()].filter(i=>!seen.has(i)).length;
 // Keep absent people. Changes to spouses made by the editor take priority on both sides.
 for(const v of combined.values()){
  for(const j of v.s){
   const other=combined.get(j);
   check(other,'В файле отсутствует супруг № '+j);
   if(!other.s.includes(v.i))other.s=ids([...other.s,v.i]);
  }
 }
 for(const x of combined.values()){
  const fixed=next.edits[x.i]?.s;
  if(!fixed)continue;
  for(const j of x.s.filter(j=>!fixed.includes(j))){
   const other=combined.get(j);
   const sv=next.edits[j]?.s??other.s;
   if(sv.includes(x.i))next.edits[j]={...next.edits[j],s:sv.filter(i=>i!==x.i)};
  }
 }
 next.base=[...combined.values()].sort((a,b)=>a.i-b.i);
 next.updatedAt=new Date().toISOString();
 index(next);
 return {archive:next,added,updated,retained};
}
export function initialize(rows){
 const a={version:1,nextId:FIRST_MANUAL+2,base:rows.map(row).sort((a,b)=>a.i-b.i),edits:{},aliases:{},updatedAt:new Date().toISOString()};
 index(a);return a;
}

// Russian family names are grouped by their masculine and feminine forms.
// Originals (including maiden names) remain unchanged on people's cards.
const keyFamilies={
 'языков':['yazykovy','Языковы'],'грезнев':['greznevy','Грезневы и Грязневы'],
 'невзоров':['nevzorovy','Невзоровы'],'стародубцев':['starodubtsevy','Стародубцевы']
};
function stem(name){
 const v=normalized(name).replace(/(ов|ев|ин|ын)а$/,'$1').replace(/([сц]к)(ая|ой)$/,'$1ий');
 return v==='грязнев'?'грезнев':v;
}
function familyName(name){
 const v=name.replace(/(ов|ев|ин|ын)а?$/i,'$1ы').replace(/([сц]к)(ий|ая|ой)$/i,'$1ие');
 return ({'Тельной':'Тельные','Черная':'Черные','Краденая':'Краденые','Богатая':'Богатые','Юловая':'Юловые'})[v]||v;
}
function familyId(s){
 // Reversible, stable URL component, including rare names and hyphens.
 return 'f-'+Array.from(s,c=>c.codePointAt(0).toString(36)).join('-');
}
function branchConfig(a){
 return Object.fromEntries(object(a.branches||{}).map(([id,b])=>{
  check(/^[a-z0-9][a-z0-9_-]{0,299}$/.test(id)&&!['constructor','prototype'].includes(id),'Проверьте адрес ветви');
  object(b);
  const rec={};
  if(b.title)rec.title=label(b.title);
  if(b.surnames)rec.surnames=list(b.surnames).map(label);
  if(b.include)rec.include=ids(b.include);
  if(b.roots?.length)rec.roots=ids(b.roots);
  if(b.cover)rec.cover=img(b.cover);
  if(b.body)rec.body=cleanRich(b.body);
  for(const k of ['hidden','pinned'])if(k in b)rec[k]=!!b[k];
  return [id,rec];
 }));
}
export function branches(a,people=materialize(a)){
 const overrides=branchConfig(a),groups=new Map(),byName=new Map(),byId=new Map();
 for(const p of people){
  byId.set(p.i,p);
  for(const name of new Set([p.f,p.m].filter(Boolean))){
   const s=stem(name),fixed=Object.hasOwn(keyFamilies,s)?keyFamilies[s]:null;
   const id=fixed?.[0]||familyId(s);
   if(!groups.has(id))groups.set(id,{title:fixed?.[1]||familyName(name),surnames:[],pinned:!!fixed});
   const names=groups.get(id).surnames;
   if(!names.includes(name))names.push(name);
   if(!byName.has(s))byName.set(s,new Set());
   byName.get(s).add(p.i);
  }
 }
 for(const [id,b] of Object.entries(overrides))if(!groups.has(id)&&b.title)groups.set(id,{});
 const families=[];
 for(const [id,auto] of groups){
  const b={id,surnames:[],include:[],body:[],hidden:false,pinned:false,cover:'',...auto,...overrides[id]};
  const roots=(b.roots||[]).filter(i=>byId.has(i));
  const members=new Set([...roots,...b.include.filter(i=>byId.has(i))]);
  for(const n of b.surnames)for(const i of byName.get(stem(n))||[])members.add(i);
  b.members=[...members];
  b.roots=roots.length?roots:b.members.filter(i=>{
   const p=byId.get(i);
   return !p.p.some(j=>members.has(j))&&p.k?.some(j=>members.has(j));
  });
  families.push(b);
 }
 return families.sort((x,y)=>Number(y.pinned)-Number(x.pinned)||y.members.length-x.members.length||x.title.localeCompare(y.title,'ru'));
}
export function publicArchive(a){
 const visibility={...defaultVisibility};
 for(const [k,v] of object(a.visibility||{})){
  check(typeof v==='boolean','Проверьте настройку видимости');
  visibility[visibilityKey(k)]=v;
 }
 const base=materialize(a).map(person=>{
  const r=row(person);
  const visible=k=>!person.hidden?.includes(k)&&(person.published?.includes(k)||visibility[k]===true);
  delete r.hidden;delete r.published;
  for(const k of Object.keys(visibilityFields))if(k!=='gallery'&&!visible(k))delete r[k];
  if(r.gallery){
   r.gallery=r.gallery.filter(g=>visible(g.imported?'scans':'gallery'));
   if(!r.gallery.length)delete r.gallery;
  }
  if(r.extra){
   for(const k of Object.keys(r.extra))if(!visible('extra:'+k))delete r.extra[k];
   if(!Object.keys(r.extra).length)delete r.extra;
  }
  return r;
 });
 const config=branchConfig(a);
 for(const [id,b] of Object.entries(config))if(b.hidden)config[id]={hidden:true};
 // Never send originals or edit history in the reader's response.
 return {version:1,nextId:a.nextId,base,edits:{},aliases:{},updatedAt:a.updatedAt,branches:config};
}
export function referencedPhotos(a){
 const photos=new Set();
 const walk=nodes=>{for(const n of nodes||[])if(n.t==='img')photos.add(n.id);else if(n.v)walk(n.v)};
 for(const p of a.base){
  if(p.portrait)photos.add(p.portrait);
  for(const g of p.gallery||[])photos.add(g.id);
  for(const s of p.sections||[])walk(s.body);
  walk(p.story);
 }
 for(const b of Object.values(a.branches||{})){if(b.cover)photos.add(b.cover);walk(b.body)}
 return photos;
}
