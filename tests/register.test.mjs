import test from 'node:test';
import assert from 'node:assert/strict';
import {familyRegister} from '../docs/register-model.mjs';

const person=(i,p=[],s=[])=>({i,p,s});
test('В росписи супруги на одном уровне. Два родителя не удваивают ребёнка',()=>{
 const members=[person(4,[2,3]),person(3,[],[2]),person(1),person(2,[1],[3]),person(5,[4])];
 const result=familyRegister(members);
 assert.deepEqual(result.generations.map(g=>g.people.map(p=>p.i).sort()),[[1],[2,3],[4],[5]]);
 assert.deepEqual(result.lines,[{id:1,roots:[person(1)],size:5}]);
 assert.equal(result.lineById.get(3),1);
 assert.equal(result.unplaced.length,0);
});
test('Самостоятельные линии начинаются с первого поколения, одиночные записи и отдельные пары сохраняются',()=>{
 const members=[person(1,[99]),person(2,[],[3]),person(3,[],[2]),person(4,[1]),person(5,[99]),person(6,[5]),person(7),person(8,[6])];
 const {generations,lines,unplaced,lineById}=familyRegister(members);
 assert.deepEqual(lines.map(l=>[l.size,l.roots[0].i]),[[3,5],[2,1]]);
 assert.deepEqual(generations.map(g=>g.people.map(p=>p.i)),[[5,1],[6,4],[8]]);
 assert.deepEqual(unplaced.map(p=>p.i),[2,3,7]);
 assert.equal(lineById.get(8),1);
 assert.equal(lineById.get(1),2);
 assert.deepEqual([...unplaced,...generations.flatMap(g=>g.people)].map(p=>p.i).sort(),members.map(p=>p.i));
});
test('Конфликт уровней одной линии не затрагивает остальные семьи',()=>{
 const {generations,unplaced}=familyRegister([person(1),person(2,[1]),person(3,[1,2]),person(4),person(5,[4])]);
 assert.deepEqual(unplaced.map(p=>p.i),[1,2,3]);
 assert.deepEqual(generations.map(g=>g.people[0].i),[4,5]);
});
