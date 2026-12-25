import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,pbkdf2Sync} from 'node:crypto';
import {fixture} from './fixture.mjs';
import {publicArchive,materialize,editPerson,mergeImport,branches,referencedPhotos} from '../docs/family.mjs';
import {renderRich} from '../docs/rich.mjs';
import server from '../server/service.mjs';

const find=(a,i=724)=>materialize(a).find(p=>p.i===i);
const photo='a'.repeat(64),scan='b'.repeat(64),newScan='c'.repeat(64);
const story=[{t:'h2',v:['История']},{t:'p',v:[{t:'a',href:'#p-726',v:['Автор']}]},{t:'img',caption:'Снимок',align:'left',id:photo}];
test('Фамилии объединяют написания, девичью фамилию и ручной выбор, скрытые ветви не публикуются',()=>{
 let a=editPerson(fixture(),{i:701,f:'Грезнев'});
 a=editPerson(a,{i:702,f:'Невзорова',m:'Грязнева'});
 a.branches={'custom-1':{title:'Одна ветвь',surnames:['Невзоров'],include:[727],roots:[724]},yazykovy:{hidden:true,title:'Черновик',body:story,cover:photo}};
 const pub=publicArchive(a);
 const b=branches(pub);
 assert.deepEqual(b.find(x=>x.id==='greznevy').members,[701,702]);
 assert.deepEqual(b.find(x=>x.id==='custom-1').roots,[724]);
 assert.deepEqual(b.find(x=>x.id==='custom-1').members.sort(),[702,724,727]);
 assert.equal(b.find(x=>x.id==='yazykovy').hidden,true);
 assert.ok(!JSON.stringify(pub).includes('Черновик'));
 assert.equal(referencedPhotos(pub).size,0);
});
test('Закрытые сведения и история изменений не передаются посетителям',()=>{
 let a=fixture();
 Object.assign(a.base.find(p=>p.i===724),{b:'01.01.1821',bio:'Приватное описание',extra:{Брак:['Частное']},gallery:[{id:scan,imported:true}]});
 a=editPerson(a,{i:724,b:'02.01.1821',gallery:[{id:photo},{id:scan,imported:true}],hidden:['l','story'],published:['bio'],l:'Скрытое место',story});
 const pub=publicArchive(a),p=find(pub);
 assert.deepEqual(pub.edits,{});
 for(const v of ['1821','Скрытое место','Частное',scan,'История'])assert.ok(!JSON.stringify(pub).includes(v));
 assert.equal(p.bio,'Приватное описание');
 assert.equal(p.gallery.length,1);assert.deepEqual([...referencedPhotos(pub)],[photo]);
 a.visibility={scans:true,gallery:false,b:true,'extra:Брак':true};
 const q=find(publicArchive(a));
 assert.equal(q.b,'02.01.1821');assert.equal(q.gallery[0].id,scan);assert.deepEqual(q.extra.Брак,['Частное']);
});
test('Повторный импорт сохраняет удаление скана, добавляет новый и сохраняет тексты редактора',()=>{
 let a=fixture();
 a.base.find(p=>p.i===724).gallery=[{id:scan,imported:true,caption:'Было'}];
 a=editPerson(a,{i:724,sections:[{title:'Документы',body:story}],gallery:[{id:photo,caption:'Моё фото'}],hidden:['b'],story});
 const input=a.base.filter(p=>p.i<1e9).map(p=>p.i!==724?p:{...p,gallery:[...p.gallery,{id:newScan,imported:true}],death:'1849'});
 const result=mergeImport(a,input).archive;
 const person=find(result);
 assert.deepEqual(person.story,story);
 assert.deepEqual(person.gallery.map(p=>p.id),[photo,newScan]);
 assert.equal(person.sections[0].title,'Документы');
 assert.equal(person.death,'1849');
 assert.equal(mergeImport(result,input).updated,0);
});
test('Безопасное представление статей допускает только известные элементы и ссылки',()=>{
 assert.match(renderRich(story),/href="#p-726"/);
 assert.match(renderRich(['<script>']),/&lt;script&gt;/);
 assert.throws(()=>renderRich([{t:'script',v:[]}]));
 assert.throws(()=>renderRich([{t:'a',href:'javascript:alert(1)'}]));
 assert.throws(()=>renderRich([{t:'img',id:'https://example.org'}]));
 assert.doesNotMatch(renderRich(story,true),/ src=/);
});
test('Файлы закрыты до публикации и сразу после снятия. Архив защищён от перезаписи старой вкладкой',async()=>{
 const salt='demo',password=randomBytes(12).toString('hex');
 const digest=pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
 const initial={...fixture(1369),schema:2};
 const values=new Map([['access',JSON.stringify({salt,digest})],['family-v2',JSON.stringify(initial)]]);
 const etag=s=>createHash('sha256').update(s).digest('hex');
 const BUCKET={
  async head(k){return values.has(k)?{etag:etag(values.get(k))}:null},
  async get(k){
   if(!values.has(k))return null;
   const val=values.get(k);
   return {etag:etag(val),json:async()=>JSON.parse(val),text:async()=>val,arrayBuffer:async()=>val};
  },
  async put(k,v){values.set(k,v);return {etag:etag(v)}},
  async delete(k){values.delete(k)}
 };
 const call=(path,body)=>server.fetch(new Request('https://example.test/api/'+path,body?
  {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),{BUCKET});
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
 const upload=await call('photos',{password,images:[{data:image.toString('base64')}]});
 const {ids:[id]}=await upload.json();
 assert.equal(id,etag(image));
 assert.equal((await call('photo/'+id)).status,404);
 assert.equal((await call('photo',{id,password})).status,200);
 const snapshot=await (await call('login',{password})).json();
 const next=editPerson(snapshot.archive,{i:724,portrait:id});
 const publish=await call('save',{sha:snapshot.sha,archive:next,password});
 assert.equal(publish.status,200);
 const read=await call('photo/'+id);
 assert.equal(read.status,200);
 assert.equal(read.headers.get('Content-Type'),'image/png');
 assert.equal((await call('save',{sha:snapshot.sha,archive:initial,password})).status,409);
 const {sha}=await publish.json();
 assert.equal((await call('save',{sha,archive:{...next,visibility:{portrait:false}},password})).status,200);
 assert.equal((await call('photo/'+id)).status,404);
});
