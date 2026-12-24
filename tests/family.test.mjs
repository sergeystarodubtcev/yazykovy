import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {materialize,editPerson,mergeImport} from '../docs/family.mjs';
import server from '../server/service.mjs';
const before=JSON.parse(readFileSync(new URL('../docs/archive.json',import.meta.url)));
const alex=1000000001;
const find=(a,i)=>materialize(a).find(p=>p.i===i);
const rows=before.base.filter(p=>p.i<1000000000);
test('Импорт сохраняет добавленного вручную Александра и его единственного указанного родителя',()=>{
 const {archive,added,updated,retained}=mergeImport(before,rows);
 assert.deepEqual([added,updated,retained],[0,0,1]);
 assert.equal(find(archive,alex).a,14);
 assert.deepEqual(find(archive,alex).p,[652]);
 assert.deepEqual(find(archive,660).k,[661]);
});
test('Новый номер в десктопной базе не конфликтует с ручной записью',()=>{
 const newRows=rows.concat([{i:1384,n:'Пример',f:'Проверка',g:2,p:[661],s:[]}]);
 const {archive}=mergeImport(before,newRows);
 assert.deepEqual(find(archive,652).k,[661,alex]);
 assert.equal(find(archive,1384).a,15);
 assert.equal(find(archive,726).d,find(before,726).d+1);
});
test('Повторная запись Александра из базы привязывается к существующей карточке',()=>{
 const clone={...before.base.find(p=>p.i===alex),i:1384};
 const {archive}=mergeImport(before,rows.concat([clone]));
 assert.equal(archive.base.length,before.base.length);
 assert.equal(archive.aliases[1384],alex);
 assert.deepEqual(find(archive,652).k,[661,alex]);
});
test('Приоритет ручных правок и обновление прочих полей из Древа',()=>{
 const updated=editPerson(before,{i:652,l:'Исправленное место'});
 const fresh=rows.map(p=>p.i===652?{...p,l:'Старое место',j:'Новые данные'}:p);
 const result=find(mergeImport(updated,fresh).archive,652);
 assert.equal(result.l,'Исправленное место');assert.equal(result.j,'Новые данные');
});
test('Создание, изменение супругов и родителей отражается в обеих карточках',()=>{
 const x=editPerson(before,{i:0,n:'Пример',g:2,p:[alex]});
 const y=editPerson(x,{i:0,n:'Пример',g:1,s:[x.nextId-1]});
 assert.deepEqual(find(y,x.nextId-1).s,[y.nextId-1]);
 assert.deepEqual(find(y,alex).k,[x.nextId-1]);
 const z=editPerson(y,{i:x.nextId-1,s:[],p:[661]});
 assert.deepEqual(find(z,y.nextId-1).s,[]);
 assert.deepEqual(find(z,alex).k,[]);
});
test('Защита от цикла и загрузки чужой базы',()=>{
 assert.throws(()=>editPerson(before,{i:726,p:[alex]}),/предком/);
 assert.throws(()=>mergeImport(before,rows.filter(p=>p.i!==726)),/другое древо/);
});
test('Неавторизованные изменения отклоняются до сохранения',async()=>{
 const request=new Request('https://example.test/api/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 assert.equal((await server.fetch(request,{BUCKET:{}})).status,403);
});
