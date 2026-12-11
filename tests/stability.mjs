import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const original=process.env.AURA_AVATAR==='original';

// Long-run stability, memory/resource growth, tracking-loss recovery (hands, face), rapid motion, control-pose screenshots.
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info','--js-flags=--expose-gc']});
fs.mkdirSync('test-results',{recursive:true});
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(dot(a,b))));
const round=(v,d=3)=>v==null?null:+v.toFixed(d);
const rest=[[0,1.35,0],[-.42,.78,0],[.42,.78,0],[-.65,.15,0],[.65,.15,0],[-.72,-.45,0],[.72,-.45,0],[-.23,-.45,0],[.23,-.45,0],[-.25,-1.12,0],[.25,-1.12,0],[-.25,-1.78,0],[.25,-1.78,0]];
const withArms=a=>{const p=rest.map(v=>[...v]);p.splice(3,4,...a);return p};
const squat=(()=>{const p=rest.map(v=>[...v]);p[9]=[-.25,-.85,.55];p[10]=[.25,-.85,.55];p[11]=[-.25,-1.45,.1];p[12]=[.25,-1.45,.1];return p})();
const POSES={rest,tpose:withArms([[-1,.78,0],[1,.78,0],[-1.6,.78,0],[1.6,.78,0]]),armsUp:withArms([[-.65,1.35,0],[.65,1.35,0],[-.65,1.9,0],[.65,1.9,0]]),reach:withArms([[-.42,.78,.6],[.42,.78,.6],[-.42,.78,1.2],[.42,.78,1.2]]),elbow:withArms([[-.9,.3,0],[.9,.3,0],[-.9,.8,.4],[.9,.8,.4]]),squat};
const hand=[[0,0,0]];for(let j=0;j<5;j++)for(let k=0;k<4;k++)hand.push([(j-2)*.035,.08+k*.035,0]);
const bent=hand.map((p,i)=>i>0&&((i-1)%4)>0?[p[0],.08+Math.sin(((i-1)%4)*.55)*.05,Math.cos(((i-1)%4)*.55)*.05-.05]:p);
const report={poses:[],rapid:null,recovery:null,long:null,errors:[],consoleErrors:[],failure:null};
const page=await browser.newPage({viewport:{width:900,height:700}});
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|favicon/i.test(m.text()))report.consoleErrors.push(m.text())});
const snap=()=>page.evaluate(()=>window.__auraTest.snapshot());
async function screenRange(){
 const png=await page.screenshot({clip:{x:0,y:0,width:900,height:560}});
 return page.evaluate(async b64=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let min=255,max=0;for(let i=0;i<d.length;i+=4){const v=d[i];if(v<min)min=v;if(v>max)max=v}return max-min},png.toString('base64'));
}
const mem=()=>page.evaluate(()=>{window.gc&&window.gc();const m=performance.memory;return {heapMB:m?m.usedJSHeapSize/1048576:null,...window.__auraTest.resources()}});
const qOk=s=>[...s.bones,...s.fingers,...s.spine,...s.shoulders].every(x=>x.q.length===4&&x.q.every(Number.isFinite)&&Math.abs(Math.hypot(...x.q)-1)<1e-3);
try{
 await page.goto('http://127.0.0.1:8080/'+(process.env.AURA_ENGINE==='nme'?'neural-motion.html':'entity-experimental.html')+'?fixedQuality=1&autotest=1'+(original?'&avatar=original':''));
 await page.waitForFunction(()=>window.__auraTest?.ready(),{},{timeout:90000});
 // 1. Control poses: screenshots + blank-frame check (what the page actually shows).
 for(const [name,p] of Object.entries(POSES)){
  await page.evaluate(p=>window.__auraTest.pose(p),p);await page.waitForTimeout(1500);
  const range=await screenRange();await page.screenshot({path:'test-results/pose-'+name+'.png'});
  report.poses.push({name,range});
 }
 // 2. Rapid motion: fast alternation of extreme poses must never produce NaN or non-unit rotations.
 const seq=[POSES.tpose,POSES.reach,POSES.armsUp,POSES.squat,POSES.elbow];
 await page.evaluate(async seq=>{for(let i=0;i<60;i++){window.__auraTest.pose(seq[i%seq.length]);await new Promise(r=>setTimeout(r,45))}},seq);
 const rapid=await snap();
 report.rapid={finite:qOk(rapid)};
 // 3. Tracking-loss recovery: hands and face must return to rest once data stops arriving.
 await page.evaluate(p=>window.__auraTest.pose(p),rest);
 const fingerDev=async()=>Math.max(...(await snap()).fingers.map(f=>angle(f.q,f.rest)));
 for(let i=0;i<12;i++){await page.evaluate(([a,b])=>{window.__auraTest.hand(0,a);window.__auraTest.hand(1,b)},[bent,bent.map(v=>[-v[0],v[1],v[2]])]);await page.waitForTimeout(80)}
 const handActive=await fingerDev();
 await page.waitForTimeout(2000);
 const handAfter=await fingerDev();
 const keys=Object.keys((await snap()).morphs[0]||{});
 const morphMax=async()=>Math.max(0,...(await snap()).morphs.flatMap(m=>Object.values(m)));
 for(let i=0;i<10;i++){await page.evaluate(k=>window.__auraTest.face(Object.fromEntries(k.map(n=>[n,1]))),keys);await page.waitForTimeout(80)}
 const faceActive=await morphMax();
 await page.waitForTimeout(2000);
 const faceAfter=await morphMax();
 report.recovery={handActive:round(handActive),handAfter:round(handAfter),faceActive:round(faceActive),faceAfter:round(faceAfter),morphChannels:new Set((await snap()).morphs.flatMap(m=>Object.keys(m))).size};
 // 4. Long run (~20 s) with continuous tracking input; resource counts and JS heap must stay flat.
 await page.evaluate(p=>window.__auraTest.pose(p),rest);
 const samples=[],names=['tpose','reach','armsUp','elbow','squat'];let maxGap=0,blank=0;
 for(let c=0;c<10;c++){
  const pose=POSES[names[c%names.length]];
  const gap=await page.evaluate(async([p,h,ms])=>{window.__auraTest.pose(p);const end=performance.now()+ms;let last=performance.now(),max=0;while(performance.now()<end){window.__auraTest.hand(0,h);window.__auraTest.hand(1,h);window.__auraTest.face({jawOpen:Math.abs(Math.sin(performance.now()/300))});await new Promise(requestAnimationFrame);const n=performance.now();max=Math.max(max,n-last);last=n}return max},[pose,bent,2000]);
  maxGap=Math.max(maxGap,gap);
  if((await page.evaluate(()=>window.__auraTest.readback().range))<=10)blank++;
  samples.push(await mem());
 }
 const warm=samples[1],last=samples[samples.length-1];
 report.long={cycles:samples.length,maxFrameGapMs:round(maxGap,1),blankFrames:blank,heapMB:samples.map(s=>round(s.heapMB,1)),heapGrowthMB:round(last.heapMB-warm.heapMB,2),geometries:samples.map(s=>s.geometries),textures:samples.map(s=>s.textures),programs:samples.map(s=>s.programs)};
 const finalSnap=await snap();report.long.finalFinite=qOk(finalSnap);
}catch(e){report.failure=e.message}
await browser.close();
fs.writeFileSync('test-results/stability.json',JSON.stringify(report,null,2));
const r=report;
console.log('::notice title=AURA stability::'+JSON.stringify({poses:r.poses.map(p=>[p.name,p.range]),rapid:r.rapid,recovery:r.recovery,long:r.long&&{gap:r.long.maxFrameGapMs,blank:r.long.blankFrames,heap:r.long.heapMB,growth:r.long.heapGrowthMB,geo:r.long.geometries,tex:r.long.textures,prog:r.long.programs,finite:r.long.finalFinite},errors:r.errors.length,consoleErrors:r.consoleErrors.length,failure:r.failure}));
if(r.failure){console.log('::error title=AURA stability failed::'+r.failure.split('\n')[0]);throw new Error(r.failure)}
assert(r.poses.every(p=>p.range>10),'Blank frame in a control pose: '+JSON.stringify(r.poses));
assert(r.rapid.finite,'Rapid motion produced non-finite or non-unit rotations');
assert(r.recovery.handActive>.1,'Hand data did not move the fingers: '+r.recovery.handActive);
assert(r.recovery.handAfter<.05,'Fingers did not return to rest after hand loss: '+r.recovery.handAfter);
if(original){assert(r.recovery.faceActive>.5,'Face data did not drive morphs: '+r.recovery.faceActive);
assert(r.recovery.faceAfter<.02,'Morphs did not return to zero after face loss: '+r.recovery.faceAfter);
assert(r.recovery.morphChannels>=52,'Facial channels lost: '+r.recovery.morphChannels);}else{assert.equal(r.recovery.morphChannels,0);assert.equal(r.recovery.faceActive,0);assert.equal(r.recovery.faceAfter,0);}
assert.equal(r.long.blankFrames,0,'Blank frames during long run');
assert(r.long.maxFrameGapMs<3000,'Frame stall during long run: '+r.long.maxFrameGapMs);
assert(r.long.finalFinite,'Non-finite rotations after long run');
for(const k of ['geometries','textures','programs'])assert(r.long[k].slice(1).every(v=>v===r.long[k][1]),'GPU resource count grows ('+k+'): '+r.long[k]);
if(r.long.heapGrowthMB!=null)assert(r.long.heapGrowthMB<25,'JS heap grows during long run: '+r.long.heapGrowthMB+' MB');
assert.deepEqual(r.errors,[]);
assert.deepEqual(r.consoleErrors.filter(m=>/webgl|gl_|three/i.test(m)),[]);
