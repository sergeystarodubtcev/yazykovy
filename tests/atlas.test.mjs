import test from 'node:test';
import assert from 'node:assert/strict';
import {CARD,HEIGHT,PAIR,ROW,layout,scopeFor,foldState,toggleBranch,reveal} from '../docs/atlas-model.mjs';
import {materialize} from '../docs/family.mjs';
import {fixture} from './fixture.mjs';

function graph(parents,marriages=[],isolated=[]){
 const P={};
 const person=i=>P[i]??={i,p:[],k:[],s:[]};
 for(const [key,ids] of Object.entries(parents)){
  const kid=person(Number(key));
  for(const id of ids){kid.p.push(id);person(id).k.push(kid.i)}
 }
 for(const [a,b] of marriages){person(a).s.push(b);person(b).s.push(a)}
 isolated.forEach(person);
 return P;
}
const scope=P=>new Set(Object.values(P).map(p=>p.i));
const sorted=a=>[...a].sort((a,b)=>a-b);
const key=ids=>sorted(ids).join('/');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,'Координаты не совпали: '+a+' и '+b);

function disjoint(boxes){
 for(let i=0;i<boxes.length;i++)for(let j=0;j<i;j++){
  const a=boxes[i],b=boxes[j];
  assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,
   'Перекрытие элементов '+i+' и '+j);
 }
}

// Узлы и браки уже в общей системе координат. Линии родства заданы
// относительно компоненты и должны совпасть с узлами после сдвига.
function checkDrawing(P,ids,{strictLevels=true}={}){
 const result=layout(P,ids);
 const {nodes,couples,links,blocks,width,height}=result;
 const byId=new Map(nodes.map(n=>[n.id,n]));
 assert.deepEqual(sorted(nodes.map(n=>n.id)),sorted(ids));
 assert.ok(Number.isFinite(width)&&Number.isFinite(height)&&width>=0&&height>=0);
 disjoint(blocks);
 const boxes=nodes.map(n=>({x:n.x-CARD/2,y:n.y-HEIGHT/2,width:CARD,height:HEIGHT}));
 disjoint(boxes);
 for(const box of boxes){
  assert.ok(box.x>=-1e-6&&box.y>=0&&box.x+CARD<=width+1e-6&&box.y+HEIGHT<=height);
 }
 for(const b of blocks){
  const inside=boxes.filter(v=>v.x>=b.x-1e-6&&v.y>=b.y&&v.x+CARD<=b.x+b.width+1e-6&&v.y+HEIGHT<=b.y+b.height);
  assert.equal(inside.length,b.count);
 }
 assert.equal(blocks.reduce((n,b)=>n+b.count,0),ids.size);
 const wantedCouples=[],wantedEdges=[],wantedGroups=new Set();
 for(const i of ids){
  const v=P[i],parents=v.p.filter(p=>ids.has(p));
  for(const j of v.s)if(i<j&&ids.has(j))wantedCouples.push(key([i,j]));
  for(const p of parents)wantedEdges.push(p+'>'+i);
  if(parents.length)wantedGroups.add(key(parents));
 }
 assert.deepEqual(couples.map(c=>key([c.a,c.b])).sort(),wantedCouples.sort());
 for(const c of couples){
  const a=byId.get(c.a),b=byId.get(c.b);
  near(a.y,c.y);near(b.y,c.y);
  near(c.x1,Math.min(a.x,b.x)+CARD/2);
  near(c.x2,Math.max(a.x,b.x)-CARD/2);
  if(!c.across)near(c.x2-c.x1,PAIR);
 }
 assert.deepEqual(links.map(l=>key(l.parents)).sort(),[...wantedGroups].sort());
 const drawn=[];
 for(const link of links){
  const {parents,children,from,to,dx,dy,row,mid}=link;
  assert.equal(from.length,parents.length);
  assert.deepEqual(sorted(to.map(t=>t.id)),sorted(children));
  assert.ok(mid>row*ROW+HEIGHT&&mid<(row+1)*ROW);
  parents.forEach((id,j)=>{
   near(from[j]+dx,byId.get(id).x);
   near(row*ROW+dy+HEIGHT/2,byId.get(id).y);
   for(const child of children)drawn.push(id+'>'+child);
  });
  for(const t of to){
   near(t.x+dx,byId.get(t.id).x);
   near(t.row*ROW+dy+HEIGHT/2,byId.get(t.id).y);
   if(strictLevels)assert.ok(t.row>row);
   assert.equal(t.via.length,Math.max(0,t.row-row-1));
   t.via.forEach((v,j)=>{
    assert.equal(v.row,row+1+j);
    const y=v.row*ROW+dy+HEIGHT/2;
    for(const node of nodes)if(node.y===y)assert.ok(Math.abs(node.x-v.x-dx)>CARD/2);
   });
  }
 }
 assert.deepEqual(drawn.sort(),wantedEdges.sort());
 return result;
}

const mixed=()=>graph({3:[1,2],4:[2,1],5:[1,7],8:[3],9:[8,10],11:[3,6]},[[1,2],[1,7],[3,6]],[12]);

