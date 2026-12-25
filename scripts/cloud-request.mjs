// Portable client for a single delegated task. Requires Node 20+ and HTTPS.
// Read secrets only on stdin, never from the command line or local sync key.
import {request} from '../docs/transport.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export async function runCloudTask(action,input){
 const report=action==='report';
 if(!report&&action!=='take')throw Error('node scripts/cloud-request.mjs take | report');
 const allowed=report?['id','ticket','text','links']:['id','ticket'];
 if(typeof input?.id!=='string'||!uuid.test(input.id)||typeof input.ticket!=='string'||!/^[a-f0-9]{64}$/.test(input.ticket)||
    Object.keys(input).some(k=>!allowed.includes(k)))throw Error('Проверьте поля задания и временный код.');
 if(report&&(typeof input.text!=='string'||!input.text.trim()||input.text.length>3000))throw Error('Укажите текст отчёта до 3000 знаков.');
 const result=await request('feedback-cloud-'+action,input);
 if(result?.id!==input.id||!Number.isFinite(Date.parse(result.createdAt)))throw Error('Нет подтверждения от сервера.');
 if(report)return {id:result.id,reportedAt:result.createdAt};
 if(typeof result.text!=='string'||!result.text||!Number.isFinite(Date.parse(result.expiresAt)))throw Error('Сервер не вернул заявку.');
 return {id:result.id,text:result.text,context:result.context,createdAt:result.createdAt,expiresAt:result.expiresAt};
}

async function main(){
 if(process.argv.length!==3)throw Error('Передайте JSON через стандартный ввод.');
 let data='';
 process.stdin.setEncoding('utf8');
 for await(const part of process.stdin){
  data+=part;
  if(data.length>24000)throw Error('Слишком большой запрос.');
 }
 let input;
 try{input=JSON.parse(data.replace(/^\uFEFF/,''))}catch{throw Error('Нужен объект JSON в кодировке UTF-8.')}
 console.log(JSON.stringify(await runCloudTask(process.argv[2],input)).replace(/[\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
  ch=>'\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0')));
}
import {pathToFileURL} from 'node:url';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main().catch(e=>{console.error(e.message);process.exitCode=1});
}
