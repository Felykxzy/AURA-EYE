const {chromium}=require('playwright'), fs=require('node:fs'), assert=require('node:assert/strict');
const path=require('node:path');
const dir=process.env.AURA_ASSETS||__dirname;
(async()=>{
 const b=await chromium.launch({executablePath:await require('@sparticuz/chromium').executablePath(),args:[...require('@sparticuz/chromium').args,'--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const results=[];
 try{
 for(const original of [false,true]){
 const p=await b.newPage({viewport:{width:480,height:360}}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://**/*',route=>{let name=new URL(route.request().url()).pathname.split('/').pop();if(name==='three.module.js')name='three.mjs';if(name==='qrcode.min.js')return route.fulfill({body:''});return route.fulfill({path:path.join(dir,name),headers:{'Access-Control-Allow-Origin':'*'}})});
 await p.route('http://127.0.0.1:8777/**',route=>route.fulfill({path:path.resolve(process.argv[2]||path.join(dir,'motion-alpha4.html')),contentType:'text/html'}));
 await p.goto('http://127.0.0.1:8777/?autotest'+(original?'&avatar=original':''));await p.waitForFunction(()=>window.__auraTest?.ready(),null,{timeout:15000});
 const result=await p.evaluate(async()=>{
 const a=window.__auraTest, frame=()=>new Promise(r=>requestAnimationFrame(r)), base=a.snapshot().pose;
 const sub=(x,y)=>x.map((v,i)=>v-y[i]), add=(x,y)=>x.map((v,i)=>v+y[i]), norm=x=>Math.hypot(...x), unit=x=>x.map(v=>v/Math.max(1e-9,norm(x))), scale=(v,k)=>v.map(x=>x*k);
 const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,unit(a).reduce((sum,x,i)=>sum+x*unit(b)[i],0))))*180/Math.PI;
 const specs=[[1,3],[2,4],[3,5],[4,6],[7,9],[8,10],[9,11],[10,12]];
 const names=['leftUpperArm','rightUpperArm','leftForearm','rightForearm','leftThigh','rightThigh','leftShin','rightShin'];
 const poses=[
 ['neutral',null,null],['T-pose',[-1,0,0],[-1,0,0]],['arms up',[0,1,0],[0,1,0]],['overhead bend',[-.4,.9,0],[.8,.45,0]],['elbow 90',[-1,0,0],[0,1,0]],['reach forward',[0,0,1],[0,0,1]],['cross chest',[-.4,0,1],[.9,.1,.1]],['kneel',null,null],['one knee raised',null,null]];
 const cases=[];a.armIKTest(true);a.contactTest(false);
 for(const [name,u,l] of poses){
  const points=structuredClone(base);
  if(u)for(let i=0;i<2;i++){const mirror=v=>v.map((x,j)=>j===0&&i?-x:x);points[3+i]=add(points[1+i],scale(unit(mirror(u)),norm(sub(base[3+i],base[1+i]))));points[5+i]=add(points[3+i],scale(unit(mirror(l)),norm(sub(base[5+i],base[3+i]))));}
  if(name==='kneel'||name==='one knee raised')for(let i=0;i<(name==='kneel'?2:1);i++){points[9+i]=add(points[7+i],scale(unit([0,-.35,1]),norm(sub(base[9+i],base[7+i]))));points[11+i]=add(points[9+i],scale(unit([0,-1,-.2]),norm(sub(base[11+i],base[9+i]))));}
  a.pose(points);for(let i=0;i<14;i++)await frame();
  const snap=a.snapshot(), byJoint={};for(let i=0;i<specs.length;i++){const [from,to]=specs[i];byJoint[names[i]]=angle(sub(points[to],points[from]),snap.bones[i].direction);}
  const elbowExpected=[0,1].map(i=>angle(sub(points[3+i],points[1+i]),sub(points[5+i],points[3+i])));
  const elbowActual=a.elbowAngles().map(x=>x*180/Math.PI);
  const round=v=>Math.round(v*100)/100;
  cases.push({name,anglesDeg:Object.fromEntries(Object.entries(byJoint).map(([k,v])=>[k,round(v)])),elbowExpectedDeg:elbowExpected.map(round),elbowActualDeg:elbowActual.map(round),elbowErrorDeg:elbowExpected.map((x,i)=>round(Math.abs(x-elbowActual[i]))),wristErrorUnits:a.armErrors().map(round)});
 }
 return {rig:a.boneReport(),cases};
 });
 assert.equal(errors.length,0,errors.join('\n'));assert.equal(result.rig.arms,8);
 const all=result.cases.flatMap(c=>Object.values(c.anglesDeg));assert(all.every(Number.isFinite));
 results.push({model:original?'Original':'Brian',meanDirectionErrorDeg:Math.round(all.reduce((a,b)=>a+b,0)/all.length*100)/100,worstDirectionErrorDeg:Math.max(...all),...result});
 }
 }finally{await b.close()}
 const report={method:'Synthetic target poses; 14 render frames per pose; direction angle versus commanded segments; wrist distance in scene units, not physical metres. No real-camera accuracy measured.',results};
 fs.writeFileSync(process.env.AURA_REPORT||'accuracy-report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(results.map(({model,meanDirectionErrorDeg,worstDirectionErrorDeg,cases})=>({model,meanDirectionErrorDeg,worstDirectionErrorDeg,worstCase:cases.reduce((a,b)=>Math.max(...Object.values(a.anglesDeg))>Math.max(...Object.values(b.anglesDeg))?a:b).name})),null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
