import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,hasLaughter,prepare} from '../src/stats'
import {cards} from '../src/cards'
import {parseJson} from '../src/parse'
import {demo} from '../src/demo'
const opts={year:2026,words:true,includeForwarded:true,quotes:false}
const message={type:'message',date:'2026-01-05T10:01:00',text:'привет ха-ха 😂',from:'Саша',from_id:'user1'}
const rows=prepare(parseJson([{...message,id:1},{...message,id:2,from_id:'user2',text:'привет привет море'},
  {...message,id:3,date:'2026-01-11T23:59:59',text:'🤣',forwarded_from:'X'},
  {...message,id:4,date:'2025-01-05T10:00:00',text:'хахаха январь'},
  {...message,id:5,text:'t.me/ахаха @хаха person@example.org https://example.com/😂'}])).rows
test('Карта по часам начинается с понедельника и учитывает период и пересылки',()=>{
  const s=analyze(rows,opts)
  assert.equal(s.week.length,168)
  assert.equal(s.week[10],3)
  assert.equal(s.week[167],1)
  assert.equal(s.week.reduce((a,b)=>a+b),s.totals.count)
  assert.equal(analyze(rows,{...opts,includeForwarded:false}).week[167],0)
  assert.equal(analyze(rows,{...opts,year:0}).totals.count,5)
})
test('Смех считаем один раз на сообщение без пересылок, ссылок и адресов',()=>{
  for(const item of ['Ха-ха','ахах','ХЕХЕ','haha','axaх','😂😂','🤣','хи ха ха'])assert.ok(hasLaughter(item),item)
  for(const item of ['ах','эх','черепахах','рубахах','не смешно',''])assert.equal(hasLaughter(item),false,item)
  const s=analyze(rows,opts)
  assert.equal(s.totals.laughs,1)
  assert.equal(s.laughMonths[0],1)
  assert.equal(s.people[0].laughs,1)
  assert.equal(analyze(rows,{...opts,year:0}).totals.laughs,2)
})
test('Итоги по авторам, короткие чаты и отключение слов',()=>{
  const s=analyze(rows,opts)
  assert.deepEqual(s.words,[['привет',3],['море',1]])
  assert.deepEqual(s.bySpeaker[0],[1,2])
  const hidden=cards(analyze(rows,{...opts,words:false}),true)
  assert.ok(!hidden.some(c=>c.type==='cloud'||c.type==='dictionary'))
  assert.ok(!JSON.stringify(hidden).includes('Саша'))
  const one=cards(analyze([rows.at(-1)!],opts),true)
  assert.ok(!one.some(c=>c.type==='laugh'||c.type==='dictionary'))
  assert.deepEqual(one.find(c=>c.type==='week')?.labels,['Вс','23–00'])
})
test('Все выбранные карточки в демо. Галерея показывает и варианты',()=>{
  const s=demo({...opts,quotes:true})
  const deck=cards(s,false,true)
  for(const title of ['Карта слов','Режим чата','Смех в чате','Фраза на повторе','Наши эмоции','В тот самый день'])assert.ok(deck.some(c=>c.title===title))
  assert.equal(deck.find(c=>c.type==='cloud')?.rows?.length,7)
})
test('Дни с сообщениями и число сообщений в пиковую дату — независимые величины',()=>{
  const input=parseJson([0,1,2].map((id)=>({...message,id,date:id===2?'2026-03-05T05:10:30':'2026-01-19T13:00:00'})))
  const stats=analyze(input,opts)
  assert.equal(stats.days,2)
  assert.equal(stats.count,2)
  assert.equal(stats.peakDays,1)
  assert.equal(stats.peak,Date.UTC(2026,0,19))
  assert.equal(cards(stats,false).find(c=>c.type==='peak')?.labels?.[0],'19 января')
  const second=analyze([...input,{...input[2],id:'3'}],opts)
  assert.equal(second.peakDays,2)
})
test('Каждая история укладывается в минуту, без потери последнего кадра',async()=>{
  const {framesPerSlide,frameRate,storySeconds}=await import('../src/story')
  for(const length of [1,3,7,19,20,22,23]){
    assert.ok(framesPerSlide(length)*length<=frameRate*60)
    assert.ok(framesPerSlide(length)>0&&storySeconds(length)<=60)
  }
  assert.equal(storySeconds(3),12)
})
