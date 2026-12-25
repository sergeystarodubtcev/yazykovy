import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync,randomBytes,randomUUID} from 'node:crypto';
import server from '../server/service.mjs';
import {fixture} from './fixture.mjs';

// Только локальные вызовы server.fetch. У каждого теста свой архив и новые ключи.
function setup(){
 const password=randomBytes(12).toString('hex'),salt=randomBytes(16).toString('hex');
 const digest=pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
 const key=randomBytes(32).toString('hex');
 const SYNC_HASH=createHash('sha256').update(key).digest('hex');
 const data=new Map(),archiveWrites=[];
 let revision=0,gate,conflicts=0;
 // Синхронизируем две записи с одной старой версией. Обычный Promise.all
 // без барьера может их сериализовать из-за разного времени авторизации.
 function raceNextWrites(){gate={}}
 function set(k,body){
  const value={key:k,etag:String(++revision),uploaded:new Date(),body};
  data.set(k,value);
  return value;
 }
 set('access',JSON.stringify({salt,digest}));
 set('family-v2',JSON.stringify({...fixture(),schema:2}));
 const protectedKeys=k=>k==='archive'||k==='family-v2'||k.startsWith('versions/');
 const metadata=({key,etag,uploaded})=>({key,etag,uploaded});
 const BUCKET={
  async head(k){return data.has(k)?metadata(data.get(k)):null},
  async get(k){
   const item=data.get(k);
   if(!item)return null;
   // Не возвращаем ссылку на изменяемый объект в хранилище.
   return {...metadata(item),json:async()=>JSON.parse(item.body),text:async()=>item.body};
  },
  async put(k,body,{onlyIf}={}){
   if(protectedKeys(k))archiveWrites.push(k);
   if(gate&&onlyIf&&!protectedKeys(k)){
    if(gate.release){
     gate.release();
     gate=undefined;
    }else{
     await new Promise(resolve=>{
      const timer=setTimeout(resolve,2000);
      gate.release=()=>{clearTimeout(timer);resolve()};
     });
    }
   }
   const current=data.get(k);
   if((onlyIf?.etagDoesNotMatch==='*'&&current)||
      (onlyIf?.etagMatches!==undefined&&current?.etag!==onlyIf.etagMatches)){
    conflicts++;
    return null;
   }
   return metadata(set(k,body));
  },
  async delete(keys){
   for(const k of [keys].flat()){
    if(protectedKeys(k))archiveWrites.push(k);
    data.delete(k);
   }
  },
  async list({prefix='',cursor='',limit=1000}={}){
   const matches=[...data.keys()].filter(k=>k.startsWith(prefix)&&k>cursor).sort();
   const keys=matches.slice(0,limit);
   return {objects:keys.map(k=>metadata(data.get(k))),truncated:matches.length>limit,cursor:keys.at(-1)};
  }
 };
 async function call(path,body,origin='https://example.test'){
  const headers={'Content-Type':'application/json'};
  if(origin)headers.Origin=origin;
  const request=new Request('https://example.test/api/'+path,{
   method:body===undefined?'GET':'POST',headers,body:JSON.stringify(body)
  });
  const response=await server.fetch(request,{BUCKET,SYNC_HASH});
  return {status:response.status,body:await response.json()};
 }
 async function ok(path,payload){
  const result=await call(path,payload);
  assert.equal(result.status,200,path);
  return result.body;
 }
 const submit=(id,text,context='')=>ok('feedback',{password,id,text,context});
 const status=id=>ok('feedback-status',{password,id});
 const inbox=()=>ok('feedback-inbox',{key});
 const receive=ids=>ok('feedback-receive',{key,ids});
 const archive=()=>ok('archive');
 return {key,password,call,ok,submit,status,inbox,receive,archive,archiveWrites,data,set,
  raceNextWrites,conflicts:()=>conflicts};
}

