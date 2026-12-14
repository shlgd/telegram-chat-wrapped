import lottie from 'lottie-web/build/player/lottie_light_canvas'
import type {StickerFile} from './parse'

export type StickerArt={canvas:HTMLCanvasElement,count:number}
const side=512
function snapshot(source:CanvasImageSource,w:number,h:number){
  if(!w||!h)throw Error('Empty frame')
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=side
  const ctx=canvas.getContext('2d')!,k=side/Math.max(w,h)
  ctx.drawImage(source,(side-w*k)/2,(side-h*k)/2,w*k,h*k)
  if(!ctx.getImageData(0,0,side,side).data.some((v,i)=>i%4===3&&v>32))throw Error('Empty frame')
  return canvas
}
function waitVideo(video:HTMLVideoElement,event:string){
  return new Promise<void>((resolve,reject)=>{
    const done=()=>{
      clearTimeout(timer)
      video.removeEventListener(event,ok);video.removeEventListener('error',fail)
    }
    const ok=()=>{done();resolve()},fail=()=>{done();reject(Error('Video unavailable'))}
    const timer=setTimeout(fail,3500)
    video.addEventListener(event,ok);video.addEventListener('error',fail)
  })
}
async function tgs(file:Blob){
  const reader=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts:Uint8Array<ArrayBuffer>[]=[]
  for(let size=0;;){
    const {value,done}=await reader.read()
    if(done)break
    if((size+=value.length)>4*1024*1024){await reader.cancel();throw Error('Large animation')}
    parts.push(new Uint8Array(value))
  }
  const data=JSON.parse(await new Blob(parts).text())
  // Only self-contained Telegram vector shapes. No fonts, images, URLs or expressions.
  if(!Array.isArray(data?.layers)||data.segments||data.fonts||data.assets?.some((a:{p?:unknown,u?:unknown})=>a.p||a.u)||
     !(data.w>0&&data.w<=1024&&data.h>0&&data.h<=1024))throw Error('Unsupported animation')
  const container=document.createElement('div')
  container.style.cssText='position:fixed;left:-6000px;top:0;width:512px;height:512px;pointer-events:none'
  document.body.append(container)
  try{
    const anim=lottie.loadAnimation({container,renderer:'canvas',loop:false,autoplay:false,animationData:data,rendererSettings:{dpr:1}})
    try{
      if(!anim.isLoaded)await new Promise<void>((resolve,reject)=>{
        const timeout=setTimeout(reject,2500)
        anim.addEventListener('DOMLoaded',()=>{clearTimeout(timeout);resolve()})
        anim.addEventListener('data_failed',()=>{clearTimeout(timeout);reject()})
      })
      anim.goToAndStop(Math.floor(anim.totalFrames*.3),true)
      const canvas=container.querySelector('canvas')!
      return snapshot(canvas,canvas.width,canvas.height)
    }finally{anim.destroy()}
  }finally{container.remove()}
}
async function frame(file:Blob){
  if(file.type==='application/x-tgsticker')return tgs(file)
  const url=URL.createObjectURL(file)
  try{
    if(file.type==='video/webm'){
      const video=document.createElement('video')
      video.muted=true;video.playsInline=true;video.preload='auto'
      try{
        const ready=waitVideo(video,'loadeddata')
        video.src=url
        await ready
        if(Number.isFinite(video.duration)&&video.duration>.1){
          const seek=waitVideo(video,'seeked')
          video.currentTime=Math.min(video.duration*.35,.7)
          await seek
        }
        return snapshot(video,video.videoWidth,video.videoHeight)
      }finally{video.removeAttribute('src');video.load()}
    }
    const img=new Image()
    img.src=url
    await img.decode()
    return snapshot(img,img.naturalWidth,img.naturalHeight)
  }finally{URL.revokeObjectURL(url)}
}
export async function renderStickers(items:[StickerFile,number][]){
  const art=await Promise.all(items.map(async ([item,count])=>{
    for(const source of [item.file,item.preview]){
      if(!source)continue
      try{return {canvas:await frame(source),count}}catch{/* try Telegram's local thumbnail */}
    }
  }))
  return art.filter((item):item is StickerArt=>!!item)
}
