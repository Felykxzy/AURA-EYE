import {chromium} from 'playwright';
import fs from 'node:fs';
// Render-cost breakdown (informational): switches one cost source off at a time on the SAME page, so runner drift cancels out.
// Diagnostic switches exist only in the autotest hook; they never change normal behaviour.
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
fs.mkdirSync('test-results',{recursive:true});
const round=(v,d=2)=>v==null?null:+v.toFixed(d);
const variants=[['base',[]],['no model',['model']],['no morph targets',['morph']],['basic material (no lighting)',['light']],['no skinning',['skin']],['no morph+light+skin',['morph','light','skin']],['base again',[]]];
const out={variants:[],errors:[],consoleErrors:[],failure:null};
const page=await browser.newPage({viewport:{width:900,height:700}});
page.on('pageerror',e=>out.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|favicon/i.test(m.text()))out.consoleErrors.push(m.text().slice(0,200))});
try{
 await page.goto('http://127.0.0.1:8080/entity-experimental.html?fixedQuality=1&autotest=1&nomorphskip=1');
 await page.waitForFunction(()=>window.__auraTest?.ready(),{},{timeout:90000});
 for(const [name,flags] of variants){
  await page.evaluate(f=>f.forEach(k=>window.__auraTest.diag(k,true)),flags);
  const m=await page.evaluate(async()=>{for(let i=0;i<40;i++)await new Promise(requestAnimationFrame);const p0=window.__auraTest.profile(),times=[];let last=performance.now();for(let i=0;i<90;i++){await new Promise(requestAnimationFrame);const n=performance.now();times.push(n-last);last=n}const p1=window.__auraTest.profile(),fr=p1.frames-p0.frames;return {fps:90000/times.reduce((a,b)=>a+b,0),renderMs:(p1.renderMs-p0.renderMs)/fr,rigMs:(p1.rigMs-p0.rigMs)/fr,triangles:p1.triangles,drawCalls:p1.drawCalls}});
  await page.evaluate(f=>[...f].reverse().forEach(k=>window.__auraTest.diag(k,false)),flags);
  out.variants.push({name,fps:round(m.fps),renderMs:round(m.renderMs,3),rigMs:round(m.rigMs,3),triangles:m.triangles,drawCalls:m.drawCalls});
 }
}catch(e){out.failure=e.message}
await browser.close();
fs.writeFileSync('test-results/diagnose.json',JSON.stringify(out,null,2));
console.log('::notice title=AURA diagnose::'+JSON.stringify({v:out.variants.map(v=>[v.name,v.fps,v.triangles]),errors:out.errors.length,consoleErrors:out.consoleErrors.slice(0,3),failure:out.failure}));
if(out.failure)console.log('::warning title=AURA diagnose failed::'+out.failure.split('\n')[0]);
