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

function reliable(p){
  return p&&(p.visibility??0)>=.65&&p.x>=.02&&p.x<=.98&&p.y>=.02&&p.y<=.98;
}

export function secondaryArms(screen,world){
  if(!screen||!world||!reliable(screen[11])||!reliable(screen[12]))return null;
  // Match the primary avatar's orientation, which negates the camera world axes.
  const at=i=>world[i]&&[-world[i].x,-world[i].y,-world[i].z];
  const left=at(11),right=at(12),hips=[23,24].filter(i=>reliable(screen[i])).map(at).filter(point);
  if(!hips.length)return null;
  const nearestHip=hips.length===2?middle(...hips):hips[0];
  const frame=torsoFrame(left,right,nearestHip);
  if(!frame)return null;
  return [0,1].map(side=>[13+side,15+side].map(i=>{
    const joint=at(i);
    if(!reliable(screen[i])||!point(joint))return null;
    const offset=subtract(joint,side?right:left);
    const relative=frame.axes.map(axis=>dot(offset,axis)/frame.width);
    return Math.hypot(...relative)<=3?relative:null;
  }));
}

export function projectSecondaryArm(frame,shoulder,offset){
  if(!frame||!point(shoulder)||!point(offset)||Math.hypot(...offset)>3)return null;
  return shoulder.map((x,i)=>x+frame.width*frame.axes.reduce((sum,axis,j)=>sum+axis[i]*offset[j],0));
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

export function receiveSecondary(channel,announce){
  let best=null,sample=null,pingTimer=null,connected=false;
  const ping=()=>{
    if(channel.readyState==='open')channel.send(JSON.stringify({kind:'ping',time:performance.now()}));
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
    sample={time:m.time,hostTime:m.time-best.offset,arms:m.arms};
  };
  return {
    get(now){return connected&&sample&&now-sample.hostTime<=remoteMaxAgeMs?sample.arms:null},
    close(){clear();channel.close()},
  };
}

export function respondSecondary(channel,onOpen,onClose){
  channel.onopen=onOpen;
  channel.onclose=onClose;
  channel.onmessage=({data})=>{
    const m=parsePacket(data);
    if(channel.readyState==='open'&&m?.kind==='ping'&&Number.isFinite(m.time)){
      channel.send(JSON.stringify({kind:'pong',echo:m.time,time:performance.now()}));
    }
  };
  return {
    send(arms,time){
      if(channel.readyState==='open'&&channel.bufferedAmount<2048)channel.send(JSON.stringify({kind:'arms',arms,time}));
    },
  };
}

export function mountSecondaryControl(nav,cameraActive){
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
    <p><button data-stop hidden>Отключить iPhone</button></p>`;
  document.body.append(panel);
  const el=name=>panel.querySelector('[data-'+name+']');
  const start=el('start'),pair=el('pair'),answer=el('answer'),connect=el('connect'),stop=el('stop');
  const status=message=>{el('status').textContent=message};
  let peer=null,receiver=null,invite='',applied=false;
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
    pair.hidden=stop.hidden=true;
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
      current.onconnectionstatechange=()=>{
        if(peer===current&&(current.connectionState==='failed'||current.connectionState==='disconnected')){
          status('Связь прервалась. Проверьте Wi-Fi и создайте новое приглашение.');
        }
      };
      receiver=receiveSecondary(current.createDataChannel('aura-arms',{ordered:false,maxRetransmits:0}),message=>{
        if(peer!==current)return;
        status(message);
        if(current.connectionState==='connected')pair.hidden=true;
      });
      await current.setLocalDescription(await current.createOffer());
      const code=await gatherPair(current);
      if(peer!==current)return;
      const url=new URL('./second-camera.html',location.href);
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
  return {get:now=>receiver?.get(now)??null};
}
