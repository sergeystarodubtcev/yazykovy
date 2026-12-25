// Geometry in logical pixels, independent of the current zoom.
export const CARD=212, HEIGHT=102, PAIR=34, ROW=194;
const step=CARD+PAIR;
const last=a=>a[a.length-1];
const avg=a=>a.reduce((s,n)=>s+n,0)/a.length;
const uniq=a=>[...new Set(a)];
const middle=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[(s.length-1)>>1]+s[s.length>>1])/2};
function associate(P,ids){
 const adj=new Map([...ids].map(i=>[i,new Set()]));
 function join(i,j){if(ids.has(i)&&ids.has(j)){adj.get(i).add(j);adj.get(j).add(i)}}
 for(const i of ids){
  const v=P[i];for(const j of v.s)join(i,j);
  if(v.p.length===2)join(...v.p);
 }
 const units=[],belong=new Map();
 for(const start of ids){
  if(belong.has(start))continue;
  const group=new Set([start]);
  for(const k of group)for(const next of adj.get(k))group.add(next);
  const members=[],pool=new Set(group);
  // Walk marriage chains from the outside so a second partner is adjacent too.
  while(pool.size){
   const attached=members.length?[...adj.get(last(members))].filter(i=>pool.has(i)):[];
   const options=attached.length?attached:[...pool];
   const i=options.sort((a,b)=>adj.get(a).size-adj.get(b).size||a-b)[0];
   members.push(i);pool.delete(i);
  }
  const u={key:Math.min(...members),members,width:members.length*step-PAIR,parents:[],kids:[],up:[],down:[],row:0};
  units.push(u);for(const member of members)belong.set(member,u);
 }
 for(const i of ids){
  const child=belong.get(i);
  for(const j of P[i].p){
   const parent=belong.get(j);
   if(parent&&parent!==child&&!parent.kids.includes(child)){
    parent.kids.push(child);child.parents.push(parent);
   }
  }
 }
 return {units,belong};
}

export function scopeFor(people,families,selected,relatives=false){
 if(!selected.size)return new Set(people.map(p=>p.i));
 const ids=new Set();
 for(const f of families)if(selected.has(f.id))for(const i of f.members)ids.add(i);
 if(relatives){
  const extra=[];
  for(const p of people)if(ids.has(p.i))extra.push(...p.p,...p.k,...p.s);
  for(const i of extra)ids.add(i);
 }
 return ids;
}

// Only real parent-child links can carry a fold. A marriage never turns a
// stepchild into a descendant. Keep relatives from other lines accessible.
export function foldState(P,scope,folded){
 const hidden=new Set(),kids=new Map();
 for(const i of scope){
  const children=P[i].k.filter(k=>scope.has(k));
  if(!children.length)continue;
  kids.set(i,children);
  if(folded.has(i))for(const k of children)hidden.add(k);
 }
 for(const i of hidden)for(const k of kids.get(i)||[])hidden.add(k);
 const visible=new Set([...scope].filter(i=>!hidden.has(i)));
 return {kids,visible,hidden};
}
export function toggleBranch(P,kids,folded,i){
 if(!kids.has(i))return;
 if(!folded.has(i)){folded.add(i);return}
 // When both parents were folded, opening either must reveal the children.
 for(const k of kids.get(i))for(const parent of P[k].p)folded.delete(parent);
}
export function reveal(P,folded,id){
 const path=new Set([id]);
 for(const i of path)for(const parent of P[i].p){
  folded.delete(parent);path.add(parent);
 }
}

function connected(units){
 const groups=[],seen=new Set();
 for(const first of units){
  if(seen.has(first))continue;
  const block=new Set([first]);
  for(const u of block){
   seen.add(u);
   for(const v of [...u.parents,...u.kids])block.add(v);
  }
  groups.push([...block]);
 }
 return groups.sort((a,b)=>b.length-a.length||b[0].members.length-a[0].members.length);
}

