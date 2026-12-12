// From repository root with playwright and @sparticuz/chromium@133 installed: node remote-motion-test.cjs
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{let b=await chromium.launch({executablePath:await require('@sparticuz/chromium').executablePath(),args:[...require('@sparticuz/chromium').args,'--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try{for(const original of [false,true]){
const p=await b.newPage({viewport:{width:480,height:360}}),errors=[];
p.on('pageerror',e=>{errors.push(e.message);if(errors.length<3)console.log(e.message)});
await p.route('http://127.0.0.1:8777/**',route=>route.fulfill({path:process.argv[2]||'remote-motion.html',contentType:'text/html'}));
await p.goto('http://127.0.0.1:8777/'+process.argv[2]+'?autotest&engine=movenet'+(original?'&avatar=original':''));
await p.waitForFunction(()=>window.__auraTest?.ready(),null,{timeout:12000});
const result=await p.evaluate(async()=>{
const a=window.__auraTest,frame=()=>new Promise(r=>requestAnimationFrame(r)),base=a.snapshot().pose;
const finite=o=>typeof o==='number'?Number.isFinite(o):!o||typeof o!=='object'||Object.values(o).every(finite);
const start=a.readback();a.armIKTest(true);a.contactTest(true);a.ankleTest(true);
let locked=false,bad=0;
for(let i=0;i<42;i++){
const points=structuredClone(base);
if(i>15){points[9][0]+=.15;points[10][2]+=.11;points[5]=[-.2,1.6,.18];points[3]=[-.78,1.06,.2];points[1][2]=.1;points[2][2]=-.1}
a.pose(points);a.feet([[0,0,1],[0,0,1]]);await frame();
locked ||= a.contacts().some(Boolean);if(!finite(a.snapshot()))bad++;
}
if(a.corruptKnee){a.corruptKnee();await frame();if(!finite(a.snapshot())||a.motionMetrics().repairs!==1)bad++}const end=a.readback();return {start,end,locked,bad,rig:a.boneReport(),metrics:a.motionMetrics(),arm:a.armErrors()}})
console.log(original,result,errors.slice(0,2));if(result.bad||!result.locked||errors.length||result.end.range<10)process.exitCode=1
}}finally{await b.close()}})()
