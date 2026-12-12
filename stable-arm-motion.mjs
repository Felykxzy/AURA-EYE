const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const sides=['Left','Right'];

export function matchHands(candidates,anchors,previous,now){
  const fresh=(p,ms)=>p&&now>=p.time&&now-p.time<=ms;
  const cost=(candidate,side)=>{
    const wrist=candidate.q[0],anchor=anchors?.[side],old=previous[side];
    const anchored=fresh(anchor,350);
    const gap=anchored?distance(wrist,anchor):0;
    if(gap>.20)return Infinity;
    const labelPenalty=candidate.label&&candidate.label!==sides[side]?(anchored?.012:.036):0;
    const continuity=fresh(old,500)?distance(wrist,old):0;
    return gap**2*4+Math.min(.16,continuity)**2*2+labelPenalty;
  };
  let best=[],bestCost=Infinity;
  for(const order of candidates.length===2?[[0,1],[1,0]]:[[0],[1]]){
    let score=0;
    const matches=[];
    for(const [i,candidate] of candidates.entries()){
      const side=order[i],value=cost(candidate,side);
      if(!Number.isFinite(value))continue;
      matches.push({candidate,side});
      score+=value;
    }
    if(matches.length>best.length||matches.length===best.length&&score<bestCost){
      best=matches;
      bestCost=score;
    }
  }
  return best;
}

export function elbowTurnRate(bend,confidence){
  const smooth=x=>{const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t)};
  const clear= smooth((confidence-.5)/.35);
  return 5+7*clear*smooth((bend-.08)/.27);
}

export function hiddenArmWeight(age){
  const progress=Math.min(1,Math.max(0,(age-180)/420));
  return progress*progress*(3-2*progress);
}