function arrangeLayers(block,belong,P){
 // Longest paths put children below both parental lines. Move ancestors
 // down to the first child so unrelated short lines do not start at the top.
 const todo=[],ordered=[];
 for(const u of block){u.degree=u.parents.length;if(!u.degree)todo.push(u)}
 for(const u of todo){
  ordered.push(u);
  for(const c of u.kids){
   c.row=Math.max(c.row,u.row+1);
   if(!--c.degree)todo.push(c);
  }
 }
 // A legal remarriage across generations can produce a cycle after joining
 // partners. Retain all the people even when no strict ranking exists.
 const fixed=new Set(ordered);
 for(const u of block)if(!fixed.has(u))ordered.push(u);
 for(let i=ordered.length-1;i>=0;i--){
  const u=ordered[i];
  if(u.kids.length&&u.kids.every(c=>fixed.has(c)))u.row=Math.min(...u.kids.map(c=>c.row))-1;
 }
 // Anchor the published generations. In-law ancestors can extend further
 // back. Give each one the latest level strictly above all their children.
 if(fixed.size===block.length){
  const level=new Map();
  for(let i=ordered.length-1;i>=0;i--){
   const u=ordered[i],known=u.members.map(id=>P[id].a).filter(Boolean);
   const maxRow=Math.min(...u.kids.map(c=>level.has(c)?level.get(c)-1:Infinity));
   if(known.length||Number.isFinite(maxRow))level.set(u,Math.min(maxRow,...known));
  }
  for(const u of ordered){
   const minRow=Math.max(...u.parents.map(c=>c.row+1));
   u.row=level.get(u)??(Number.isFinite(minRow)?minRow:1);
   if(u.row<minRow)u.row=minRow;
  }
  for(let i=ordered.length-1;i>=0;i--){
   const u=ordered[i];
   if(!level.has(u)&&u.kids.length)u.row=Math.min(...u.kids.map(c=>c.row))-1;
  }
 }
 // Move entire subtrees together to absorb unused rows on bridges.
 for(const u of ordered)for(const child of u.kids){
  const gap=child.row-u.row-1;
  if(gap<=0)continue;
  const part=new Set([u]);
  for(const cur of part){
   if(cur===child)break;
   for(const v of cur.parents)part.add(v);
   for(const v of cur.kids)if(cur!==u||v!==child)part.add(v);
  }
  if(!part.has(child))for(const v of part)v.row+=gap;
 }
 const min=Math.min(...ordered.map(u=>u.row)),layers=[];
 for(const u of ordered)(layers[u.row-=min]??=[]).push(u);
 const routes=new Map();
 let slot=0;
 for(const u of ordered){
  for(const v of u.kids){
   let prev=u;
   const path=[];
   for(let j=u.row+1;j<v.row;j++){
    const through={width:10,key:--slot,members:[],row:j,up:[prev],down:[]};
    layers[j].push(through);prev.down.push(through);prev=through;path.push(through);
   }
   if(v.row>u.row){prev.down.push(v);v.up.push(prev)}
   routes.set(u.key+':'+v.key,path);
  }
 }
 // Median ordering in alternating directions avoids weaving independent
 // branches through one another. Keep the best pass by edge crossings.
 function stamp(row){row.forEach((v,i)=>{v.rank=i})}
 // In a tree the two sides of a marriage can have independent ancestors.
 // Keep each side close by ordering the undirected graph before the layer sweeps.
 const pivot=block.find(u=>u.members.includes(726))||block[0];
 const visited=new Set([pivot]),orderBy=new Map();
 function walk(u){
  const adj=[...u.parents,...u.kids].filter(v=>!visited.has(v));
  for(const v of adj)visited.add(v);
  for(const v of adj.slice(0,Math.floor(adj.length/2)))walk(v);
  orderBy.set(u,orderBy.size);
  for(const v of adj.slice(Math.floor(adj.length/2)))walk(v);
 }
 walk(pivot);
 for(const row of layers){
  for(const u of row)if(!u.members.length)orderBy.set(u,orderBy.get(u.up[0]));
  row.sort((a,b)=>orderBy.get(a)-orderBy.get(b));
 }
 layers.forEach(stamp);
 let best=measure(),order=layers.map(row=>row.slice());
 function measure(){
  let score=0;
  for(const row of layers){
   const prev=[];
   for(const u of row){
    for(const c of u.down)for(const x of prev)if(x>c.rank)score++;
    for(const c of u.down)prev.push(c.rank);
   }
  }
  return score;
 }
 for(let pass=0;pass<(block.length>6?14:2);pass++){
  const down=pass%2===0;
  for(let n=1;n<layers.length;n++){
   const j=down?n:layers.length-n-1;
   const row=layers[j],other=layers[down?j-1:j+1];
   const side=down?'up':'down';
   for(const u of row){
    const peers=u[side].map(v=>v.rank);
    u.weight=peers.length?middle(peers):((u.rank+.5)*other.length/row.length-.5);
   }
   row.sort((a,b)=>a.weight-b.weight||a.rank-b.rank);
   stamp(row);
  }
  const score=measure();
  if(score<best){best=score;order=layers.map(row=>row.slice())}
  if(!score)break;
 }
 // Turn partner chains to face the parent groups on the correct side.
 for(const row of order){
  stamp(row);
  for(const u of row){
   if(u.members.length<2)continue;
   const byParent=u.members.map(i=>belong.get(i).incoming.get(i)?.rank);
   const known=byParent.filter(Number.isFinite);
   if(known.length>1&&known[0]>last(known))u.members.reverse();
  }
 }
 return {layers:order,routes};
}

