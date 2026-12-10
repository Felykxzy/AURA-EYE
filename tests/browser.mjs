import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:900,height:700}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8080/entity-experimental.html?fixedQuality=1&autotest=1');
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Кости пальцев: 30'),{},{timeout:90000});
 const metrics=await page.evaluate(async()=>{const canvas=document.querySelector('#out');const ctx=canvas.getContext('2d');const runs=[];for(let i=0;i<30;i++)await new Promise(requestAnimationFrame);const start=window.__auraTest.profile();for(let run=0;run<5;run++){const times=[];let last=performance.now();for(let i=0;i<60;i++){await new Promise(requestAnimationFrame);const now=performance.now();times.push(now-last);last=now;}runs.push({fps:1000/(times.reduce((a,b)=>a+b,0)/times.length),p95FrameMs:times.sort((a,b)=>a-b)[56]});}const median=k=>runs.map(r=>r[k]).sort((a,b)=>a-b)[2];const end=window.__auraTest.profile(),frames=end.frames-start.frames;const profile={frames,rigMs:(end.rigMs-start.rigMs)/frames,renderMs:(end.renderMs-start.renderMs)/frames,copyMs:(end.copyMs-start.copyMs)/frames,drawCalls:end.drawCalls,triangles:end.triangles};const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let min=255,max=0;for(let i=0;i<data.length;i+=4){min=Math.min(min,data[i]);max=Math.max(max,data[i]);}return {fps:median('fps'),p95FrameMs:median('p95FrameMs'),runs,profile,pixelRange:max-min};});
 fs.mkdirSync('test-results',{recursive:true});await page.screenshot({path:'test-results/avatar.png'});fs.writeFileSync('test-results/benchmark.json',JSON.stringify({metrics,errors},null,2));assert(metrics.fps>=10,'FPS below minimum CI floor');assert(metrics.pixelRange>10,'Blank render');assert.deepEqual(errors,[]);console.log(metrics);
}finally{await browser.close();}
