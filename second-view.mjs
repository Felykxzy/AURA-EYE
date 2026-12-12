const subtract=(a,b)=>a.map((x,i)=>x-b[i]);
const scale=(v,k)=>v.map(x=>x*k);
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const middle=(a,b)=>a.map((x,i)=>(x+b[i])/2);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const point=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);

export function torsoFrame(left,right,hip){
  if(![left,right,hip].every(point))return null;
  const side=subtract(right,left),width=Math.hypot(...side);
  if(width<.08)return null;
  const x=scale(side,1/width);
  const vertical=subtract(middle(left,right),hip);
  const up=subtract(vertical,scale(x,dot(x,vertical))),height=Math.hypot(...up);
  if(height<.05)return null;
  const y=scale(up,1/height);
  return {axes:[x,y,cross(x,y)],width};
}

function reliable(p,min=.65){
  return p&&(p.visibility??0)>=min&&p.x>=.02&&p.x<=.98&&p.y>=.02&&p.y<=.98;
}

function cameraWorldPoint(world,i){
  const p=world?.[i];
  const xyz=p&&[-p.x,-p.y,-p.z];
  return point(xyz)?xyz:null;
}

function cameraTorso(screen,world){
  if(!screen||!world||!reliable(screen[11])||!reliable(screen[12]))return null;
  const shoulders=[11,12].map(i=>cameraWorldPoint(world,i));
  const hips=[23,24].filter(i=>reliable(screen[i])).map(i=>cameraWorldPoint(world,i)).filter(point);
  if(!hips.length)return null;
  const frame=torsoFrame(...shoulders,hips.length===2?middle(...hips):hips[0]);
  return frame?{frame,shoulders}:null;
}

function armOffsets(screen,world,torso,accept){
  const {frame,shoulders}=torso;
  return [0,1].map(side=>[13+side,15+side].map((i,joint)=>{
    const p=cameraWorldPoint(world,i);
    if(!p)return null;
    const offset=subtract(p,shoulders[side]);
    const relative=frame.axes.map(axis=>dot(offset,axis)/frame.width);
    return Math.hypot(...relative)<=3&&accept(screen[i],relative,side,joint)?relative:null;
  }));
}

export function secondaryArms(screen,world){
  const torso=cameraTorso(screen,world);
  return torso?armOffsets(screen,world,torso,p=>reliable(p)):null;
}

const torsoBridgeMs=380;
const jointBridgeMs=300;

export function createSecondaryArmTracker(){
  let lastTorso=null;
  const lastJoints=[[null,null],[null,null]];
  return (screen,world,now)=>{
    let torso=cameraTorso(screen,world);
    if(torso){
      lastTorso={frame:torso.frame,time:now,screen:[screen[11],screen[12]]};
    }else{
      if(!lastTorso||now-lastTorso.time>torsoBridgeMs)return null;
      const anchor=[0,1].find(side=>{
        const p=screen?.[11+side],prior=lastTorso.screen[side];
        return reliable(p,.55)&&cameraWorldPoint(world,11+side)
          &&Math.hypot(p.x-prior.x,p.y-prior.y)<.12;
      });
      if(anchor===undefined)return null;
      const frame=lastTorso.frame;
      const visible=cameraWorldPoint(world,11+anchor);
      const other=cameraWorldPoint(world,12-anchor);
      if(reliable(screen?.[12-anchor],.48)&&other){
        const lateral=scale(subtract(other,visible),anchor?-1:1);
        if(dot(lateral,frame.axes[0])<frame.width*.45)return null;
      }
      const span=scale(frame.axes[0],frame.width);
      const shoulders=anchor?[subtract(visible,span),visible]:[visible,subtract(visible,scale(span,-1))];
      torso={frame,shoulders};
    }
    return armOffsets(screen,world,torso,(p,relative,side,joint)=>{
      if(reliable(p)){
        lastJoints[side][joint]={offset:relative,time:now};
        return true;
      }
      const last=lastJoints[side][joint];
      return !!(last&&now-last.time<=jointBridgeMs&&reliable(p,.5)
        &&Math.hypot(...subtract(relative,last.offset))<.55);
    });
  };
}

