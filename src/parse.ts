import { Parser } from 'htmlparser2'

export interface StickerFile {file:Blob,preview?:Blob}
export interface Message {
  id: string
  time: number
  author: string
  name: string
  text: string
  media?: string
  seconds?: number
  emoji?: string
  stickerPath?: string
  stickerThumb?: string
  sticker?: StickerFile
  reply?: boolean
  forwarded?: boolean
}
export class InputError extends Error {}
export const clean = (s: string) => s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069\s]+/gu,' ').trim()
const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const ru = ['янв','фев','мар','апр','мая','июн','июл','авг','сен','окт','ноя','дек']
// UTC is a neutral container for the calendar fields printed by the exporter.
// This deliberately preserves local dates even if the viewer changes time zones.
export function wallTime(s:string) {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s)
  const html = /^(\d{1,2})[./ ]([\p{L}\d]+)[./ ](\d{4})(?: г\.)?,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/u.exec(s)
  const m=iso||html
  if(!m) return NaN
  const y=+(iso?m[1]:m[3]),d=+(iso?m[3]:m[1]), label=m[2].toLowerCase().slice(0,3)
  const month=Number(m[2])||Math.max(months.indexOf(label),ru.indexOf(label))+1
  const date=new Date(Date.UTC(y,month-1,d,+m[4],+m[5],+(m[6]||0)))
  if(y<1970||month<1||month>12||date.getUTCDate()!==d||date.getUTCMonth()!==month-1||+m[5]>59||+(m[6]||0)>59)return NaN
  return +date
}
function duration(s:string){
  const parts=s.match(/(?:^|\s)((?:\d+:)?\d+:\d\d)\b/)?.[1]
  return parts?.split(':').reduce((n,x)=>n*60+Number(x),0)
}
export function jsonChats(data:any):{name:string,messages:any[]}[]{
  const list=Array.isArray(data?.messages)?[data]:[...data?.chats?.list||[],...data?.left_chats?.list||[]]
  return list.filter((c:any)=>Array.isArray(c?.messages)&&c.messages.length).map((c:any,i:number)=>({
    name:clean(String(c.name||'Чат '+(i+1))).slice(0,140),messages:c.messages
  }))
}
// Telegram Desktop can use the same text tree inside a message, heading or
// paragraph. Follow visible text only, never URL, callback or button payloads.
function visibleText(value:any,depth=0):string{
  if(depth>32||value==null)return ''
  if(typeof value==='string')return value
  if(Array.isArray(value))return value.map(v=>visibleText(v,depth+1)).join('')
  return visibleText(value.text,depth+1)
}
function messageText(m:any){
  const normal=visibleText(m.text)||visibleText(m.text_entities)
  if(normal||!Array.isArray(m.rich_message?.blocks))return normal
  return m.rich_message.blocks.filter((b:any)=>b?.type!=='button_row')
    .map((b:any)=>visibleText(b?.text)).join(' ')
}
export function parseJson(messages:any[]):Message[]{
  const rows:Message[]=[]
  for(const [index,m] of messages.entries()){
    if(m?.type!=='message') continue
    const name=clean(String(m.from||'Без имени'))
    const text=messageText(m)
    const time=wallTime(String(m.date||'')) || Number(m.date_unixtime)*1000
    rows.push({id:String(m.id??'row'+index),time,name,author:String(m.from_id||name),
      text:clean(text), media:m.media_type||(m.photo?'photo':m.file?'file':undefined),
      reply:m.reply_to_message_id!=null,
      seconds:typeof m.duration_seconds==='number'&&m.duration_seconds>=0?m.duration_seconds:undefined,
      ...(m.media_type==='sticker'&&typeof m.file==='string'?{stickerPath:m.file,stickerThumb:typeof m.thumbnail==='string'?m.thumbnail:undefined}:{}),
      emoji:typeof m.sticker_emoji==='string'?m.sticker_emoji:undefined,
      forwarded:!!(m.forwarded_from||m.forwarded_from_id)})
  }
  return rows
}

