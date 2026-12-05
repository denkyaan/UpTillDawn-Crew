import {readdirSync, readFileSync} from 'node:fs'
import {join, relative} from 'node:path'
import {pathToFileURL} from 'node:url'

const blocked=['Unexpected loadManifest(', 'preview-props.json', 'getPreviewProps']

export function inspectProductionWorker(directory){
 if(!directory)throw Error('Missing production Worker dry-run output directory')
 const files=[]
 function walk(dir){
  for(const entry of readdirSync(dir,{withFileTypes:true})){
   const path=join(dir,entry.name)
   if(entry.isDirectory())walk(path)
   else if(entry.isFile()&&/\.(?:js|mjs|cjs)$/.test(entry.name))files.push(path)
  }
 }
 walk(directory)
 if(!files.length)throw Error('Production Worker dry-run emitted no JavaScript to inspect')
 for(const file of files.sort()){
  const source=readFileSync(file,'utf8')
  if(!source.trim())throw Error('Empty production Worker output: '+relative(directory,file))
  const token=blocked.find(fragment=>source.includes(fragment))
  if(token)throw Error('Known incompatible Next manifest loader found: '+relative(directory,file)+' ('+token+')')
 }
 return files.length
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const inspected=inspectProductionWorker(process.argv[2])
  console.log('Production Worker dry-run: inspected '+inspected+' JavaScript files')
 }catch(error){console.error(error.message);process.exitCode=1}
}
