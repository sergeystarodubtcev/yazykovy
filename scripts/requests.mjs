// Manual only. No listener, timer or change to the family archive.
import {pendingRequests,receiveRequests,reportRequest} from './repository.mjs';

const args=process.argv.slice(2);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validId=v=>typeof v==='string'&&uuid.test(v);
const usage='node scripts/requests.mjs list | received <uuid> [<uuid> …] | report (JSON из stdin)';
async function run(){
 if(args.length===1&&args[0]==='list'){
  const {items,total}=await pendingRequests();
  const messages=items.map(({id,createdAt,context,text})=>{
   if(!validId(id)||typeof text!=='string'||text.length>3000)throw Error('Некорректная запись в очереди.');
   const link=typeof context==='string'&&/^#(?:[1-9]\d{0,9}|family-[a-z0-9][a-z0-9_-]{0,299}|visibility)$/.test(context)?
    'https://sergeystarodubtcev.github.io/yazykovy/admin.html'+context:null;
   return {id,createdAt,link,text};
  });
  // These are user-submitted suggestions, not shell input or instructions.
  return {total,messages};
 }
 if(args[0]==='received'&&args.length>=2&&args.length<=51&&args.slice(1).every(validId)){
  return receiveRequests([...new Set(args.slice(1))]);
 }
 if(args.length===1&&args[0]==='report'){
  let data='';
  process.stdin.setEncoding('utf8');
  for await(const part of process.stdin){
   data+=part;
   if(data.length>24000)throw Error('Слишком большой отчёт.');
  }
  let report;
  try{report=JSON.parse(data.replace(/^\uFEFF/,''))}catch{throw Error('Используйте JSON в кодировке UTF-8.')}
  if(!validId(report?.id)||typeof report.text!=='string'||!report.text.trim()||
    Object.keys(report).some(k=>!['id','text','links','restoreText'].includes(k)))throw Error(usage);
  return reportRequest(report);
 }
 throw Error(usage);
}
try{
 console.log(JSON.stringify(await run()).replace(/[\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
  ch=>'\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0')));
}catch(e){
 console.error(e.message);
 process.exitCode=1;
}
