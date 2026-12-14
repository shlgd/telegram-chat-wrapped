import {createReader,type ReaderAction} from './reader'

// WebKit cannot read user-selected File objects sent to a worker from file:.
// The standalone download uses the same parser in the page, without messages
// on window or any networking. The hosted app keeps its dedicated worker.
export default class PortableReader {
  onmessage:((event:{data:unknown})=>void)|null=null
  onerror:(()=>void)|null=null
  private active=true
  private process=createReader(data=>{
    if(this.active)this.onmessage?.({data})
  })
  postMessage(data:ReaderAction){
    setTimeout(()=>{
      if(this.active)void this.process(data).catch(()=>this.onerror?.())
    },0)
  }
  terminate(){this.active=false;this.onmessage=null;this.onerror=null}
}
