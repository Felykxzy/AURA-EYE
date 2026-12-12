import assert from 'node:assert/strict';
import {
  armViewLabel,createSecondaryArmTracker,videoConstraints,previewFrameRate,decodePair,encodePair,projectSecondaryArm,selectSecondaryArm,receiveSecondary,respondSecondary,secondaryArms,torsoFrame,
} from '../second-view.mjs';

const body={11:[-.2,.4,0],12:[.2,.4,0],13:[-.46,.48,-.17],14:[.4,.34,.13],15:[-.12,.68,-.35],
  16:[.34,.17,-.11],23:[-.15,0,0],24:[.15,0,0]};
const screen=Array.from({length:33},()=>({x:.5,y:.5,visibility:.95}));
const world=(theta,shift)=>Array.from({length:33},(_,i)=>{
  if(!body[i])return null;
  const [x,y,z]=body[i],c=Math.cos(theta),s=Math.sin(theta);
  return {x:-(c*x+s*z+shift[0]),y:-(y+shift[1]),z:-(-s*x+c*z+shift[2])};
});
const localFrame=torsoFrame(body[11],body[12],[0,0,0]);
const reconstructed=secondaryArms(screen,world(1.2,[.3,-.1,.7]));
const wrist=projectSecondaryArm(localFrame,body[11],reconstructed[0][1]);
assert(wrist.every((value,i)=>Math.abs(value-body[15][i])<1e-8),'Rotation or depth changed across cameras');
const chosen=selectSecondaryArm(localFrame,body[11],reconstructed[0],false);
assert(chosen&&chosen.length===2);
assert.equal(selectSecondaryArm(localFrame,body[11],reconstructed[0],true),null);
assert.deepEqual(selectSecondaryArm(localFrame,body[11],reconstructed[0],true,true),chosen);
assert.equal(selectSecondaryArm(localFrame,body[11],[reconstructed[0][0],null],false,true),null);
assert.equal(selectSecondaryArm(localFrame,body[11],[null,reconstructed[0][1]],false,true),null);
assert.equal(selectSecondaryArm(localFrame,body[11],[[.5,0,0],[.51,0,0]],false),null);
assert.equal(selectSecondaryArm(localFrame,body[11],[[.5,0,0],[2.7,0,0]],false),null);
const track=createSecondaryArmTracker();
const healthy=screen.map(p=>({...p}));
const landmarks=world(1.2,[.3,-.1,.7]);
assert.deepEqual(track(healthy,landmarks,1000),reconstructed);
const obscured=healthy.map(p=>({...p}));
for(const i of [12,23,24])obscured[i].visibility=.3;
obscured[15].visibility=.57;
const carried=track(obscured,landmarks,1180);
assert(carried?.[0]?.every(Boolean),'the complete arm survives a brief weak wrist and obscured hip/shoulder');
assert(carried[0][1].every((value,i)=>Math.abs(value-reconstructed[0][1][i])<1e-8));
assert(track(obscured,landmarks,1320)[0][1]===null,'a persistently weak wrist must expire');
assert.equal(track(obscured,landmarks,1381),null,'old torso geometry expires even while arms remain visible');
assert.equal(track(undefined,undefined,1400),null);
const displaced=healthy.map(p=>({...p}));
displaced[11].x=.78;
displaced[12].visibility=.3;
assert.deepEqual(track(healthy,landmarks,1500),reconstructed);
assert.equal(track(displaced,landmarks,1630),null,'do not bridge a different screen position');
assert.deepEqual(track(healthy,landmarks,1680),reconstructed);
const changedWorld=world(1.2,[.3,-.1,.7]);
changedWorld[15].y+=.3;
const unreliable=healthy.map(p=>({...p}));
unreliable[15].visibility=.52;
assert.equal(track(unreliable,changedWorld,1750)[0][1],null,'reject a large low-confidence wrist jump');
screen[15].visibility=.35;
assert.equal(secondaryArms(screen,world(0,[0,0,0]))[0][1],null);
screen[11].x=.99;
assert.equal(secondaryArms(screen,world(0,[0,0,0])),null);
assert.equal(projectSecondaryArm(localFrame,body[11],[4,0,0]),null);

