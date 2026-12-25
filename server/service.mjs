import {publicArchive,referencedPhotos,archiveFields} from '../docs/family.mjs';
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
 if(typeof input==='string'&&input.length>=4&&input.length<=256){
  const k=await crypto.subtle.importKey('raw',enc.encode(input),'PBKDF2',false,['deriveBits']);
  const digest=hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(pass.salt),iterations:100000,hash:'SHA-256'},k,256));
  if(equal(digest,pass.digest)){
   if(record)await bucket.delete(key);
   return pass;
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
 if(archive.schema!=null&&archive.schema!==2)return false;
 if(!archive.edits||!archive.aliases||Object.keys(archive).some(k=>!['base','version','nextId','edits','aliases','updatedAt','schema','branches','visibility'].includes(k)))return false;
 const keys=new Set(archiveFields);
 for(const v of [...archive.base,...Object.values(archive.edits)])if(!v||Object.keys(v).some(k=>!keys.has(k)))return false;
 const all=publicArchive(archive).base;
 return all.length>=1369&&all.some(x=>x.i===1000000001);
}
function format(bytes){
 const match=(offset,...values)=>values.every((v,i)=>bytes[offset+i]===v);
 if(match(0,255,216,255))return 'image/jpeg';
 if(match(0,137,80,78,71,13,10,26,10))return 'image/png';
 if(match(0,82,73,70,70)&&match(8,87,69,66,80))return 'image/webp';
 return '';
}
async function storePhotos(bucket,images){
 if(!Array.isArray(images)||!images.length||images.length>15)return json({},422);
 const checked=[];
 for(const image of images){
  if(typeof image?.data!=='string'||image.data.length>6000000)return json({},413);
  let bytes;
  try{bytes=Uint8Array.from(atob(image.data),c=>c.charCodeAt(0))}catch{return json({},422)}
  if(!format(bytes)||bytes.length<32)return json({},422);
  const id=hex(await crypto.subtle.digest('SHA-256',bytes));
  checked.push({bytes,id});
 }
 for(let i=0;i<checked.length;i+=4){
  await Promise.all(checked.slice(i,i+4).map(({bytes,id})=>bucket.put('pictures/'+id,bytes)));
 }
 return json({ids:checked.map(x=>x.id)});
}
async function photoResponse(bucket,id){
 if(!/^[a-f0-9]{64}$/.test(id))return json({},404);
 const file=await bucket.get('pictures/'+id);
 if(!file)return json({},404);
 const bytes=new Uint8Array(await file.arrayBuffer());
 const mime=format(bytes);
 if(!mime)return json({},404);
 return new Response(bytes,{headers:{...headers,'Content-Type':mime,'Content-Security-Policy':"default-src 'none'"}});
}
// Keep detailed records in a separate object so that a rollback cannot reveal
// the private fields through the first version's public archive endpoint.
const archiveKey='family-v2';
async function latest(bucket){
 const current=await bucket.get(archiveKey);
 return current||await bucket.get('archive');
}
let cached;
async function reader(bucket){
 const meta=bucket.head?await bucket.head(archiveKey):null;
 if(meta&&cached?.bucket===bucket&&cached.sha===meta.etag)return cached;
 const r=await latest(bucket);
 if(!r)return null;
 const archive=publicArchive(await r.json());
 const snapshot={bucket,sha:r.etag,photos:referencedPhotos(archive),content:JSON.stringify({sha:r.etag,archive})};
 cached=snapshot;return snapshot;
}
// Opaque per-browser credentials. Only hashes are stored server-side. The
// access revision also invalidates existing sessions on password rotation.
const sessionTTL=30*24*60*60*1000;
const sessionPath=async token=>'private/sessions/'+await hash(token);
const revisionOf=pass=>hash(pass.salt+':'+pass.digest);
async function newSession(bucket,pass){
 const session=hex(crypto.getRandomValues(new Uint8Array(32)));
 const expiresAt=Date.now()+sessionTTL;
 await bucket.put(await sessionPath(session),JSON.stringify({expiresAt,revision:await revisionOf(pass)}));
 return {session,expiresAt};
}
async function hasSession(bucket,token){
 if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))return false;
 const path=await sessionPath(token);
 const [entry,access]=await Promise.all([bucket.get(path),bucket.get('access')]);
 if(!entry||!access)return false;
 const {expiresAt,revision}=await entry.json();
 if(expiresAt>Date.now()&&equal(revision,await revisionOf(await access.json())))return true;
 await bucket.delete(path);
 return false;
}
// The inbox, request history and reports share one conditional update. They
// have no effect on the public archive or the editor's archive version.
const feedbackFields={
 '/api/feedback':['id','text','context'],
 '/api/feedback-status':['id'],
 '/api/feedback-history':[],
 '/api/feedback-read':['ids'],
 '/api/feedback-grant':['id'],
 '/api/feedback-revoke':['id'],
 '/api/feedback-cloud-take':['id'],
 '/api/feedback-cloud-report':['id','text','links'],
 '/api/feedback-inbox':[],
 '/api/feedback-receive':['ids'],
 '/api/feedback-report':['id','text','links','restoreText']
};
const cloudFeedback=new Set(['/api/feedback-cloud-take','/api/feedback-cloud-report']);
const cloudLifetime=48*60*60*1000;
const ownerFeedback=new Set(['/api/feedback-inbox','/api/feedback-receive','/api/feedback-report']);
const feedbackKey='private/editor-feedback-v1';
const feedbackId=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const feedbackText=x=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=3000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
const reportLink=x=>x&&Object.keys(x).every(k=>k==='label'||k==='hash')&&feedbackText(x.label)&&x.label.length<=100&&
 typeof x.hash==='string'&&/^#(?:stories|index|p|family|families|all|kirey)(?:-[a-z0-9][a-z0-9_-]{0,299})?$/.test(x.hash);
