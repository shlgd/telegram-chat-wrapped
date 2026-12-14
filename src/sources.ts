export function normalizePath(path:string){
  return path.replace(/\\/g,'/').replace(/^(\.\/)+/,'').replace(/\/+/g,'/')
}
export const pathOf=(f:File)=>normalizePath(f.webkitRelativePath||f.name)
export const archiveName=(name:string)=>/\.(zip|rar|7z)$/i.test(name)
export const resultName=(name:string)=>/^result(?: \(\d+\))?\.json$/i.test(name)
export const pageName=(name:string)=>/^messages\d*(?: \(\d+\))?\.html?$/i.test(name)

// Different exports may have overlapping date ranges or even refer to
// different conversations. Only consecutive HTML pages belong together.
export function sources(files:File[]){
  const options:{label:string,files:File[]}[]=[]
  const loose:File[]=[]
  const folders=new Map<string,File[]>()
  for(const file of files){
    const root=pathOf(file).split('/')[0]
    if(file.webkitRelativePath){
      if(!folders.has(root))folders.set(root,[])
      folders.get(root)!.push(file)
    }else if(archiveName(file.name)||/\.json$/i.test(file.name)){
      options.push({label:file.name,files:[file]})
    }else loose.push(file)
  }
  for(const [label,group] of folders)options.push({label,files:group})
  if(loose.length)options.push({label:loose.length===1?loose[0].name:'Страницы HTML',files:loose})
  return options.sort((a,b)=>Number(resultName(b.label))-Number(resultName(a.label)))
}

// File.type and even the extension can be wrong after a transfer.
export async function archiveType(file:File){
  const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer())
  const starts=(...signature:number[])=>signature.every((b,i)=>bytes[i]===b)
  if(starts(0x52,0x61,0x72,0x21,0x1a,0x07))return 'RAR'
  if(starts(0x37,0x7a,0xbc,0xaf,0x27,0x1c))return '7z'
  if(starts(0x50,0x4b,3,4)||starts(0x50,0x4b,5,6)||starts(0x50,0x4b,7,8))return 'ZIP'
  return null
}
