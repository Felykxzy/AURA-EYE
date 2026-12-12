// Give a lost pose time to return to rest before reducing redraws.
const settleMs=1000;
const idleFrameMs=500;

export function createIdleRenderGate(){
  let idleSince=null,lastDraw=-Infinity;
  return (now,idle,resized)=>{
    if(!idle)idleSince=null;
    else idleSince??=now;
    if(idle&&now-idleSince>=settleMs&&!resized&&now-lastDraw<idleFrameMs)return false;
    lastDraw=now;
    return true;
  };
}