function receipt(payload,id,received=false){
 assert.deepEqual(Object.keys(payload).sort(),['createdAt','id','receivedAt']);
 assert.equal(payload.id,id);
 assert.equal(typeof payload.createdAt,'string');
 assert.ok(Number.isFinite(Date.parse(payload.createdAt)));
 if(received){
  assert.equal(typeof payload.receivedAt,'string');
  assert.ok(Date.parse(payload.receivedAt)>=Date.parse(payload.createdAt));
 }else assert.equal(payload.receivedAt,null);
}

test('Заявка выдаёт только квитанцию. Повтор не меняет время и не создаёт дубликат',async()=>{
 const {submit,call,password,inbox,status}=setup();
 const id=randomUUID(),text='Поправить описание',context='#123';
 const first=await submit(id,'  '+text+'\n',context);
 receipt(first,id);
 assert.deepEqual(await submit(id,text,context),first);
 assert.deepEqual(await status(id),first);
 for(const change of [{text:'Другая запись'},{context:'#visibility'}]){
  const conflict=await call('feedback',{password,id,text,context,...change});
  assert.equal(conflict.status,409);
 }
 assert.deepEqual(await inbox(),{total:1,items:[{id,createdAt:first.createdAt,text,context}]});
 assert.equal((await call('feedback-status',{password,id:randomUUID()})).status,404);
});

test('Очередь идёт по времени, подтверждение касается только выбранных заявок',async()=>{
 const {submit,status,inbox,receive}=setup();
 // Обратный порядок идентификаторов проверяет сортировку по времени.
 const a='ffffffff-ffff-4fff-8fff-ffffffffffff',b='00000000-0000-4000-8000-000000000001';
 const first=await submit(a,'А','#family-test_id-2');
 const second=await submit(b,'Б','#visibility');
 const before=await inbox();
 assert.deepEqual(before.items.map(x=>x.id),[a,b]);
 assert.equal(before.total,2);
 assert.deepEqual(await receive([a,randomUUID()]),{received:1});
 const received=await status(a);
 receipt(received,a,true);
 assert.equal(received.createdAt,first.createdAt);
 assert.deepEqual(await status(b),second);
 assert.deepEqual(await inbox(),{total:1,items:[before.items[1]]});
 // Повтор возможен и после потери сетевого ответа на подтверждение.
 assert.deepEqual(await receive([a]),{received:0});
 assert.deepEqual(await status(a),received);
 assert.deepEqual(await submit(a,'А','#family-test_id-2'),received);
 assert.deepEqual(await inbox(),{total:1,items:[before.items[1]]});
});

test('Чужой Origin, пароль вместо ключа и запросы без авторизации не дают доступа',async()=>{
 const {call,submit,key,password,inbox}=setup();
 const id=randomUUID(),text='Закрытое сообщение';
 await submit(id,text);
 for(const [path,payload] of [
  ['feedback',{id,password,text,context:''}],['feedback-status',{password,id}],
  ['feedback-inbox',{key}],['feedback-receive',{key,ids:[id]}]
 ]){
  const other=await call(path,payload,'https://other.test');
  assert.equal(other.status,403);
  assert.ok(!JSON.stringify(other.body).includes(text));
  assert.equal((await call(path)).status,404);
 }
 for(const [path,payload] of [
  ['feedback-inbox',{}],['feedback-inbox',{password}],['feedback-inbox',{key:'wrong'}],
  ['feedback-receive',{ids:[id]}],['feedback-receive',{password,ids:[id]}],
  ['feedback-receive',{key:'wrong',ids:[id]}],
  ['feedback-status',{id}],['feedback-status',{id,key}],
  ['feedback',{id:randomUUID(),text,context:''}]
 ]){
  const denied=await call(path,payload,'');
  assert.ok([401,403].includes(denied.status),path);
  assert.ok(!JSON.stringify(denied.body).includes(text));
 }
 assert.equal((await inbox()).total,1);
});

