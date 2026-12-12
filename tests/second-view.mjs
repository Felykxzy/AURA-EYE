import assert from 'node:assert/strict';
import {
  armViewLabel,previewFrameRate,decodePair,encodePair,projectSecondaryArm,receiveSecondary,respondSecondary,secondaryArms,torsoFrame,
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
const phone=respondSecondary(right,()=>{},()=>{},show=>previewStates.push(show));
const host=receiveSecondary(left,()=>{});
try{
  left.onopen();
  phone.send(reconstructed,performance.now()-100);
  assert.deepEqual(host.get(performance.now()),reconstructed);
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
