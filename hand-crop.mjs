const maxAnchorAge=320;
export const handFullScanEveryMs=1100;

export function chooseHandCrop(wrists,width,height,now,previous=null){
  if(!wrists||wrists.length!==2||width<2||height<2)return null;
  if(!wrists.every(p=>p&&p.visibility>=.62&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1
    &&now-p.capturedAt>=0&&now-p.capturedAt<=maxAnchorAge))return null;

  const pad=Math.ceil(Math.min(width,height)*.23);
  const xs=wrists.map(p=>p.x*width),ys=wrists.map(p=>p.y*height);
  const left=Math.max(0,Math.floor(Math.min(...xs)-pad)),top=Math.max(0,Math.floor(Math.min(...ys)-pad));
  const right=Math.min(width,Math.ceil(Math.max(...xs)+pad)),bottom=Math.min(height,Math.ceil(Math.max(...ys)+pad));

  // Keep the same coordinate space while both hands still fit, for the VIDEO model's tracking state.
  if(previous?.frameWidth===width&&previous?.frameHeight===height){
    const slack=Math.round(pad*.3);
    if(left>=previous.x-slack&&top>=previous.y-slack
      &&right<=previous.x+previous.width+slack&&bottom<=previous.y+previous.height+slack){
      return previous;
    }
  }
  const cropWidth=right-left,cropHeight=bottom-top;
  if(cropWidth*cropHeight>=.65*width*height)return null;
  return {x:left,y:top,width:cropWidth,height:cropHeight,frameWidth:width,frameHeight:height};
}

export function restoreHandPoints(result,crop){
  if(!crop||!result?.landmarks)return result;
  const {x,y,width,height,frameWidth,frameHeight}=crop;
  return {...result,landmarks:result.landmarks.map(hand=>hand.map(p=>({...p,
    x:(x+p.x*width)/frameWidth,
    y:(y+p.y*height)/frameHeight,
    z:p.z*width/frameWidth,
  })))};
}

export async function captureHandFrame(video,crop,capture=createImageBitmap){
  if(crop){
    try{
      const bitmap=await capture(video,crop.x,crop.y,crop.width,crop.height);
      return {bitmap,crop};
    }catch{
      // Some browsers fail the cropped overload on certain video sources.
    }
  }
  return {bitmap:await capture(video),crop:null};
}

const usableAnchor=(p,now)=>p&&p.visibility>=.48&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1
  &&now-p.capturedAt>=0&&now-p.capturedAt<=420;

export function missingWrist(wrists,landmarks,now){
  const anchors=wrists?.map((w,side)=>({w,side})).filter(({w})=>usableAnchor(w,now))??[];
  const matched=new Set();
  for(const hand of landmarks??[]){
    const palm=hand?.[0];
    if(!palm)continue;
    let best=null,min=.14;
    for(const candidate of anchors){
      if(matched.has(candidate.side))continue;
      const distance=Math.hypot(palm.x-candidate.w.x,palm.y-candidate.w.y);
      if(distance<min){best=candidate.side;min=distance}
    }
    if(best!==null)matched.add(best);
  }
  return anchors.find(({side})=>!matched.has(side))?.side??null;
}

export function chooseWristRescue(wrist,width,height,now){
  if(!usableAnchor(wrist,now)||width<2||height<2)return null;
  const shortest=Math.min(width,height);
  const elbow=Number.isFinite(wrist.elbow?.x)&&Number.isFinite(wrist.elbow?.y)?wrist.elbow:null;
  const reach=elbow?Math.hypot((wrist.x-elbow.x)*width,(wrist.y-elbow.y)*height):0;
  const size=Math.round(Math.min(shortest*.52,Math.max(Math.min(224,shortest*.22),reach*1.7)));
  if(size<2)return null;
  const extension=elbow&&reach>1?Math.min(.2,size*.17/reach):0;
  const x=Math.min(width-size,Math.max(0,Math.round((wrist.x+(wrist.x-(elbow?.x??wrist.x))*extension)*width-size/2)));
  const y=Math.min(height-size,Math.max(0,Math.round((wrist.y+(wrist.y-(elbow?.y??wrist.y))*extension)*height-size/2)));
  return {x,y,width:size,height:size,frameWidth:width,frameHeight:height,rescue:true};
}

export function brightenDarkPixels(pixels){
  const histogram=new Uint32Array(256);
  let count=0;
  for(let i=0;i<pixels.length;i+=64){
    histogram[(pixels[i]*54+pixels[i+1]*183+pixels[i+2]*19)>>8]++;
    count++;
  }
  if(!count)return false;
  let cumulative=0,median=-1,bright=-1;
  for(let i=0;i<histogram.length;i++){
    cumulative+=histogram[i];
    if(median<0&&cumulative>=count*.5)median=i;
    if(cumulative>=count*.85){bright=i;break}
  }
  // Be gentler with a bright background so the highlights retain detail.
  if(median<12||median>=75)return false;
  const gamma=bright>=155?.88:median<45?.70:.82;
  const curve=Uint8Array.from({length:256},(_,i)=>Math.round(255*(i/255)**gamma));
  for(let i=0;i<pixels.length;i+=4){
    pixels[i]=curve[pixels[i]];
    pixels[i+1]=curve[pixels[i+1]];
    pixels[i+2]=curve[pixels[i+2]];
  }
  return true;
}
