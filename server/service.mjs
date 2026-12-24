import {materialize} from '../docs/family.mjs';
const siteOrigin='https://sergeystarodubtcev.github.io';
const enc=new TextEncoder();
const hex=a=>Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
function equal(a,b){
 if(!a||!b||a.length!==b.length)return false;
 let delta=0;
 for(let i=0;i<a.length;i++)delta|=a.charCodeAt(i)^b.charCodeAt(i);
 return delta===0;
}
async function authenticate(bucket,input,ip){
 const key='attempts/'+await hash(ip);
 const [entry,record]=await Promise.all([bucket.get('access'),bucket.get(key)]);
 if(!entry)return 503;
 const until=Date.now();
 const old=record?await record.json():null;
 const status=old&&old.expires>until?old:{expires:until+300000,count:0};
 if(status.count>=10)return 429;
 const pass=await entry.json();
 if(typeof input==='string'&&input.length>=10&&input.length<=256){
  const k=await crypto.subtle.importKey('raw',enc.encode(input),'PBKDF2',false,['deriveBits']);
  const digest=hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(pass.salt),iterations:100000,hash:'SHA-256'},k,256));
  if(equal(digest,pass.digest)){
   if(record)await bucket.delete(key);
   return 200;
  }
 }
 status.count++;
 await bucket.put(key,JSON.stringify(status));
 return 401;
}
const headers={'Access-Control-Allow-Origin':siteOrigin,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Type':'application/json; charset=utf-8'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{headers,status});
function valid(archive){
 if(archive.version!==1||!Array.isArray(archive.base)||!Number.isSafeInteger(archive.nextId))return false;
 if(!archive.edits||!archive.aliases||Object.keys(archive).some(k=>!['base','version','nextId','edits','aliases','updatedAt'].includes(k)))return false;
 const keys=new Set(['i','p','g','f','m','n','t','c','l','j','s']);
 for(const v of [...archive.base,...Object.values(archive.edits)])if(!v||Object.keys(v).some(k=>!keys.has(k)))return false;
 const all=materialize(archive);
 return all.length>=1369&&all.some(x=>x.i===1000000001);
}
async function serve(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/')return Response.redirect(siteOrigin+'/yazykovy/',302);
 const origin=request.headers.get('Origin');
 if(origin&&origin!==siteOrigin&&origin!==new URL(request.url).origin)return json({},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 const bucket=env.BUCKET;
 if(!bucket)return json({error:'storage'},503);
 if(path==='/api/archive'&&request.method==='GET'){
  const r=await bucket.get('archive');
  return r?json({sha:r.etag,archive:await r.json()}):json({empty:true},404);
 }
 if(request.method!=='POST'||!['/api/login','/api/save','/api/rotate','/api/sync'].includes(path))return json({},404);
 if(!request.headers.get('content-type')?.includes('application/json'))return json({},415);
 if(Number(request.headers.get('content-length'))>2000000)return json({},413);
 const text=await request.text();
 if(text.length>2000000)return json({},413);
 let body;try{body=JSON.parse(text)}catch{return json({},400)}
 if(!body||typeof body!=='object')return json({},400);
 if(path==='/api/rotate'){
  if(!equal(await hash(body.key||''),env.ROTATION_HASH))return json({},403);
  if(!/^[a-f0-9]{64}$/.test(body.digest)||!/^[a-f0-9]{32}$/.test(body.salt))return json({},400);
  await bucket.put('access',JSON.stringify({salt:body.salt,digest:body.digest}));
  return json({changed:true});
 }
 if(path==='/api/sync'){
  if(!equal(await hash(body.key||''),env.SYNC_HASH))return json({},403);
 }else{
  const result=await authenticate(bucket,body.password,request.headers.get('cf-connecting-ip')||'family');
  if(result!==200)return json({},result);
 }
 const current=await bucket.get('archive');
 if(path==='/api/login')return current?json({sha:current.etag,archive:await current.json()}):json({},503);
 if(!current&&path!=='/api/sync')return json({},409);
 if(current&&body.sha!==current.etag)return json({},409);
 const archive=body.archive;
 try{
  if(!valid(archive))return json({},422);
  if(current){
   const old=await current.text();
   const ids=new Set(archive.base.map(p=>p.i));
   if(JSON.parse(old).base.some(p=>!ids.has(p.i)))return json({},422);
   await bucket.put('versions/'+current.etag+'.json',old);
  }
 }catch{return json({},422)}
 const cond=current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'};
 const saved=await bucket.put('archive',JSON.stringify(archive),{onlyIf:cond});
 return saved?json({sha:saved.etag}):json({},409);
}
export default {async fetch(request,env){
 try{return await serve(request,env)}catch{return json({error:'service'},503)}
}};
