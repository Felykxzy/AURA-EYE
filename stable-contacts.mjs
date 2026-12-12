const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(v,k)=>v.map(x=>x*k);
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const length=v=>Math.hypot(...v);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));

function surfaceOffset(palm,center,radius,maxGap){
  const radial=sub(palm.center,center),distance=length(radial);
  if(distance<.04||Math.abs(distance-radius)>maxGap)return null;
  const direction=mul(radial,1/distance);
  if(Math.abs(dot(direction,palm.normal))<.52)return null;
  return mul(direction,radius-distance);
}

export function handContactOffsets(pose,palms){
  const contact=[null,null];
  const [left,right]=palms;
  if(left&&right){
    const between=sub(right.center,left.center),gap=length(between);
    if(gap>.014&&gap<.14){
      const direction=mul(between,1/gap);
      if(dot(left.normal,right.normal)<-.6&&Math.abs(dot(left.normal,direction))>.55
        &&Math.abs(dot(right.normal,direction))>.55){
        const shift=mul(between,(gap-.024)/(2*gap));
        return [shift,mul(shift,-1)];
      }
    }
  }
  for(let side=0;side<2;side++){
    const palm=palms[side];
    if(!palm)continue;
    const other=1-side,elbow=pose[3+other],wrist=pose[5+other];
    const forearm=sub(wrist,elbow),span=dot(forearm,forearm);
    const position=span>.02?dot(sub(palm.center,elbow),forearm)/span:-1;
    const forearmContact=palms[other]&&position>=.08&&position<=.9
      ?surfaceOffset(palm,add(elbow,mul(forearm,position)),.075,.07):null;
    const head=pose[0];
    const nearHead=palm.center[1]>=head[1]-.02?surfaceOffset(palm,head,.195,.075):null;
    contact[side]=forearmContact&&nearHead
      ?(length(forearmContact)<length(nearHead)?forearmContact:nearHead)
      :forearmContact??nearHead;
  }
  return contact.map(offset=>{
    if(!offset)return null;
    const size=length(offset);
    return size>.09?mul(offset,clamp(.09/size,0,1)):offset;
  });
}
