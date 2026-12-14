import {InputError, type Message} from './parse'
export type Options={year:number, includeForwarded:boolean, words:boolean, quotes:boolean}
export const DAY=86400000
export const yearOf=(m:Message)=>new Date(m.time).getUTCFullYear()
export function prepare(input:Message[]){
  const seen=new Set<string>()
  const rows=input.filter(m=>{
    if(!Number.isFinite(m.time)||!Number.isFinite(yearOf(m))||m.id&&seen.has(m.id))return false
    if(m.id)seen.add(m.id)
    return true
  }).sort((a,b)=>a.time-b.time)
  if(!rows.length)throw new InputError('Не нашёл сообщений с датами. Выберите экспорт чата Telegram за другой период.')
  const years=[...new Set(rows.map(yearOf))].reverse()
  return {rows,years,skipped:input.length-rows.length}
}
function participant(name:string){
  return {name,count:0,first:0,voice:0,seconds:0,known:0,stickers:0,rounds:0,roundSeconds:0,roundKnown:0,
    photos:0,videos:0,gif:0,files:0,music:0,night:0,replies:0,text:0,words:0,
    longest:0,voiceDay:0,bestDay:0,fast:0,answered:0,morning:0,
    phrase:'',phraseCount:0,emoji:'',emojiCount:0}
}
type Person=ReturnType<typeof participant>
function add(m:Message,p:Person,h:number){
  p.count++
  if(m.reply)p.replies++
  if(h<6)p.night++
  if(h>=6&&h<10)p.morning++
  if(m.text)p.text++
  switch(m.media){
    case 'voice_message':
      p.voice++
      if(m.seconds!=null){p.known++;p.seconds+=m.seconds;p.longest=Math.max(p.longest,m.seconds)}
      break
    case 'video_message':
    case 'round_video_message':
      p.rounds++
      if(m.seconds!=null){p.roundKnown++;p.roundSeconds+=m.seconds}
      break
    case 'sticker':p.stickers++;break
    case 'photo':p.photos++;break
    case 'video':case 'video_file':p.videos++;break
    case 'animation':case 'gif':p.gif++;break
    case 'audio_file':p.music++;break
    case 'file':p.files++;break
  }
}
function increment<K>(map:Map<K,number>,k:K){map.set(k,(map.get(k)||0)+1)}
function top<K>(m:Map<K,number>,n=5){return [...m].sort((a,b)=>b[1]-a[1]).slice(0,n)}
const stop=new Set('это что как так там еще ещё вот мне уже тут нет да не или если где был была есть было будет они вот все всё для она оно это его щас просто тоже очень даже меня тебе тебя чтобы можно чего только такой такая надо надо как типа так ему потому который тогда это этом когда какие опять быть пока уже или сам так ему кто куда них нам кто про чем тебе где сейчас потом раз вот может уже ну моя мой чем этом так хорошо того свой нее тут себе чтобы сделать лишь это вообще лет если когда еще and the for you are was this not that but like just your from have with can'.split(' '))
export function analyze(all:Message[],o:Options){
  const period=all.filter(m=>!o.year||yearOf(m)===o.year)
  const forwarded=period.filter(m=>m.forwarded).length
  const rows=o.includeForwarded?period:period.filter(m=>!m.forwarded)
  if(!rows.length)throw new InputError('За этот период не осталось сообщений. Выберите другой год или верните пересланные.')
  const people=new Map<string,Person>(),totals=participant('Все')
  const days=new Map<number,number>(),months=Array<number>(12).fill(0),hours=Array<number>(24).fill(0)
  const stickers=new Map<string,number>(),words=new Map<string,number>(),phrases=new Map<string,number>(),emojis=new Map<string,number>()
  const byPhrase=new Map<string,Map<string,number>>(),byEmoji=new Map<string,Map<string,number>>()
  let previous:Message|undefined,windowStart=0,burst=0,burstTime=0,burstAt=0
  let voiceDay=-Infinity,voiceDayTime=0
  let streak=0,run=0,runEnd=0,lastDay=-Infinity,maxVoice=0
  for(const [i,m] of rows.entries()){
    const date=new Date(m.time),day=Math.floor(m.time/DAY),h=date.getUTCHours()
    if(!people.has(m.author))people.set(m.author,participant(m.name))
    const p=people.get(m.author)!
    add(m,p,h);add(m,totals,h)
    if(previous&&previous.author!==m.author){
      const gap=(m.time-previous.time)/1000
      if(gap<=3600){
        p.answered++;totals.answered++
        if(gap<=60){p.fast++;totals.fast++}
      }
    }
    previous=m
    while(rows[windowStart].time<=m.time-600000)windowStart++
    if(i-windowStart+1>burst){burst=i-windowStart+1;burstTime=rows[windowStart].time;burstAt=windowStart}
    if(day!==voiceDay){voiceDay=day;voiceDayTime=0}
    if(m.media==='voice_message')voiceDayTime+=m.seconds||0
    if(voiceDayTime>totals.voiceDay){totals.voiceDay=voiceDayTime;totals.bestDay=day*DAY}
    hours[h]++;months[date.getUTCMonth()]++
    if(day!==lastDay){
      p.first++;totals.first++
      run=lastDay===day-1?run+1:1
      if(run>streak){streak=run;runEnd=day}
      lastDay=day
    }
    increment(days,day)
    if(m.emoji&&m.media==='sticker')increment(stickers,m.emoji)
    if(m.media==='voice_message')maxVoice=Math.max(maxVoice,m.seconds||0)
    if(!m.text||m.forwarded)continue
    const text=m.text.toLocaleLowerCase('ru').replace(/(?:https?:\/\/|www\.|@)\S+/giu,' ')
    const tokens=text.match(/\p{L}+/gu)||[]
    p.words+=tokens.length;totals.words+=tokens.length
    if(!o.words)continue
    if(!byPhrase.has(m.author)){byPhrase.set(m.author,new Map());byEmoji.set(m.author,new Map())}
    const personal=byPhrase.get(m.author)!,icons=byEmoji.get(m.author)!
    for(const word of tokens)if(word.length>=3&&word.length<=22&&!stop.has(word))increment(words,word)
    if(tokens.length>=2&&tokens.length<=5&&tokens.join(' ').length<=32&&!/[\d@/]/.test(m.text)){increment(phrases,tokens.join(' '));increment(personal,tokens.join(' '))}
    for(const emoji of new Set(text.match(/\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*/gu)||[])){increment(emojis,emoji);increment(icons,emoji)}
  }
  for(const [author,p] of people){
    const frequent=top(byPhrase.get(author)||new Map<string,number>(),1)[0]
    if(frequent&&frequent[1]>1){p.phrase=frequent[0];p.phraseCount=frequent[1]}
    const emo=top(byEmoji.get(author)||new Map<string,number>(),1)[0]
    if(emo){p.emoji=emo[0];p.emojiCount=emo[1]}
  }
  const main=[...people.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,2).map(x=>x[0])
  const burstAuthors=rows.slice(burstAt,burstAt+burst).map(m=>main.indexOf(m.author))
  const [peak,count]=top(days,1)[0]
  const quotes:{name:string,text:string,time:number,who:number}[]=[]
  if(o.quotes){
    const candidates=rows.filter(m=>Math.floor(m.time/DAY)===peak)
    const eligible=(m:Message)=>!m.forwarded&&m.text.length>=4&&m.text.length<=74&&!/[\d@/]|https?:|www\./i.test(m.text)
    for(let i=1;i<candidates.length;i++){
      const a=candidates[i-1],b=candidates[i]
      if(eligible(a)&&eligible(b)&&a.author!==b.author&&b.time-a.time<=180000){
        for(const m of [a,b])quotes.push({name:m.name,text:m.text,time:m.time,who:main.indexOf(m.author)})
        break
      }
    }
  }
  return {year:o.year,burst,burstTime,burstAuthors,forwarded,totals,people:[...people.values()].sort((a,b)=>b.count-a.count),
    first:rows[0].time,last:rows.at(-1)!.time,days:days.size,streak,runEnd:runEnd*DAY,
    peak:peak*DAY,count,hours,months,maxVoice,stickerTop:top(stickers),words:top(words),
    phrases:top(phrases).filter(([,n])=>n>1),emoji:top(emojis),quotes,
    hour:hours.indexOf(Math.max(...hours)),month:months.indexOf(Math.max(...months))}
}
export type Stats=ReturnType<typeof analyze>
export const num=(n:number)=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,' ')
export const date=(n:number,year=false)=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',year:year?'numeric':undefined,timeZone:'UTC'}).format(n).replace(' г.','')
export function hms(t:number){
  const n=Math.round(t)
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')
}
export const clock=(h:number)=>String(h).padStart(2,'0')+':00'
export function seconds(t:number){
  t=Math.round(t)
  const h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60
  return [h?h+' ч':'',m?m+' мин':'',s||!t?s+' с':''].filter(Boolean).join(' ')
}
export const plural=(n:number,one:string,two:string,many:string)=>n%100>=11&&n%100<=14?many:n%10===1?one:n%10>=2&&n%10<=4?two:many
