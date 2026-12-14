import {createReader} from './reader'

const handle=createReader(message=>self.postMessage(message))
self.onmessage=({data})=>void handle(data)