// Projection onto ordered, non-overlapping intervals. Consecutive families
// share the available space instead of pushing everyone to the right.
function project(row,target){
 let span=0;
 const groups=[];
 for(let i=0;i<row.length;i++){
  const u=row[i];
  span+=u.width/2;
  u.offset=span;
  const [x,w]=target(u);
  groups.push({start:i,stop:i,sum:(x-span)*w,w});
  while(groups.length>1){
   const b=last(groups),a=groups[groups.length-2];
   if(a.sum/a.w<=b.sum/b.w)break;
   a.stop=b.stop;a.sum+=b.sum;a.w+=b.w;groups.pop();
  }
  const adjacent=u.up.length&&u.up[0]===row[i+1]?.up[0];
  span+=u.width/2+(adjacent?28:64);
 }
 for(const g of groups)for(let j=g.start;j<=g.stop;j++)row[j].x=g.sum/g.w+row[j].offset;
}
function coordinates(layers,belong,P){
 for(const row of layers){
  project(row,()=>[0,1]);
  const center=(row[0].x+last(row).x)/2;
  for(const u of row)u.x-=center;
 }
 for(let pass=0;pass<58;pass++){
  const down=pass%2===0;
  for(let n=0;n<layers.length;n++){
   const j=down?n:layers.length-1-n;
   project(layers[j],u=>{
    const incoming=u.up.map(x=>x.x),outgoing=u.down.map(x=>x.x);
    let goal=u.x,w=1;
    if(incoming.length&&outgoing.length){
     goal=avg(incoming)*.58+(Math.min(...outgoing)+Math.max(...outgoing))*.21;
     w=3;
    }else if(incoming.length)goal=avg(incoming);
    else if(outgoing.length)goal=(Math.min(...outgoing)+Math.max(...outgoing))/2;
    return [goal,w];
   });
  }
 }
 // Sparse upper rows benefit from a compact opening. Do not spread two
 // brothers over the entire width of their respective descendant lines.
 for(let j=1;j<layers.length;j++){
  const row=layers[j];
  if(row.length>48&&!row.some(u=>u.up.some(v=>v.members.some(i=>i===724||i===727))))continue;
  for(const u of row){
   // A child with one recorded parent belongs on that parent's side of
   // the couple. Do not send its line across a shared child's connector.
   const anchors=u.members.flatMap(i=>P[i].p.filter(k=>belong.has(k)).map(k=>{
    const v=belong.get(k);
    return v.x+(v.members.indexOf(k)-(v.members.length-1)/2)*step;
   }));
   const p=anchors.length?avg(anchors):u.up.length?avg(u.up.map(v=>v.x)):u.x;
   u.weight=p+Math.max(-34,Math.min(34,(u.x-p)*.05));
  }
  row.sort((a,b)=>a.weight-b.weight);
  project(row,u=>{
   const parents=u.up.map(v=>v.x);
   if(!parents.length)return [u.x,.3];
   const p=avg(parents);
   const max=u.up.length===1&&u.up[0].members.includes(726)?155:310;
   return [p+Math.max(-max,Math.min(max,u.x-p)),u.members.some(i=>i===724||i===727)?10:1];
  });
 }
}

