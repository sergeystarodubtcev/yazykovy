import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {cloudPrompt} from '../docs/cloud-prompt.mjs';
import {runCloudTask} from '../scripts/cloud-request.mjs';
import {endpoint} from '../docs/transport.mjs';

test('Задание с телефона читается переносимым клиентом. Код остаётся в теле запроса',async t=>{
 const id=randomUUID(),ticket=randomBytes(32).toString('hex');
 const prompt=cloudPrompt(id,ticket);
 const input=JSON.parse(prompt.split('\n').find(line=>line.startsWith('{"id":')));
 assert.deepEqual(input,{id,ticket});
 assert.ok(!prompt.split('\n').some(line=>line.includes('http')&&line.includes(ticket)));
 const createdAt=new Date().toISOString(),expiresAt=new Date(Date.now()+60000).toISOString();
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(options.method,'POST');
  assert.equal(options.redirect,'error');
  assert.ok(!url.includes(ticket));
  const body=JSON.parse(options.body);
  assert.equal(body.ticket,ticket);
  calls.push(url);
  const data=url.endsWith('take')?{id,text:'Заявка',context:'#938',createdAt,expiresAt}:{id,createdAt};
  return Response.json(data);
 });
 const info=await runCloudTask('take',input);
 assert.equal(info.text,'Заявка');
 assert.ok(!JSON.stringify(info).includes(ticket));
 const result=await runCloudTask('report',{...input,text:'Проверено',links:[{label:'История',hash:'#stories-nevzorovy-dementiy'}]});
 assert.deepEqual(result,{id,reportedAt:createdAt});
 await assert.rejects(runCloudTask('report',{...input,password:'не передавать',text:'Ответ'}));
 await assert.rejects(runCloudTask('take',{...input,key:'не передавать'}));
 await assert.rejects(runCloudTask('other',input));
 assert.deepEqual(calls,[endpoint+'feedback-cloud-take',endpoint+'feedback-cloud-report']);
});
