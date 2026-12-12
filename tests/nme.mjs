import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const results=[];
try{
 for(const [name,url] of [['Alpha11','entity-experimental.html?quality=ultra'],['NME MediaPipe','neural-motion.html'],['MoveNet isolated','neural-motion.html?engine=movenet&moveonly=1'],['NME MoveNet','neural-motion.html?engine=movenet'],['NME CPU control','neural-motion.html?engine=movenet&backend=cpu'],['NME combined control','neural-motion.html?engine=movenet&combined=1']]){
 const context=await browser.newContext({permissions:['camera'],viewport:{width:900,height:700}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const report={name,status:'FAIL'};results.push(report);
 try{
 await page.goto('http://127.0.0.1:8080/'+url+'&autotest=1'.replace(/^&/,url.includes('?')?'&':'?'));
 await page.waitForFunction(()=>window.__auraTest?.ready(),null,{timeout:90000});
 await page.click('#cam');
 await page.waitForFunction(()=>document.querySelector('#cam')?.textContent==='Выключить',null,{timeout:180000});
 await page.waitForTimeout(5000);
 if(name==='NME MoveNet'||name==='NME combined control'){await page.waitForFunction(combined=>{const t=window.__auraTest.tracking();return t.poseWorkerStats?.error||(t.poseWorkerReady&&(combined||t.handWorker?.ready))||t.handWorker?.lastError},name==='NME combined control',{timeout:200000}).catch(()=>{});}
 report.metrics=await page.evaluate(async()=>{const a=window.__auraTest.tracking(),times=[];let last=performance.now(),lastStart=last;for(let i=0;performance.now()-lastStart<30000||i<60;i++){await new Promise(requestAnimationFrame);const now=performance.now();times.push(now-last);last=now}const b=window.__auraTest.tracking(),seconds=times.reduce((x,y)=>x+y,0)/1000;times.sort((x,y)=>x-y);return {fps:times.length/seconds,p95FrameMs:times[Math.floor((times.length-1)*.95)],trackHz:(b.frames-a.frames)/seconds,latencyMs:b.latency,moveNet:b.moveNet??null,moveDelta:(b.moveNet?.frames??0)-(a.moveNet?.frames??0),poseWorkerReady:b.poseWorkerReady??null,poseWorkerStats:b.poseWorkerStats??null,poseWorkerDelta:(b.poseWorkerStats?.frames??0)-(a.poseWorkerStats?.frames??0),handWorker:b.handWorker??null,handDelta:(b.handWorker?.frames??0)-(a.handWorker?.frames??0),handAcceptedDelta:(b.handWorker?.frames??0)-(a.handWorker?.frames??0)-(b.handWorker?.stale??0)+(a.handWorker?.stale??0)}});
 if(name!=='MoveNet isolated')assert(report.metrics.trackHz>0,'No tracking frames');
 if(name==='NME MoveNet'||name==='NME CPU control'||name==='MoveNet isolated'){assert.equal(await page.getByRole('button',{name:'MoveNet Hybrid',exact:true}).count(),1,'MoveNet fell back');assert(report.metrics.moveNet?.active,'MoveNet not active');assert(report.metrics.moveDelta>0,'No completed MoveNet inference');}
 if(name==='NME MoveNet'||name==='NME combined control'){assert(report.metrics.poseWorkerReady,JSON.stringify(report.metrics.poseWorkerStats));assert(report.metrics.poseWorkerDelta>0,'No completed pose worker inference');if(name==='NME MoveNet'){assert(report.metrics.handWorker?.ready,JSON.stringify(report.metrics.handWorker));assert(report.metrics.handDelta>0,'No completed independent hand inference');}}
 if(report.metrics.handWorker?.ready)assert(report.metrics.handDelta>0,'Independent hand worker ready but no completed inference');
 assert.deepEqual(errors,[]);
 await page.click('#cam');assert.equal(await page.locator('#cam').textContent(),'Камера');
 report.status='PASS';
 }catch(e){report.error=e.message;report.pageErrors=errors;}
 finally{await context.close()}
 }
}finally{await browser.close();fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/nme.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));}
assert(results.every(r=>r.status==='PASS'),'NME comparison failed');
