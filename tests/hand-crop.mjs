import assert from 'node:assert/strict';
import {brightenDarkPixels,captureHandFrame,chooseHandCrop,chooseWristRescue,missingWrist,restoreHandPoints} from '../hand-crop.mjs';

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

assert.equal(missingWrist(wrists,[[{x:.35,y:.44}]],1000),1);
assert.equal(missingWrist([null,wrists[1]],[],1000),1);
assert.equal(missingWrist(wrists,[[wrists[0]],[wrists[1]]],1000),null);
const distant=chooseWristRescue({...wrist(.99,.5),elbow:{x:.95,y:.51}},1920,1080,1000);
assert(distant.rescue&&distant.width===distant.height&&distant.x+distant.width===1920);
assert(distant.width<crop.width&&distant.height<crop.height);
assert.equal(chooseWristRescue(wrists[0],1920,1080,1450),null);

const patch=(dark,light=dark)=>Uint8ClampedArray.from({length:256},(_,i)=>i%4===3?255:i<192?dark:light);
const low=patch(28);
assert(brightenDarkPixels(low)&&low[0]>28&&low[3]===255);
const backlit=patch(40,245);
assert(brightenDarkPixels(backlit)&&backlit[0]>40&&backlit[192]<255);
const daylight=patch(140);
assert.equal(brightenDarkPixels(daylight),false);
assert.equal(daylight[0],140);
assert.equal(brightenDarkPixels(patch(0)),false);
console.log('PASS distant single-wrist rescue, stale anchors and conditional shadow lift');
