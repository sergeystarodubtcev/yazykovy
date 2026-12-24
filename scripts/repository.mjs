import {execFileSync} from 'node:child_process';
import {materialize} from '../docs/family.mjs';
import {endpoint} from '../docs/transport.mjs';

export async function load(){
 const r=await fetch(endpoint+'archive',{cache:'no-store',signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('Архив не доступен, код '+r.status);
 const snapshot=await r.json();
 materialize(snapshot.archive);
 return snapshot;
}
export async function save(archive,sha){
 materialize(archive);
 const key=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  "$s=Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'Yazykovy\\sync.dpapi') | ConvertTo-SecureString; [System.Net.NetworkCredential]::new('', $s).Password"
 ],{encoding:'utf8',windowsHide:true,env:{...process.env,PSModulePath:process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\Modules'}}).trim();
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Не настроен ключ синхронизации этого компьютера.');
 const r=await fetch(endpoint+'sync',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({sha,key,archive}),signal:AbortSignal.timeout(35000)});
 if(!r.ok)throw Error('Синхронизация отклонена, код '+r.status+'. Изменения не потеряны. Повтор при следующем запуске.');
 return r.json();
}
