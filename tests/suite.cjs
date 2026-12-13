const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const assets=process.env.AURA_ASSETS||process.cwd();
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const pct=(a,q)=>[...a].sort((a,b)=>a-b)[Math.ceil(a.length*q)-1];
const check=x=>{if(typeof x==='number')assert(Number.isFinite(x));else if(x&&typeof x==='object')Object.values(x).forEach(check)};
async function measure(){
 const api=window.__auraTest,base=api.snapshot().pose;
 const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
 const sub=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]),len=a=>Math.hypot(...a);
 const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,a.reduce((s,x,i)=>s+x*b[i],0)/len(a)/len(b))))*180/Math.PI;
 const make=(yaw,bend,knee)=>{
  const p=structuredClone(base);
  for(let i=0;i<2;i++){
   const side=i?1:-1,rad=yaw*Math.PI/180,flex=bend*Math.PI/180;
   const limb=(j,v)=>p[j+i]=add(p[j+i-2],v.map(x=>x*len(sub(base[j+i],base[j+i-2]))));
   limb(3,[side*Math.cos(rad),Math.sin(rad),0]);
   limb(5,[side*Math.cos(rad+flex),Math.sin(rad+flex),0]);
   const k=knee*Math.PI/180;
   limb(9,[0,-Math.cos(k),Math.sin(k)]);limb(11,[0,-1,0]);
  }return p;
 };
 const joints=[[1,3],[2,4],[3,5],[4,6],[7,9],[8,10],[9,11],[10,12]];
 const rows=[];api.armIKTest(true);
 const run=(id,p)=>{
  api.pose(p);api.step(30);
  const s=api.snapshot(),angles=joints.map(([u,v],i)=>angle(sub(p[v],p[u]),s.bones[i].direction));
  const elbows=api.elbowAngles().map((x,i)=>Math.abs(x*180/Math.PI-angle(sub(p[3+i],p[1+i]),sub(p[5+i],p[3+i]))));
  rows.push({id,angles,elbows,wrists:api.armErrors()});
 };
 for(const yaw of [-70,-40,-10,0,25,55,85])for(const flex of [0,30,60,90,120])for(const knee of [0,30,60])run([yaw,flex,knee].join('/'),make(yaw,flex,knee));
 const cross=structuredClone(base);
 for(let i=0;i<2;i++){const sign=i?1:-1;cross[3+i]=add(base[1+i],[sign*.18,-.15,.47]);cross[5+i]=add(cross[3+i],[-sign*.67,.15,.06]);}
 run('cross',cross);
 const hands=[];
 for(const curl of [0,.5,1]){
  const data=[-1,1].map(sign=>{
   const h=[[0,0,0]];
   for(let j=0;j<5;j++){
    let v=[sign*(j-2.5)*.018,.065,0];h.push(v);
    for(let k=1;k<=3;k++){const t=curl*k*.85;v=add(v,[j?0:sign*.012,.025*Math.cos(t),.025*Math.sin(t)]);h.push(v);}
   }return h;
  });
  api.pose(base);api.step(36,data);
  const fingers=api.digits().map(({side,j,k,d})=>{const h=data[side],n=1+4*j+k;return {side,j,k,error:angle(d,sub(h[n+1],h[n]))}});
  hands.push({curl,fingers,wrists:api.armErrors()});
 }
 api.clearHands();api.pose(base);api.step(60);
 const palm=(center,normal)=>({center,normal});
 const head=base[0],mid=base[4].map((x,i)=>(x+base[6][i])/2);
 const contacts=[
 ['palms',[palm([-.05,.5,.4],[1,0,0]),palm([.05,.5,.4],[-1,0,0])],.024],
 ['head',[palm(add(head,[0,.23,0]),[0,1,0]),null],.195],
 ['forearm',[palm(add(mid,[0,0,.1]),[0,0,1]),null],.075],
 ['apart',[palm([-1,0,0],[1,0,0]),palm([1,0,0],[-1,0,0])],null]
 ].map(([name,palms,want])=>{
  const offsets=api.offsets(base,palms);
  if(!want)return {name,pass:offsets.every(x=>!x)};
  const centers=palms.map((x,i)=>x&&add(x.center,offsets[i]||[0,0,0]));
  const gap=len(sub(centers[0],centers[1]||(name==='head'?head:mid)));
  return {name,gap,pass:Math.abs(gap-want)<1e-5};
 });
 const jitter=[],ref=api.snapshot().bones;
 for(let i=0;i<120;i++){api.step(1);jitter.push(Math.max(...api.snapshot().bones.map((b,j)=>angle(b.direction,ref[j].direction))))}
 const latency=[];
 for(let i=0;i<24;i++){
  const target=make(i%2?0:65,60,0);const prev=api.snapshot().bones[0].direction;const t=performance.now();api.command(target);
  let reached=false;
  for(let n=0;n<30;n++){await new Promise(requestAnimationFrame);if(angle(prev,api.snapshot().bones[0].direction)>3){reached=true;break}}
  if(!reached)throw Error('No visible arm response');latency.push(performance.now()-t);
 }
 const intervals=[];let last=await new Promise(requestAnimationFrame);
 for(let n=0;n<120;n++){const now=await new Promise(requestAnimationFrame);intervals.push(now-last);last=now;}
 return {rows,hands,contacts,jitter,latency,intervals,rig:api.boneReport(),repairs:api.motionMetrics().repairs};
}
const hooks=`window.__auraTest={
 step(n,h){for(let j=0;j<n;j++){if(h)h.forEach((points,i)=>window.__auraTest.hand(i,points));updateHuman(pose,1/60);checkRig()}},
 digits:()=>humanFingerBones.map(({side,j,k,bone,axis})=>({side,j,k,d:axis.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())).toArray()})),
 offsets:(points,palms)=>{const old=[...armConfidence];try{armConfidence.fill(1);return handContactOffsets(points,palms)}finally{armConfidence.splice(0,2,...old)}},
 command:points=>{target=points.map(p=>V(...p))},`;
