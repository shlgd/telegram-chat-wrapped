import test from 'node:test'
import assert from 'node:assert/strict'
import {configure,BlobWriter,ZipWriter,TextReader} from '@zip.js/zip.js'
import {inspect,NeedPassword} from '../src/archive'
import {parseHtml,parseJson,wallTime} from '../src/parse'
import {analyze,prepare} from '../src/stats'
configure({useWebWorkers:false})
const options={year:2026,includeForwarded:true,words:true,quotes:false}
const sample={type:'message',date:'2026-03-04T22:13:59',text:['Добрый ',{type:'bold',text:'день!'}],from:'Саша',from_id:'user1',id:1}
const html=(id:number,label:string,media:string,joined=false)=>`<div class="message default clearfix${joined?' joined':''}" id="message${id}">
<div class="body"><div class="pull_right date details" title="4 March 2026, 12:00:00"></div>
${joined?'':'<div class="from_name">Автор</div>'}
<div class="media_wrap clearfix"><div class="media clearfix pull_left media_${media}">
<div class="body"><div class="title bold">${label}</div><div class="status details">1:02</div></div></div></div>
<div class="text">Тест &amp; <strong>тест</strong><br>123</div></div></div>`
test('Печатные даты не сдвигаются из-за часового пояса',()=>{
  const time=Date.UTC(2026,2,4,22,13,59)
  for(const s of ['04.03.2026 22:13:59 UTC+03:00','4 марта 2026, 22:13:59',sample.date])assert.equal(wallTime(s),time)
  assert.ok(isNaN(wallTime('2026-02-31T12:00:00')))
})
test('JSON, составной текст, пропуск служебных записей, время и выбор года',()=>{
  const input=parseJson([sample,{...sample,id:2,media_type:'voice_message',duration_seconds:78,text:''},{type:'service'},sample,
    {...sample,id:4,date:'2025-12-30T00:00:04'},{...sample,id:5,forwarded_from:'X',media_type:'sticker',sticker_emoji:'🙂'}])
  const {rows,years,skipped}=prepare(input)
  assert.deepEqual(years,[2026,2025])
  assert.equal(skipped,1)
  assert.equal(rows[1].text,'Добрый день!')
  const s=analyze(rows,options)
  assert.equal(s.totals.count,3)
  assert.equal(s.totals.seconds,78)
  assert.equal(s.totals.stickers,1)
  assert.equal(s.totals.words,2)
  assert.equal(analyze(rows,{...options,includeForwarded:false}).totals.count,2)
})
test('HTML, вложенные элементы, стикеры и кружочки внутри общего класса',()=>{
  const rows=parseHtml(html(1,'Sticker ❤️','photo')+html(2,'Video message','video',true)+html(3,'Voice message','voice_message',true))
  assert.equal(rows[0].text,'Тест & тест 123')
  const s=analyze(rows,options)
  assert.equal(s.people.length,1)
  assert.equal(s.totals.photos,0)
  assert.equal(s.totals.rounds,1)
  assert.equal(s.totals.seconds,62)
  assert.equal(s.stickerTop[0][0],'❤️')
})
test('HTML разных страниц, несколько чатов в одном JSON',async()=>{
  const a=await inspect([new File([html(2,'Photo','photo',true)],'messages2.html'),new File([html(1,'Photo','photo')],'messages.html')])
  const rows=await a.groups[0].read()
  assert.equal(rows[1].name,'Автор')
  const b=await inspect([new File([JSON.stringify({chats:{list:[{name:'Один',messages:[sample]},{name:'Два',messages:[sample]}]}})],'result.json')])
  assert.deepEqual(b.groups.map(g=>g.name),['Один','Два'])
  const c=await inspect([new File([html(1,'Photo','photo')+'<a href="messages2.html">Далее</a>'],'messages.html')])
  await assert.rejects(c.groups[0].read(),/не хватает/)
})
test('Обычный ZIP и ZIP с паролем, медиа не требуется',async()=>{
  for(const password of [undefined,'demo']){
    const z=new ZipWriter(new BlobWriter())
    await z.add('ChatExport/result.json',new TextReader(JSON.stringify({messages:[sample]})),{password})
    const f=new File([await z.close()],'chat.zip')
    if(password)await assert.rejects(inspect([f]),NeedPassword)
    const a=await inspect([f],password)
    assert.equal((await a.groups[0].read()).length,1)
    await a.close()
  }
})
test('Серия дней и пропуски метаданных',()=>{
  const rows=parseJson([1,2,3,6].map(day=>({...sample,date:'2026-01-0'+day+'T00:00:00',id:day,media_type:'voice_message'})))
  const s=analyze(rows,options)
  assert.equal(s.streak,3)
  assert.equal(s.totals.known,0)
  assert.equal(s.totals.voice,4)
  assert.equal(s.totals.night,4)
})
test('Десятиминутный интервал, первые сообщения и быстрые ответы не зависят от часа',()=>{
  const rows=parseJson(['2026-03-01T23:56:00','2026-03-01T23:56:43','2026-03-02T00:01:00','2026-03-02T00:06:00'].map((date,index)=>({...sample,date,id:index,from_id:String(index%2)})))
  const s=analyze(rows,options)
  assert.equal(s.burst,3)
  assert.equal(s.burstTime,rows[0].time)
  assert.deepEqual(s.burstAuthors,[0,1,0])
  assert.equal(s.totals.fast,1)
  assert.equal(s.totals.first,2)
  assert.equal(s.people[0].first,2)
})
test('Смешанная длительность и отсутствие пересылок в словаре',()=>{
  const rows=parseJson([{...sample,media_type:'voice_message',duration_seconds:0},
    {...sample,id:2,media_type:'voice_message',duration_seconds:250},
    {...sample,id:3,media_type:'voice_message',text:'другой текст',forwarded_from:'X'}])
  const s=analyze(rows,options)
  assert.equal(s.totals.known,2)
  assert.equal(s.totals.voice,3)
  assert.equal(s.maxVoice,250)
  assert.equal(s.totals.voiceDay,250)
  assert.deepEqual(s.phrases,[['добрый день',2]])
  const hidden=analyze(rows,{...options,words:false})
  assert.equal(hidden.people[0].phrase,'')
  assert.equal(hidden.words.length,0)
})
test('Не выдаём незавершённую выгрузку за целый чат',async()=>{
  const selection=await inspect([new File(['<html><body>'+html(1,'Photo','photo')],'messages.html')])
  await assert.rejects(selection.groups[0].read(),/окончания экспорта/)
})
test('Рейтинг эмодзи учитывает сообщения, а не повторы внутри одного',()=>{
  const s=analyze(parseJson(['😎😎😎😎','🌻','🌻'].map((text,id)=>({...sample,id,text}))),options)
  assert.deepEqual(s.emoji,[['🌻',2],['😎',1]])
})
test('Время корректно для нуля и для тысяч часов',async()=>{
  const {hms}=await import('../src/stats')
  assert.equal(hms(0),'00:00:00')
  assert.equal(hms(1234*3600+181),'1234:03:01')
})
