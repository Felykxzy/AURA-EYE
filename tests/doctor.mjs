import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const html=fs.readFileSync('entity-experimental.html','utf8');
const scripts=[...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
assert(scripts.length,'Module script missing');
for(const [,src] of scripts){const r=spawnSync(process.execPath,['--input-type=module','--check'],{input:src,encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
const b=fs.readFileSync('man-rigged-67-52-experimental.glb');
assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);assert.equal(b.readUInt32LE(8),b.length);
const n=b.readUInt32LE(12);assert(n>0&&20+n<=b.length);assert.equal(b.readUInt32LE(16),0x4e4f534a);
const g=JSON.parse(b.toString('utf8',20,20+n));assert(g.skins?.length,'No skin');
const joints=new Set(g.skins.flatMap(s=>s.joints));const names=[...joints].map(i=>{assert(g.nodes[i]);return (g.nodes[i].name||'').toLowerCase().replace(/[^a-z0-9]/g,'')});
for(const side of ['left','right'])for(const part of ['arm','forearm','hand','upleg','leg','foot'])assert(names.some(n=>n.endsWith(side+part)),side+part+' missing');
for(const side of ['left','right'])for(const finger of ['thumb','index','middle','ring','pinky'])for(let i=1;i<=3;i++)assert(names.some(n=>n.endsWith(side+'hand'+finger+i)||n.endsWith(side+finger+i)),side+finger+i+' missing');
console.log(JSON.stringify({status:'PASS',joints:joints.size,meshes:g.meshes?.length,morphTargets:g.meshes?.flatMap(m=>m.primitives).reduce((n,p)=>n+(p.targets?.length||0),0)},null,2));
await import('./second-view.mjs');
await import('./hand-crop.mjs');
await import('./idle-render.mjs');
await import('./palm-history.mjs');
