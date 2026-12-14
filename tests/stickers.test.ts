import test from 'node:test'
import assert from 'node:assert/strict'
import {BlobWriter,ZipWriter,TextReader,Uint8ArrayReader} from '@zip.js/zip.js'
import {inspect} from '../src/archive'
import {analyze,prepare} from '../src/stats'

const options={year:2026,includeForwarded:true,words:false,quotes:false}
const message={type:'message',date:'2026-03-04T22:13:59',media_type:'sticker',sticker_emoji:'🐱',from:'Саша'}
const transcript=JSON.stringify({messages:[
  {...message,id:1,file:'stickers\\cat.webp'},
  {...message,id:2,file:'stickers/cat%202.webp',forwarded_from:'Ваня'},
  {...message,id:3,file:'stickers/other'},
  {...message,id:4,file:'(File not included.)'},
  {...message,id:5,file:'stickers/cat.webp',date:'2025-03-04T22:13:59'}
]})
// Synthetic byte signatures for the file matching stage. Decoding runs in a browser.
const a=Uint8Array.of(82,73,70,70,4,0,0,0,87,69,66,80,1)
const b=Uint8Array.of(...a,2)
const files=['stickers/cat.webp','stickers/cat 2.webp','stickers/other']
test('Папка JSON объединяет одинаковые файлы с разными именами и разделяет картинки с одним эмодзи',async()=>{
  const items=[new File([transcript],'result.json'),...[a,a,b].map((data,i)=>new File([data],files[i].split('/')[1]))]
  const s=await inspect(items,undefined,{paths:['result.json',...files].map(path=>'ChatExport/'+path)})
  const rows=prepare(await s.groups[0].read()).rows
  const stats=analyze(rows,options)
  assert.equal(stats.totals.stickers,4)
  assert.equal(stats.stickerFiles,3)
  assert.equal(stats.stickerKinds,2)
  assert.deepEqual(stats.stickerImages.map(([item,n])=>[item.file.type,n]),[['image/webp',2],['image/webp',1]])
  assert.equal(analyze(rows,{...options,includeForwarded:false}).stickerFiles,2)
  assert.equal(analyze(rows,{...options,year:2025}).stickerFiles,1)
  await s.close()
})
test('JSON без вложений сохраняет счётчик и эмодзи',async()=>{
  const s=await inspect([new File([transcript],'result.json')])
  const stats=analyze(prepare(await s.groups[0].read()).rows,options)
  assert.equal(stats.totals.stickers,4)
  assert.equal(stats.stickerImages.length,0)
  assert.deepEqual(stats.stickerTop,[['🐱',4]])
  await s.close()
})
test('HTML в ZIP находит WebM и миниатюру в своём чате',async()=>{
  const writer=new ZipWriter(new BlobWriter())
  const html='<div class="message default" id="message8"><div class="date" title="04.03.2026 10:11:12 UTC+03:00"></div><a class="sticker_wrap" href="stickers/8.webm"><img class="sticker" src="stickers/8.webm"></a></div>'
  await writer.add('one/messages.html',new TextReader(html))
  await writer.add('one/stickers/8.webm',new Uint8ArrayReader(Uint8Array.of(26,69,223,163,1)))
  await writer.add('two/stickers/8.webm',new Uint8ArrayReader(a))
  await writer.add('one/thumbs/thumb_8_0.jpg',new Uint8ArrayReader(Uint8Array.of(255,216,255,1)))
  const s=await inspect([new File([await writer.close()],'history.zip')])
  const [row]=await s.groups[0].read()
  assert.equal(row.sticker?.file.type,'video/webm')
  assert.equal(row.sticker?.preview?.type,'image/jpeg')
  await s.close()
})
test('Повреждённые или отсутствующие картинки не мешают чтению переписки',async()=>{
  const s=await inspect([new File([transcript],'result.json'),new File(['broken'],'cat.webp')],undefined,{paths:['result.json',files[0]]})
  const stats=analyze(prepare(await s.groups[0].read()).rows,options)
  assert.equal(stats.totals.stickers,4)
  assert.equal(stats.stickerFiles,0)
  await s.close()
})
