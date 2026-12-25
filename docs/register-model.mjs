// Restrict every edge to the selected family, including married and maiden
// names. A shared surname alone never connects two lines.
export function familyRegister(members){
 const byId=new Map(members.map(p=>[p.i,p]));
 const adj=new Map([...byId.keys()].map(id=>[id,[]]));
 function connect(i,j,step){
  if(!adj.has(j))return;
  adj.get(i).push([j,step]);
  adj.get(j).push([i,-step]);
 }
 for(const p of byId.values()){
  for(const id of p.p||[])connect(p.i,id,-1);
  for(const id of p.s||[])if(id>p.i||!byId.get(id)?.s?.includes(p.i))connect(p.i,id,0);
 }
 const levels=new Map(),components=[],unplaced=[];
 for(const start of byId.keys()){
  if(levels.has(start))continue;
  const ids=[start];
  levels.set(start,0);
  let min=0,max=0,ambiguous=false;
  // Propagate in both directions. A person whose parents are unknown can
  // still be placed via a documented spouse or child.
  for(const i of ids){
   for(const [j,step] of adj.get(i)){
    const level=levels.get(i)+step;
    if(levels.has(j)){
     if(levels.get(j)!==level)ambiguous=true;
     continue;
    }
    ids.push(j);
    levels.set(j,level);
    min=Math.min(min,level);max=Math.max(max,level);
   }
  }
  // A pair without an intergenerational edge is not a new dynasty. If a
  // future import has conflicting ranks, avoid assigning arbitrary numbers.
  if(ambiguous||min===max){
   for(const id of ids)unplaced.push(byId.get(id));
   continue;
  }
  const roots=ids.filter(i=>levels.get(i)===min).map(i=>byId.get(i)).sort((a,b)=>a.i-b.i);
  components.push({roots,min,ids});
 }
 components.sort((a,b)=>b.ids.length-a.ids.length||a.roots[0].i-b.roots[0].i);
 const lines=[],generations=[],lineById=new Map();
 for(const {roots,min,ids} of components){
  const id=lines.length+1;
  lines.push({id,roots,size:ids.length});
  for(const i of ids){
   const index=levels.get(i)-min;
   generations[index]??={number:index+1,people:[]};
   generations[index].people.push(byId.get(i));
   lineById.set(i,id);
  }
 }
 return {generations,lines,lineById,unplaced};
}
