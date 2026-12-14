import type {Message,StickerFile} from './parse'
import {normalizePath} from './sources'

export type BinaryEntry={path:string,size:number,bytes?:()=>Promise<Uint8Array>}
const maxFile=3*1024*1024
const budget=128*1024*1024
export function stickerPath(path:string){
  return /(?:^|\/)stickers\/[^/]+$/i.test(path)||/(?:^|\/)thumbs\/thumb_-?\d+_\d+\.jpe?g$/i.test(path)
}
function mime(bytes:Uint8Array){
  const starts=(...signature:number[])=>signature.every((v,i)=>bytes[i]===v)
  if(starts(82,73,70,70)&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp'
  if(starts(0x1a,0x45,0xdf,0xa3))return 'video/webm'
  if(starts(31,139))return 'application/x-tgsticker'
  if(starts(137,80,78,71))return 'image/png'
  if(starts(255,216,255))return 'image/jpeg'
  return ''
}
function relative(path:string){
  const raw=normalizePath(path)
  if(raw.startsWith('/')||raw.includes('../')||raw.includes(':'))return ''
  return raw
}
async function read(entry?:BinaryEntry):Promise<Blob|undefined>{
  if(!entry?.bytes||entry.size<=0||entry.size>maxFile)return
  const bytes=await entry.bytes()
  const type=mime(bytes)
  if(type&&bytes.length===entry.size)return new Blob([new Uint8Array(bytes)],{type})
}

// The exported filename usually contains the *message* ID. Hash the bytes
// once per path and share one Blob among all identical stickers in the chat.
export async function collectStickers(rows:Message[],folder:string,entries:Map<string,BinaryEntry>){
  if(!entries.size||!globalThis.crypto?.subtle)return rows
  const refs=new Map<string,Message[]>(),unique=new Map<string,StickerFile>()
  for(const row of rows){
    if(row.media!=='sticker'||!row.stickerPath)continue
    let path=relative(row.stickerPath)
    if(!entries.has(folder+path)){
      try{path=relative(decodeURIComponent(path))}catch{continue}
    }
    if(!path||!entries.has(folder+path))continue
    const list=refs.get(path)||[]
    list.push(row);refs.set(path,list)
  }
  let remaining=budget
  const pending=[...refs]
  async function next(){
    for(let task;(task=pending.pop());){
      const [path,messages]=task
      const entry=entries.get(folder+path)!
      if(entry.size>remaining||entry.size<=0||entry.size>maxFile)continue
      remaining-=entry.size
      try{
        const file=await read(entry)
        if(!file)continue
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
        const key=String.fromCharCode(...new Uint8Array(digest))
        let item=unique.get(key)
        if(!item){
          item={file}
          unique.set(key,item)
          if(!file.type.startsWith('image/')){
            const row=messages[0]
            const thumb=relative(row.stickerThumb||('thumbs/thumb_'+row.id+'_0.jpg'))
            const source=entries.get(folder+thumb)
            if(source&&source!==entry&&source.size<=remaining&&source.size<=maxFile){
              remaining-=source.size
              item.preview=await read(source).catch(()=>undefined)
            }
          }
        }
        for(const row of messages)row.sticker=item
      }catch{
        // Missing or damaged optional media never invalidates the transcript.
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(5,pending.length)},next))
  return rows
}
