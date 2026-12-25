import {initialize} from '../docs/family.mjs';

// Minimal lineage for testing the importer, without a copy of the live archive.
export function fixture(count=80){
 const chain=[726,724,701,702,703,704,705,706,707,708,709,710,652];
 const rows=chain.map((i,n)=>({i,g:1,n:n?'Персона '+i:'Кирей',f:'Языков',p:n?[chain[n-1]]:[]}));
 rows.push({i:727,n:'Другая ветвь',f:'Языков',g:1,p:[726]},{i:660,n:'Пример',g:1},
  {i:661,n:'Пример',g:2,p:[660,652]},{i:1000000001,n:'Александр',f:'Чопоров',g:1,p:[652]});
 for(let i=2001;rows.length<count;i++)rows.push({i,n:'Пример '+i,g:1});
 return initialize(rows);
}
