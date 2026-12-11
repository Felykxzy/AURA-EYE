import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Interleaved A/B benchmark: direct WebGL output (default) vs legacy canvas copy (?copy=1).
// Both modes run in the same job, alternating, so runner-speed drift hits both equally.
const ROUNDS=3;
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const round=(v,d=2)=>v==null?null:+v.toFixed(d);
fs.mkdirSync('test-results',{recursive:true});

async function screenshotRange(page){
 const png=await page.screenshot({clip:{x:0,y:0,width:900,height:560}});
 return page.evaluate(async b64=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let min=255,max=0;for(let i=0;i<d.length;i+=4){const v=d[i];if(v<min)min=v;if(v>max)max=v}return max-min},png.toString('base64'));
}

async function bench(mode,scale=1){
 const page=await browser.newPage({viewport:{width:900,height:700}});
 const errors=[],consoleErrors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|favicon/i.test(m.text()))consoleErrors.push(m.text())});
 try{
  await page.goto('http://127.0.0.1:8080/entity-experimental.html?fixedQuality=1&autotest=1'+(mode==='copy'?'&copy=1':mode==='gpu'?'&gpuprofile=1':mode==='noskip'?'&nomorphskip=1':'')+(scale!==1?'&scale='+scale:''));
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Кости пальцев: 30'),{},{timeout:90000});
  const actualMode=await page.evaluate(()=>window.__auraTest.mode());
  const expectedMode=mode==='copy'?'copy':'direct';assert.equal(actualMode,expectedMode,'Output mode mismatch: requested '+mode+', got '+actualMode);
  const metrics=await page.evaluate(async()=>{const runs=[];for(let i=0;i<30;i++)await new Promise(requestAnimationFrame);const start=window.__auraTest.profile();for(let run=0;run<5;run++){const times=[];let last=performance.now();for(let i=0;i<60;i++){await new Promise(requestAnimationFrame);const now=performance.now();times.push(now-last);last=now;}runs.push({fps:1000/(times.reduce((a,b)=>a+b,0)/times.length),p95FrameMs:times.sort((a,b)=>a-b)[56]});}const median=k=>runs.map(r=>r[k]).sort((a,b)=>a-b)[2];const end=window.__auraTest.profile(),frames=end.frames-start.frames,gs=end.gpu.samples-start.gpu.samples;const profile={frames,rigMs:(end.rigMs-start.rigMs)/frames,renderMs:(end.renderMs-start.renderMs)/frames,copyMs:(end.copyMs-start.copyMs)/frames,intervalMs:(end.intervalMs-start.intervalMs)/frames,drawCalls:end.drawCalls,triangles:end.triangles};const gpu={supported:end.gpu.supported,enabled:end.gpu.enabled,samples:gs,avgMs:gs>0?(end.gpu.totalMs-start.gpu.totalMs)/gs:null,maxMs:end.gpu.enabled?end.gpu.maxMs:null,disjoint:end.gpu.disjoint-start.gpu.disjoint,dropped:end.gpu.dropped-start.gpu.dropped};return {fps:median('fps'),p95FrameMs:median('p95FrameMs'),runs,profile,gpu};});
  // Blank-frame checks: what the engine drew, and what the page actually shows on screen.
  let pixelRange;
  if(mode==='copy')pixelRange=await page.evaluate(()=>{const c=document.querySelector('#out'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let min=255,max=0;for(let i=0;i<d.length;i+=4){const v=d[i];if(v<min)min=v;if(v>max)max=v}return max-min});
  else pixelRange=(await page.evaluate(()=>window.__auraTest.readback())).range;
  const screenRange=await screenshotRange(page);
  await page.screenshot({path:'test-results/avatar-'+mode+(scale===1?'':'-scale'+scale)+'.png'});
  if(mode==='direct'&&scale===1)await page.screenshot({path:'test-results/avatar.png'});
  return {mode,scale,...metrics,pixelRange,screenRange,errors,consoleErrors};
 }finally{await page.close()}
}

const results={direct:[],copy:[],gpu:[],noskip:[]};
let failure=null;
try{
 for(let r=0;r<ROUNDS;r++)for(const mode of ['direct','copy',...(r<2?['gpu','noskip']:[])])results[mode].push(await bench(mode));
}catch(e){failure=e}

// Render-scale comparison (indicative, one run each; scale 1 = the 3-round direct result above).
const scalePass=[];
if(!failure)try{for(const sc of [.85,.75,.6])scalePass.push(await bench('direct',sc))}catch(e){failure=e}