test('Текст ограничен после обрезки пробелов. Проверяются типы, контекст, UUID и лишние поля',async()=>{
 const {call,submit,password,key,inbox}=setup();
 const id=randomUUID(),base={password,id,text:'Текст',context:''};
 for(const changes of [
  {text:' \t\n '},{text:'а'.repeat(3001)},{text:null},{text:['текст']},{text:42},
  {text:'Проверка\0поля'},{text:'Не передавать '+password},
  {context:123},{context:'#family-'},{context:'#abc'},{context:'https://other.test'},
  {context:'#family-ветвь'},{context:'#1/2'},
  {id:'некорректный'},{id:'abcdefab-cdef-4abc-8123-abcdefabcdef'.toUpperCase()},
  {id:'abcdefab-cdef-1abc-8123-abcdefabcdef'},{id:'abcdefab-cdef-4abc-0123-abcdefabcdef'},
  {receivedAt:'x'},{archive:{}}
 ]){
  const result=await call('feedback',{...base,...changes});
  assert.ok([400,413,422].includes(result.status),'Недопустимое поле '+Object.keys(changes)[0]);
 }
 assert.deepEqual(await inbox(),{total:0,items:[]});
 const text='я'.repeat(3000);
 await submit(id,' '+text+' ');
 for(const [path,payload] of [
  ['feedback-status',{password,id,text:'посторонний текст'}],
  ['feedback-inbox',{key,archive:{}}],['feedback-receive',{key,ids:[id],text:'x'}],
  ['feedback-receive',{key,ids:[id,'не UUID']}],['feedback-receive',{key,ids:id}]
 ]){
  const result=await call(path,payload);
  assert.ok([400,422].includes(result.status),path);
 }
 const queue=await inbox();
 assert.equal(queue.total,1);
 assert.equal(queue.items[0].text,text);
});

test('Одновременная отправка, повтор и получение не меняют архив и не теряют новые заявки',async()=>{
 const {submit,status,receive,inbox,archive,archiveWrites,password,ok,raceNextWrites,conflicts}=setup();
 const prior=await archive();
 const a=randomUUID(),b=randomUUID(),c=randomUUID();
 const secret='Непубличная поправка '+randomUUID();
 await submit(a,secret);
 raceNextWrites();
 const [ack,p,q,r]=await Promise.all([
  receive([a]),submit(b,secret+' 2','#123'),submit(b,secret+' 2','#123'),submit(c,secret+' 3')
 ]);
 assert.ok(conflicts()>0,'Хранилище отклонило хотя бы одну запись с устаревшей версией');
 assert.deepEqual(ack,{received:1});
 assert.deepEqual(p,q);
 receipt(r,c);
 receipt(await status(a),a,true);
 const queue=await inbox();
 assert.equal(queue.total,2);
 assert.deepEqual(queue.items.map(v=>v.id).sort(),[b,c].sort());
 const after=await archive();
 assert.deepEqual(after,prior);
 assert.ok(!JSON.stringify(after).includes(secret));
 assert.ok(!JSON.stringify(await ok('login',{password})).includes(secret));
 assert.deepEqual(archiveWrites,[]);
});

test('История доступна всем вошедшим редакторам, ответ отправляет только владелец',async()=>{
 const {submit,call,ok,key,password,receive,archive,archiveWrites}=setup();
 const id=randomUUID(),text='Исправить источник',context='#123';
 const first=await submit(id,text,context);
 const report={id,text:'Источник исправлен',links:[{label:'Посмотреть',hash:'#stories-nevzorovy'}]};
 for(const [path,payload] of [
  ['feedback-history',{password}],['feedback-report',{key,...report}],['feedback-read',{password,ids:[id]}]
 ]){
  assert.equal((await call(path)).status,404);
  assert.equal((await call(path,payload,'https://other.example')).status,403);
  assert.equal((await call(path,{})).status,path==='feedback-report'?403:401);
 }
 const history=()=>ok('feedback-history',{password});
 assert.deepEqual(await history(),{items:[{...first,text,context,reply:null}],unread:0});
 assert.equal((await call('feedback-report',{key,...report})).status,404);
 await receive([id]);
 const saved=await history();
 assert.equal(saved.items[0].text,text);
 assert.ok(saved.items[0].receivedAt);
 assert.equal((await call('feedback-report',{password,...report})).status,403);
 for(const hash of ['https://outside.test','javascript:alert(1)','#stories/../private','#<bad>']){
  assert.equal((await call('feedback-report',{key,...report,links:[{hash,label:'текст'}]})).status,422);
 }
 const result=await ok('feedback-report',{key,...report});
 assert.equal(result.unread,1);
 assert.equal(result.item.reply.readAt,null);
 assert.deepEqual(result.item.reply.links,report.links);
 assert.deepEqual((await history()).items,[result.item]);
 assert.equal((await history()).unread,1);
 assert.equal((await ok('feedback-read',{password,ids:[id]})).unread,0);
 const retry=await ok('feedback-report',{key,...report});
 assert.equal(retry.unread,0);
 assert.ok(retry.item.reply.readAt);
 assert.equal(retry.item.reply.createdAt,result.item.reply.createdAt);
 assert.equal((await call('feedback-report',{key,...report,text:'Замена ответа'})).status,409);
 assert.equal((await call('feedback-report',{key,...report,restoreText:'Замена заявки'})).status,409);
 for(const snapshot of [await archive(),await ok('login',{password})]){
  assert.ok(!JSON.stringify(snapshot).includes(text));
  assert.ok(!JSON.stringify(snapshot).includes(report.text));
 }
 assert.deepEqual(archiveWrites,[]);
});