export function projectSecondaryArm(frame,shoulder,offset){
  if(!frame||!point(shoulder)||!point(offset)||Math.hypot(...offset)>3)return null;
  return shoulder.map((x,i)=>x+frame.width*frame.axes.reduce((sum,axis,j)=>sum+axis[i]*offset[j],0));
}

export function selectSecondaryArm(frame,shoulder,arm,primaryComplete,prefer=false){
  if(primaryComplete&&!prefer)return null;
  if(!Array.isArray(arm)||arm.length!==2||!arm.every(point))return null;
  const [elbow,wrist]=arm;
  const upperLength=Math.hypot(...elbow),lowerLength=Math.hypot(...subtract(wrist,elbow));
  // Sensor distances are normalized by shoulder width. Reject collapsed or stretched limbs.
  if(upperLength<.12||upperLength>1.55||lowerLength<.12||lowerLength>1.55)return null;
  const positions=arm.map(offset=>projectSecondaryArm(frame,shoulder,offset));
  return positions.every(Boolean)?positions:null;
}

export const remoteMaxAgeMs=300;
export function remoteSampleAge(now,capturedAt,clockOffset){
  return now-capturedAt+clockOffset;
}

export async function encodePair(description){
  const stream=new Blob([JSON.stringify(description)]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

export async function decodePair(code,type){
  const clean=code.trim();
  if(!/^[a-zA-Z0-9_-]{1,8000}$/.test(clean))throw Error('Неверный код подключения');
  const bytes=Uint8Array.from(atob(clean.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader=stream.getReader();
  const decoder=new TextDecoder();
  let json='',size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>32000)throw Error('Код подключения слишком длинный');
      json+=decoder.decode(value,{stream:true});
    }
    json+=decoder.decode();
  }finally{await reader.cancel()}
  const data=JSON.parse(json);
  if(data?.type!==type||typeof data.sdp!=='string'||!data.sdp.startsWith('v=0'))throw Error('Неверный тип кода подключения');
  return {type:data.type,sdp:data.sdp};
}

export async function gatherPair(peer){
  if(peer.iceGatheringState!=='complete'){
    await new Promise(resolve=>{
      const finish=()=>{
        clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange',check);
        resolve();
      };
      const check=()=>{if(peer.iceGatheringState==='complete')finish()};
      const timer=setTimeout(finish,5000);
      peer.addEventListener('icegatheringstatechange',check);
      check();
    });
  }
  return encodePair(peer.localDescription);
}

function parsePacket(data){
  if(typeof data!=='string'||data.length>1600)return null;
  try{return JSON.parse(data)}catch{return null}
}

export const defaultVideoMode='4k60';
export const videoModes=Object.freeze({
  '4k60':{label:'4K · 60 FPS',width:3840,height:2160,fps:60},
  '4k30':{label:'4K · 30 FPS',width:3840,height:2160,fps:30},
  '1080p60':{label:'1080p · 60 FPS',width:1920,height:1080,fps:60},
  '1080p30':{label:'1080p · 30 FPS',width:1920,height:1080,fps:30},
});
const knownMode=mode=>Object.hasOwn(videoModes,mode);
export function videoConstraints(mode,facing){
  const {width,height,fps}=videoModes[knownMode(mode)?mode:defaultVideoMode];
  return {
    facingMode:{exact:facing},width:{ideal:width,max:width},height:{ideal:height,max:height},
    frameRate:{ideal:fps,max:fps},
  };
}

export function videoQualityLabel(quality){
  if(!quality||![quality.width,quality.height].every(v=>Number.isInteger(v)&&v>0&&v<=8192))return '';
  const fps=quality.fps;
  return quality.width+' × '+quality.height+(Number.isInteger(fps)&&fps>=0&&fps<=120?' · '+fps+' FPS':'');
}

export function receiveSecondary(channel,announce,onSample=()=>{}){
  let best=null,sample=null,pingTimer=null,connected=false,preview=true;
  let mode=defaultVideoMode,receivedVideo=null,sequence=0;
  const ping=()=>{
    if(channel.readyState==='open')channel.send(JSON.stringify({kind:'ping',time:performance.now(),sequence:++sequence,preview,mode,receivedVideo}));
  };
  channel.onopen=()=>{
    connected=true;
    announce('iPhone подключён. Поставьте его сбоку и немного сзади.');
    ping();
    pingTimer=setInterval(ping,1000);
  };
  const clear=()=>{
    connected=false;
    sample=best=null;
    clearInterval(pingTimer);
  };
  channel.onclose=()=>{
    clear();
    announce('Вторая камера отключена');
  };
  channel.onmessage=({data})=>{
    const m=parsePacket(data),now=performance.now();
    if(!m)return;
    if(m.kind==='pong'&&Number.isFinite(m.echo)&&Number.isFinite(m.time)){
      const rtt=now-m.echo;
      if(rtt<0||rtt>500)return;
      if(!best||rtt<best.rtt||now-best.at>8000)best={rtt,at:now,offset:m.time-(now+m.echo)/2};
      return;
    }
    if(!best||m.kind!=='arms'||!Number.isFinite(m.time)||!Array.isArray(m.arms)||m.arms.length!==2)return;
    if(!m.arms.every(arm=>Array.isArray(arm)&&arm.length===2&&arm.every(v=>v===null||(point(v)&&Math.hypot(...v)<=3))))return;
    const age=remoteSampleAge(now,m.time,best.offset);
    if(age<-50||age>remoteMaxAgeMs||sample&&m.time<=sample.time)return;
    sample={time:m.time,hostTime:m.time-best.offset,arms:m.arms,torso:m.torso??true};
    onSample(sample,now);
  };
  const snapshot=now=>connected&&sample&&now-sample.hostTime<=remoteMaxAgeMs?sample:null;
  return {
    snapshot,
    get(now){return snapshot(now)?.arms??null},
    setPreview(value){preview=value;ping()},
    setVideoMode(value){if(knownMode(value)){mode=value;ping()}},
    reportVideo(value){receivedVideo=value},
    close(){clear();channel.close()},
  };
}

export function respondSecondary(channel,onOpen,onClose,onPreview=()=>{},onVideo=()=>{}){
  let streaming=true,lastControl=-Infinity;
  channel.onopen=onOpen;
  channel.onclose=onClose;
  channel.onmessage=({data})=>{
    const m=parsePacket(data);
    if(channel.readyState==='open'&&m?.kind==='ping'&&Number.isFinite(m.time)){
      channel.send(JSON.stringify({kind:'pong',echo:m.time,time:performance.now()}));
      const order=Number.isSafeInteger(m.sequence)?m.sequence:m.time;
      if(order<=lastControl)return;
      lastControl=order;
      const mode=knownMode(m.mode)?m.mode:null;
      onVideo(mode,videoQualityLabel(m.receivedVideo));
      if(typeof m.preview==='boolean'&&m.preview!==streaming){
        streaming=m.preview;
        onPreview(streaming);
      }
    }
  };
  return {
    send(arms,time,torso=true){
      if(channel.readyState==='open'&&channel.bufferedAmount<2048)channel.send(JSON.stringify({kind:'arms',arms,time,torso}));
    },
  };
}

export function armViewLabel(arm,used){
  const label=i=>arm?.[i]?(used?.[i]?'на модели':'видит'):'—';
  return 'локоть '+label(0)+' · кисть '+label(1);
}

export function previewFrameRate(previous,current){
  const elapsed=current.time-previous.time,frames=current.frames-previous.frames;
  if(elapsed<900||frames<0)return null;
  return Math.round(frames*1000/elapsed);
}

export function mountSecondaryControl(nav,cameraActive,onArms=()=>{}){
  const trigger=document.createElement('button');
  trigger.textContent='2-я камера';
  nav.append(trigger);
  const panel=document.createElement('dialog');
  panel.style.cssText='max-width:min(400px,85vw);max-height:85dvh;overflow:auto;touch-action:pan-y;background:#17171d;color:#eee;border:1px solid #aaa6;border-radius:12px;padding:16px;font:14px system-ui';
  panel.innerHTML=`<form method="dialog"><button aria-label="Закрыть">×</button></form>
    <h2>Вторая камера · эксперимент</h2>
    <p data-status>Соедините устройства в одной Wi-Fi сети.</p>
    <button data-start>Создать приглашение</button>
    <div data-pair hidden>
      <p>Наведите камеру iPhone на QR или откройте ссылку на iPhone.</p>
      <div data-qr></div><button data-copy>Скопировать ссылку</button>
      <p><label>Код ответа с iPhone<br><textarea data-answer rows="3" autocapitalize="off" spellcheck="false"></textarea></label></p>
      <button data-connect>Подключить</button>
    </div>
    <div data-options hidden>
      <p><label>Качество на обоих устройствах
        <select data-quality-mode>${Object.entries(videoModes).map(([key,mode])=>`<option value="${key}">${mode.label}</option>`).join('')}</select>
      </label></p>
      <p><label><input type="checkbox" data-prefer> Приоритет iPhone для рук</label></p>
    </div>
    <p><button data-stop hidden>Отключить iPhone</button></p>`;
  const overlay=document.createElement('section');
  overlay.hidden=true;
  overlay.style.cssText='position:fixed;left:12px;top:max(36px,calc(env(safe-area-inset-top) + 30px));width:min(31vw,228px);z-index:6;background:#17171ddd;color:white;padding:7px;border-radius:10px;font:11px system-ui';
  overlay.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
    <strong>iPhone</strong><button data-video-toggle type="button" style="font-size:11px;padding:4px 7px">Скрыть видео</button></div>
    <video data-video autoplay muted playsinline style="display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#09090b;margin:4px 0"></video>
    <div data-preview-quality></div><div data-tracking></div><div data-left></div><div data-right></div>`;
  document.body.append(panel,overlay);
  const video=overlay.querySelector('[data-video]'),toggle=overlay.querySelector('[data-video-toggle]');
  const tracking=overlay.querySelector('[data-tracking]'),left=overlay.querySelector('[data-left]'),right=overlay.querySelector('[data-right]');
  const qualityReadout=overlay.querySelector('[data-preview-quality]');
  let videoVisible=true,debugTimer=null,lastUse=null,videoSample=null,receivedFps=null;
  const resetVideoQuality=()=>{
    videoSample=receivedFps=null;
    qualityReadout.textContent='';
    receiver?.reportVideo(null);
  };
  const updateVideoQuality=now=>{
    if(!videoVisible||!video.videoWidth)return;
    const quality=video.getVideoPlaybackQuality?.();
    if(quality&&Number.isFinite(quality.totalVideoFrames)&&Number.isFinite(quality.droppedVideoFrames)){
      const sample={time:now,frames:quality.totalVideoFrames-quality.droppedVideoFrames};
      if(!videoSample||sample.frames<videoSample.frames){
        videoSample=sample;
        receivedFps=null;
      }else if(now-videoSample.time>=900){
        receivedFps=previewFrameRate(videoSample,sample);
        videoSample=sample;
      }
    }
    const previewQuality={width:video.videoWidth,height:video.videoHeight,fps:receivedFps};
    receiver?.reportVideo(previewQuality);
    const value=videoQualityLabel(previewQuality);
    if(qualityReadout.textContent!==value)qualityReadout.textContent=value;
  };
  const el=name=>panel.querySelector('[data-'+name+']');
  const start=el('start'),pair=el('pair'),answer=el('answer'),connect=el('connect'),stop=el('stop');
  const status=message=>{el('status').textContent=message};
  let peer=null,receiver=null,invite='',applied=false;
  const prefer=el('prefer'),mode=el('quality-mode');
  mode.onchange=()=>receiver?.setVideoMode(mode.value);
  const refreshOverlay=()=>{
    const now=performance.now(),sample=receiver?.snapshot(now);
    updateVideoQuality(now);
    const used=lastUse&&now-lastUse.time<=remoteMaxAgeMs?lastUse.used:null;
    tracking.textContent=!sample?'Нет свежих точек':!sample.torso?'Корпус не распознан':'Точки с iPhone';
    left.textContent='Л: '+armViewLabel(sample?.arms[0],used?.[0]);
    right.textContent='П: '+armViewLabel(sample?.arms[1],used?.[1]);
  };
  toggle.onclick=()=>{
    videoVisible=!videoVisible;
    resetVideoQuality();
    video.style.display=videoVisible?'block':'none';
    toggle.textContent=videoVisible?'Скрыть видео':'Показать видео';
    receiver?.setPreview(videoVisible);
  };
  let qrScript;
  const loadQr=()=>qrScript??=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
    script.onload=()=>resolve(window.qrcode);
    script.onerror=reject;
    document.head.append(script);
  });
  const disconnect=()=>{
    receiver?.close();
    peer?.close();
    peer=receiver=null;
    invite='';
    applied=false;
    answer.value='';
    pair.hidden=stop.hidden=overlay.hidden=el('options').hidden=true;
    prefer.checked=false;
    video.srcObject=null;
    resetVideoQuality();
    video.style.display='block';
    videoVisible=true;
    toggle.textContent='Скрыть видео';
    clearInterval(debugTimer);
    debugTimer=lastUse=null;
    start.disabled=false;
    connect.disabled=false;
    el('qr').textContent='';
    status('Вторая камера отключена');
  };
  trigger.onclick=()=>panel.showModal();
  stop.onclick=disconnect;
  window.addEventListener('pagehide',disconnect);
  start.onclick=async()=>{
    if(!cameraActive()){status('Сначала включите камеру на iPad');return}
    disconnect();
    start.disabled=true;
    status('Создаю приглашение…');
    let current;
    try{
      current=peer=new RTCPeerConnection();
      stop.hidden=false;
      current.addTransceiver('video',{direction:'recvonly'});
      current.ontrack=({track,streams})=>{
        if(peer!==current||track.kind!=='video')return;
        video.srcObject=streams[0]??new MediaStream([track]);
        resetVideoQuality();
        void video.play().catch(()=>{});
      };
      current.onconnectionstatechange=()=>{
        if(peer===current&&(current.connectionState==='failed'||current.connectionState==='disconnected')){
          status('Связь прервалась. Проверьте Wi-Fi и создайте новое приглашение.');
        }
      };
      receiver=receiveSecondary(current.createDataChannel('aura-arms',{ordered:false,maxRetransmits:0}),message=>{
        if(peer!==current)return;
        status(message);
        const connected=message.startsWith('iPhone подключён');
        overlay.hidden=el('options').hidden=!connected;
        clearInterval(debugTimer);
        debugTimer=null;
        if(connected){
          pair.hidden=true;
          receiver?.setVideoMode(mode.value);
          refreshOverlay();
          debugTimer=setInterval(refreshOverlay,150);
        }
      },(sample,now)=>{if(peer===current)onArms(sample.arms,now)});
      await current.setLocalDescription(await current.createOffer());
      const code=await gatherPair(current);
      if(peer!==current)return;
      const url=new URL('./second-camera.html',location.href);
      const version=new URL(import.meta.url).searchParams.get('v');
      if(version)url.searchParams.set('v',version);
      url.hash=code;
      invite=url.href;
      pair.hidden=false;
      status('Откройте приглашение на iPhone');
      void loadQr().then(qrcode=>{
        if(peer!==current)return;
        const qr=qrcode(0,'L');
        qr.addData(invite);
        qr.make();
        el('qr').innerHTML=qr.createSvgTag(2,8);
        el('qr').querySelector('svg')?.setAttribute('aria-label','Приглашение для iPhone');
      }).catch(()=>{});
    }catch(e){
      if(peer===current){disconnect();status(e.message)}
    }
  };
  el('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(invite);status('Ссылка скопирована')}
    catch{window.prompt('Ссылка для iPhone',invite)}
  };
  connect.onclick=async()=>{
    const current=peer;
    if(!current||applied)return;
    connect.disabled=true;
    try{
      const response=await decodePair(answer.value,'answer');
      if(current!==peer)return;
      await current.setRemoteDescription(response);
      if(current!==peer)return;
      applied=true;
      if(current.connectionState!=='connected')status('Устанавливаю соединение…');
    }catch(e){
      if(current===peer){connect.disabled=false;status('Проверьте код ответа. '+e.message)}
    }
  };
  return {
    get:now=>receiver?.get(now)??null,
    prefer:()=>prefer.checked,
    report(now,used){if(receiver)lastUse={time:now,used}},
  };
}
