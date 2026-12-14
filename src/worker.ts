import {inspect, NeedPassword, type Selection} from './archive'
import wasm from 'libarchive-wasm/dist/libarchive.wasm?url&inline'
import {InputError} from './parse'
import {analyze,prepare} from './stats'

let selection:Selection|undefined
let current:ReturnType<typeof prepare>|undefined
self.onmessage=async({data})=>{
  try{
    if(data.action==='read'){
      await selection?.close()
      selection=undefined
      current=undefined
      selection=await inspect(data.files,data.password,{paths:data.paths,wasm})
      if(selection.groups.length>1){
        self.postMessage({kind:'chats',names:selection.groups.map(g=>g.name)})
        return
      }
    }
    if(selection&&(data.action==='read'||data.action==='select')){
      const group=selection.groups[data.index||0]
      current=prepare(await group.read())
      await selection.close()
      selection=undefined
      self.postMessage({kind:'years',years:current.years,skipped:current.skipped,format:group.format})
    }else if(data.action==='analyze'&&current){
      const stats=analyze(current.rows,data.options)
      self.postMessage({kind:'result',stats,requestId:data.requestId})
    }
  }catch(err){
    const message=err instanceof InputError?err.message:'Не удалось прочитать данные. Проверьте формат и выберите целую папку экспорта или result.json.'
    self.postMessage({kind:err instanceof NeedPassword?'password':'error',message,step:data.action,requestId:data.requestId})
  }
}
