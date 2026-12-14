import {analyze,prepare, type Options} from './stats'
import type {Message} from './parse'
// Reproducible fictional conversation with peaks in the evening.
export function demo(o:Options){
  const messages:Message[]=[]
  let seed=9421
  const r=()=>((seed=seed*16807%2147483647)/2147483647)
  const phrases=['вот это поворот','ну давай','погнали','мы где?','сейчас буду','а ты где','скинь фотки','это мы 😂','я уже в пути','давай завтра','пиццу?','без шансов','жду','я на месте','какой закат 🔥','выходим?','через пять минут','договорились','обожаю','ахахаха','кайф','когда отпуск','пора на море','работа подождёт','погнали на великах','🫶']
  for(let day=0;day<346;day++){
    if(day%47===0||day===104||day===201||day===38)continue
    const n=day===225?286:Math.floor(6+r()*r()*(day>185&&day<248?205:115))
    for(let i=0;i<n;i++){
      const hour=day===225&&i<56?21:r()<.25?Math.floor(r()*24):Math.floor((22+Math.floor((r()+r()-1)*6)+24)%24)
      const name=r()<.53?'Саша':'Женя'
      const media=r()<.32?['voice_message','voice_message','sticker','sticker','photo','video_message','video_file','animation'][Math.floor(r()*8)]:undefined
      messages.push({id:String(messages.length),name,author:name,media,time:Date.UTC(2026,0,1+day,hour,day===225&&i<56?Math.floor(r()*10):Math.floor(r()*60),Math.floor(r()*60)),
        text:media?'':phrases[Math.floor(r()*phrases.length)],seconds:media==='voice_message'?Math.floor(3+r()*52):undefined,
        emoji:media==='sticker'?['😭','❤️','🔥','🫶','😂'][Math.floor(r()*5)]:undefined,reply:r()<.25,forwarded:r()<.03})
    }
  }
  return analyze(prepare(messages).rows,o)
}