// Only read Telegram's structural fields. No live DOM, embedded scripts or remote images.
export function parseHtml(html:string,previous?:Message):Message[]{
  const rows:Message[]=[]
  let depth=0, start=0, skip=0, field='', fieldDepth=0, last=previous
  let row:Message|undefined, joined=false, title='',status='',color=''
  const parser=new Parser({
    onopentag(tag,a){
      depth++
      if(skip)return
      const classes=(a.class||'').split(/\s+/)
      const is=(name:string)=>classes.includes(name)
      if(!row){
        if(tag==='div'&&is('message')&&is('default')){
          start=depth;title='';status='';color=''
          joined=is('joined')
          row={id:(a.id||'').replace(/^message/,''),time:NaN,name:'',author:'',text:''}
        }
        return
      }
      if(tag==='script'||tag==='style'||is('reactions')||is('webpage_preview')||is('bot_buttons_table')||is('rich_button_row')){
        skip=depth;return
      }
      // Desktop nests forwarded attachments and text inside .forwarded.body.
      // Skip the attribution and inner avatar, but retain the message itself.
      if(is('forwarded_from')||is('forwarded')){
        row.forwarded=true
        if(!is('body')){skip=depth;return}
      }
      if((row.forwarded&&is('from_name'))||(is('userpic_wrap')&&depth>start+1)){skip=depth;return}
      if(is('reply_to')){row.reply=true;skip=depth;return}
      if(is('date')&&a.title&&!row.time)row.time=wallTime(a.title.trim())
      if(is('media'))row.media=classes.find(x=>x.startsWith('media_'))?.slice(6)
      if(is('userpic')){
        color=classes.find(x=>/^userpic\d+$/.test(x))||''
        if(tag==='img'&&a.src)row.author=a.src.match(/author_(-?\d+)\./)?.[1]||''
      }
      if(is('sticker')||is('sticker_wrap')){
        row.media='sticker'
        if(a.href||a.src)row.stickerPath??=a.href||a.src
        if(a.poster)row.stickerThumb=a.poster
      }
      if(tag==='audio'&&a.src?.includes('voice_messages/'))row.media='voice_message'
      if(a.href?.startsWith('stickers/')){row.media='sticker';row.stickerPath=a.href}
      if(row.media==='sticker'&&a.src&&a.src!==row.stickerPath)row.stickerThumb=a.src
      if(a.href?.startsWith('round_video_messages/'))row.media='video_message'
      if(a.href?.startsWith('voice_messages/'))row.media='voice_message'
      if(tag==='img'&&a.src?.startsWith('photos/')&&!is('userpic')&&!row.media)row.media='photo'
      if((tag==='br'||is('rich_block'))&&field==='text')row.text+=' '
      if(!field&&tag==='div'){
        if(is('from_name')&&!row.name)field='name'
        else if(is('text'))field='text'
        else if(is('status'))field='status'
        else if(is('title'))field='title'
        if(field)fieldDepth=depth
      }
    },
    ontext(str){
      if(skip||!row)return
      if(field==='text')row.text+=str
      else if(field==='name')row.name+=str
      else if(field==='title')title+=str
      else if(field==='status')status+=str
    },
    onclosetag(){
      if(skip===depth)skip=0
      if(fieldDepth===depth)field=''
      if(row&&start===depth){
        row.name=clean(row.name).replace(/\s+(?:via|через)\s+@[\w]+$/iu,'')||(joined&&last?.name)||'Без имени'
        // Desktop HTML can omit user IDs. The avatar colour helps separate
        // namesakes, but is not unique. Prefer an explicit ID when present.
        row.author=row.author||(joined&&last?.author)||(color?JSON.stringify([row.name,color]):row.name)
        row.text=clean(row.text)
        const label=clean(title)
        if(/^(?:sticker|стикер)(?:\s|$)/i.test(label)&&['photo','sticker',''].includes(row.media||'')){
          row.media='sticker'
          row.emoji=label.split(' ').slice(1).join(' ')||clean(status).match(/^\p{Extended_Pictographic}[^\s,]*/u)?.[0]
        }
        if(/^(video message|видеосообщение)$/i.test(label))row.media='video_message'
        if(/^(voice message|голосовое сообщение)$/i.test(label))row.media='voice_message'
        if(/^gif$/i.test(label))row.media='animation'
        if(row.media==='voice_message'||row.media==='video_message')row.seconds=duration(status)
        rows.push(row)
        last=row
        row=undefined
        field=''
      }
      depth--
    }
  })
  parser.end(html)
  return rows
}
