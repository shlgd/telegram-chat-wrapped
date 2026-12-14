import {BlobReader, ZipReader, configure} from '@zip.js/zip.js'
import {ArchiveReader,libarchiveWasm} from 'libarchive-wasm'
import {InputError, jsonChats, parseHtml, parseJson, type Message} from './parse'
import {collectStickers,stickerPath,type BinaryEntry} from './sticker-files'
import {archiveName,archiveType,normalizePath,pageName,pathOf,resultName} from './sources'
configure({useWebWorkers:false})
type Entry = BinaryEntry & {read:()=>Promise<string>}
type Group = {name:string,format:'JSON'|'HTML',read:()=>Promise<Message[]>}
export type Selection = {groups:Group[],close:()=>Promise<void>}
export class NeedPassword extends InputError {}
const enc=new TextEncoder()
const dec=new TextDecoder('utf-8',{fatal:true})
const limit=200*1024*1024
const oversize='Слишком много данных. Выберите один чат или ограничьте даты при экспорте.'
const broken='Выберите целую папку экспорта с Telegram Export.html и data. Если это не помогло, повторите экспорт.'
const base=(path:string)=>path.split('/').pop()!
const dir=(path:string)=>path.slice(0,path.lastIndexOf('/')+1)
const hex=(s:string)=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16))
const b64=(s:string)=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
const join=(...parts:Uint8Array[])=>{
  const out=new Uint8Array(parts.reduce((n,x)=>n+x.length,0))
  let p=0
  for(const a of parts){out.set(a,p);p+=a.length}
  return out
}
function size(n:number){
  if(!Number.isSafeInteger(n)||n<0||n>limit)throw new InputError(oversize)
}
function relevant(path:string){
  // A file shared in chat may itself be named result.json or messages.html.
  if(/(^|\/)(__MACOSX|files|photos|video_files|voice_messages|round_video_messages)\/|(^|\/)\./i.test(path))return false
  return stickerPath(path)||pageName(base(path))||resultName(base(path))||
    /(?:^|\/)(?:Telegram Export\.html|data\/[0-9a-f]{2}\/[0-9a-f]{16}\.\d+\.js)$/i.test(path)
}

// libarchive is bundled with the worker. It needs a contiguous archive in
// memory. Keep the unpacked budget separate and skip every unrelated entry.
async function readContainer(file:File,format:'RAR'|'7z',wasm?:string):Promise<Entry[]>{
  if(file.size>limit)throw new InputError(format+' больше 200 МиБ. Распакуйте архив на устройстве и выберите папку или result.json.')
  let mediaBudget=128*1024*1024
  const entries:Entry[]=[]
  const fallback='Распакуйте '+format+' на устройстве и выберите папку экспорта.'
  let reader:ArchiveReader|undefined
  try{
    let wasmBinary:Uint8Array<ArrayBuffer>|undefined
    if(wasm){
      const stream=new Blob([b64(wasm)]).stream().pipeThrough(new DecompressionStream('gzip'))
      wasmBinary=new Uint8Array(await new Response(stream).arrayBuffer())
    }
    const mod=await libarchiveWasm(wasmBinary?{wasmBinary}:undefined)
    reader=new ArchiveReader(mod,new Int8Array(await file.arrayBuffer()))
    let total=0
    for(const entry of reader.entries()){
      if(entry.getFiletype()!=='File')continue
      const path=normalizePath(entry.getPathname())
      if(!relevant(path))continue
      if(entry.isEncrypted())throw new InputError('Архив защищён паролем. '+fallback)
      const n=entry.getSize()
      if(stickerPath(path)){
        if(n<=0||n>3*1024*1024||n>mediaBudget)continue
        mediaBudget-=n
      }else{
        size(n)
        total+=n
        size(total)
      }
      const data=entry.readData()
      if(!data||data.byteLength!==n)throw new InputError('Файл истории пуст или неполный. '+fallback)
      entries.push({path,size:n,read:async()=>dec.decode(data),bytes:async()=>new Uint8Array(data.buffer,data.byteOffset,data.byteLength)})
    }
    if(mod.error_string(reader.archive))throw new Error()
    if(!entries.length)throw new InputError('В '+format+' не нашлось истории Telegram. '+fallback)
    return entries
  }catch(err){
    if(err instanceof InputError)throw err
    throw new InputError('Не удалось прочитать '+format+'. '+fallback)
  }finally{reader?.free()}
}