const summarize=list=>{if(!list.length)return null;const mid=[...list].sort((a,b)=>a.fps-b.fps)[Math.floor(list.length/2)];return {fps:round(median(list.map(r=>r.fps))),p95FrameMs:round(median(list.map(r=>r.p95FrameMs))),fpsRounds:list.map(r=>round(r.fps)),cpuMsPerFrame:round(mid.profile.rigMs+mid.profile.renderMs+mid.profile.copyMs,3),profile:mid.profile,gpu:mid.gpu,pixelRange:Math.min(...list.map(r=>r.pixelRange)),screenRange:Math.min(...list.map(r=>r.screenRange))}};
const direct=summarize(results.direct),copy=summarize(results.copy),gpuPass=summarize(results.gpu),noSkip=summarize(results.noskip);
const errors=[...results.direct,...results.copy,...results.gpu,...results.noskip,...scalePass].flatMap(r=>r.errors);
const consoleErrors=[...results.direct,...results.copy,...results.gpu,...results.noskip,...scalePass].flatMap(r=>r.consoleErrors);
const primary=results.direct.length?[...results.direct].sort((a,b)=>a.fps-b.fps)[Math.floor(results.direct.length/2)]:null;
const comparison={rounds:ROUNDS,direct,copy,morphIdleSkip:direct&&noSkip?{onFps:direct.fps,offFps:noSkip.fps,offRounds:noSkip.fpsRounds,gainPct:round((direct.fps/noSkip.fps-1)*100,1)}:null,scales:direct?[{scale:1,fps:direct.fps,p95FrameMs:direct.p95FrameMs,renderMs:round(direct.profile.renderMs,3)},...scalePass.map(r=>({scale:r.scale,fps:round(r.fps),p95FrameMs:round(r.p95FrameMs),renderMs:round(r.profile.renderMs,3),pixelRange:r.pixelRange,screenRange:r.screenRange}))]:null,directVsCopyFpsPct:direct&&copy?round((direct.fps/copy.fps-1)*100,1):null,gpuProfile:gpuPass&&{...gpuPass,queryOverheadPct:direct?round((gpuPass.fps/direct.fps-1)*100,1):null},note:'CI uses SwiftShader (software GL): GPU timer queries are usually unsupported there and FPS is not representative of real devices.'};
fs.writeFileSync('test-results/benchmark.json',JSON.stringify({metrics:primary&&{fps:primary.fps,p95FrameMs:primary.p95FrameMs,runs:primary.runs,profile:primary.profile,gpu:gpuPass?gpuPass.gpu:primary.gpu,pixelRange:direct.pixelRange,screenRange:direct.screenRange},comparison,errors,consoleErrors,failure:failure&&failure.message},null,2));
console.log(JSON.stringify(comparison,null,2));
// One-line summary so results can be read from the check-run annotations without downloading artifacts.
console.log('::notice title=AURA benchmark::'+JSON.stringify({direct:direct&&{fps:direct.fps,rounds:direct.fpsRounds,p95:direct.p95FrameMs,cpu:direct.cpuMsPerFrame,px:direct.pixelRange,shot:direct.screenRange},copy:copy&&{fps:copy.fps,rounds:copy.fpsRounds,p95:copy.p95FrameMs,cpu:copy.cpuMsPerFrame,px:copy.pixelRange,shot:copy.screenRange},pct:comparison.directVsCopyFpsPct,skip:comparison.morphIdleSkip&&[comparison.morphIdleSkip.onFps,comparison.morphIdleSkip.offFps,comparison.morphIdleSkip.gainPct],scales:comparison.scales&&comparison.scales.map(s=>[s.scale,s.fps,s.p95FrameMs]),gpuPass:gpuPass&&{fps:gpuPass.fps,rounds:gpuPass.fpsRounds,p95:gpuPass.p95FrameMs,gpu:gpuPass.gpu,overheadPct:comparison.gpuProfile.queryOverheadPct,px:gpuPass.pixelRange,shot:gpuPass.screenRange},errors:errors.length,consoleErrors:consoleErrors.length,failure:failure&&failure.message}));
await browser.close();
if(failure){console.log('::error title=AURA benchmark failed::'+String(failure.message).split('\n')[0]);throw failure}
assert(direct.fps>=10,'FPS below minimum CI floor');
assert(direct.pixelRange>10,'Blank render (direct, WebGL readback)');
assert(direct.screenRange>10,'Blank render (direct, screenshot)');
assert(copy.pixelRange>10,'Blank render (copy fallback)');
assert(copy.screenRange>10,'Blank render (copy fallback, screenshot)');
assert(noSkip.pixelRange>10&&noSkip.screenRange>10,'Blank render (nomorphskip pass)');
assert(gpuPass.pixelRange>10,'Blank render (gpu profiling pass)');
assert(gpuPass.screenRange>10,'Blank render (gpu profiling pass, screenshot)');
assert(scalePass.every(r=>r.pixelRange>10&&r.screenRange>10),'Blank render at reduced render scale');
assert.deepEqual(errors,[]);
assert.deepEqual(consoleErrors.filter(m=>/webgl|gl_|three/i.test(m)),[]);
