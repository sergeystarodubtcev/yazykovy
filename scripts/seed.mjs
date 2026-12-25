import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {initialize,materialize,FIRST_MANUAL} from '../docs/family.mjs';
const a=JSON.parse(readFileSync(process.argv[2],'utf8').match(/^const people=(.*);/m)[1]);
const archive=initialize(a.map(x=>x.i===1384?{...x,i:FIRST_MANUAL+1}:x));
const view=materialize(archive);
if(view.length!==1369||view.filter(p=>p.a).length!==193||view.filter(p=>p.a===14).length!==4)throw Error('Неожиданный состав семьи');
mkdirSync('.local',{recursive:true});
writeFileSync('.local/archive.json',JSON.stringify(archive)+'\n',{flag:'wx'});
console.log(view.length);
