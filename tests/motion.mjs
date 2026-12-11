import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const original=process.env.AURA_AVATAR==='original';

const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const results=[];
const check=(name,fn)=>{try{fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:e.message})}};
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(dot(a,b))));
try{
 const page=await browser.newPage({viewport:{width:900,height:700}});
 await page.goto('http://127.0.0.1:8080/'+(process.env.AURA_ENGINE==='nme'?'neural-motion.html':'entity-experimental.html')+'?autotest=1'+(original?'&avatar=original':''));
 await page.waitForFunction(()=>window.__auraTest?.ready(),{},{timeout:90000});
 const rest=[[0,1.35,0],[-.42,.78,0],[.42,.78,0],[-.65,.15,0],[.65,.15,0],[-.72,-.45,0],[.72,-.45,0],[-.23,-.45,0],[.23,-.45,0],[-.25,-1.12,0],[.25,-1.12,0],[-.25,-1.78,0],[.25,-1.78,0]];
 const snap=()=>page.evaluate(()=>window.__auraTest.snapshot());
 const limit=await page.evaluate(()=>window.__auraTest.jointLimitProbe());
 check('Axial joint limit',()=>assert(Math.abs(limit-.3)<.001));
 const metrics=await page.evaluate(()=>window.__auraTest.motionMetrics());
 check('Finite motion diagnostics',()=>assert(Object.values(metrics).every(Number.isFinite)));
 fs.mkdirSync('test-results',{recursive:true});
 for(const [name,arms] of [['T-pose',[[-1,.78,0],[1,.78,0],[-1.6,.78,0],[1.6,.78,0]]],['Elbow bend',[[-.9,.3,0],[.9,.3,0],[-.9,.8,.4],[.9,.8,.4]]],['Forward reach',[[-.42,.78,.6],[.42,.78,.6],[-.42,.78,1.2],[.42,.78,1.2]]]]){
 const p=rest.map(v=>[...v]);p.splice(3,4,...arms);
 await page.evaluate(p=>window.__auraTest.pose(p),p);await page.waitForTimeout(1800);const s=await snap();
 check(name,()=>{assert.equal(s.bones.length,8);for(const [i,[a,b]] of [[1,3],[2,4],[3,5],[4,6],[7,9],[8,10],[9,11],[10,12]].entries()){const d=p[b].map((x,k)=>x-p[a][k]);assert(dot(s.bones[i].direction,d)/Math.hypot(...d)>.94,s.bones[i].name+' direction mismatch');}});
 await page.screenshot({path:'test-results/'+name.replaceAll(' ','-')+'.png'});
 }
 const lean=rest.map(v=>[...v]);for(let i=0;i<7;i++)lean[i][0]+=.35;
 await page.evaluate(p=>window.__auraTest.pose(p),lean);await page.waitForTimeout(1800);const torso=await snap();
 check('Spine lean',()=>{assert(torso.spine.length>=2);assert(torso.spine.every(r=>angle(r.q,r.rest)>.03));});
 const twist=rest.map(v=>[...v]);twist[1][2]=.22;twist[2][2]=-.22;
 await page.evaluate(p=>window.__auraTest.pose(p),twist);await page.waitForTimeout(1800);const twisted=await snap();
 check('Relative torso twist',()=>assert(twisted.spine.every(r=>angle(r.q,r.rest)>.05)));
 const raised=rest.map(v=>[...v]);raised[3]=[-.65,1.35,0];raised[4]=[.65,1.35,0];raised[5]=[-.65,1.9,0];raised[6]=[.65,1.9,0];
 await page.evaluate(p=>window.__auraTest.pose(p),raised);await page.waitForTimeout(1800);const shoulders=await snap();
 check('Clavicle lift',()=>{assert.equal(shoulders.shoulders.length,2);assert(shoulders.shoulders.every(r=>angle(r.q,r.rest)>.08));});
 const squat=rest.map(v=>[...v]);squat[9]=[-.25,-.85,.55];squat[10]=[.25,-.85,.55];squat[11]=[-.25,-1.45,.1];squat[12]=[.25,-1.45,.1];
 await page.evaluate(p=>window.__auraTest.pose(p),squat);await page.waitForTimeout(1800);const legs=await snap();
 check('Bent knees and hips',()=>{for(const [i,a,b] of [[4,7,9],[5,8,10],[6,9,11],[7,10,12]]){const d=squat[b].map((x,k)=>x-squat[a][k]);assert(dot(legs.bones[i].direction,d)/Math.hypot(...d)>.94);}});
 for(let i=0;i<12;i++){await page.evaluate(()=>window.__auraTest.feet([[.5,0,.5],[-.5,0,.5]]));await page.waitForTimeout(80);}const feet=await snap();check('Foot orientation',()=>{assert.equal(feet.feet.filter(Boolean).length,2);assert(feet.feet.every(f=>angle(f.q,f.rest)>.1));});
 await page.waitForTimeout(1800);const neutralFeet=await snap();check('Foot loss recovery',()=>assert(neutralFeet.feet.every(f=>angle(f.q,f.rest)<.08)));
 const hand=[[0,0,0]];for(let j=0;j<5;j++)for(let k=0;k<4;k++)hand.push([(j-2)*.035,.08+k*.035,0]);
 const bent=hand.map((p,i)=>i>0&&((i-1)%4)>0?[p[0],.08+Math.sin(((i-1)%4)*.55)*.05,Math.cos(((i-1)%4)*.55)*.05-.05]:p);
 async function feed(points){for(let i=0;i<12;i++){await page.evaluate(p=>{window.__auraTest.hand(0,p);window.__auraTest.hand(1,p.map(v=>[-v[0],v[1],v[2]]));},points);await page.waitForTimeout(80);}return snap();}
 const open=await feed(hand),closed=await feed(bent);
 for(let digit=0;digit<5;digit++){const baseline=await feed(hand);const single=await feed(hand.map((p,i)=>i>=1+digit*4&&i<5+digit*4?bent[i]:p));check('Independent digit '+digit,()=>{for(let side=0;side<2;side++){const start=side*15+digit*3;assert(single.fingers.slice(start,start+3).some((f,i)=>angle(f.q,baseline.fingers[start+i].q)>.08));for(let j=0;j<15;j++)if(Math.floor(j/3)!==digit)assert(angle(single.fingers[side*15+j].q,baseline.fingers[side*15+j].q)<.15);}});}
 const rotated=await feed(hand.map(([x,y,z])=>[z,y,-x]));
 check('Palm rotation response',()=>{assert.equal(rotated.hands.filter(Boolean).length,2);for(let i=0;i<2;i++)assert(angle(open.hands[i].q,rotated.hands[i].q)>.5,'Palm did not rotate');});
 const face=await snap();const keys=Object.keys(face.morphs[0]||{});const jaw=keys.find(k=>k.toLowerCase()==='jawopen');
 check('Expected morph count',()=>assert.equal(keys.length,original?52:0));
 if(original){
 check('Face morph mapping',()=>assert(jaw,'jawOpen missing'));
 if(jaw){for(let i=0;i<12;i++){await page.evaluate(k=>window.__auraTest.face({[k]:.8}),jaw);await page.waitForTimeout(80);}const active=await snap();check('Face response',()=>assert(active.morphs[0][jaw]>.65));await page.waitForTimeout(1800);const idle=await snap();check('Face loss recovery',()=>assert(idle.morphs[0][jaw]<.05));}

 const blink=keys.find(k=>k.toLowerCase()==='eyeblinkleft'),other=keys.find(k=>k.toLowerCase()==='eyeblinkright');
 check('Independent blink mapping',()=>assert(blink&&other));
 if(blink&&other){for(let i=0;i<12;i++){await page.evaluate(k=>window.__auraTest.face({[k]:.9}),blink);await page.waitForTimeout(80);}const eyes=await snap();check('Independent blink response',()=>{assert(eyes.morphs[0][blink]>.7);assert(eyes.morphs[0][other]<.05);});}
 const gaze=keys.filter(k=>/^eyelook/i.test(k));check('Gaze morph mapping',()=>assert(gaze.length>=8));
 for(let i=0;i<12;i++){await page.evaluate(ks=>window.__auraTest.face(Object.fromEntries(ks.map(k=>[k,.6]))),keys);await page.waitForTimeout(80);}const allFace=await snap();check('All 52 morph channels',()=>{assert.equal(keys.length,52);assert(keys.every(k=>allFace.morphs[0][k]>.45));});
 }else{results.push({name:'Facial animation',pass:true,skipped:true,reason:'Brian has no facial morphs'});}
 check('All finger groups present',()=>{for(const side of ['left','right'])for(const digit of ['thumb','index','middle','ring','pinky'])assert.equal(closed.fingers.filter(f=>f.name.toLowerCase().includes(side)&&f.name.toLowerCase().includes(digit)).length,3);});
 check('Finger response',()=>{assert.equal(closed.fingers.length,30);assert(closed.fingers.filter((f,i)=>angle(f.q,open.fingers[i].q)>.08).length>=10);});
 check('Finite normalized rotations',()=>{for(const f of [...closed.bones,...closed.fingers,...closed.hands.filter(Boolean)])assert(f.q.every(Number.isFinite)&&Math.abs(Math.hypot(...f.q)-1)<.001);});
 await page.evaluate(()=>window.__auraTest.clearHands());await page.waitForTimeout(1800);const lost=await snap();
 check('Hand loss recovery',()=>{for(const f of lost.fingers)assert(angle(f.q,f.rest)<.08);});
 const sweep=[];for(let k=0;k<=12;k++){const t=k*Math.PI/12,p=rest.map(v=>[...v]);for(let side=0;side<2;side++){const sign=side?1:-1; p[3+side]=[sign*(.42+.58*Math.sin(t)),.78-.58*Math.cos(t),0];p[5+side]=[sign*(.42+1.18*Math.sin(t)),.78-1.18*Math.cos(t),0];}await page.evaluate(p=>window.__auraTest.pose(p),p);await page.waitForTimeout(450);sweep.push(await snap());}
 check('Arm sweep continuity',()=>{for(let k=1;k<sweep.length;k++)for(let i=0;i<4;i++)assert(angle(sweep[k].bones[i].q,sweep[k-1].bones[i].q)<1.6,'Arm rotation jump');});
 await page.waitForTimeout(1800);const stillA=await snap();await page.waitForTimeout(600);const stillB=await snap();
 check('Static pose stability',()=>{for(let i=0;i<8;i++)assert(angle(stillA.bones[i].q,stillB.bones[i].q)<.08);});
 check('Finger joint swing limits',()=>{for(const state of [open,closed,rotated])for(const [i,f] of state.fingers.entries()){const j=Math.floor((i%15)/3),k=i%3,limit=j===0?1.45:k===0?1.65:k===1?1.8:1.45;assert(angle(f.q,f.rest)<=limit+.02,f.name);}});
 await page.evaluate(p=>window.__auraTest.pose(p),rest);await page.waitForTimeout(1800);const recovered=await snap();
 check('Rapid pose recovery',()=>{for(const [i,[a,b]] of [[1,3],[2,4],[3,5],[4,6],[7,9],[8,10],[9,11],[10,12]].entries()){const d=rest[b].map((x,k)=>x-rest[a][k]);assert(dot(recovered.bones[i].direction,d)/Math.hypot(...d)>.94);}});
 await page.evaluate(p=>{window.__auraTest.pose(p);window.__auraTest.contactTest(true)},rest);
 for(let i=0;i<20;i++){await page.evaluate(()=>window.__auraTest.feet([[0,0,1],[0,0,1]]));await page.waitForTimeout(80);}
 const contacts=await page.evaluate(()=>window.__auraTest.contacts());
 check('Independent foot anchor acquisition',()=>assert(contacts.every(Boolean)));
 check('Planted foot IK error',()=>{for(const c of contacts){assert(c);assert(Math.hypot(...c.anchor.map((v,i)=>v-c.actual[i]))<.08);}});
 const step=rest.map(v=>[...v]);step[11][1]+=.4;
 await page.evaluate(p=>window.__auraTest.pose(p),step);
 for(let i=0;i<8;i++){await page.evaluate(()=>window.__auraTest.feet([[0,0,1],[0,0,1]]));await page.waitForTimeout(80);}
 const released=await page.evaluate(()=>window.__auraTest.contacts());
 check('Lifted foot releases anchor',()=>assert.equal(released[0],null));
 await page.evaluate(()=>window.__auraTest.contactTest(false));
 await page.evaluate(p=>{window.__auraTest.pose(p);window.__auraTest.armIKTest(false)},rest);
 const reach=rest.map(v=>[...v]);reach[3]=[-.65,.4,.25];reach[5]=[-.55,.2,.55];reach[4]=[.65,.4,.25];reach[6]=[.55,.2,.55];
 await page.evaluate(p=>window.__auraTest.pose(p),reach);await page.waitForTimeout(1400);
 const beforeIK=await page.evaluate(()=>window.__auraTest.armErrors());
 await page.evaluate(()=>window.__auraTest.armIKTest(true));await page.waitForTimeout(1800);
 const afterIK=await page.evaluate(()=>window.__auraTest.armErrors());
 check('Arm IK finite wrist residual',()=>assert(afterIK.every(v=>typeof v==='number'&&Number.isFinite(v))));
 check('Arm IK wrist accuracy',()=>assert(afterIK.every((v,i)=>v<=beforeIK[i]+.04)));
 const ikPose=await snap();check('Arm IK normalized joints',()=>assert(ikPose.bones.slice(0,4).every(f=>f.q.every(Number.isFinite)&&Math.abs(Math.hypot(...f.q)-1)<.001)));
 await page.evaluate(()=>window.__auraTest.armIKTest(false));
 // Whole-body turns: shoulders and hips rotate together about the vertical axis.
 const turnPose=deg=>{const c=Math.cos(deg*Math.PI/180),sn=Math.sin(deg*Math.PI/180);return rest.map(([x,y,z])=>[x*c+z*sn,y,-x*sn+z*c])};
 const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
 for(const deg of [45,90,180]){
  const p=turnPose(deg);await page.evaluate(q=>window.__auraTest.pose(q),p);await page.waitForTimeout(1500);const t=await snap();
  const hipYaw=Math.atan2(p[7][2]-p[8][2],p[8][0]-p[7][0]);
  check('Body turn '+deg+' degrees',()=>{assert(Math.abs(wrap(t.root.yaw-hipYaw))<.06,'root yaw '+t.root.yaw.toFixed(3)+' vs hips '+hipYaw.toFixed(3));assert(t.spine.every(r=>angle(r.q,r.rest)<.12),'spine twists against pelvis');assert(Math.abs(t.groupScale-1)<.02,'scale changed on turn: '+t.groupScale);});
 }
 // Continuity: a 0..180 degree sweep must advance the root yaw smoothly (no jumps or flips).
 const turnSweep=[];for(let deg=0;deg<=180;deg+=15){const p=turnPose(deg);await page.evaluate(q=>window.__auraTest.pose(q),p);await page.waitForTimeout(900);const t=await snap();turnSweep.push({deg,yaw:t.root.yaw,scale:t.groupScale});}
 check('Rotation sweep continuity',()=>{for(let i=1;i<turnSweep.length;i++){const step=wrap(turnSweep[i].yaw-turnSweep[i-1].yaw);assert(Math.abs(Math.abs(step)-Math.PI/12)<.1,'yaw jump at '+turnSweep[i].deg+' deg: '+step.toFixed(3));}});
 check('Scale stable over sweep',()=>assert(turnSweep.every(s=>Math.abs(s.scale-turnSweep[0].scale)<.02),'scale drifts with angle'));
 await page.evaluate(q=>window.__auraTest.pose(q),rest);await page.waitForTimeout(900);
 for(const side of [0,1]){const hp=await page.evaluate(s=>window.__auraTest.hingeProbe(s),side);check('Elbow hinge limits '+(side?'right':'left'),()=>{assert(hp,'no hinge calibrated');assert(hp.hingeLen>.9,'hinge not unit length');assert(hp.lateral<=1.06,'sideways elbow bend not capped: '+hp.lateral);assert(hp.flex>2.5&&hp.flex<=2.54,'flexion not capped to hinge range: '+hp.flex);});}
 // Foot lock fallback: no foot landmarks, ankles visible and planted -> locks must still be acquired.
 await page.evaluate(p=>{window.__auraTest.pose(p);window.__auraTest.contactTest(true);window.__auraTest.ankleTest(true);},rest);
 for(let i=0;i<30;i++){await page.evaluate(()=>window.__auraTest.feet([null,null]));await page.waitForTimeout(80)}
 const fallback=await page.evaluate(()=>window.__auraTest.contacts());
 await page.evaluate(()=>{window.__auraTest.ankleTest(false);window.__auraTest.contactTest(false);});
 check('Foot lock fallback by ankles',()=>assert(fallback.every(c=>c!==null),'no ankle-based lock: '+JSON.stringify(fallback)));
 // Bundled model has every bone the rig needs (GLB compatibility).
 const br=await page.evaluate(()=>window.__auraTest.boneReport());
 check('Bundled model rig complete',()=>{assert.equal(br.missing.length,0,'missing: '+br.missing.join(', '));assert.equal(br.fingers,30);assert.equal(br.arms,8);});

}finally{fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/motion.json',JSON.stringify(results,null,2));await browser.close();}
console.log(results);assert(results.length>=6&&results.every(r=>r.pass),'Motion regression failed');
