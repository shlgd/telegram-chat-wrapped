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
