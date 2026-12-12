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
 const splitHands=['NME MediaPipe','NME MoveNet','NME CPU control'].includes(name);
 const combined=name==='NME combined control';
 if(splitHands||combined){
   await page.waitForFunction(requireHands=>{
     const t=window.__auraTest.tracking();
     return t.poseWorkerStats?.error||(requireHands&&t.handWorker?.lastError)
       ||(t.poseWorkerReady&&(!requireHands||t.handWorker?.ready));
   },splitHands,{timeout:200000}).catch(()=>{});
 }
 report.metrics=await page.evaluate(async()=>{
   const before=window.__auraTest.tracking();
   const times=[];
   const start=performance.now();
   let last=start;
   while(last-start<30000||times.length<60){
     await new Promise(requestAnimationFrame);
     const now=performance.now();
     times.push(now-last);
     last=now;
   }
   const after=window.__auraTest.tracking();
   const seconds=(last-start)/1000;
   const delta=(a,b)=>(b??0)-(a??0);
   times.sort((a,b)=>a-b);
   return {
     fps:times.length/seconds,
     renderFps:after.renderFrames==null?null:delta(before.renderFrames,after.renderFrames)/seconds,
     p95FrameMs:times[Math.floor((times.length-1)*.95)],
     trackHz:delta(before.frames,after.frames)/seconds,
     latencyMs:after.latency,
     moveNet:after.moveNet??null,
     moveDelta:delta(before.moveNet?.frames,after.moveNet?.frames),
     poseWorkerReady:after.poseWorkerReady??null,
     poseWorkerStats:after.poseWorkerStats??null,
     poseWorkerDelta:delta(before.poseWorkerStats?.frames,after.poseWorkerStats?.frames),
     handWorker:after.handWorker??null,
     handDelta:delta(before.handWorker?.frames,after.handWorker?.frames),
     handAcceptedDelta:delta(before.handWorker?.accepted,after.handWorker?.accepted),
   };
 });
 const {trackHz,moveNet,moveDelta,poseWorkerReady,poseWorkerStats,poseWorkerDelta,handWorker,
   handDelta,handAcceptedDelta}=report.metrics;
 if(name!=='MoveNet isolated')assert(trackHz>0,'No tracking frames');
 if(name==='NME MoveNet'||name==='NME CPU control'||name==='MoveNet isolated'){
   assert.equal(await page.getByRole('button',{name:'MoveNet Hybrid',exact:true}).count(),1,'MoveNet fell back');
   assert(moveNet?.active,'MoveNet not active');
   assert(moveDelta>0,'No completed MoveNet inference');
 }
 if(splitHands||combined){
   assert(poseWorkerReady,JSON.stringify(poseWorkerStats));
   assert(poseWorkerDelta>0,'No completed pose worker inference');
 }
 if(splitHands){
   assert(handWorker?.ready,JSON.stringify(handWorker));
   assert(handDelta>0,'No completed independent hand inference');
   assert(handAcceptedDelta>=3&&handAcceptedDelta>=handDelta/2,
     `Too few timely hand results: ${handAcceptedDelta}/${handDelta}`);
 }
 assert.deepEqual(errors,[]);
 await page.click('#cam');assert.equal(await page.locator('#cam').textContent(),'Камера');
 report.status='PASS';
 }catch(e){report.error=e.message;report.pageErrors=errors;}
 finally{await context.close()}
 }
}finally{await browser.close();fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/nme.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));}
assert(results.every(r=>r.status==='PASS'),'NME comparison failed');
