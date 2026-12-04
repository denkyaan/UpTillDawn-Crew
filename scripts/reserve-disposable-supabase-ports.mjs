import {pathToFileURL} from 'node:url'

export const disposableSupabasePorts=[54321,54322,54323,54324,54327]
export function reserveDisposableSupabasePorts(existing) {
 const reserved=new Set(disposableSupabasePorts)
 for(const segment of existing.trim().split(',').filter(Boolean)){
  const pair=segment.match(/^(\d+)(?:-(\d+))?$/)
  if(!pair)throw Error('Invalid runner port reservation')
  const lower=Number(pair[1]),upper=Number(pair[2]??pair[1])
  if(lower<1||upper>65535||lower>upper)throw Error('Invalid runner port interval')
  for(let n=lower;n<=upper;n++)reserved.add(n)
 }
 const ranges=[]
 for(const n of [...reserved].sort((a,b)=>a-b)){
  const last=ranges.at(-1)
  if(last?.[1]===n-1)last[1]=n
  else ranges.push([n,n])
 }
 return ranges.map(([a,b])=>a===b?String(a):a+'-'+b).join(',')
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
 console.log(reserveDisposableSupabasePorts(process.argv[2]??''))
