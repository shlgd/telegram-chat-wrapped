import './fonts.css'
import './style.css'
import LocalReader from './worker?worker&inline'
import {BlobReader,BlobWriter,ZipWriter,configure} from '@zip.js/zip.js'
import {cards,draw,fonts,hero,shortName,type Card,type Style} from './cards'
import {date,num,seconds,type Stats,type Options} from './stats'
import {demo} from './demo'
import {renderStickers} from './sticker-art'
import {pathOf,sources} from './sources'
import {storyMovie,storySeconds,VideoUnavailable} from './story'
configure({useWebWorkers:false})
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const input=(id:string)=>$<HTMLInputElement>(id)
const btn=(id:string)=>$<HTMLButtonElement>(id)
const element=<T extends keyof HTMLElementTagNameMap>(tag:T,text='')=>{
  const e=document.createElement(tag);e.textContent=text;return e
}
const modal=$<HTMLDialogElement>('modal'),body=$('modalBody'),prefs=$<HTMLDialogElement>('preferences')
const story=$<HTMLCanvasElement>('story'),year=$<HTMLSelectElement>('year')
const ready=fonts().then(()=>hero($<HTMLCanvasElement>('hero')))
let worker:Worker|undefined,selected:File[]=[],isDemo=false,stats:Stats|undefined
let position=0,deck:Card[]=[],style:Style='pop',skipped=0,working=false
let sourceFormat=''
let allExamples=false,runId=0
let pending:{id:number,options:Options,anonymous:boolean}|undefined
let movieController:AbortController|undefined
let options:Options={year:2026,words:true,quotes:false,includeForwarded:true},anonymous=false
function pop(title:string,description='',...content:HTMLElement[]){
  body.querySelectorAll('canvas').forEach(c=>{c.width=c.height=0})
  body.replaceChildren()
  if(title)body.append(element('h2',title))
  if(description)body.append(element('p',description))
  body.append(...content)
  if(!modal.open)modal.showModal()
}
function dismiss(){
  working=false;modal.close()
  body.querySelectorAll('canvas').forEach(c=>{c.width=c.height=0})
  body.replaceChildren()
}
function busy(title:string){
  working=true
  const bar=element('div');bar.className='busy'
  pop(title,'Всё обрабатывается на этом устройстве.',bar)
}
function stop(){
  worker?.terminate();worker=undefined;selected=[];working=false;pending=undefined
}
function cancel(){
  movieController?.abort()
  movieController=undefined
  if(pending&&deck.length)pending=undefined
  else if(working||selected.length)stop()
  dismiss()
}
modal.querySelector('button')!.onclick=cancel
modal.oncancel=cancel
prefs.querySelector('button')!.onclick=()=>prefs.close()
for(const d of [modal,prefs])d.onclick=e=>{
  if(e.target!==d)return
  const box=d.getBoundingClientRect()
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)d===modal?cancel():d.close()
}
// The guide is optional. Only fetch the local screenshots people actually view.
const loadGuideImage=(img:HTMLImageElement)=>{
  if(!img.hasAttribute('src')&&img.dataset.src)img.src=img.dataset.src
}
const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
    loadGuideImage(entry.target as HTMLImageElement)
    observer?.unobserve(entry.target)
  }
},{rootMargin:'90px'}):null
document.querySelectorAll<HTMLImageElement>('.shot img[data-src]').forEach(img=>{
  if(observer)observer.observe(img)
  else loadGuideImage(img)
})
document.querySelectorAll<HTMLButtonElement>('.shot').forEach(b=>b.onclick=()=>{
  loadGuideImage(b.querySelector('img')!)
  const img=b.querySelector('img')!.cloneNode() as HTMLImageElement
  img.className='large';pop('','',img)
})
document.querySelectorAll<HTMLButtonElement>('[data-guide]').forEach(b=>b.onclick=()=>{
  const tab=b.dataset.guide
  for(const name of ['mac','desktop','phone'])$(name).hidden=name!==tab
  $('credit').hidden=tab!=='desktop'
  document.querySelectorAll('[data-guide]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)))
})
document.querySelectorAll('.yearNow').forEach(e=>e.textContent=String(new Date().getFullYear()))
const tab=/iPhone|Android|iPad/.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform)?'phone':/Mac/.test(navigator.platform)?'mac':'desktop'
document.querySelector<HTMLButtonElement>('[data-guide='+tab+']')!.click()
btn('macMedia').onclick=()=>{
  const active=btn('macMedia').getAttribute('aria-checked')!=='true'
  btn('macMedia').setAttribute('aria-checked',String(active))
  $('macMediaLabel').textContent=active?'1/7 · Stickers':'0/7'
  $('macFiles').textContent=active?'stickers/':'…'
}
btn('encrypt').onclick=()=>{
  const active=btn('encrypt').getAttribute('aria-checked')!=='true'
  btn('encrypt').setAttribute('aria-checked',String(active))
  $('plainFolder').hidden=active;$('secureFolder').hidden=!active
}
const pick=()=>input('files').click(),folder=()=>input('directory').click()
btn('filesBtn').onclick=pick;btn('folderBtn').onclick=folder
document.querySelectorAll<HTMLButtonElement>('.pick').forEach(b=>b.onclick=pick)
document.querySelectorAll<HTMLButtonElement>('.chooseFolder').forEach(b=>b.onclick=folder)
for(const id of ['directory','files']){
  input(id).onchange=()=>{
    const files=Array.from(input(id).files||[])
    input(id).value=''
    if(files.length)start(files)
  }
}
function dropping(e:DragEvent){return !!e.dataTransfer?.types.includes('Files')}
window.ondragover=e=>{if(dropping(e)){e.preventDefault();if(!modal.open&&!prefs.open&&!$('home').hidden)$('drop').hidden=false}}
window.ondragleave=e=>{if(!e.relatedTarget)$('drop').hidden=true}
async function collect(entry:FileSystemEntry,files:File[]){
  if(entry.isFile){
    const f=await new Promise<File>((ok,fail)=>(entry as FileSystemFileEntry).file(ok,fail))
    Object.defineProperty(f,'webkitRelativePath',{value:entry.fullPath.slice(1)})
    files.push(f)
  }else if(entry.isDirectory){
    const reader=(entry as FileSystemDirectoryEntry).createReader()
    for(;;){
      const batch=await new Promise<FileSystemEntry[]>((ok,fail)=>reader.readEntries(ok,fail))
      if(!batch.length)break
      for(const item of batch)await collect(item,files)
    }
  }
}
window.ondrop=async e=>{
  if(!dropping(e))return
  e.preventDefault();$('drop').hidden=true
  if(!e.dataTransfer||modal.open||prefs.open||$('home').hidden)return
  const files=Array.from(e.dataTransfer.files)
  const entries=Array.from(e.dataTransfer.items).map(i=>i.webkitGetAsEntry?.())
  try{
    if(entries.some(i=>i?.isDirectory)){
      files.length=0
      for(const entry of entries)if(entry)await collect(entry,files)
    }
    if(files.length)start(files)
  }catch{pop('Папка не открылась','Нажмите «Папка» и выберите каталог экспорта.')}
}
function start(files:File[]){
  stop()
  const choices=sources(files)
  if(choices.length>1){
    const list=element('div')
    list.className='sources'
    for(const choice of choices){
      const b=element('button',choice.label)
      b.onclick=()=>openSource(choice.files)
      list.append(b)
    }
    pop('Какую выгрузку открыть?','Выберите одну, чтобы не посчитать сообщения дважды. Если это один и тот же чат, в JSON точнее указаны авторы.',list)
    list.querySelector('button')!.focus()
    return
  }
  openSource(files)
}
function openSource(files:File[]){
  selected=files;isDemo=false;skipped=0
  worker=new LocalReader()
  worker.onerror=()=>{stop();pop('Не удалось прочитать файл','Попробуйте экспорт одного чата без вложений или другой браузер.')}
  worker.onmessage=({data})=>{
    if(data.requestId!=null&&data.requestId!==pending?.id)return
    working=false
    if(data.kind==='password'){
      const form=element('form'),password=element('input'),submit=element('button','Открыть')
      password.type='password';password.autocomplete='off';password.placeholder='Пароль экспорта'
      password.setAttribute('aria-label','Пароль экспорта');password.required=true
      submit.className='primary';form.append(password,submit)
      form.onsubmit=e=>{e.preventDefault();const p=password.value;password.value='';read(p)}
      pop('Закрытый архив',data.message,form);password.focus()
    }else if(data.kind==='chats'){
      const form=element('form'),select=element('select'),submit=element('button','Продолжить')
      select.setAttribute('aria-label','Чат')
      data.names.forEach((s:string,i:number)=>select.add(new Option(s,String(i))))
      submit.className='primary';form.append(select,submit)
      form.onsubmit=e=>{e.preventDefault();busy('Читаем диалог');worker?.postMessage({action:'select',index:Number(select.value)})}
      pop('Выберите чат','В выгрузке несколько диалогов или форматов. Посчитаем только выбранный.',form)
    }else if(data.kind==='years'){
      selected=[];skipped=data.skipped;sourceFormat=data.format;setup(data.years);calculate()
    }else if(data.kind==='result'){
      const request=pending!
      if(data.stats.stickerImages.length)busy('Готовим стикеры')
      void result(data.stats,request.options,request.anonymous,request.id)
    }else{
      pending=undefined
      if(data.step!=='analyze')stop()
      const back=element('button',data.step==='analyze'?'Настроить':'Понятно')
      back.className='primary';back.onclick=()=>{dismiss();if(data.step==='analyze')preferences()}
      pop('Не получилось',data.message,back)
    }
  }
  read()
}
function read(password?:string){
  busy('Читаем экспорт')
  // A custom webkitRelativePath from a dropped folder is lost on cloning.
  worker?.postMessage({action:'read',files:selected,paths:selected.map(pathOf),password})
}
function setup(years:number[]){
  year.replaceChildren()
  years.forEach(y=>year.add(new Option(String(y),String(y))))
  if(years.length>1)year.add(new Option('За всё время','0'))
  options={year:years[0],includeForwarded:true,words:true,quotes:false};anonymous=false
  position=0
}
function preferences(){
  year.value=String(options.year)
  input('anonymous').checked=anonymous;input('words').checked=options.words
  input('quotes').checked=options.quotes;input('forwarded').checked=options.includeForwarded
  prefs.showModal()
}
btn('settings').onclick=preferences
$('options').onsubmit=e=>{
  e.preventDefault()
  const next={year:Number(year.value),words:input('words').checked,quotes:input('quotes').checked,includeForwarded:input('forwarded').checked}
  prefs.close()
  calculate(next,input('anonymous').checked)
}
function calculate(next=options,hide=anonymous){
  if(isDemo){void result(demo(next),next,hide);return}
  busy('Считаем итоги')
  pending={id:++runId,options:next,anonymous:hide}
  worker?.postMessage({action:'analyze',options:next,requestId:pending.id})
}
btn('coverBtn').onclick=btn('demo').onclick=()=>{
  isDemo=true;skipped=0;sourceFormat='';setup([2026]);calculate()
}
async function examples(){
  isDemo=true;allExamples=true;setup([2026]);options.quotes=true
  await result(demo(options))
  exportGrid()
}
btn('allExamples').onclick=examples
if(location.hash==='#demo')void examples()
if(location.hash==='#word-map'){
  isDemo=true;setup([2026])
  void result(demo(options)).then(openMap)
}
btn('restart').onclick=()=>{
  stop()
  // A fresh document also removes old canvases, form fields and text from memory.
  history.replaceState(null,'',location.pathname+location.search)
  location.reload()
}
async function result(data:Stats,next=options,hide=anonymous,requestId?:number){
  await ready
  const art=input('stickerArt').checked?await renderStickers(data.stickerImages||[]):[]
  if(requestId!=null){
    if(requestId!==pending?.id)return
    pending=undefined;dismiss()
  }
  const title=deck[position]?.title
  const newYear=options.year!==next.year
  options=next;anonymous=hide
  stats=data;deck=cards(data,anonymous,allExamples,art)
  $('artOption').hidden=!data.stickerImages?.length
  btn('stickerCard').hidden=!data.totals.stickers
  btn('wordMap').hidden=options.words&&!deck.some(card=>card.type==='cloud')
  $('movieLabel').textContent='MP4 · '+storySeconds(deck.length)+' с'
  const retained=deck.findIndex(c=>c.title===title)
  if(newYear){position=0;omitted.clear()}
  else if(retained!==-1)position=retained
  $('home').hidden=true;$('report').hidden=false
  btn('restart').hidden=false;$('miniExport').hidden=false;$('guideLink').hidden=true
  $('rail').replaceChildren()
  deck.forEach((card,i)=>{
    const b=element('button');b.title=card.title;b.setAttribute('aria-label',card.title);b.onclick=()=>show(i);$('rail').append(b)
  })
  $('notice').textContent=[isDemo?'Демо на вымышленных данных.':'',skipped?'Пропущено строк без даты или повторов — '+num(skipped)+'.':'',
    data.people.length>2?'Сравниваем двух самых активных. В сумме учтены все авторы.':'',
    sourceFormat==='HTML'&&data.people.length>1&&data.people[0].name===data.people[1].name?'Имена совпадают. Для точного сравнения лучше выбрать JSON с ID участников.':'',
    !options.includeForwarded?'Исключено пересланных — '+num(data.forwarded)+'.':'',
    options.quotes&&!data.quotes.length?'Для цитат не нашлось подходящей пары реплик.':''].filter(Boolean).join(' ')
  table(data);show(Math.min(deck.length-1,position))
  window.scrollTo({top:0,behavior:'instant'})
}
function table(s:Stats){
  $('dateRange').textContent=date(s.first,true)+' — '+date(s.last,true)+' · '+num(s.days)+' дн. с сообщениями'+(sourceFormat?' · '+sourceFormat:'')
  const table=$<HTMLTableElement>('counts')
  table.replaceChildren()
  const head=table.createTHead().insertRow()
  const participants=s.people.slice(0,2)
  const names=participants.map((p,i)=>anonymous?'Участник '+(i+1):shortName(p.name,22))
  if(names[0]===names[1]){names[0]+=' 1';names[1]+=' 2'}
  for(const name of ['Показатель',...names,'Всего']){
    const th=element('th',name);th.scope='col';head.append(th)
  }
  const b=table.createTBody()
  type P=Stats['totals']
  function row(title:string,fn:(p:P)=>string|number,total?:string|number){
    const tr=b.insertRow(),th=element('th',title);th.scope='row';tr.append(th)
    for(const value of [...participants.map(fn),total??fn(s.totals)])tr.insertCell().textContent=typeof value==='number'?num(value):value
  }
  const length=(known:number,n:number,t:number)=>known?seconds(t)+(known<n?' *':''):'—'
  row('Сообщения',p=>p.count)
  row('С текстом',p=>p.text)
  row('Слова без пересылок',p=>p.words)
  row('Дни начали первыми',p=>p.first,s.days)
  row('Ночью, 00–06',p=>p.night)
  row('Утром, 06–10',p=>p.morning)
  row('Явные ответы',p=>p.replies)
  row('Ответы за минуту',p=>p.fast)
  row('Голосовые',p=>p.voice)
  row('Общее время',p=>length(p.known,p.voice,p.seconds))
  row('С длительностью',p=>p.known)
  row('В среднем',p=>length(p.known,p.voice,p.seconds/p.known))
  row('Самое длинное',p=>length(p.known,p.voice,p.longest))
  row('Стикеры',p=>p.stickers)
  row('Кружочки',p=>p.rounds)
  row('Время кружочков',p=>length(p.roundKnown,p.rounds,p.roundSeconds))
  row('Фото',p=>p.photos);row('Видео',p=>p.videos);row('GIF',p=>p.gif)
  row('Аудиофайлы',p=>p.music);row('Файлы',p=>p.files)
  row('Сообщения со смехом',p=>p.laughs)
  if(options.words){
    row('Частая реплика',p=>p.phrase||'—',s.phrases[0]?.[0]||'—')
    row('Эмодзи в тексте',p=>p.emoji||'—',s.emoji[0]?.[0]||'—')
  }
  if(s.totals.known<s.totals.voice||s.totals.roundKnown<s.totals.rounds){
    const note=element('caption','Прочерк — нет данных о времени. Звёздочка — длительность известна только для части записей.')
    table.append(note)
  }
}
function openMap(){
  const index=deck.findIndex(c=>c.type==='cloud')
  if(index<0){preferences();input('words').focus();return}
  if(modal.open)dismiss()
  show(index)
  $('player').scrollIntoView({block:'center',behavior:'instant'})
}
btn('wordMap').onclick=openMap
btn('stickerCard').onclick=()=>{
  const index=deck.findIndex(c=>c.type==='sticker')
  if(index<0)return
  show(index)
  $('player').scrollIntoView({block:'center',behavior:'instant'})
}
function show(index:number){
  position=(index+deck.length)%deck.length
  draw(story,deck,position,style,isDemo)
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    story.animate([{transform:'scale(.977) rotate(-.6deg)'},{transform:'scale(1) rotate(0)'}],{duration:195,easing:'ease-out'})
  $('storyName').textContent=deck[position].title
  $('period').textContent=(isDemo?'Демо · ':'')+(stats?.year||'Всё время')+' · '+(position+1)+' из '+deck.length
  Array.from($('rail').children).forEach((b,i)=>b.setAttribute('aria-current',String(i===position)))
}
document.querySelectorAll<HTMLButtonElement>('[data-theme]').forEach(b=>b.onclick=()=>{
  style=b.dataset.theme as Style
  document.querySelectorAll('[data-theme]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)))
  show(position)
})
document.querySelector<HTMLButtonElement>('.prev')!.onclick=()=>show(position-1)
document.querySelector<HTMLButtonElement>('.next')!.onclick=()=>show(position+1)
let startX=0,startY=0
story.onpointerdown=e=>{startX=e.clientX;startY=e.clientY;story.setPointerCapture(e.pointerId)}
story.onpointerup=e=>{
  const dx=e.clientX-startX,dy=e.clientY-startY
  if(Math.abs(dy)>36&&Math.abs(dy)>Math.abs(dx))return
  const rect=story.getBoundingClientRect()
  show(position+(Math.abs(dx)>32?(dx<0?1:-1):(e.clientX<rect.left+rect.width*.35?-1:1)))
}
window.onkeydown=e=>{
  if(!deck.length||modal.open||prefs.open||e.target instanceof HTMLSelectElement||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='ArrowRight')show(position+1)
  if(e.key==='ArrowLeft')show(position-1)
}
function download(blob:Blob,name:string){
  const link=element('a')
  link.download=name;link.href=URL.createObjectURL(blob)
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
const png=(canvas:HTMLCanvasElement)=>new Promise<Blob>((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(),'image/png'))
const resolution=$<HTMLSelectElement>('resolution')
const factor=()=>Number(resolution.value)
const quality=(scale:number)=>scale===2?'4k':'1080p'
const basename=()=> (isDemo?'demo-':'chat-')+(stats?.year||'all')
const fileName=(i:number,scale=factor())=>basename()+'-'+String(i+1).padStart(2,'0')+'-'+quality(scale)+'.png'
async function renderPng(i:number,scale=factor(),slides=deck){
  const canvas=element('canvas')
  try{
    draw(canvas,slides,i,style,isDemo,scale)
    return await png(canvas)
  }finally{canvas.width=canvas.height=0}
}
btn('save').onclick=async()=>{
  const save=btn('save'),name=fileName(position)
  save.disabled=true
  try{download(await renderPng(position),name)}
  catch{pop('Не удалось сохранить','Попробуйте HD или освободите память на устройстве.')}
  finally{save.disabled=false}
}
function exportStatus(slides:Card[],title:string,description:string){
  const controller=movieController=new AbortController()
  const halt=element('button','Отменить'),status=element('p'),bar=element('progress')
  halt.className='secondary';halt.onclick=cancel;bar.max=slides.length;bar.value=0
  bar.setAttribute('aria-label',title);status.setAttribute('role','status')
  pop(title,description,bar,status,halt)
  modal.scrollTop=0
  function progress(i:number){
    bar.value=i+1
    status.textContent=(i+1)+' из '+slides.length+' · '+slides[i].title
  }
  return {controller,progress}
}
async function saveMovie(slides:Card[],scale=factor()){
  if(!slides.length||movieController)return
  const {controller,progress}=exportStatus(slides,'Собираем историю','MP4 без звука · '+(1080*scale)+' × '+(1920*scale)+' · '+storySeconds(slides.length)+' с. Оставьте вкладку открытой.')
  try{
    const blob=await storyMovie(slides,style,isDemo,scale,controller.signal,progress)
    if(controller.signal.aborted)return
    download(blob,basename()+'-story-'+quality(scale)+'.mp4')
    dismiss();toast('История готова')
  }catch(err){
    if(controller.signal.aborted)return
    const fallback=element('button','Скачать PNG в ZIP')
    fallback.className='secondary';fallback.onclick=()=>saveZip(slides,scale)
    const retry=element('button','Собрать видео в HD')
    retry.className='primary';retry.onclick=()=>saveMovie(slides,1);retry.hidden=scale!==2||!globalThis.VideoEncoder
    pop(err instanceof VideoUnavailable?'Это разрешение MP4 недоступно':'Видео не создалось',
      !retry.hidden?'Попробуйте 1080 × 1920. Выбранные карточки сохранятся.':'Браузер не смог записать видео. Можно сохранить те же карточки в ZIP и опубликовать по одной.',retry,fallback)
  }finally{if(movieController===controller)movieController=undefined}
}
btn('movie').onclick=()=>saveMovie(deck)
async function saveZip(slides:Card[],scale=factor()){
  if(!slides.length||movieController)return
  const {controller,progress}=exportStatus(slides,'Собираем ZIP','Карточки PNG · '+(1080*scale)+' × '+(1920*scale))
  const zip=new ZipWriter(new BlobWriter('application/zip'),{level:0})
  try{
    for(let i=0;i<slides.length;i++){
      if(controller.signal.aborted)return
      progress(i)
      const blob=await renderPng(i,scale,slides)
      if(controller.signal.aborted)return
      await zip.add(fileName(i,scale),new BlobReader(blob))
    }
    const blob=await zip.close()
    if(!controller.signal.aborted){download(blob,basename()+'-'+quality(scale)+'.zip');dismiss()}
  }catch{
    if(!controller.signal.aborted)pop('ZIP не создан','Выберите HD или сохраните нужные карточки по одной.')
  }finally{if(movieController===controller)movieController=undefined}
}
btn('saveAll').onclick=()=>saveZip(deck)
let timer:number
function toast(message:string){
  const el=$('toast')
  el.textContent=message;el.hidden=false
  window.clearTimeout(timer)
  timer=window.setTimeout(()=>el.hidden=true,2200)
}
const nativeShare=typeof navigator.share==='function'&&Boolean(navigator.canShare?.({files:[new File(['test'],'test.png',{type:'image/png'})]}))
btn('share').textContent=nativeShare?'Поделиться':'Скопировать'
btn('share').hidden=!nativeShare&&(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')
btn('share').onclick=async()=>{
  try{
    if(nativeShare){
      const name=fileName(position)
      const file=new File([await renderPng(position)],name,{type:'image/png'})
      await navigator.share({files:[file]})
    }else{
      await navigator.clipboard.write([new ClipboardItem({'image/png':renderPng(position)})])
      toast('Карточка скопирована')
    }
  }catch(err){
    if(err instanceof Error&&err.name==='AbortError')return
    toast('Попробуйте «Сохранить PNG»')
  }
}
const omitted=new Set<string>()
function exportGrid(){
  const grid=element('div'),tools=element('div')
  grid.className='miniGrid';tools.className='gridTools'
  const movie=element('button'),zip=element('button','↓ ZIP'),all=element('button')
  const jump=element('button','Карта слов')
  jump.className='jumpMap';jump.onclick=openMap;jump.hidden=!deck.some(c=>c.type==='cloud')
  movie.className='movie';movie.id='gridMovie'
  zip.className='miniZip';zip.id='gridZip';all.className='toggleAll'
  const theme=element('select'),qualityMenu=resolution.cloneNode(true) as HTMLSelectElement
  qualityMenu.id='gridResolution';qualityMenu.value=resolution.value
  theme.id='gridTheme';theme.setAttribute('aria-label','Стиль карточек')
  for(const [k,v] of [['pop','Поп'],['night','Ночь'],['mono','Бумага']])theme.add(new Option(v,k))
  theme.value=style
  const selectedSlides=()=>deck.filter(c=>!omitted.has(c.title))
  const boxes:HTMLInputElement[]=[]
  function update(){
    const n=selectedSlides().length
    all.textContent=n===deck.length?'Снять все':'Выбрать все'
    movie.textContent=n?'↓ MP4 · '+n+' из '+deck.length:'↓ MP4'
    movie.disabled=zip.disabled=!n
  }
  movie.onclick=()=>saveMovie(selectedSlides())
  zip.onclick=()=>saveZip(selectedSlides())
  all.onclick=()=>{
    const uncheck=selectedSlides().length===deck.length
    omitted.clear()
    if(uncheck)deck.forEach(c=>omitted.add(c.title))
    boxes.forEach(el=>{el.checked=!uncheck})
    update()
  }
  qualityMenu.onchange=()=>{resolution.value=qualityMenu.value}
  theme.onchange=()=>{
    document.querySelector<HTMLButtonElement>('[data-theme='+theme.value+']')!.click()
    grid.querySelectorAll('canvas').forEach((el,i)=>draw(el,deck,i,style,isDemo,.5))
  }
  tools.append(theme,qualityMenu,jump,all,zip,movie)
  for(const [i,page] of deck.entries()){
    const item=element('div'),open=element('button'),thumbnail=element('canvas')
    draw(thumbnail,deck,i,style,isDemo,.5)
    open.className='preview'
    open.setAttribute('aria-label','Открыть · '+page.title)
    open.append(thumbnail);open.onclick=()=>{dismiss();show(i)}
    const save=element('button','↓ PNG')
    save.setAttribute('aria-label','Сохранить · '+page.title);save.className='miniSave'
    save.onclick=async()=>{
      save.disabled=true
      try{
        const name=fileName(i)
        const blob=await renderPng(i)
        download(blob,name)
        save.textContent='✓ PNG'
      }catch{save.textContent='Ещё раз'}
      finally{save.disabled=false}
    }
    const bar=element('div'),include=element('label'),check=element('input')
    bar.className='miniActions'
    check.type='checkbox';check.checked=!omitted.has(page.title)
    check.setAttribute('aria-label','Включить в историю · '+page.title)
    boxes.push(check)
    check.onchange=()=>{if(check.checked)omitted.delete(page.title);else omitted.add(page.title);update()}
    include.append(check);bar.append(include,save)
    item.append(open,bar);grid.append(item)
  }
  update()
  pop(isDemo?'Все карточки демо':'Быстрый экспорт','Нажмите на картинку, чтобы увеличить. Отметьте карточки для общей истории MP4 или ZIP. PNG сохраняет одну карточку.',tools,grid)
  modal.scrollTop=0
}
btn('sheets').onclick=btn('miniExport').onclick=exportGrid
