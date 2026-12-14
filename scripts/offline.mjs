import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {build} from 'vite'
import assert from 'node:assert/strict'

// Bundle the same application with the local reader in the page for file: URLs. No chat or
// user input is present at build time. Keep the parser and assets inline.
const read=path=>readFileSync(join('dist',path))
let html=read('index.html').toString()
const result=await build({
  logLevel:'error',
  resolve:{alias:{'./worker?worker&inline':resolve('src/portable-reader.ts')}},
  build:{write:false,copyPublicDir:false}
})
const chunks=result.output.filter(entry=>entry.type==='chunk')
assert.equal(chunks.length,1)
assert(Object.keys(chunks[0].modules).some(path=>path.endsWith('/portable-reader.ts')))
const js=chunks[0].code.replace(/<\/script/gi,'<\\/script')
const css=read(html.match(/<link rel="stylesheet"[^>]+href="([^"]+)"/)[1]).toString()
const hash=createHash('sha256').update(js).digest('base64')
const csp="default-src 'none'; script-src 'sha256-"+hash+"' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src blob:; worker-src blob: data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
html=html.replace(/<script type="module"[^>]*><\/script>/,()=>'<script type="module">'+js+'</script>')
  .replace(/<link rel="stylesheet"[^>]*>/,()=>'<style>'+css+'</style>')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]+>/,()=>'<meta http-equiv="Content-Security-Policy" content="'+csp+'">')
  .replaceAll('./mark.svg','data:image/svg+xml;base64,'+read('mark.svg').toString('base64'))
  .replace(/data-src="\.\/(guide\/[\w-]+\.png)"/g,(_,path)=>'src="data:image/png;base64,'+read(path).toString('base64')+'"')
  .replace('<a class="brand" href="./">','<a class="brand" href="#">')
  .replace(/<a class="offline"[^>]*>[^<]+<\/a>/,'<span class="localVersion">Офлайн-версия · интернет не нужен</span>')
  .replace('Для работы без сети скачайте офлайн-версию, отключите интернет, откройте её в браузере и только потом выберите экспорт.','Этот файл уже содержит все ресурсы. Его можно открыть без интернета.')
assert(!/<(?:img|script|link) [^>]*(?:src|href)="(?:\.\/|https?:)/i.test(html))
assert(!/url\((?!['"]?data:)/.test(css))
assert(html.includes('Офлайн-версия'))
writeFileSync('dist/offline.html',html)
console.log('Portable app ready')
