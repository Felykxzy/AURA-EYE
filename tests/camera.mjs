import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const context=await browser.newContext({permissions:['camera']});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8080/entity-experimental.html');
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Кости пальцев: 30'),{},{timeout:90000});
 await page.click('#cam');await page.waitForFunction(()=>document.querySelector('#cam')?.textContent==='Выключить',{},{timeout:120000});
 await page.waitForTimeout(3000);assert.equal(await page.locator('#cam').textContent(),'Выключить');await page.click('#cam');assert.equal(await page.locator('#cam').textContent(),'Камера');assert.deepEqual(errors,[]);
 fs.mkdirSync('test-results',{recursive:true});
 const report={status:'PASS',scope:'synthetic camera lifecycle, not human recognition',trackingThrottle:null};
 // A/B: render FPS while the camera runs, with tracking throttle on (default) vs off (?nothrottle=1). Synthetic video: detection runs, no person.
 async function trackRun(variant){
  const ctx2=await browser.newContext({permissions:['camera']});const pg=await ctx2.newPage();const errs=[];pg.on('pageerror',e=>errs.push(e.message));
  try{
   await pg.goto('http://127.0.0.1:8080/entity-experimental.html?fixedQuality=1&autotest=1'+(variant==='off'?'&nothrottle=1':''));
   await pg.waitForFunction(()=>window.__auraTest?.ready(),{},{timeout:90000});
   await pg.click('#cam');await pg.waitForFunction(()=>document.querySelector('#cam')?.textContent==='Выключить',{},{timeout:120000});
   await pg.waitForTimeout(3000);
   const m=await pg.evaluate(async()=>{const t0=window.__auraTest.tracking(),times=[];let last=performance.now();for(let i=0;i<90;i++){await new Promise(requestAnimationFrame);const n=performance.now();times.push(n-last);last=n}const t1=window.__auraTest.tracking(),sec=times.reduce((a,b)=>a+b,0)/1000;times.sort((a,b)=>a-b);return {fps:90/sec,p95FrameMs:times[85],trackHz:(t1.frames-t0.frames)/sec,trackMs:t1.frames>t0.frames?(t1.totalMs-t0.totalMs)/(t1.frames-t0.frames):null,intervalMs:t1.interval,latencyMs:t1.latency}});
   assert.deepEqual(errs,[]);return m;
  }finally{await ctx2.close()}
 }
 const rd=(v,d=2)=>v==null?null:+v.toFixed(d),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 try{
  const runs={on:[],off:[]};
  for(let r=0;r<2;r++)for(const v of ['on','off'])runs[v].push(await trackRun(v));
  const sum=l=>({fps:rd(avg(l.map(x=>x.fps))),fpsRuns:l.map(x=>rd(x.fps)),p95FrameMs:rd(avg(l.map(x=>x.p95FrameMs)),1),trackHz:rd(avg(l.map(x=>x.trackHz))),trackMs:rd(avg(l.map(x=>x.trackMs)),1),intervalMs:rd(avg(l.map(x=>x.intervalMs)),1),latencyMs:rd(avg(l.map(x=>x.latencyMs)),1)});
  report.trackingThrottle={on:sum(runs.on),off:sum(runs.off)};
  report.trackingThrottle.fpsGainPct=rd((report.trackingThrottle.on.fps/report.trackingThrottle.off.fps-1)*100,1);
  assert(runs.on.concat(runs.off).every(x=>x.trackHz>0),'Tracking did not run');
 }catch(e){report.status='FAIL';report.error=e.message;console.log('::error title=AURA camera A/B failed::'+String(e.message).split('\n')[0]);throw e}
 finally{fs.writeFileSync('test-results/camera.json',JSON.stringify(report,null,2));console.log('::notice title=AURA camera::'+JSON.stringify(report))}
}finally{await browser.close();}
