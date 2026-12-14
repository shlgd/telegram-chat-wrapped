import {hms,clock,date,DAY,num,plural,seconds,type Stats} from './stats'
export type Style = 'pop'|'night'|'mono'
export type Card={
  title:string,body:string,number:string,caption:string,
  type:'cover'|'duo'|'chart'|'voice'|'list'|'sticker'|'star'|'quote'|'final'|'compare'|'burst',
  values?:number[],labels?:string[],rows?:[string,string][],quotes?:string[],unit?:string, pairs?:[string,string,string][],names?:string[]
}
const months=['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек']
const msg=(n:number)=>plural(n,'сообщение','сообщения','сообщений')
const day=(n:number)=>plural(n,'день','дня','дней')
export function cards(s:Stats, anonymous:boolean):Card[]{
  const t=s.totals, both=s.people.slice(0,2), year=s.year?String(s.year):String(new Date(s.first).getUTCFullYear())+'–'+new Date(s.last).getUTCFullYear()
  const names=both.map((p,i)=>anonymous?'Участник '+(i+1):p.name.split(' ')[0].slice(0,17))
  if(names[0]===names[1]){names[0]+=' 1';names[1]+=' 2'}
  const span=date(s.first,!s.year)+' — '+date(s.last,!s.year)
  const list:Card[]=[]
  const push=(c:Card)=>list.push(c)
  push({title:'Наш год в чате',body:span,number:year,caption:s.year?'Наш год в чате':'Вся переписка',type:'cover'})
  push({title:'Столько всего сказано',number:num(t.count),caption:msg(t.count),body:'В среднем '+num(t.count/s.days)+' за день, когда в чате кто-то писал.',type:'star'})
  if(both.length>1){
    const rest=t.count-both[0].count-both[1].count
    push({title:'Кто писал чаще?',number:Math.round(both[0].count/t.count*100)+'%',caption:'всех сообщений',body:rest?'Ещё '+num(rest)+' '+msg(rest)+' от других авторов.':both[0].count===both[1].count?'Сообщений поровну.':'Разница в '+num(both[0].count-both[1].count)+' '+msg(both[0].count-both[1].count)+'.',type:'duo',
      rows:both.map((p,i)=>[names[i],num(p.count)]),values:both.map(p=>p.count/t.count)})
  }
  function compare(title:string,pairs:[string,string,string][],body:string){
    push({title,pairs,names,type:'compare',number:'',caption:'',body})
  }
  if(both.length===2){
    const [a,b]=both
    compare('Почерк у каждого свой',[
      ['Слов в тексте',num(a.words),num(b.words)],['Ответов на сообщения',num(a.replies),num(b.replies)],
      ['Дней начали первыми',num(a.first),num(b.first)]],
      'Слова считали без пересылок. Начало дня — первое сообщение после полуночи.')
  }
  push({title:'На связи',number:num(s.days),caption:day(s.days)+' с сообщениями',body:s.streak>1?'Самая длинная серия длилась '+s.streak+' '+day(s.streak)+' подряд, с '+date(s.runEnd-(s.streak-1)*DAY)+' по '+date(s.runEnd)+'.':'Каждый разговор с чего-то начинается.',type:'chart',values:s.months,labels:months})
  push({title:'День, когда чат не умолкал',number:num(s.count),caption:msg(s.count)+' за день',body:date(s.peak,true),type:'star'})
  if(s.burst>=5){
    const when=new Date(s.burstTime).toISOString().slice(11,19)
    push({title:'Всё, чат понесло',number:num(s.burst),caption:msg(s.burst)+' за 10 минут',type:'burst',
      body:date(s.burstTime,true)+', с '+when+'. Каждая точка — одно сообщение.',values:s.burstAuthors,names})
  }
  if(s.quotes.length===2)push({title:'В тот самый день',number:'',caption:'',body:date(s.peak,true),type:'quote',quotes:s.quotes.map(q=>q.text),names:s.quotes.map(q=>names[q.who]||(anonymous?'Другой автор':q.name.split(' ')[0])),values:s.quotes.map(q=>q.who)})
  push({title:'Час пик',number:clock(s.hour),caption:'до '+clock((s.hour+1)%24),body:num(s.hours[s.hour])+' '+msg(s.hours[s.hour])+' в этот час. С полуночи до шести утра — '+num(t.night)+'.',type:'chart',values:s.hours,labels:s.hours.map((_,i)=>i%4?'':String(i).padStart(2,'0'))})
  if(both.length===2&&(t.night||t.morning)){
    const [a,b]=both
    compare('Совы или жаворонки?',[
      ['С 00:00 до 06:00',num(a.night),num(b.night)],['С 06:00 до 10:00',num(a.morning),num(b.morning)],
      ['Ответили за минуту',num(a.fast),num(b.fast)]],
      'Быстрый ответ — новое сообщение в течение минуты после смены автора.')
  }
  if(t.voice){
    const time=t.known?hms(t.seconds):num(t.voice)
    const note=t.known<t.voice?'Длительность указана у '+num(t.known)+' из '+num(t.voice)+' записей.':'Самое длинное — '+seconds(s.maxVoice)+'. В среднем — '+seconds(t.seconds/t.known)+'.'
    push({title:s.year?'Голосом за год':'Время в голосовых',number:time,caption:t.known?num(t.voice)+' '+plural(t.voice,'голосовое','голосовых','голосовых'):plural(t.voice,'голосовое','голосовых','голосовых'),body:t.known?note:'Telegram не указал длительность в этом экспорте.',type:'voice'})
  }
  if(t.voice&&both.length===2){
    const [a,b]=both
    const duration=(p:typeof a)=>p.known?hms(p.seconds):p.voice?'нет данных':'—'
    const longest=(p:typeof a)=>p.known?hms(p.longest):'—'
    let note=t.known?'Рекорд за день — '+seconds(t.voiceDay)+', '+date(t.bestDay,!s.year)+'.':'Длительность не указана в экспорте.'
    if(t.known===t.voice&&(a.voice-b.voice)*(a.longest-b.longest)<0)
      note='Самое длинное голосовое отправил тот, кто реже записывал их.'
    if(t.known>0&&t.known<t.voice)note='Сумма и рекорд — только по записям с известной длительностью.'
    compare('Кому микрофон?',[
      ['Голосовых',num(a.voice),num(b.voice)],['Всего · ч : мин : с',duration(a),duration(b)],['Рекорд · ч : мин : с',longest(a),longest(b)]],note)
  }
  if(t.stickers)push({title:'Вместо тысячи слов',number:num(t.stickers),caption:plural(t.stickers,'стикер','стикера','стикеров'),body:s.stickerTop.length?'Эмодзи самых частых стикеров. Один эмодзи может быть у разных картинок.':'Вложения остались за кадром. Количество видно по отметкам в чате.',type:'sticker',labels:s.stickerTop.map(([x])=>x)})
  if(both.length===2&&t.stickers+t.photos+t.rounds){
    const [a,b]=both
    compare('Кто шлёт стикеры?',[['Стикеров',num(a.stickers),num(b.stickers)],['Кружочков',num(a.rounds),num(b.rounds)],['Фотографий',num(a.photos),num(b.photos)]],
      t.roundKnown?'Известная длительность кружочков — '+seconds(t.roundSeconds)+'.':'Считаем отметки о вложениях. Сами файлы не нужны.')
  }
  const media:[string,number][]=[['Фотографии',t.photos],['Кружочки',t.rounds],['Видео',t.videos],['Стикеры',t.stickers],['GIF',t.gif],['Файлы',t.files],['Музыка',t.music]]
  const available=media.filter(x=>x[1]).sort((a,b)=>b[1]-a[1])
  if(available.length)push({title:'Чем делились',number:'',caption:'',body:t.roundKnown?'Кружочки с известной длительностью — '+seconds(t.roundSeconds)+'.':'По отметкам в экспорте Telegram.',type:'list',rows:available.slice(0,5).map(([k,v])=>[k,num(v)])})
  if(s.words.length)push({title:'Наш словарь',number:'',caption:'',body:'Частые слова без ссылок, пересланных сообщений и части служебных слов.',type:'list',rows:s.words.map(([w,n])=>[w,num(n)])})
  if(both.length===2&&both.every(p=>p.phrase)){
    const [a,b]=both
    compare('Узнаёшь по одной фразе?',[
      ['Частая реплика','«'+a.phrase+'»','«'+b.phrase+'»'],['Раз в переписке',num(a.phraseCount),num(b.phraseCount)],
      ['Частый эмодзи',a.emoji||'—',b.emoji||'—']],
      'Короткие сообщения из двух–пяти слов, без пересылок, с учётом повторов.')
  }else if(s.phrases.length){
    const [phrase,n]=s.phrases[0]
    push({title:'Фраза на повторе',number:'«'+phrase+'»',caption:num(n)+' '+plural(n,'раз','раза','раз'),body:'Так писали целым сообщением. Регистр и знаки препинания не учитывали.',type:'star'})
  }
  if(s.emoji.length&&!both.every(p=>p.phrase))push({title:'Наши эмоции',number:'',caption:'',body:'Считаем сообщения с этим эмодзи, без реакций и пересылок.',type:'list',rows:s.emoji.map(([w,n])=>[w,num(n)])})
  push({title:'Это всё мы',number:year,caption:'',body:span,type:'final',rows:[['Сообщения',num(t.count)],['Дни на связи',num(s.days)],['Серия дней',num(s.streak)],['Час пик',clock(s.hour)],...(t.voice?[['Голосовые',num(t.voice)] as [string,string]]:[])]})
  return list
}
const ink='#201733', milk='#fffcf3', lilac='#b29afc', yellow='#ffec66', orange='#ff6039', green='#ccf77f', blue='#4931b6', pink='#ffb7df'
const pop=[
  [lilac,ink,yellow,orange],[orange,ink,milk,lilac],[green,ink,orange,lilac],
  [blue,milk,yellow,pink],[pink,ink,orange,blue],[yellow,ink,lilac,orange],
  [ink,milk,lilac,orange],[lilac,ink,yellow,pink],[milk,ink,orange,green]
]
type C=CanvasRenderingContext2D
const TAU=Math.PI*2
const display='"Unbounded Variable",sans-serif',text='"Onest Variable",sans-serif'
export async function fonts(){
  await Promise.all([document.fonts.load('800 64px '+display,'Год 2026'),document.fonts.load('600 64px '+text,'Год 2026'),document.fonts.load('800 64px '+text,'Год 2026')])
}
function dot(c:C,x:number,y:number,r:number,color:string,ry=r){
  c.beginPath();c.ellipse(x,y,r,ry,0,0,TAU);c.fillStyle=color;c.fill()
}
function rect(c:C,x:number,y:number,w:number,h:number,r:number,color:string){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
}
function star(c:C,x:number,y:number,r:number,color:string,n=4,ratio=.33,angle=0){
  c.save();c.translate(x,y);c.rotate(angle);c.beginPath()
  for(let i=0;i<n*2;i++){
    const a=TAU*i/(2*n),d=r*(i%2?ratio:1)
    c.lineTo(Math.cos(a)*d,Math.sin(a)*d)
  }
  c.closePath();c.fillStyle=color;c.fill();c.restore()
}
// Two loose, hand-drawn speech balloons form the recurring characters.
function buddy(c:C,x:number,y:number,scale:number,rotation:number,color:string,reverse=false,sticker=false){
  c.save();c.translate(x,y);c.scale(scale,scale);c.rotate(rotation)
  const shape=new Path2D(reverse?
    'M-213 -40 C-208 -147 -106 -178 8 -175 C160 -174 235 -130 232 -12 C231 60 207 91 166 112 Q175 149 224 179 Q228 190 210 191 Q113 193 75 142 C-112 151 -226 109 -213 -40Z':
    'M-244 -14 C-239 -142 -114 -179 32 -168 C173 -159 253 -99 243 20 C232 132 95 164 -52 143 Q-111 203 -210 198 C-225 198 -225 186 -210 179 Q-167 150 -163 119 Q-244 79 -244 -14Z')
  c.lineJoin='round'
  c.save();c.translate(0,sticker?13:18);c.fillStyle=ink;c.lineWidth=sticker?34:10;c.strokeStyle=ink;c.stroke(shape);c.fill(shape);c.restore()
  if(sticker){c.strokeStyle=milk;c.lineWidth=35;c.stroke(shape)}
  c.fillStyle=color;c.fill(shape);c.strokeStyle=ink;c.lineWidth=9;c.stroke(shape)
  c.save();c.clip(shape)
  const shine=c.createLinearGradient(0,-172,10,150)
  shine.addColorStop(0,'#ffffff50');shine.addColorStop(.4,'#ffffff00');shine.addColorStop(1,'#65131b15')
  c.fillStyle=shine;c.fillRect(-250,-190,500,390)
  c.restore()
  c.strokeStyle=ink;c.lineCap='round';c.lineWidth=14
  if(!reverse){
    dot(c,1,-34,16,ink,38);dot(c,74,-34,16,ink,38)
    c.beginPath();c.moveTo(-20,19);c.bezierCurveTo(-3,75,82,82,109,13);c.stroke()
    dot(c,-49,7,23,'#ff815e',12);dot(c,135,4,23,'#ff815e',12)
  }else{
    for(const a of [-102,-12]){
      c.beginPath();c.moveTo(a-22,-24);c.quadraticCurveTo(a,-77,a+23,-24);c.stroke()
    }
    const laugh=new Path2D('M-110 8 Q-58 20 4 4 C-6 87 -94 93 -110 8')
    c.fillStyle=ink;c.fill(laugh);c.save();c.clip(laugh);dot(c,-52,68,43,pink,29);c.restore()
    dot(c,-142,2,20,'#ffbeb5',12);dot(c,38,1,20,'#ffbeb5',12)
  }
  c.restore()
}
function label(c:C,s:string,x:number,y:number,size:number,color:string,max=940,face=display,weight=800,align:CanvasTextAlign='center'){
  c.textAlign=align;c.textBaseline='middle'
  c.font=weight+' '+size+'px '+face
  const w=c.measureText(s).width
  if(w>max)c.font=weight+' '+(size*max/w)+'px '+face
  c.fillStyle=color;c.fillText(s,x,y)
}
function wrap(c:C,s:string,y:number,sz:number,color:string,width=880,face=text,weight=600,line=1.18){
  c.font=weight+' '+sz+'px '+face
  const lines:string[]=[]
  let current=''
  for(const word of s.split(' ')){
    const candidate=current?current+' '+word:word
    if(current&&c.measureText(candidate).width>width){lines.push(current);current=word}
    else current=candidate
  }
  if(current)lines.push(current)
  lines.forEach((v,i)=>label(c,v,540,y+(i-(lines.length-1)/2)*sz*line,sz,color,width,face,weight))
}
function texture(c:C,w:number,h:number){
  const pixels=c.getImageData(0,0,w,h),d=pixels.data
  const grain=new Int8Array(96*96)
  let seed=92
  for(let j=0;j<grain.length;j++){
    seed=Math.imul(seed,1664525)+1013904223|0
    grain[j]=((seed>>>29)-4)
  }
  for(let i=0;i<d.length;i+=4){
    const n=grain[((i/4%w)%96)+Math.floor(i/4/w)%96*96]
    d[i]+=n;d[i+1]+=n;d[i+2]+=n
  }
  c.putImageData(pixels,0,0)
}
function orbit(c:C,x:number,y:number,rx:number,ry:number,a:number,color:string){
  c.beginPath();c.ellipse(x,y,rx,ry,a,0,TAU);c.lineWidth=5;c.strokeStyle=color;c.stroke()
}
function cover(c:C,year:string,bg:string,fg:string,a:string,b:string,hero:boolean){
  if(hero){c.save();c.translate(0,-225)}
  c.fillStyle=bg;c.fillRect(0,0,1080,1920)
  c.save();c.globalAlpha=.16
  for(let i=0;i<8;i++)orbit(c,540,990,595+i*33,535+i*45,-.58,fg)
  c.restore()
  const color=fg===ink?milk:fg
  label(c,year,540,hero?557:590,348,color,970,display,900)
  orbit(c,524,1000,722,214,-.4,fg)
  star(c,155,780,97,fg,4,.27,-.23);star(c,876,1322,75,color,4,.22,.21)
  star(c,890,746,84,a,10,.64,.14)
  buddy(c,371,931,1.24,-.24,a,false,true)
  buddy(c,720,1115,1.27,.2,b,true,true)
  star(c,217,1261,86,color,4,.25,.19);star(c,118,1322,40,fg)
  star(c,803,848,52,fg,4,.25,-.11)
  if(hero){
    label(c,'Наш год в чате',540,1480,67,fg,900,display,800)
    c.restore()
  }
}
export function hero(canvas:HTMLCanvasElement){
  canvas.width=1080;canvas.height=1370
  const c=canvas.getContext('2d')!
  cover(c,String(new Date().getFullYear()),lilac,ink,yellow,orange,true)
  texture(c,1080,1370)
}
export function draw(canvas:HTMLCanvasElement,deck:Card[],i:number,style:Style='pop',demo=false,small=false){
  const page=deck[i],{type,rows=[],values=[],labels=[]}=page
  canvas.width=small?270:1080;canvas.height=small?480:1920
  const c=canvas.getContext('2d')!
  if(small)c.scale(.25,.25)
  const [baseBg,baseFg,a,b]=style==='night'?[ink,milk,[green,lilac,pink,yellow][i%4],orange]:
    style==='mono'?[milk,ink,'#a5c4ff','#ece1cd']:pop[i%pop.length]
  const bg=['compare','burst','quote'].includes(type)&&[orange,yellow].includes(baseBg)?'#ffe3cf':baseBg
  const fg=baseFg
  c.fillStyle=bg;c.fillRect(0,0,1080,1920)
  if(type==='cover'){
    cover(c,page.number,bg,fg,a,b,false)
    label(c,page.caption,540,1480,76,fg)
    label(c,page.body,540,1600,44,fg,895,text,600)
  }else{
    wrap(c,page.title,325,76,fg,935,display,800,1.08)
    if(type==='compare'){
      const pairNames=page.names!
      buddy(c,302,580,.59,-.18,yellow,false,true)
      buddy(c,779,580,.59,.19,orange,true,true)
      pairNames.forEach((name,j)=>label(c,name,j?778:302,780,48,fg,422,text,800))
      page.pairs!.forEach(([name,left,right],j)=>{
        const y=897+j*188
        label(c,name,540,y,38,fg,838,text,600)
        rect(c,73,y+42,453,102,51,yellow);rect(c,554,y+42,453,102,51,orange)
        label(c,left,299,y+96,59,ink,385,text,800)
        label(c,right,780,y+96,59,ink,385,text,800)
      })
    }else if(type==='burst'){
      label(c,page.number,540,633,199,fg,930)
      label(c,page.caption,540,795,52,fg,862,text)
      const cols=Math.ceil(Math.sqrt(values.length*2.15)),lines=Math.ceil(values.length/cols)
      const step=Math.min(113,873/cols,439/lines)
      values.forEach((v,k)=>{
        const x=540+(k%cols-(cols-1)/2)*step,y=1102+(Math.floor(k/cols)-(lines-1)/2)*step
        rect(c,x-step*.43,y-step*.31,step*.86,step*.62,step*.23,v===0?yellow:v===1?orange:fg)
      })
      page.names?.forEach((name,j)=>{
        dot(c,141+460*j,1406,23,j?orange:yellow)
        label(c,name,182+460*j,1406,41,fg,368,text,700,'left')
      })
    }else if(type==='chart'){
      label(c,page.number,540,655,200,fg,925)
      label(c,page.caption,540,829,56,fg,890,text)
      const max=Math.max(...values),step=920/values.length
      values.forEach((v,j)=>{
        const h=Math.max(9,340*v/max),x=80+j*step
        c.save();c.globalAlpha=v?1:.25
        rect(c,x+3,1300-h,step-7,h,Math.min(18,step/2-4),v===max?a:fg)
        c.restore()
        if(v===max)star(c,x+step/2,1256-h,28,fg)
        if(labels[j])label(c,labels[j],x+step/2,1350,28,fg,67,text)
      })
    }else if(type==='voice'){
      if(page.number.includes(':')){
        const digits=page.number.split(':')
        const units=['часов','минут','секунд']
        const singular=['час','минута','секунда'],few=['часа','минуты','секунды']
        const scale=Math.min(143,399/Math.max(3,digits[0].length))
        digits.forEach((v,j)=>{
          const x=222+j*318
          rect(c,x-143,488,286,320,49,fg)
          label(c,v,x,618,scale,bg,251,display,800)
          label(c,plural(Number(v),singular[j],few[j],units[j]),x,738,43,bg,232,text,600)
        })
      }else label(c,page.number,540,632,192,fg)
      label(c,page.caption,540,936,58,fg,905,text)
      for(let j=0;j<39;j++){
        const h=48+Math.abs(Math.sin(j*.77)*Math.cos(j*.17))*301
        rect(c,84+j*24,1231-h/2,15,h,8,j<25?fg:a)
      }
      dot(c,690,1231,39,b);dot(c,690,1231,18,ink)
    }else if(type==='duo'){
      buddy(c,321,665,.76,-.15,yellow,false,true)
      buddy(c,743,665,.76,.14,orange,true,true)
      rows.forEach(([name,n],j)=>{
        const y=940+j*253
        label(c,name,83,y,55,fg,595,text,800,'left');label(c,n,993,y,62,fg,303,display,800,'right')
        c.save();c.globalAlpha=.15;rect(c,82,y+63,916,77,39,fg);c.restore()
        rect(c,82,y+63,Math.max(14,916*values[j]),77,39,fg)
      })
    }else if(type==='list'||type==='final'){
      if(type==='final'){
        label(c,page.number,433,557,149,fg,631)
        buddy(c,879,574,.42,.25,yellow,true,true)
      }else{
        star(c,540,560,100,a,12,.73);star(c,540,560,55,ink,4,.28,.1)
      }
      rows.forEach(([name,n],j)=>{
        const y=784+(5-rows.length)*66+j*139
        rect(c,69,y-54,942,116,58,j===0?a:fg)
        const tc=j===0?ink:bg
        label(c,name,124,y+5,57,tc,604,text,800,'left')
        label(c,n,960,y+6,53,tc,221,display,700,'right')
      })
    }else if(type==='quote'){
      page.quotes!.forEach((q,j)=>{
        const y=j?1203:715
        const hue=values[j]===0?yellow:values[j]===1?orange:milk
        rect(c,j?146:54,y-201,880,402,73,hue)
        c.save();c.translate(j?46:-46,0)
        label(c,page.names![j],540,y-133,42,ink,735,text,800)
        wrap(c,q,y+37,47,ink,772,text,600);c.restore()
      })
    }else{
      label(c,page.number,540,665,234,fg,946)
      label(c,page.caption,540,849,61,fg,882,text)
      if(type==='sticker'&&labels.length){
        for(const [j,l] of labels.entries()){
          const x=540+(j-(labels.length-1)/2)*188,y=1188+Math.sin(j*3.4)*91
          star(c,x,y,120,j%2?a:b,12,.82);label(c,l,x,y,110,ink,143,text)
        }
      }else{
        c.save();c.translate(540,1170);c.rotate(-.16)
        star(c,0,0,264,a,16,.72)
        buddy(c,0,0,.81,.24,b,true,true)
        star(c,-336,-89,67,fg,4,.24);star(c,352,99,87,fg,4,.24)
        c.restore()
      }
    }
    wrap(c,page.body,1580,46,fg,915,text,600)
  }
  star(c,98,120,34,fg,8,.5)
  label(c,demo?'Итоги чата  /  Демо':'Итоги чата',163,122,39,fg,682,text,800,'left')
  label(c,(i+1)+' / '+deck.length,1005,122,39,fg,205,text,700,'right')
  deck.forEach((_,j)=>{
    c.globalAlpha=j<=i?1:.22
    const w=928/deck.length
    rect(c,76+j*w,1787,w-9,12,6,fg)
  })
  c.globalAlpha=1
  if(!small)texture(c,1080,1920)
  canvas.setAttribute('aria-label',[page.title,page.number,page.caption,page.body,...rows.flat(),...(page.pairs||[]).flat(),...(page.names||[]),...(page.quotes||[])].join(' '))
}
