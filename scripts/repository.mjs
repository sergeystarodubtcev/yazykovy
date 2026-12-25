import {execFileSync} from 'node:child_process';
import {materialize} from '../docs/family.mjs';
import {request,importAtdbBytes} from '../docs/transport.mjs';

let key;
function syncKey(){
 if(key)return key;
 try{
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
   "$ErrorActionPreference='Stop'; $s=Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'Yazykovy\\sync.dpapi') | ConvertTo-SecureString; [System.Net.NetworkCredential]::new('', $s).Password"
  ],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:15000,
   env:{...process.env,PSModulePath:process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\Modules'}}).trim();
  if(/^[a-f0-9]{64}$/.test(result))return key=result;
 }catch{
  // Не выводим stdout, stderr и параметры процесса с защищёнными данными.
 }
 throw Error('Не удалось прочитать ключ синхронизации этого компьютера.');
}
function checkVersion(result){
 if(!result||typeof result.sha!=='string'||!result.sha)throw Error('Сервер не подтвердил версию архива.');
 return result;
}
export async function load(){
 const snapshot=checkVersion(await request('sync-load',{key:syncKey()}));
 materialize(snapshot.archive);
 return snapshot;
}
export function importDatabase(archive,bytes,checkOnly=false){
 return importAtdbBytes(archive,bytes,{auth:checkOnly?undefined:{key:syncKey()},checkOnly});
}
export async function save(archive,sha){
 if(!sha)throw Error('Сначала получите текущую версию архива.');
 materialize(archive);
 return checkVersion(await request('sync',{key:syncKey(),archive,sha}));
}

// Private mailbox actions are separate from archive reads and writes.
export async function pendingRequests(){
 const result=await request('feedback-inbox',{key:syncKey()});
 if(!Array.isArray(result?.items)||!Number.isSafeInteger(result.total))throw Error('Не удалось проверить очередь.');
 return result;
}
export async function receiveRequests(ids){
 const result=await request('feedback-receive',{key:syncKey(),ids});
 if(!Number.isSafeInteger(result?.received))throw Error('Получение не подтверждено.');
 return result;
}
export async function reportRequest({id,text,links,restoreText}){
 const {item,unread}=await request('feedback-report',{key:syncKey(),id,text,links,restoreText});
 if(item?.id!==id||!item?.reply||item.reply.text!==text.trim()||
  (restoreText!==undefined&&item.text!==restoreText.trim())||!Number.isSafeInteger(unread)){
  throw Error('Сервер не подтвердил публикацию отчёта.');
 }
 return {id,createdAt:item.reply.createdAt,unread,readAt:item.reply.readAt,hasOriginal:!!item.text,links:item.reply.links};
}