function grid(block,belong,P){
 const {layers,routes}=arrangeLayers(block,belong,P);
 coordinates(layers,belong,P);
 let left=Infinity,right=-Infinity;
 for(const row of layers)for(const u of row){
  left=Math.min(left,u.x-u.width/2);right=Math.max(right,u.x+u.width/2);
 }
 const nodes=[],couples=[],links=[];
 const xAt=i=>{const u=belong.get(i);return u.x-left+(u.members.indexOf(i)-(u.members.length-1)/2)*step};
 const bundles=new Map();
 for(const u of block){
  for(const i of u.members){
   const x=xAt(i),y=u.row*ROW+HEIGHT/2;
   nodes.push({id:i,x,y,row:u.row});
   for(const j of P[i].s)if(i<j&&belong.has(j)){
    const xx=xAt(j),a=Math.min(x,xx),b=Math.max(x,xx);
    couples.push({a:i,b:j,x1:a+CARD/2,x2:b-CARD/2,y,across:b-a>step+1});
   }
   const parents=P[i].p.filter(j=>belong.has(j));
   if(!parents.length)continue;
   const code=parents.slice().sort((a,b)=>a-b).join('/');
   if(!bundles.has(code))bundles.set(code,{parents,children:[]});
   bundles.get(code).children.push(i);
  }
 }
 for(const {parents,children} of bundles.values()){
  const source=belong.get(parents[0]);
  const from=parents.map(xAt),to=children.map(i=>{
   const dest=belong.get(i);
   const via=(routes.get(source.key+':'+dest.key)||[]).map(v=>({x:v.x-left,row:v.row}));
   return {id:i,x:xAt(i),row:dest.row,via};
  });
  const ends=to.map(v=>v.via[0]?.x??v.x);
  const single=parents.length===1&&source.members.length>1;
  const offset=single?(from[0]<source.x-left?-36:36):0;
  links.push({parents,children,from,to,offset,row:source.row,min:Math.min(...from,...ends)-Math.abs(offset),max:Math.max(...from,...ends)+Math.abs(offset)});
 }
 // Stagger horizontal runs to separate unrelated families in dense rows.
 const lanes=new Map();
 links.sort((a,b)=>a.min-b.min||a.max-b.max);
 for(const link of links){
  if(!lanes.has(link.row))lanes.set(link.row,[]);
  const row=lanes.get(link.row);
  let lane=row.findIndex(end=>end+10<link.min);
  if(lane===-1)lane=row.length;
  row[lane]=link.max;link.lane=lane;
 }
 for(const link of links){
  const n=lanes.get(link.row).length;
  link.mid=link.row*ROW+HEIGHT+(n>1?39+link.lane*32/(n-1):49);
 }
 return {nodes,links,couples,width:right-left,height:(layers.length-1)*ROW+HEIGHT,levels:layers.length};
}

export function layout(P,ids){
 if(!ids.size)return {width:0,height:0,nodes:[],links:[],couples:[],blocks:[]};
 const {units,belong}=associate(P,ids);
 for(const u of units)u.incoming=new Map(u.members.map(i=>[i,belong.get(P[i].p.find(j=>belong.has(j)))]));
 const groups=connected(units).map(block=>grid(block,belong,P));
 const biggest=groups[0],rest=groups.slice(1);
 const separate=rest.length&&biggest.nodes.length>ids.size*.5;
 const pack=separate?rest:groups;
 const area=pack.reduce((n,b)=>n+(b.width+80)*(b.height+100),0);
 const maxW=Math.max(...pack.map(b=>b.width),Math.min(5700,Math.sqrt(area*2.1)));
 let x=0,y=0,h=0,w=0;
 for(const b of pack){
  if(x&&x+b.width>maxW){y+=h+112;h=x=0}
  b.x=x;b.y=y;
  h=Math.max(h,b.height);w=Math.max(w,x+b.width);
  x+=b.width+82;
 }
 if(separate){
  const start=biggest.nodes.find(v=>v.id===726)?.x??biggest.width/2;
  const offset=Math.max(0,Math.min(biggest.width-w,start-w/2));
  biggest.x=biggest.y=0;
  for(const b of rest){b.x+=offset;b.y+=biggest.height+170}
 }
 const nodes=[],links=[],couples=[],blocks=[];
 for(const b of groups){
  const dx=b.x,dy=b.y;
  blocks.push({x:dx,y:dy,width:b.width,height:b.height,count:b.nodes.length,first:b.nodes[0].id});
  for(const n of b.nodes)nodes.push({...n,x:n.x+dx,y:n.y+dy});
  for(const c of b.couples)couples.push({...c,x1:c.x1+dx,x2:c.x2+dx,y:c.y+dy});
  for(const l of b.links)links.push({...l,dx,dy});
 }
 const width=Math.max(...blocks.map(b=>b.x+b.width)),height=Math.max(...blocks.map(b=>b.y+b.height));
 return {width,height,nodes,couples,links,blocks,separate:!!separate};
}
