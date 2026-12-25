import {request} from './transport.mjs';

// Never put the password into Web Storage. Server-side expiry and revocation
// are authoritative, including when a browser's local clock is wrong.
export const sessionKey='yazykovy.editor.session.v1';
export function savedSession(){
 try{
  const item=JSON.parse(localStorage.getItem(sessionKey));
  if(typeof item?.session==='string'&&/^[a-f0-9]{64}$/.test(item.session)&&Number.isFinite(item.expiresAt)){
   return {session:item.session,expiresAt:item.expiresAt};
  }
 }catch{}
 return null;
}
export function rememberSession(credential){
 if(!credential?.session)return;
 try{localStorage.setItem(sessionKey,JSON.stringify({session:credential.session,expiresAt:credential.expiresAt}))}catch{}
}
export function forgetSession(credential){
 if(credential?.session&&savedSession()?.session===credential.session){
  try{localStorage.removeItem(sessionKey)}catch{}
 }
}
export async function endSession(credential){
 if(!credential?.session)return;
 forgetSession(credential);
 try{await request('logout',{session:credential.session})}
 catch(err){if(!err.expired)throw err}
}
