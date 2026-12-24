// Source numbers belong to the .atdb file. Use a separate range for family additions.
export const FIRST_MANUAL=1_000_000_000;
const words=['n','t','f','m','l','j'];
const fields=['g',...words,'c','p','s'];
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
  check(typeof a==='string'&&a.length<=500&&!/[\x00-\x08\x0e-\x1f]/.test(a),'Проверьте текст записи № '+x.i);
  if(a.trim())r[k]=a.trim();
 }
 if(x.c){
  r.c=Number(x.c);
  check(Number.isInteger(r.c)&&r.c>0&&r.c<=21,'Нужен век рождения от I до XXI');
 }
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
   for(const k of words.concat('c'))if(oldRow[k])v[k]=oldRow[k];
   v.p=ids([...oldRow.p,...v.p]);v.s=ids([...oldRow.s,...v.s]);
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