async function run(){
 const local=process.env.AURA_LOCAL?require('@sparticuz/chromium'):null;
 const browser=await chromium.launch({executablePath:local?await local.executablePath():undefined,args:[...(local?.args||[]),'--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const report={},fail=[];
 try{
 for(const original of [false,true])for(const mode of ['reference','candidate','angles']){
  const model=original?'Original':'Brian';
  const page=await browser.newPage({viewport:{width:480,height:360}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const source=fs.readFileSync(mode==='reference'?process.argv[2]:process.argv[3],'utf8');
  assert(source.includes('window.__auraTest={'));
  await page.route('https://**/*',route=>{
   let name=new URL(route.request().url()).pathname.split('/').pop();
   if(name==='brian-occlusion.mjs')return route.fulfill({path:path.join(assets,name),contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
   if(name==='qrcode.min.js')return route.fulfill({body:''});
   const files={'three.module.js':'build/three.module.js','GLTFLoader.js':'examples/jsm/loaders/GLTFLoader.js','BufferGeometryUtils.js':'examples/jsm/utils/BufferGeometryUtils.js'};
   const file=files[name]&&!local?path.join(process.cwd(),'node_modules/three',files[name]):path.join(assets,name==='three.module.js'?'three.mjs':name);
   if(!files[name]&&!['brian.glb','man-rigged-67-52-experimental.glb'].includes(name))return route.abort();
   return route.fulfill({path:file,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.route('http://127.0.0.1:8777/**',r=>{
   const pathname=new URL(r.request().url()).pathname;
   if(pathname==='/brian-occlusion.mjs')return r.fulfill({path:path.join(assets,'brian-occlusion.mjs'),contentType:'text/javascript'});
   return pathname==='/'?r.fulfill({body:source.replace('window.__auraTest={',hooks),contentType:'text/html'}):r.abort();
  });
  await page.goto('http://127.0.0.1:8777/?autotest'+(mode==='angles'?'&arms=angles':'')+(original?'&avatar=original':''));
  await page.waitForFunction(()=>window.__auraTest?.ready(),null,{timeout:30000});
  const v=await page.evaluate(measure);check(v);assert.deepEqual(errors,[]);assert.equal(v.rig.arms,8);assert.equal(v.rows.length,106);
  assert(v.hands.every(h=>h.fingers.length===30));assert(v.intervals.every(x=>x>0));
  const summary={motionDeg:mean(v.rows.flatMap(c=>c.angles)),elbowDeg:mean(v.rows.flatMap(c=>c.elbows)),wristUnits:mean(v.rows.flatMap(c=>c.wrists)),fingerDeg:mean(v.hands.flatMap(h=>h.fingers.map(f=>f.error))),contacts:v.contacts.filter(c=>c.pass).length,jitterDeg:Math.max(...v.jitter),latencyMedianMs:pct(v.latency,.5),latencyP95Ms:pct(v.latency,.95),fps:1000/mean(v.intervals),low1:1000/mean([...v.intervals].sort((a,b)=>b-a).slice(0,Math.ceil(v.intervals.length*.01))),stalls50ms:v.intervals.filter(x=>x>50).length};
  check(summary);(report[model]??={})[mode]={summary,...v};console.log(model,mode,summary);
  if(mode==='candidate'){
   const ref=report[model].reference.summary;
   for(const key of ['motionDeg','elbowDeg','fingerDeg','wristUnits'])if(summary[key]>ref[key]*1.05+(key==='wristUnits'?.005:.25))fail.push(model+' '+key);
   if(summary.contacts<4||summary.jitterDeg>1||v.repairs)fail.push(model+' contact/jitter/repairs');
  }
  await page.goto('about:blank');
 }
 }finally{await browser.close()}
 fs.writeFileSync('aura-results.json',JSON.stringify({report,fail},null,2));
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Alpha 4 · synthetic benchmark\n\n'+Object.entries(report).map(([name,data])=>'### '+name+'\n\nMetric | Reference | Candidate | Angles\n---|---:|---:|---:\n'+Object.keys(data.candidate.summary).map(k=>[k,data.reference.summary[k].toFixed(3),data.candidate.summary[k].toFixed(3),data.angles.summary[k].toFixed(3)].join(' | ')).join('\n')).join('\n\n')+'\n\nRegressions: '+(fail.join(', ')||'none')+'\n');
 assert.deepEqual(fail,[]);
}
run().catch(e=>{console.error(e);process.exitCode=1});