// Telegram for macOS stores a TGX1 index and authenticated file chunks.
// Treat the viewer's script wrappers as text. Never execute exported code.
async function openTgx(viewer:Entry,files:Entry[],password?:string):Promise<Entry[]>{
  const path=dir(viewer.path)+'data/'
  const chunks=new Map(files.filter(f=>f.path.startsWith(path)).map(f=>[f.path.slice(path.length),f]))
  if(!chunks.size)throw new InputError(broken)
  if(!password)throw new NeedPassword('Введите пароль, который Telegram показал при экспорте.')
  if(!globalThis.crypto?.subtle)throw new InputError('Для зашифрованного экспорта откройте сервис по HTTPS или на localhost.')
  const html=await viewer.read()
  const raw=html.match(/<script[^>]+\bid=["']tgx-config["'][^>]*>([^<]+)<\/script>/i)?.[1]
  if(!raw) throw new InputError('Этот формат Telegram Export.html пока не поддерживается.')
  const cfg=JSON.parse(raw), k=cfg.kdf
  if(cfg.format!==1||!k||!Number.isInteger(k.iterations)||k.iterations<1||k.iterations>5000000||
    !/^[a-f0-9]{32}$/.test(cfg.export)||!/^[a-f0-9]{64}$/.test(k.check))throw new InputError(broken)
  const crypto=globalThis.crypto.subtle
  const hash='SHA-256', algorithm={name:'HMAC',hash}
  const id=hex(cfg.export)
  const baseKey=await crypto.importKey('raw',enc.encode(password.normalize('NFC')),'PBKDF2',false,['deriveBits'])
  const bytes=await crypto.deriveBits({name:'PBKDF2',salt:b64(k.salt),iterations:k.iterations,hash},baseKey,256)
  const master=await crypto.importKey('raw',bytes,algorithm,false,['sign'])
  new Uint8Array(bytes).fill(0)
  const expand=(label:string)=>crypto.sign('HMAC',master,enc.encode('TGX1 '+label+' key\x01'))
  const mac=await crypto.importKey('raw',await expand('authentication'),algorithm,false,['verify'])
  const valid=await crypto.verify('HMAC',mac,hex(k.check),join(enc.encode('TGX1 password check'),id))
  if(!valid)throw new NeedPassword('Пароль не подошёл. Проверьте раскладку и скопируйте пароль именно от этого экспорта.')
  const aes=await crypto.importKey('raw',await expand('encryption'),'AES-CTR',false,['decrypt'])
  async function unpack(fileId:string,count:number,expected?:number){
    if(!/^[a-f0-9]{16}$/.test(fileId)||!Number.isInteger(count)||count<=0||count>chunks.size)throw new InputError(broken)
    const parts:Uint8Array[]=[]
    let total=0
    for(let i=0;i<count;i++){
      const part=chunks.get(fileId.slice(0,2)+'/'+fileId+'.'+i+'.js')
      if(!part)throw new InputError(broken)
      const content=await part.read()
      const m=/^\s*tgx\(\s*"([a-f0-9]+)"\s*,\s*(\d+)\s*,\s*"([A-Za-z0-9+/=]+)"\s*\);?\s*$/.exec(content)
      if(!m||m[1]!==fileId||Number(m[2])!==i)throw new InputError(broken)
      const b=b64(m[3])
      const tail=new Uint8Array(5)
      new DataView(tail.buffer).setUint32(0,i)
      tail[4]=Number(i===count-1)
      const signed=join(enc.encode('TGX1'),id,hex(fileId),tail,b.subarray(0,-32))
      if(b.length<48||!await crypto.verify('HMAC',mac,b.subarray(-32),signed))throw new InputError(broken)
      const plaintext=await crypto.decrypt({name:'AES-CTR',counter:b.slice(0,16),length:64},aes,b.slice(16,-32))
      total+=plaintext.byteLength
      size(total)
      parts.push(new Uint8Array(plaintext))
    }
    if(expected!==undefined&&expected!==total)throw new InputError(broken)
    return join(...parts)
  }
  const index=JSON.parse(dec.decode(await unpack(cfg.index.id,cfg.index.chunks)))
  if(index.v!==1||!Array.isArray(index.files))throw new InputError(broken)
  return index.files.filter((row:any)=>relevant(row[0])).map(([path,id,size,n]:[string,string,number,number])=>({
    path,size,read:async()=>dec.decode(await unpack(id,n,size)),bytes:()=>unpack(id,n,size)
  }))
}

async function groupsFrom(files:Entry[],password?:string):Promise<Group[]>{
  const viewers=files.filter(f=>/^Telegram Export\.html$/i.test(base(f.path)))
  if(viewers.length>1)throw new InputError('Выберите только одну папку Telegram Export.')
  if(viewers.length)files=await openTgx(viewers[0],files,password)
  const media=new Map(files.filter(f=>stickerPath(f.path)).map(f=>[f.path,f]))
  files=files.filter(f=>!stickerPath(f.path))
  const json=files.filter(f=>/\.json$/i.test(f.path))
  const pages=files.filter(f=>pageName(base(f.path)))
  if(!pages.length&&files.length===1&&/\.html?$/i.test(files[0].path))pages.push(files[0])
  const groups:Group[]=[]
  // Unlike HTML pages, JSON objects stay resident until a chat is chosen.
  size(json.reduce((sum,file)=>sum+file.size,0))
  for(const file of json){
    size(file.size)
    let data
    try{data=JSON.parse((await file.read()).replace(/^\uFEFF/,''))}
    catch(err){
      if(err instanceof InputError)throw err
      throw new InputError('Не удалось прочитать JSON. Дождитесь окончания экспорта и выберите готовый result.json.')
    }
    const chats=jsonChats(data)
    if(!chats.length)throw new InputError('В JSON нет истории сообщений. Выберите result.json из экспорта Telegram.')
    for(const c of chats){
      const name=json.length>1?file.path+' · '+c.name:pages.length?'JSON · '+c.name:c.name
      groups.push({name,format:'JSON',read:()=>collectStickers(parseJson(c.messages),dir(file.path),media)})
    }
  }
  if(!pages.length&&!groups.length)throw new InputError('Не вижу сообщений. Выберите result.json, messages.html, папку экспорта или архив с ней.')
  const dirs=[...new Set(pages.map(f=>dir(f.path)))]
  for(const folder of dirs)groups.push({
    name:'HTML · '+(folder.split('/').at(-2)||'Диалог'),
    format:'HTML',
    async read(){
      const number=(f:Entry)=>Number(base(f.path).match(/^messages(\d+)/i)?.[1]||1)
      const selected=pages.filter(f=>dir(f.path)===folder).sort((a,b)=>number(a)-number(b))
      size(selected.reduce((n,f)=>n+f.size,0))
      const rows:Message[]=[]
      for(const [index,file] of selected.entries()){
        const text=await file.read()
        if(/<html(?:\s|>)/i.test(text)&&!/<\/html>\s*$/i.test(text))
          throw new InputError('Файл истории обрывается. Дождитесь окончания экспорта в Telegram и откройте готовую папку заново.')
        if(text.includes('id="tgx-config"'))throw new InputError(broken)
        if(number(file)!==index+1||index===selected.length-1&&new RegExp('href=["\'](?:\\./)?messages'+(index+2)+'\\.html','i').test(text))
          throw new InputError('Похоже, не хватает страниц. Выберите всю папку или все файлы messages*.html вместе.')
        for(const row of parseHtml(text,rows.at(-1)))rows.push(row)
      }
      return collectStickers(rows,folder,media)
    }
  })
  return groups
}
export async function inspect(files:File[],password?:string,options:{paths?:string[],wasm?:string}={}):Promise<Selection>{
  const format=files.length===1?await archiveType(files[0]):null
  if(!format&&files.length===1&&archiveName(files[0].name))throw new InputError('Не удалось распознать архив. Проверьте, что файл скачан целиком, или выберите распакованную папку.')
  const zip=format==='ZIP'?new ZipReader(new BlobReader(files[0])):null
  const close=async()=>{await zip?.close()}
  try{
    const entries:Entry[]=[]
    if(format==='RAR'||format==='7z'){
      const contents=await readContainer(files[0],format,options.wasm)
      return {groups:await groupsFrom(contents,password),close}
    }else if(zip){
      for await(const e of zip.getEntriesGenerator()){
        const path=normalizePath(e.filename)
        if(e.directory||!relevant(path))continue
        const bytes=async()=>{
          size(e.uncompressedSize)
          if(e.encrypted&&!password)throw new NeedPassword('Введите пароль ZIP.')
          try{
            const out=await e.arrayBuffer({password,checkSignature:true,onprogress(n){size(n)}})
            return new Uint8Array(out)
          }catch(err){
            if(err instanceof InputError)throw err
            if(e.encrypted)throw new NeedPassword('Не удалось открыть ZIP. Проверьте пароль или распакуйте архив на устройстве.')
            throw new InputError('Не удалось прочитать ZIP. Распакуйте его и выберите папку.')
          }
        }
        entries.push({path,size:e.uncompressedSize,bytes,read:async()=>dec.decode(await bytes())})
      }
    }else{
      for(const [index,f] of files.entries()){
        const path=normalizePath(options.paths?.[index]||pathOf(f))
        if(relevant(path)||files.length===1&&!path.includes('/')&&/\.(?:json|html?)$/i.test(f.name))
          entries.push({path,size:f.size,read(){size(f.size);return f.text()},bytes:async()=>new Uint8Array(await f.arrayBuffer())})
      }
    }
    return {groups:await groupsFrom(entries,password),close}
  }catch(err){await close();throw err}
}
