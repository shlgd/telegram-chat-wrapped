import {defineConfig} from 'vite'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {gzipSync} from 'node:zlib'

// Pack before base64 encoding. RAR and 7z still work with the network offline.
const wasm=createRequire(import.meta.url).resolve('libarchive-wasm/dist/libarchive.wasm')
const packed=gzipSync(readFileSync(wasm),{level:9}).toString('base64')
export default defineConfig({
  base:'./',
  define:{__ARCHIVE_GZIP__:JSON.stringify(packed)},
  worker:{format:'es'},
  build:{target:'es2022',assetsInlineLimit:file=>file.endsWith('.woff2')?true:undefined}
})
