import {inspect, NeedPassword, type Selection} from './archive'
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
      selection=await inspect(data.files,data.password)
      if(selection.groups.length>1){
        self.postMessage({kind:'chats',names:selection.groups.map(g=>g.name)})
        return
      }
    }
    if(selection&&(data.action==='read'||data.action==='select')){
      current=prepare(await selection.groups[data.index||0].read())
      await selection.close()
      selection=undefined
      self.postMessage({kind:'years',years:current.years,skipped:current.skipped})
    }else if(data.action==='analyze'&&current){
      const stats=analyze(current.rows,data.options)
      self.postMessage({kind:'result',stats})
    }
  }catch(err){
    const message=err instanceof InputError?err.message:'Не удалось прочитать данные. Проверьте формат и выберите целую папку экспорта или result.json.'
    self.postMessage({kind:err instanceof NeedPassword?'password':'error',message,step:data.action})
  }
}
