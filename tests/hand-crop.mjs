import assert from 'node:assert/strict';
import {captureHandFrame,chooseHandCrop,restoreHandPoints} from '../hand-crop.mjs';

const wrist=(x,y,capturedAt=900,visibility=.9)=>({x,y,capturedAt,visibility});
const wrists=[wrist(.35,.44),wrist(.61,.60)];
const crop=chooseHandCrop(wrists,1920,1080,1000);
assert(crop&&crop.width*crop.height<.65*1920*1080);
for(const p of wrists){
  assert(p.x*1920>=crop.x&&p.x*1920<=crop.x+crop.width);
  assert(p.y*1080>=crop.y&&p.y*1080<=crop.y+crop.height);
}
assert.equal(chooseHandCrop([wrist(.36,.44),wrist(.60,.59)],1920,1080,1000,crop),crop);
assert.equal(chooseHandCrop([wrists[0],null],1920,1080,1000),null);
assert.equal(chooseHandCrop(wrists,1920,1080,1300),null);
assert.equal(chooseHandCrop([wrist(.03,.02),wrist(.98,.98)],1920,1080,1000),null);
assert.equal(chooseHandCrop([wrist(.03,.02),wrist(.98,.98)],1920,1080,1000,crop),null);
const edge=chooseHandCrop([wrist(.0,.03),wrist(.12,.15)],1080,1920,1000);
assert(edge&&edge.x===0&&edge.y===0);

const input={landmarks:[[{x:.5,y:.25,z:-.3,visibility:.9}]],worldLandmarks:[[{x:0,y:0,z:.2}]],handedness:[[]]};
const result=restoreHandPoints(input,crop);
assert.equal(result.landmarks[0][0].x,(crop.x+.5*crop.width)/1920);
assert.equal(result.landmarks[0][0].y,(crop.y+.25*crop.height)/1080);
assert.equal(result.landmarks[0][0].z,-.3*crop.width/1920);
assert.equal(result.worldLandmarks,input.worldLandmarks);
assert.equal(result.handedness,input.handedness);
assert.equal(restoreHandPoints(input,null),input);

const bitmap={};
const attempts=[];
const video={};
const fallback=await captureHandFrame(video,crop,(...args)=>{
  attempts.push(args);
  if(args.length>1)throw Error('Cropped capture not supported');
  return Promise.resolve(bitmap);
});
assert.deepEqual(attempts,[[video,crop.x,crop.y,crop.width,crop.height],[video]]);
assert.deepEqual(fallback,{bitmap,crop:null});
assert.deepEqual(await captureHandFrame(video,crop,async()=>bitmap),{bitmap,crop});
console.log('PASS both-wrist crop, expansion, full-frame fallback and original coordinate mapping');