test('Старые квитанции восстанавливаются по их номеру без повторной постановки в очередь',async()=>{
 const {set,ok,key,password,inbox,raceNextWrites}=setup();
 const ids=[randomUUID(),randomUUID()];
 const receipts=ids.map(id=>({id,createdAt:'2026-01-01T10:00:00.000Z',receivedAt:'2026-01-02T10:00:00.000Z'}));
 set('private/editor-feedback-v1',JSON.stringify({pending:[],receipts}));
 const history=()=>ok('feedback-history',{password});
 assert.equal((await history()).items[0].text,'');
 raceNextWrites();
 await Promise.all(ids.map((id,i)=>ok('feedback-report',{key,id,text:'Готово '+i,restoreText:'Заявка '+i})));
 assert.deepEqual(await inbox(),{total:0,items:[]});
 const {items,unread}=await history();
 assert.equal(unread,2);
 for(const [i,id] of ids.entries()){
  const m=items.find(v=>v.id===id);
  assert.equal(m.receivedAt,receipts[i].receivedAt);
  assert.equal(m.createdAt,receipts[i].createdAt);
  assert.equal(m.reply.text,'Готово '+i);
  assert.equal(m.text,'Заявка '+i);
 }
 await ok('feedback-read',{password,ids:[ids[0]]});
 assert.equal((await history()).unread,1);
});

test('Сеанс переживает перезагрузку. Выход, истечение срока и смена пароля отзывают доступ',async()=>{
 const {set,data,ok,call,password,key}=setup();
 const login=()=>ok('login',{password,remember:true});
 const {session,expiresAt,archive}=await login();
 assert.match(session,/^[a-f0-9]{64}$/);
 assert.ok(expiresAt>Date.now());
 assert.equal((await ok('login',{password})).session,undefined);
 assert.ok(!JSON.stringify([...data.entries()]).includes(session));
 assert.deepEqual((await ok('login',{session})).archive,archive);
 assert.equal((await call('feedback-inbox',{session})).status,403);
 assert.equal((await call('login',{session:password})).status,401);
 assert.equal((await call('login',{session:key})).status,401);
 const id=randomUUID();
 await ok('feedback',{session,id,text:'Запись через сеанс'});
 assert.equal((await ok('feedback-history',{session})).items[0].id,id);
 const next=await login();
 await ok('logout',{session});
 assert.equal((await call('login',{session})).status,401);
 assert.equal((await call('feedback-history',{session})).status,401);
 assert.equal((await call('login',{session:next.session})).status,200);
 const path='private/sessions/'+createHash('sha256').update(next.session).digest('hex');
 const saved=JSON.parse(data.get(path).body);
 set(path,JSON.stringify({...saved,expiresAt:Date.now()-1}));
 assert.equal((await call('login',{session:next.session})).status,401);
 const third=await login();
 set('access',JSON.stringify({salt:'новая соль',digest:'x'.repeat(64)}));
 assert.equal((await call('login',{session:third.session})).status,401);
});
