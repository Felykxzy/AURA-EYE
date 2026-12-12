import assert from 'node:assert/strict';
import {createIdleRenderGate} from '../idle-render.mjs';

const draw=createIdleRenderGate();
assert.equal(draw(0,true,false),true);
assert.equal(draw(750,true,false),true,'allow the avatar to return to rest before slowing redraws');
assert.equal(draw(980,true,false),true);
assert.equal(draw(1000,true,false),false,'avoid a redundant render after the idle delay');
assert.equal(draw(1040,true,true),true,'draw immediately on resize');
assert.equal(draw(1200,true,false),false);
assert.equal(draw(1540,true,false),true,'the idle preview still refreshes');
assert.equal(draw(1541,false,false),true,'draw as soon as tracking resumes');
assert.equal(draw(1600,true,false),true,'a new tracking loss starts another settling period');
assert.equal(draw(1616,true,false),true);
assert.equal(draw(1620,false,false),true,'tracking and non-camera rendering never use the idle limit');
console.log('PASS idle redraw budget, settling period, resize and immediate reacquisition');
