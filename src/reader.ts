import {inspect, NeedPassword, type Selection} from './archive'
import {InputError} from './parse'
import {analyze,prepare,type Options} from './stats'

declare const __ARCHIVE_GZIP__:string
export type ReaderAction=
  | {action:'read',files:File[],paths:string[],password?:string}
  | {action:'select',index:number}
  | {action:'analyze',options:Options,requestId:number}

export function createReader(publish:(message:unknown)=>void){
  let selection:Selection|undefined
  let current:ReturnType<typeof prepare>|undefined
  return async(data:ReaderAction)=>{
    try{
      if(data.action==='read'){
        await selection?.close()
        selection=undefined
        current=undefined
        selection=await inspect(data.files,data.password,{paths:data.paths,wasm:__ARCHIVE_GZIP__})
        if(selection.groups.length>1){
          publish({kind:'chats',names:selection.groups.map(g=>g.name)})
          return
        }
      }
      if(selection&&(data.action==='read'||data.action==='select')){
        const group=selection.groups[data.action==='select'?data.index:0]
        current=prepare(await group.read())
        await selection.close()
        selection=undefined
        publish({kind:'years',years:current.years,skipped:current.skipped,format:group.format})
      }else if(data.action==='analyze'&&current){
        const stats=analyze(current.rows,data.options)
        publish({kind:'result',stats,requestId:data.requestId})
      }
    }catch(err){
      const message=err instanceof InputError?err.message:'Не удалось прочитать данные. Проверьте формат и выберите целую папку экспорта или result.json.'
      publish({kind:err instanceof NeedPassword?'password':'error',message,step:data.action,requestId:data.action==='analyze'?data.requestId:undefined})
    }
  }
}
