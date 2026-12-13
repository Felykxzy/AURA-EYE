import test from 'node:test';
import assert from 'node:assert/strict';
import {updateOccludedArm} from '../brian-occlusion.mjs';
const advance=(state,now,wrist,extra={})=>updateOccludedArm(state,{
 now,wrist,elbow:wrist?[-.08,-.2,-.13]:null,
 shoulder:[0,0,0],other:[.5,0,0],neutral:{wrist:[-.15,-.65,0],elbow:[-.1,-.34,0]},
 hint:{inFrame:true,waist:-.65},...extra
});
const trail=(w=[.14,-.45,-.17])=>advance(advance(null,100,[w[0]-.1,w[1],w[2]+.1]).state,180,w).state;
test('wrist enters torso silhouette with behind-body depth, then is occluded',()=>{
 const lost=advance(trail(),240,null);
 assert.equal(lost.state.mode,'behind');
 assert.ok(lost.wrist[2]<-.17);
 assert.ok(Math.hypot(...lost.wrist.map((x,i)=>x-trail().sample[i]))<=.12);
 assert.deepEqual(advance(lost.state,1560,null).wrist,[-.15,-.65,0]);
});
test('visible-in-front occlusion predicts briefly, not as behind torso',()=>{
 const lost=advance(trail([.14,-.45,.12]),240,null);
 assert.equal(lost.state.mode,'hidden');
 assert.ok(Math.hypot(...lost.wrist.map((x,i)=>x-[.14,-.45,.12][i]))<=.08);
});
test('out-of-frame and no prior evidence do not invent a behind pose',()=>{
 assert.equal(advance(trail(),240,null,{hint:{inFrame:false}}).state.mode,'hidden');
 assert.equal(advance(null,240,null).state,null);
});
test('hidden arm follows a moving shoulder',()=>{
 const a=advance(trail(),240,null);
 const b=advance(trail(),240,null,{shoulder:[1,0,0],other:[1.5,0,0]});
 assert.ok(Math.abs(b.wrist[0]-a.wrist[0]-1)<1e-10);
});
test('reacquisition does not snap and fully rejoins live tracking',()=>{
 const lost=advance(trail(),240,null);
 const w=[-.45,-.25,.22];
 const recovered=advance(lost.state,270,w);
 assert.deepEqual(recovered.wrist,lost.wrist);
 const halfway=advance(recovered.state,370,w);
 assert.notDeepEqual(halfway.wrist,w);
 assert.notDeepEqual(halfway.wrist,lost.wrist);
 const seen=advance(halfway.state,480,w);
 assert.deepEqual(seen.wrist,w);
 assert.equal(seen.state.mode,'seen');
});
