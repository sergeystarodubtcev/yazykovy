import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initialize} from '../docs/family.mjs';
import {readAtdb} from '../docs/atdb.mjs';
import {importAtdb,importAtdbBytes} from '../docs/transport.mjs';
import {importDatabase} from '../scripts/repository.mjs';

// Только вымышленные данные. Нет обращений к серверу и хранилищу учётных данных.
function fixture(count=1,large=0){
 const dir=mkdtempSync(join(tmpdir(),'atdb-sync-test-'));
 const file=join(dir,'sample.db');
 try{
  const db=new DatabaseSync(file);
  try{
   db.exec([
    'CREATE TABLE Persons(id INTEGER PRIMARY KEY,sex INTEGER)',
    'CREATE TABLE Events(id INTEGER PRIMARY KEY)',
    'CREATE TABLE EventDetails(id INTEGER PRIMARY KEY,p_id INTEGER,e_id INTEGER,er_id INTEGER)',
    'CREATE TABLE ValuesStr(id INTEGER PRIMARY KEY,rec_table INTEGER,rec_id INTEGER,f_id INTEGER,vstr TEXT)',
    'CREATE TABLE ValuesLinks(id INTEGER PRIMARY KEY,rec_table INTEGER,rec_id INTEGER,f_id INTEGER,vlink_id INTEGER)',
    'CREATE TABLE ValuesDates(id INTEGER PRIMARY KEY,rec_table INTEGER,rec_id INTEGER,y INTEGER)',
    'CREATE TABLE Documents(id INTEGER PRIMARY KEY,preview BLOB)',
    'CREATE TABLE DocumentDetails(id INTEGER PRIMARY KEY,d_id INTEGER,rec_table INTEGER,rec_id INTEGER)',
    'INSERT INTO Persons VALUES (724,1),(726,1),(727,1)',
    "INSERT INTO ValuesStr VALUES (1,13,726,66,'Кирей'),(2,13,726,64,'Языков')",
    'INSERT INTO Events VALUES (1),(2)',
    'INSERT INTO EventDetails VALUES (1,724,1,1),(2,726,1,2),(3,727,2,1),(4,726,2,2)',
    'BEGIN'
   ].join(';'));
   const person=db.prepare('INSERT INTO Persons VALUES (?,1)');
   for(let i=1;i<=47;i++)person.run(i);
   const doc=db.prepare('INSERT INTO Documents VALUES (?,?)');
   const link=db.prepare('INSERT INTO DocumentDetails VALUES (NULL,?,13,?)');
   for(let i=1;i<=count;i++){
    const image=new Uint8Array(i<=large?2_300_000:6);
    image.set([255,216,255,i,255,217]);
    doc.run(i,image);
    link.run(i,726);
   }
   // Копия того же снимка в двух карточках и снимок без связей.
   doc.run(count+1,Uint8Array.of(255,216,255,1,255,217));
   link.run(count+1,726);
   link.run(count+1,727);
   doc.run(count+2,Uint8Array.of(255,216,255,200,255,217));
   db.exec('COMMIT');
  }finally{db.close()}
  return readFileSync(file);
 }finally{
  rmSync(file,{force:true});rmdirSync(dir);
 }
}

test('Сверка и повторный импорт не загружают снимки. Одна копия на несколько карточек',async t=>{
 const bytes=fixture(14),archive=initialize(await readAtdb(bytes));
 const requests=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const body=JSON.parse(options.body);
  assert.ok(url.endsWith('/api/photos'));
  assert.equal(options.redirect,'error');
  assert.ok(body.password&&!body.key);
  requests.push(body.images.length);
  const ids=body.images.map(({data})=>{
   assert.ok(!data.startsWith('data:'));
   return createHash('sha256').update(Buffer.from(data,'base64')).digest('hex');
  });
  return Response.json({ids});
 });
 const dry=await importDatabase(archive,bytes,true);
 assert.equal(dry.rows,50);
 assert.deepEqual(requests,[]);
 const progress=[];
 const {archive:next}=await importAtdb(archive,new File([bytes],'sample.atdb'),'test',s=>progress.push(s));
 assert.ok(progress.length);
 assert.equal(next.schema,2);
 assert.deepEqual(requests,[12,2]);
 const parent=next.base.find(p=>p.i===726),child=next.base.find(p=>p.i===727);
 assert.equal(parent.gallery.length,14);
 assert.equal(child.gallery[0].id,parent.gallery[0].id);
 assert.ok(parent.gallery.every(p=>p.imported&&p.caption));
 const repeat=await importAtdbBytes(next,bytes,{auth:{key:'test'}});
 assert.equal(repeat.updated,0);
 assert.deepEqual(requests,[12,2]);
});

test('Размер вместе с JSON и base64 не превышает 6 МБ. Ответ проверяется по порядку',async t=>{
 const bytes=fixture(3,2), archive=initialize(await readAtdb(bytes));
 const lengths=[];
 t.mock.method(globalThis,'fetch',async (_url,options)=>{
  const {images,key,password}=JSON.parse(options.body);
  assert.ok(key&&!password);
  lengths.push(Buffer.byteLength(options.body));
  const ids=images.map(({data})=>createHash('sha256').update(Buffer.from(data,'base64')).digest('hex'));
  return Response.json({ids:ids.reverse()});
 });
 await assert.rejects(importAtdbBytes(archive,bytes,{auth:{key:'test'}}),/подтвердить загрузку/);
 assert.equal(lengths.length,2);
 assert.ok(lengths.every(n=>n<=6_000_000));
 assert.ok(!archive.base.some(p=>p.gallery));
});

test('Файл с несовместимыми записями или большим числом пропусков отклоняется до отправки',async t=>{
 const bytes=fixture(), archive=initialize(await readAtdb(bytes));
 const network=t.mock.method(globalThis,'fetch',()=>{throw Error('Запросы запрещены')});
 const missing=structuredClone(archive);
 for(let i=100;i<122;i++)missing.base.push({i,g:1,p:[],s:[]});
 await assert.rejects(importAtdbBytes(missing,bytes,{auth:{key:'test'}}),/пропусков/);
 for(const p of archive.base)p.n='Другое имя';
 await assert.rejects(importAtdbBytes(archive,bytes,{auth:{key:'test'}}),/Нумерация/);
 assert.equal(network.mock.callCount(),0);
});

test('Изменение одной группы не мешает загрузке новых данных из других разделов',async()=>{
 const bytes=fixture(2);
 const fresh=initialize(await readAtdb(bytes));
 const expected=fresh.base.find(p=>p.i===726).extra;
 assert.ok(Object.keys(expected).length);
 const archive=structuredClone(fresh);
 archive.base.find(p=>p.i===726).extra={Служба:['В архиве']};
 archive.edits[726]={extra:{Служба:['Ручное уточнение']}};
 const result=await importAtdbBytes(archive,bytes,{checkOnly:true});
 assert.deepEqual(result.archive.edits[726].extra,{Служба:['Ручное уточнение'],...expected});
});
