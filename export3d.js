// Sample the union of spheres and bond capsules. Marching tetrahedra share
// grid-edge intersections across cells to avoid ambiguous saddle faces.
(function(){
'use strict';
// Van der Waals radii (Å, Bondi), the same table as studio.js VDW; fallback 1.8.
const radii={H:1.2,C:1.7,N:1.55,O:1.52,F:1.47,P:1.8,S:1.8,Cl:1.75,Br:1.85,I:1.98,Na:2.27,K:2.75,Li:1.82,Mg:1.73,Si:2.1,B:1.92,Se:1.9};
function mesh(state,mm=10,showH=true){
  if(!Number.isFinite(mm)||mm<1||mm>100) throw Error('Invalid scale.');
  const atoms=state.atoms.filter(a=>showH||a.elem!=='H');
  if(!atoms.length||atoms.length>500) throw Error('Select 1–500 visible atoms.');
  const sphere=state.style==='sphere', step=sphere?.16:.08;
  const pos=new Map(),lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
  for(const a of atoms){
    const p=[a.x,a.y,a.z];
    if(!p.every(v=>Number.isFinite(v)&&Math.abs(v)<1e5))throw Error('Invalid atom coordinates.');
    pos.set(a.index,p);
    p.forEach((v,i)=>{lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v)});
  }
  const origin=lo.map(x=>x-(sphere?2.5:1));
  const dims=hi.map((v,i)=>Math.ceil((v-origin[i]+lo[i]-origin[i])/step)+1);
  const [nx,ny,nz]=dims,N=nx*ny*nz;
  if(N>5000000)throw Error('Model too large for mesh export.');
  const stride=[1,nx,nx*ny], field=new Float32Array(N).fill(10);
  function capsule(a,b,r){
    const d=b.map((v,i)=>v-a[i]),len=d.reduce((s,x)=>s+x*x,0);
    const start=a.map((v,i)=>Math.max(0,Math.floor((Math.min(v,b[i])-r-origin[i])/step)-1));
    const end=a.map((v,i)=>Math.min(dims[i]-1,Math.ceil((Math.max(v,b[i])+r-origin[i])/step)+1));
    for(let z=start[2];z<=end[2];z++)for(let y=start[1];y<=end[1];y++)for(let x=start[0];x<=end[0];x++){
      const u=origin[0]+x*step-a[0],v=origin[1]+y*step-a[1],w=origin[2]+z*step-a[2];
      const t=len?Math.max(0,Math.min(1,(u*d[0]+v*d[1]+w*d[2])/len)):0;
      const i=x+nx*(y+ny*z);
      field[i]=Math.min(field[i],Math.sqrt((u-d[0]*t)**2+(v-d[1]*t)**2+(w-d[2]*t)**2)-r);
    }
  }
  for(const a of atoms){
    const p=pos.get(a.index);
    capsule(p,p,(radii[a.elem]||1.8)*(sphere?1:.25));
  }
  if(!sphere)for(const {a,b} of state.bonds){
    if(pos.has(a)&&pos.has(b))capsule(pos.get(a),pos.get(b),.145);
  }
  const ids=new Map(),points=[],faces=[];
  const tetra=[[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
  function vertex(i,x,y,z,a,b){
    const u=i+offsets[a],v=i+offsets[b],key=Math.min(u,v)*N+Math.max(u,v);
    if(ids.has(key))return ids.get(key);
    const t=Math.max(.001,Math.min(.999,field[u]/(field[u]-field[v])));
    const id=points.length;
    points.push([x,y,z].map((c,j)=>{
      const p=(a>>j)&1,q=(b>>j)&1;
      return Math.fround(mm*(origin[j]+step*(c+p+t*(q-p))-(lo[j]+hi[j])/2));
    }));
    ids.set(key,id);
    return id;
  }
  function face(a,b,c,inside,outside){
    const u=points[b].map((x,j)=>x-points[a][j]),v=points[c].map((x,j)=>x-points[a][j]);
    let dot=0;
    for(let j=0;j<3;j++){
      const k=(j+1)%3,l=(j+2)%3;
      dot+=(u[k]*v[l]-u[l]*v[k])*(((outside>>j)&1)-((inside>>j)&1));
    }
    faces.push(dot>0?[a,b,c]:[a,c,b]);
    if(faces.length>450000)throw Error('Mesh too large for export.');
  }
  const offsets=Array.from({length:8},(_,k)=>(k&1)+((k>>1)&1)*nx+(k>>2)*nx*ny);
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
    const i=x+nx*(y+ny*z);
    let mask=0;
    for(let k=0;k<8;k++)if(field[i+offsets[k]]<0)mask|=1<<k;
    if(!mask||mask===255)continue;
    for(const corners of tetra){
      const inside=[],outside=[];
      for(const k of corners)(mask&(1<<k)?inside:outside).push(k);
      if(!inside.length||!outside.length)continue;
      const crossings=[];
      for(const a of inside)for(const b of outside)crossings.push(vertex(i,x,y,z,a,b));
      const [a,b,c,d]=crossings;
      face(a,b,c,inside[0],outside[0]);
      if(d!==undefined)face(b,d,c,inside[0],outside[0]);
    }
  }
  ids.clear();
  // Reject open edges, ambiguous four-face edges and separated components.
  const edges=new Map(),parent=points.map((_,i)=>i);
  function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
  for(const f of faces)for(let j=0;j<3;j++){
    const a=f[j],b=f[(j+1)%3],k=Math.min(a,b)*points.length+Math.max(a,b);
    if(a<0||b<0||edges.has(k)&&edges.get(k)!==b)throw Error('Ambiguous mesh. Try another style.');
    edges.set(k,edges.has(k)?-1:a);
    parent[root(a)]=root(b);
  }
  if(!points.length||[...edges.values()].some(n=>n!==-1)||parent.some((_,i)=>root(i)!==root(0)))
    throw Error('The model has separate parts (for example ions). Select Space-filling, or load a single molecule.');
  return {points,faces};
}
function encode({points,faces},format){
  if(format==='obj')return new Blob(['# millimetres\n',points.map(p=>'v '+p.join(' ')).join('\n'),'\n',
    faces.map(f=>'f '+f.map(i=>i+1).join(' ')).join('\n'),'\n'],{type:'model/obj'});
  if(format!=='stl')throw Error('Unknown file format.');
  const data=new DataView(new ArrayBuffer(84+50*faces.length));
  data.setUint32(80,faces.length,true);
  faces.forEach((f,i)=>{
    const [a,b,c]=f.map(j=>points[j]),u=b.map((x,k)=>x-a[k]),v=c.map((x,k)=>x-a[k]);
    const n=u.map((_,j)=>u[(j+1)%3]*v[(j+2)%3]-u[(j+2)%3]*v[(j+1)%3]);
    const len=Math.hypot(...n);
    if(!len)throw Error('Degenerate triangle.');
    [...n.map(x=>x/len),...a,...b,...c].forEach((x,k)=>data.setFloat32(84+i*50+k*4,x,true));
  });
  return new Blob([data],{type:'model/stl'});
}
if(typeof module!=='undefined'){module.exports={mesh,encode};return;}
const row=document.querySelector('.sharerow');
const scale=document.createElement('select');
scale.setAttribute('aria-label','Millimetres per angstrom');
for(const mm of [5,10,20])scale.add(new Option(mm+' mm/Å',mm,false,mm===10));
row.append(scale);
// One "Transparent PNG" button (share.js) uses Studio.printPNG(2); here only the meshes.
for(const kind of ['STL','OBJ']){
  const btn=document.createElement('button');
  btn.type='button';btn.textContent=kind;row.append(btn);
  btn.onclick=async()=>{
    const state=molApp.current();
    try{
      if(!state.loaded||state.sview!=='3d')throw Error('Select a loaded 3D model.');
      let blob;
      const png=kind.startsWith('PNG'),ext=png?'png':kind.toLowerCase();
      if(png){
        if(state.renderer!=='studio'||!window.Studio)throw Error('Select Studio for a transparent PNG.');
        blob=await Studio.printPNG(Number(kind[4]));
      }else{
        if(!['sphere','ballstick'].includes(state.style))throw Error('Select Ball and stick or Space-filling.');
        blob=encode(mesh(state,Number(scale.value),document.getElementById('hydrogensBtn').classList.contains('on')),ext);
      }
      const a=document.createElement('a');
      a.download=MolShare.fileBase(state.title)+'.'+ext;
      a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      molApp.setStatus(png?'Transparent image saved.':'Mesh saved. Set the import unit to mm.');
    }catch(e){molApp.setStatus(e.message,true)}
  };
}
})();
