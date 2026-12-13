// Inferred positions are visual fallback only, never reported as camera detections.
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const mix=(a,b,t)=>t<=0?a:t>=1?b:a.map((x,i)=>x+(b[i]-x)*t);
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const limit=(v,max)=>{const n=Math.hypot(...v);return n>max?v.map(x=>x*max/n):v};
export function updateOccludedArm(previous,input){
 const {now,wrist,elbow,shoulder,other,hint,neutral}=input;
 const local=wrist&&sub(wrist,shoulder),joint=elbow&&sub(elbow,shoulder);
 const prior=previous&&now-previous.time<1700?previous:null;
 if(local){
  const dt=now-(prior?.time??now);
  const velocity=prior?.mode==='seen'&&dt>=15&&dt<=260
   ?limit(sub(local,prior.sample).map(x=>x/dt),.0025):[0,0,0];
  const recovery=prior&&prior.mode!=='seen'?prior.recovery??{time:now,wrist:prior.out,elbow:prior.elbow}:null;
  const blend=recovery?smooth((now-recovery.time)/190):1;
  const out=recovery?mix(recovery.wrist,local,blend):local;
  const elbowTime=joint?now:prior?.elbowTime??-Infinity;
  const elbowOut=joint?(recovery?mix(recovery.elbow,joint,blend):joint):mix(prior?.elbowSample??neutral.elbow,neutral.elbow,smooth((now-elbowTime-270)/520));
  return {state:{mode:blend<1?'recover':'seen',sample:local,velocity,time:now,elbowTime,elbowSample:joint??prior?.elbowSample,hint,out,elbow:elbowOut,recovery:blend<1?recovery:null},wrist:add(shoulder,out),elbow:add(shoulder,elbowOut)};
 }
 if(!prior)return {state:null};
 const age=now-prior.time,s=prior.mode==='recover'?prior.out:prior.sample;
 const torso=sub(other,shoulder);
 const span=Math.abs(torso[0]);
 const waist=hint?.waist??-.7;
 const nearTorso=span>.12&&s[0]*Math.sign(torso[0])>-.24*span&&s[0]*Math.sign(torso[0])<1.15*span&&s[1]<-.09&&s[1]>waist-.24;
 const behind=hint?.inFrame!==false&&nearTorso&&(s[2]<-.12||(s[2]<-.06&&prior.velocity[2]<-.0004));
 const mode=prior.mode==='seen'||prior.mode==='recover'?(behind?'behind':'hidden'):prior.mode;
 const drift=limit(prior.velocity.map(x=>x*Math.min(age,100)),mode==='behind'?.12:.08);
 if(mode==='behind')drift[2]=Math.min(0,drift[2]);
 const weight=smooth((age-(mode==='behind'?850:270))/520);
 const out=mix(add(s,drift),neutral.wrist,weight);
 const elbowOut=joint??mix(prior.hiddenElbow??prior.elbow,neutral.elbow,weight);
 return {state:{...prior,mode,sample:s,out,elbow:elbowOut,hiddenElbow:prior.hiddenElbow??prior.elbow,recovery:null},wrist:add(shoulder,out),elbow:add(shoulder,elbowOut)};
}
