import {BufferTarget,canEncodeVideo,Mp4OutputFormat,Output,VideoSample,VideoSampleSource} from 'mediabunny'
import {draw,type Card,type Style} from './cards'

export const frameRate=24
export function framesPerSlide(length:number){
  return Math.min(4*frameRate,Math.floor(60*frameRate/length))
}
export const storySeconds=(length:number)=>Math.ceil(framesPerSlide(length)*length/frameRate)
export class VideoUnavailable extends Error {}

async function selectEncoder(scale:number,bitrate:number){
  const width=1080*scale,height=1920*scale
  if(!globalThis.VideoEncoder||!globalThis.VideoFrame)throw new VideoUnavailable()
  const profiles=scale===2?['avc1.640033','avc1.4d0033','avc1.420033']:['avc1.420028','avc1.4d0028','avc1.640028']
  for(const fullCodecString of profiles){
    if(await canEncodeVideo('avc',{width,height,frameRate,bitrate,fullCodecString}).catch(()=>false))return fullCodecString
  }
  throw new VideoUnavailable()
}

// A slide is drawn just once. Reuse its backing frame and send timestamps in
// order so the final slide, too, holds for the full duration in external players.
export async function storyMovie(deck:Card[],style:Style,demo:boolean,scale:number,signal:AbortSignal,progress:(i:number)=>void){
  const bitrate=scale===2?15_000_000:5_500_000
  const profile=await selectEncoder(scale,bitrate)
  signal.throwIfAborted()
  const canvas=document.createElement('canvas')
  const target=new BufferTarget()
  const output=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target})
  const video=new VideoSampleSource({codec:'avc',fullCodecString:profile,bitrate,latencyMode:'quality',keyFrameInterval:5})
  const frames=framesPerSlide(deck.length)
  output.addVideoTrack(video,{frameRate})
  try{
    await output.start()
    for(let i=0;i<deck.length;i++){
      signal.throwIfAborted()
      progress(i)
      draw(canvas,deck,i,style,demo,scale)
      const slide=new VideoSample(canvas,{timestamp:0,duration:1/frameRate})
      try{
        for(let j=0;j<frames;j++){
          signal.throwIfAborted()
          const frame=slide.clone()
          frame.setTimestamp((i*frames+j)/frameRate)
          try{await video.add(frame,{keyFrame:j===0})}
          finally{frame.close()}
        }
      }finally{slide.close()}
    }
    await output.finalize()
    if(!target.buffer?.byteLength)throw new VideoUnavailable()
    return new Blob([target.buffer],{type:'video/mp4'})
  }catch(err){
    await output.cancel().catch(()=>{})
    throw err
  }finally{canvas.width=canvas.height=0}
}
