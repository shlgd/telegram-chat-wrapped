import test from 'node:test'
import assert from 'node:assert/strict'
import {inspect} from '../src/archive'
import {parseHtml,parseJson} from '../src/parse'
import {archiveType,sources} from '../src/sources'
import {analyze,prepare} from '../src/stats'

// Synthetic archives only. RAR5 contains a stored HTML message and an
// unrelated files/result.json attachment. 7z contains a compressed JSON chat.
const rar5='UmFyIRoHAQDFGjMyAwEAAMrYzlQpAgICBAIgQ7+mowAAHENoYXRFeHBvcnQvZmlsZXMvcmVzdWx0Lmpzb257fXyFhKYnAgKqAQSqASAI/SasAAAYQ2hhdEV4cG9ydC9tZXNzYWdlcy5odG1sPGRpdiBjbGFzcz0ibWVzc2FnZSBkZWZhdWx0IiBpZD0ibWVzc2FnZTEiPjxkaXYgY2xhc3M9ImRhdGUiIHRpdGxlPSIwNC4wMy4yMDI2IDEwOjExOjEyIFVUQyswMzowMCI+PC9kaXY+PGRpdiBjbGFzcz0iZnJvbV9uYW1lIj5BPC9kaXY+PGRpdiBjbGFzcz0idGV4dCI+SGVsbG88L2Rpdj48L2Rpdj4Zsjo1AwUAAA=='
const sevenZip='N3q8ryccAAQJSAJ0ZwAAAAAAAABqAAAAAAAAADnvBCTgAGsAX10APYiJppRg2b3LY894jtyrtZ6eMD6pbwvmDa/xqlXn3VRv4G9LLhYPeND9FdSBjZosJK85CFq1r/2szlSR4WTzPYrzAeeonklwBW0EqFogeecMWxYKol5J31HDqlAMbAAAAQQGAAEJZwAHCwEAASEhAQAMbAAICgGJE5ZbAAAFARkMAAAAAAAAAAAAAAAAES8AQwBoAGEAdABFAHgAcABvAHIAdAAvAHIAZQBzAHUAbAB0AC4AagBzAG8AbgAAABkAFQYBACCApIEAAA=='
const msg={id:1,type:'message',date:'2026-03-04T10:11:12',from:'Саша',from_id:'user1'}
const result=new File([JSON.stringify({messages:[msg]})],'result (2).json')
const html=(id:number,color:number,name:string,body:string)=>`<div class="message default clearfix" id="message${id}">
  <div class="pull_left userpic_wrap"><div class="userpic userpic${color}"></div></div>
  <div class="body"><div class="date details" title="04.03.2026 10:11:12 UTC+03:00"></div>
  <div class="from_name">${name}</div>${body}</div></div>`

test('RAR5 и 7z распознаются по содержимому. Вложения не становятся перепиской',async()=>{
  for(const [data,format,kind,text] of [[rar5,'RAR','HTML','Hello'],[sevenZip,'7z','JSON','Тест']]){
    const file=new File([Buffer.from(data,'base64')],'chat.zip')
    assert.equal(await archiveType(file),format)
    const s=await inspect([file])
    assert.equal(s.groups.length,1)
    assert.equal(s.groups[0].format,kind)
    const rows=await s.groups[0].read()
    assert.equal(rows.length,1)
    assert.equal(rows[0].text,text)
    await s.close()
  }
})
test('Каждая копия открывается отдельно, страницы HTML остаются вместе',()=>{
  const rar=new File([],'chat.rar')
  const pages=[new File([],'messages2.html'),new File([],'messages.html')]
  const choices=sources([rar,...pages,result])
  assert.deepEqual(choices.map(c=>c.files),[[result],[rar],pages])
})
test('Импорт папки с Windows-путями и несколькими форматами',async()=>{
  const page=new File([html(1,1,'Саша','<div class="text">Пример</div>')],'messages (1).html')
  const items=[page,result,new File(['{}'],'result.json')]
  const paths=items.map((f,i)=>'ChatExport\\'+(i===2?'files\\':'')+f.name)
  items.forEach((f,i)=>Object.defineProperty(f,'webkitRelativePath',{value:paths[i]}))
  assert.equal(sources(items).length,1)
  const s=await inspect(items)
  assert.deepEqual(s.groups.map(g=>g.format),['JSON','HTML'])
  assert.equal((await s.groups[1].read())[0].text,'Пример')
  await s.close()
})
test('Пути перетаскиваемых директорий сохраняют границы диалогов',async()=>{
  const pages=['Один','Два'].map(name=>new File([html(1,1,name,'')],'messages.html'))
  const s=await inspect(pages,undefined,{paths:['chats/chat_01/messages.html','chats/chat_02/messages.html']})
  assert.equal(s.groups.length,2)
  assert.equal((await s.groups[1].read())[0].name,'Два')
  await s.close()
})
test('Сообщения с форматированием и кнопками дают один текст в HTML и JSON',()=>{
  const rich_message={blocks:[
    {type:'heading',text:{type:'bold',text:{type:'plain',text:'Заголовок'}}},
    {type:'paragraph',text:{type:'concat',text:['Текст ',{type:'text_link',href:'hidden',text:{type:'plain',text:'абзаца'}}]}},
    {type:'button_row',buttons:[{text:'Кнопка',button:{data:'unused'}}]}]}
  const [a,b,c]=parseJson([{...msg,rich_message},{...msg,text:'Оригинал',rich_message},{...msg,text_entities:[{type:'plain',text:'Пример'}]}])
  const [h]=parseHtml(html(1,1,'Саша','<div class="text rich_message"><h1 class="rich_block rich_heading">Заголовок</h1><p class="rich_block rich_paragraph">Текст абзаца</p><div class="rich_block rich_button_row">Кнопка</div></div>'))
  assert.equal(a.text,'Заголовок Текст абзаца')
  assert.equal(h.text,a.text)
  assert.equal(b.text,'Оригинал')
  assert.equal(c.text,'Пример')
})
test('Тёзки, сообщения через бота и вложенные пересылки в Telegram Desktop',()=>{
  const fwd='<div class="forwarded body"><div class="from_name">Другой</div><div class="media media_photo"><div class="title">Sticker</div><div class="status">🤷‍♂️, 3 KB</div></div><div class="text">Переслано</div></div>'
  const rows=parseHtml(html(1,1,'Саша via @example_bot',fwd)+html(2,2,'Саша','')+html(3,1,'Саша',''))
  assert.equal(rows[0].name,'Саша')
  assert.equal(rows[0].author,rows[2].author)
  assert.notEqual(rows[0].author,rows[1].author)
  assert.equal(rows[0].emoji,'🤷‍♂️')
  assert.equal(rows[0].text,'Переслано')
  const s=analyze(prepare(rows).rows,{year:2026,words:true,includeForwarded:true,quotes:false})
  assert.equal(s.forwarded,1)
  assert.equal(s.totals.words,0)
  assert.equal(s.totals.stickers,1)
  assert.deepEqual(s.people.map(p=>p.count),[2,1])
})
test('Повреждённые архивы и оборванный JSON дают понятную ошибку',async()=>{
  await assert.rejects(inspect([new File(['broken'],'chat.rar')]),/архив/)
  await assert.rejects(inspect([new File([Buffer.from(rar5,'base64').subarray(0,40)],'chat.rar')]),/RAR/)
  await assert.rejects(inspect([new File(['{"messages":['],'result.json')]),/JSON/)
})
