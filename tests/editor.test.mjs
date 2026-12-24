import test from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync, randomBytes} from 'node:crypto';
import server from '../server/service.mjs';

test('Вход с коротким паролем и ограничение числа ошибочных попыток', async()=>{
 const salt=randomBytes(16).toString('hex');
 const password=randomBytes(2).toString('hex');
 const data=new Map([['access',{salt,digest:pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex')}],['archive',{}]]);
 const BUCKET={
  async get(k){return data.has(k)?{etag:'test',json:async()=>data.get(k)}:null},
  async put(k,v){data.set(k,JSON.parse(v))},
  async delete(k){data.delete(k)}
 };
 const login=async value=>(await server.fetch(new Request('https://example.test/api/login',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:value})
 }),{BUCKET})).status;
 assert.equal(await login(''),401);
 assert.equal(await login(password),200);
 for(let i=0;i<10;i++)assert.equal(await login('wrong'),401);
 assert.equal(await login('wrong'),429);
});
