// One camera result may contain only one palm, especially after a single-wrist rescue.
export function createPalmHistory(){
  const hands=[null,null];
  return {
    remember(side,points,capturedAt,now){
      if(![0,1].includes(side)||!points?.length)return false;
      if(hands[side]&&capturedAt<hands[side].capturedAt)return false;
      const expires=Math.min(now+480,capturedAt+680);
      if(expires<=now)return false;
      hands[side]={points,capturedAt,expires};
      return true;
    },
    expire(now){
      let changed=false;
      for(let side=0;side<2;side++){
        if(!hands[side]||now<hands[side].expires)continue;
        hands[side]=null;
        changed=true;
      }
      return changed;
    },
    points(now){return hands.filter(hand=>hand&&now<hand.expires).map(hand=>hand.points)},
    reset(){hands.fill(null)},
  };
}