function receipt(item){
 return {id:item.id,createdAt:item.createdAt,receivedAt:item.receivedAt||null};
}
function historyItem(item){
 const view={...receipt(item),text:item.text||'',context:item.context||'',reply:item.reply||null};
 if(item.cloud)view.cloud={expiresAt:item.cloud.expiresAt,claimedAt:item.cloud.claimedAt};
 return view;
}
const unreadReplies=items=>items.filter(v=>v.reply&&!v.reply.readAt).length;
async function feedbackRequest(bucket,path,body){
 const cloud=cloudFeedback.has(path),take=path==='/api/feedback-cloud-take';
 const submit=path==='/api/feedback',status=path==='/api/feedback-status';
 const report=path==='/api/feedback-report'||path==='/api/feedback-cloud-report';
 const fields=feedbackFields[path];
 const auth=cloud?'ticket':ownerFeedback.has(path)?'key':body.session?'session':'password';
 if(Object.keys(body).some(k=>k!==auth&&!fields.includes(k)))return json({},422);
 if(fields.includes('id')&&!feedbackId(body.id))return json({},422);
 let text,context,ids;
 if(submit||report){
  if(!feedbackText(body.text))return json({},422);
  text=body.text.trim();
  if(text.includes(body[auth]))return json({error:'sensitive'},422);
  if(submit){
   context=body.context===undefined?'':body.context;
   if(typeof context!=='string'||(context!==''&&!/^#(?:[1-9]\d{0,9}|family-[a-z0-9][a-z0-9_-]{0,299}|visibility)$/.test(context)))return json({},422);
  }else{
   if(body.restoreText!==undefined&&(!feedbackText(body.restoreText)||body.restoreText.includes(body.key)))return json({},422);
   if(body.links!==undefined&&(!Array.isArray(body.links)||body.links.length>6||!body.links.every(reportLink)||JSON.stringify(body.links).includes(body[auth])))return json({},422);
  }
 }else if(fields.includes('ids')){
  if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>50||!body.ids.every(feedbackId))return json({},422);
  ids=new Set(body.ids);
 }
 for(let attempt=0;attempt<6;attempt++){
  const entry=await bucket.get(feedbackKey);
  const state=entry?await entry.json():{pending:[],receipts:[]};
  const {pending,receipts}=state;
  // An active handoff reserves a single request. Expiry restores its
  // previous queue state. No background job is needed.
  const now=new Date().toISOString();
  for(const item of [...pending,...receipts]){
   if(item.cloud?.expiresAt<=now)delete item.cloud;
   if(item.delivery?.expiresAt<=now)delete item.delivery;
  }
  if(path==='/api/feedback-inbox'){
   const available=pending.filter(v=>!v.cloud);
   return json({items:available.slice(0,10),total:available.length});
  }
  if(path==='/api/feedback-history'){
   const at=v=>v.reply?.createdAt||v.createdAt;
   const items=[...receipts,...pending].map(historyItem).sort((a,b)=>at(b).localeCompare(at(a)));
   return json({items,unread:unreadReplies(receipts)});
  }
  let response;
  const existing=body.id&&(pending.find(v=>v.id===body.id)||receipts.find(v=>v.id===body.id));
  if(cloud){
   const grant=existing?.cloud||(!take&&existing?.delivery);
   if(!grant||!equal(await hash(body.ticket),grant.digest))return json({},403);
  }
  if(path==='/api/feedback-grant'||path==='/api/feedback-revoke'){
   if(!existing)return json({},404);
   if(existing.reply||!existing.text)return json({},409);
   if(path==='/api/feedback-grant'){
    const ticket=hex(crypto.getRandomValues(new Uint8Array(32)));
    const expiresAt=new Date(Date.now()+cloudLifetime).toISOString();
    existing.cloud={digest:await hash(ticket),expiresAt,claimedAt:null};
    response={ticket,expiresAt};
   }else{
    delete existing.cloud;
    response={revoked:true};
   }
  }else if(take){
   const {id,createdAt,text,context,cloud:grant}=existing;
   response={id,createdAt,text,context:context||'',expiresAt:grant.expiresAt};
   if(grant.claimedAt)return json(response);
   grant.claimedAt=now;
  }else if(submit||status){
   if(existing){
    if(submit&&existing.text&&(existing.text!==text||existing.context!==context))return json({},409);
    return json(receipt(existing));
   }
   if(status)return json({},404);
   if(pending.length>=250)return json({error:'queue-full'},507);
   const item={id:body.id,text,context,createdAt:now};
   pending.push(item);
   response=receipt(item);
  }else if(path==='/api/feedback-receive'){
   const accepted=pending.filter(v=>ids.has(v.id)&&!v.cloud);
   if(!accepted.length)return json({received:0});
   state.pending=pending.filter(v=>!ids.has(v.id)||v.cloud);
   receipts.push(...accepted.map(v=>({...v,receivedAt:now})));
   response={received:accepted.length};
  }else if(report){
   const item=existing;
   if(!item||(!cloud&&!item.receivedAt))return json({},404);
   if(!cloud&&item.cloud)return json({},409);
   if(cloud&&!item.reply&&!item.cloud?.claimedAt)return json({},409);
   const confirmation=()=>cloud?{id:item.id,createdAt:item.reply.createdAt}:
    {item:historyItem(item),unread:unreadReplies(receipts)};
   // Earlier versions stored only a receipt. A supplied original may fill
   // that gap once, but may never replace a saved request.
   if(body.restoreText!==undefined){
    const original=body.restoreText.trim();
    if(item.text&&item.text!==original)return json({},409);
    item.text=original;item.context??='';
   }
   const links=(body.links||[]).map(v=>({label:v.label.trim(),hash:v.hash}));
   if(item.reply){
    if(item.reply.text!==text||JSON.stringify(item.reply.links)!==JSON.stringify(links))return json({},409);
    return json(confirmation());
   }
   if(cloud){
    if(!item.receivedAt){
     item.receivedAt=item.cloud.claimedAt;
     state.pending=pending.filter(v=>v.id!==item.id);
     receipts.push(item);
    }
    // Only an identical report may be retried after a lost network response.
    item.delivery={digest:item.cloud.digest,expiresAt:item.cloud.expiresAt};
    delete item.cloud;
   }
   item.reply={text,links,createdAt:now,readAt:null};
   response=confirmation();
  }else{
   let changed=false;
   for(const v of receipts)if(ids.has(v.id)&&v.reply&&!v.reply.readAt){
    v.reply.readAt=now;changed=true;
   }
   response={unread:unreadReplies(receipts),readAt:now};
   if(!changed)return json(response);
  }
  const onlyIf=entry?{etagMatches:entry.etag}:{etagDoesNotMatch:'*'};
  if(await bucket.put(feedbackKey,JSON.stringify(state),{onlyIf}))return json(response);
 }
 return json({},503);
}
async function serve(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/')return Response.redirect(siteOrigin+'/yazykovy/',302);
 const origin=request.headers.get('Origin');
 if(origin&&origin!==siteOrigin&&origin!==new URL(request.url).origin)return json({},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 const bucket=env.BUCKET;
 if(!bucket)return json({error:'storage'},503);
 if(request.method==='GET'){
  const photo=path.match(/^\/api\/photo\/([a-f0-9]{64})$/);
  if(!photo&&path!=='/api/archive')return json({},404);
  const snapshot=await reader(bucket);
  if(!snapshot)return json({empty:true},404);
  if(photo)return snapshot.photos.has(photo[1])?photoResponse(bucket,photo[1]):json({},404);
  return new Response(snapshot.content,{headers});
 }
 const feedback=Object.hasOwn(feedbackFields,path);
 if(request.method!=='POST'||!feedback&&!['/api/login','/api/logout','/api/save','/api/rotate','/api/sync','/api/sync-load','/api/photos','/api/photo'].includes(path))return json({},404);
 if(!request.headers.get('content-type')?.includes('application/json'))return json({},415);
 const maxBody=feedback?24000:12000000;
 if(Number(request.headers.get('content-length'))>maxBody)return json({},413);
 const text=await request.text();
 if(text.length>maxBody)return json({},413);
 let body;try{body=JSON.parse(text)}catch{return json({},400)}
 if(!body||typeof body!=='object')return json({},400);
 if(path==='/api/rotate'){
  if(!equal(await hash(body.key||''),env.ROTATION_HASH))return json({},403);
  if(!/^[a-f0-9]{64}$/.test(body.digest)||!/^[a-f0-9]{32}$/.test(body.salt))return json({},400);
  await bucket.put('access',JSON.stringify({salt:body.salt,digest:body.digest}));
  return json({changed:true});
 }
 let verified;
 if(cloudFeedback.has(path)){
  if(typeof body.ticket!=='string'||!/^[0-9a-f]{64}$/.test(body.ticket))return json({},403);
 }else if(ownerFeedback.has(path)||path==='/api/sync'||path==='/api/sync-load'||(body.key&&(path==='/api/photos'||path==='/api/photo'))){
  if(!equal(await hash(body.key||''),env.SYNC_HASH))return json({},403);
 }else if(Object.hasOwn(body,'session')){
  if(Object.hasOwn(body,'password')||!await hasSession(bucket,body.session))return json({},401);
  if(path==='/api/logout'){
   await bucket.delete(await sessionPath(body.session));
   return json({ended:true});
  }
 }else{
  if(path==='/api/logout')return json({},401);
  verified=await authenticate(bucket,body.password,request.headers.get('cf-connecting-ip')||'family');
  if(typeof verified==='number')return json({},verified);
 }
 if(feedback)return feedbackRequest(bucket,path,body);
 if(path==='/api/photos')return storePhotos(bucket,body.images);
 if(path==='/api/photo')return photoResponse(bucket,body.id);
 const rich=await bucket.get(archiveKey);
 const current=rich||await bucket.get('archive');
 if(path==='/api/login'||path==='/api/sync-load'){
  if(!current)return json({},503);
  const credentials=verified&&body.remember===true?await newSession(bucket,verified):{};
  return json({sha:current.etag,archive:await current.json(),...credentials});
 }
 if(!current&&path!=='/api/sync')return json({},409);
 if(current&&body.sha!==current.etag)return json({},409);
 const archive=body.archive;
 try{
  if(!valid(archive))return json({},422);
  if(current){
   const old=await current.text();
   const ids=new Set(archive.base.map(p=>p.i));
   const previous=JSON.parse(old);
   if(previous.schema===2&&archive.schema!==2)return json({},409);
   if(previous.base.some(p=>!ids.has(p.i)))return json({},422);
   await bucket.put('versions/'+current.etag+'.json',old);
  }
 }catch{return json({},422)}
 const cond=rich?{etagMatches:current.etag}:{etagDoesNotMatch:'*'};
 const saved=await bucket.put(archiveKey,JSON.stringify(archive),{onlyIf:cond});
 return saved?json({sha:saved.etag}):json({},409);
}
export default {async fetch(request,env){
 try{return await serve(request,env)}catch{return json({error:'service'},503)}
}};