test('Одна карточка на человека, отдельные семьи при двух браках и общая линия братьев и сестёр',()=>{
 const P=mixed(),ids=scope(P);
 const drawing=checkDrawing(P,ids);
 assert.equal(drawing.couples.length,3);
 assert.equal(drawing.links.length,5);
 assert.deepEqual(sorted(drawing.links.find(l=>key(l.parents)==='1/2').children),[3,4]);
 assert.equal(drawing.couples.filter(c=>c.a===1||c.b===1).length,2);
 assert.ok(drawing.couples.every(c=>!c.across));
 assert.deepEqual(layout(P,ids),drawing);
});

test('Общие дети не создают запись о браке. В выборке с одним родителем сохраняется его связь',()=>{
 const P=graph({3:[1,2],4:[1,2]});
 const all=checkDrawing(P,scope(P));
 assert.equal(all.couples.length,0);
 assert.equal(all.links.length,1);
 assert.equal(all.blocks.length,1);
 assert.equal(all.nodes.find(n=>n.id===1).y,all.nodes.find(n=>n.id===2).y);
 const subset=checkDrawing(P,new Set([1,3,4]));
 assert.deepEqual(subset.links[0].parents,[1]);
 assert.equal(checkDrawing(P,new Set([1,2])).blocks.length,2);
});

test('Длинная связь через две промежуточные строки проходит в свободном месте',()=>{
 const P=graph({2:[1],3:[2],4:[3],5:[1]},[[4,5]]);
 const result=checkDrawing(P,scope(P));
 const target=result.links.flatMap(l=>l.to).find(t=>t.id===5);
 assert.equal(target.via.length,2);
});

test('Пустой выбор, одиночки, несколько компонент и отдельная главная ветвь',()=>{
 const empty=checkDrawing({},new Set());
 assert.equal(empty.width+empty.height,0);
 checkDrawing(graph({},[],[1]),new Set([1]));
 for(const count of [20,80]){
  const people=materialize(fixture(count));
  const P=Object.fromEntries(people.map(p=>[p.i,p]));
  const drawing=checkDrawing(P,scope(P));
  assert.equal(drawing.separate,count===20);
  assert.equal(drawing.blocks.length,1+count-17);
 }
 const multiple=graph({2:[1],4:[3],5:[3],9:[7,8],12:[11]},[[7,8]],[10,13,14]);
 checkDrawing(multiple,scope(multiple));
});

test('Объединение супругов в цикл между семьями не удаляет людей и связи',()=>{
 const P=graph({2:[1],4:[3]},[[1,4],[2,3]]);
 const drawing=checkDrawing(P,scope(P),{strictLevels:false});
 assert.equal(drawing.blocks.length,1);
 assert.equal(drawing.links.length,2);
});

test('Фильтр фамилий объединяет выбранные ветви и добавляет только ближайших родственников',()=>{
 const P=mixed(),people=Object.values(P);
 const families=[{id:'one',members:[3,4]},{id:'two',members:[4,7]}];
 const select=(choice,relatives=false)=>scopeFor(people,families,new Set(choice),relatives);
 assert.deepEqual(select([]),scope(P));
 assert.deepEqual(select(['unknown']),new Set());
 assert.deepEqual(sorted(select(['one','two'])),[3,4,7]);
 assert.deepEqual(sorted(select(['one'],true)),[1,2,3,4,6,8,11]);
 checkDrawing(P,select(['one'],true));
 assert.deepEqual(families[0].members,[3,4]);
});

test('Сворачивание проходит по прямым потомкам и не затрагивает детей от другого брака',()=>{
 const P=mixed(),all=scope(P),folded=new Set();
 const {kids}=foldState(P,all,folded);
 toggleBranch(P,kids,folded,12);
 assert.equal(folded.size,0);
 toggleBranch(P,kids,folded,2);
 const state=foldState(P,all,folded);
 assert.deepEqual(sorted(state.hidden),[3,4,8,9,11]);
 assert.deepEqual(sorted(state.visible),[1,2,5,6,7,10,12]);
 checkDrawing(P,state.visible);
 const cut=foldState(P,new Set([2,4,8,9]),folded);
 assert.deepEqual(sorted(cut.hidden),[4]);
 assert.deepEqual(cut.kids.get(2),[4]);
});

test('Раскрытие общей ветви снимает блокировку обоих родителей, но сохраняет остальные свёртки',()=>{
 const P=mixed(),all=scope(P),folded=new Set([1,2,3,7]);
 const {kids}=foldState(P,all,folded);
 toggleBranch(P,kids,folded,2);
 assert.deepEqual(sorted(folded),[3,7]);
 assert.deepEqual(sorted(foldState(P,all,folded).hidden),[5,8,9,11]);
});

test('Переход из поиска раскрывает всю цепочку предков с обеих сторон',()=>{
 const P=mixed(),all=scope(P),folded=new Set([1,2,3,7,8,10]);
 reveal(P,folded,9);
 assert.deepEqual(sorted(folded),[7]);
 const state=foldState(P,all,folded);
 assert.ok(state.visible.has(9));
 assert.deepEqual(sorted(state.hidden),[5]);
 checkDrawing(P,state.visible);
});
