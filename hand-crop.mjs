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
