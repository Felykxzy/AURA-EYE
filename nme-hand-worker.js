let detector,brighten,canvas;
self.onmessage=async({data:d})=>{
  try{
    if(d.type==='init'){
      const [{FilesetResolver,HandLandmarker},crop]=await Promise.all([
        import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/+esm'),
        import('./hand-crop.mjs'),
      ]);
      brighten=crop.brightenDarkPixels;
      const files=await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm');
      detector=await HandLandmarker.createFromOptions(files,{
        baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'},
        runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.45,minHandPresenceConfidence:.45,minTrackingConfidence:.5,
      });
      postMessage({type:'ready'});
      return;
    }
    if(d.type!=='frame')return;
    try{
      const start=performance.now();
      let input=d.bitmap,lightBoost=false;
      if(d.enhance&&typeof OffscreenCanvas==='function'){
        try{
          const {width,height}=input,ratio=Math.min(1,384/Math.max(width,height));
          const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
          canvas??=new OffscreenCanvas(w,h);
          if(canvas.width!==w)canvas.width=w;
          if(canvas.height!==h)canvas.height=h;
          const context=canvas.getContext('2d',{willReadFrequently:true});
          context.drawImage(input,0,0,w,h);
          const image=context.getImageData(0,0,w,h);
          if(brighten(image.data)){
            context.putImageData(image,0,0);
            input=canvas;
            lightBoost=true;
          }
        }catch{/* Original camera pixels are still available. */}
      }
      const hands=detector.detectForVideo(input,d.ms);
      postMessage({type:'hands',hands,ms:d.ms,inferenceMs:performance.now()-start,lightBoost});
    }finally{d.bitmap.close()}
  }catch(e){postMessage({type:'error',message:String(e)})}
};