const offer={type:'offer',sdp:'v=0\r\ns=AURA test\r\n'};
const code=await encodePair(offer);
assert.match(code,/^[a-zA-Z0-9_-]+$/);
assert.deepEqual(await decodePair(code,'offer'),offer);
await assert.rejects(decodePair(code,'answer'));
await assert.rejects(decodePair('invalid_*','offer'));

const channel=()=>({readyState:'open',bufferedAmount:0,close(){this.readyState='closed';this.onclose?.()}});
const left=channel(),right=channel();
left.send=data=>right.onmessage({data});
right.send=data=>left.onmessage({data});
const previewStates=[];
const sharedQuality=[];
const phone=respondSecondary(right,()=>{},()=>{},show=>previewStates.push(show),
  (mode,previewLabel)=>sharedQuality.push({mode,previewLabel}));
const liveArms=[];
const host=receiveSecondary(left,()=>{},sample=>liveArms.push(sample.arms));
try{
  left.onopen();
  assert.equal(sharedQuality.at(-1).mode,'4k60');
  host.reportVideo({width:1280,height:720,fps:28});
  host.setVideoMode('1080p30');
  assert.deepEqual(sharedQuality.at(-1),{mode:'1080p30',previewLabel:'1280 × 720 · 28 FPS'});
  left.send(JSON.stringify({kind:'ping',time:performance.now(),sequence:1,mode:'4k60',preview:true}));
  assert.equal(sharedQuality.at(-1).mode,'1080p30');
  host.setVideoMode('unknown-mode');
  assert.equal(sharedQuality.at(-1).mode,'1080p30');
  host.reportVideo(null);
  host.setPreview(false);
  assert.equal(sharedQuality.at(-1).previewLabel,'');
  host.setPreview(true);
  previewStates.length=0;
  phone.send(reconstructed,performance.now()-100);
  assert.deepEqual(host.get(performance.now()),reconstructed);
  assert.deepEqual(liveArms,[reconstructed]);
  assert.equal(armViewLabel(reconstructed[0],[false,true]),'локоть видит · кисть на модели');
  assert.equal(armViewLabel(null,[false,false]),'локоть — · кисть —');
  host.setPreview(false);
  host.setPreview(true);
  assert.deepEqual(previewStates,[false,true]);
  assert.equal(host.get(performance.now()+400),null);
  right.send(JSON.stringify({kind:'arms',arms:reconstructed,time:performance.now()-1000}));
  assert.deepEqual(host.get(performance.now()),reconstructed);
  right.send(JSON.stringify({kind:'arms',arms:[[[99,0,0],null],[null,null]],time:performance.now()}));
  assert.deepEqual(host.get(performance.now()),reconstructed);
  assert.deepEqual(liveArms,[reconstructed]);
  phone.send([[null,null],[null,null]],performance.now(),false);
  assert.equal(host.snapshot(performance.now()).torso,false);
}finally{host.close()}
assert.equal(host.get(performance.now()),null);
console.log('PASS second camera coordinate projection, pairing, out-of-order and stale samples');
assert.equal(previewFrameRate({time:1,frames:2},{time:1001,frames:62}),60);
assert.equal(previewFrameRate({time:1,frames:2},{time:1001,frames:32}),30);
assert.equal(previewFrameRate({time:1,frames:2},{time:1001,frames:2}),0);
assert.equal(previewFrameRate({time:1,frames:10},{time:1001,frames:2}),null);
assert.equal(previewFrameRate({time:1,frames:2},{time:151,frames:11}),null);
assert.deepEqual(videoConstraints('1080p30','user'),{
  facingMode:{exact:'user'},width:{ideal:1920,max:1920},height:{ideal:1080,max:1080},
  frameRate:{ideal:30,max:30},
});
