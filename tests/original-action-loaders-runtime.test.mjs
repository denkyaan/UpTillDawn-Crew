import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,statSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {registerHooks} from 'node:module'
import ts from 'typescript'

const root=new URL('../',import.meta.url)
const exts=['','.ts','.tsx','.js','/index.ts','/index.tsx']
const emptyServerMarker='data:text/javascript,export%20%7B%7D'
// Only module resolution is exercised. No server action is invoked.
test('each real Next server-action loader resolves to the registered callable without network or execution', async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('an action loader must not contact a service'))
 const hook=registerHooks({
  resolve(id,context,next){
   if(id==='server-only')return {url:emptyServerMarker,shortCircuit:true}
   if(id.startsWith('next/')){
    try{return next(id,context)}catch(error){
     if(error.code!=='ERR_MODULE_NOT_FOUND')throw error
     return next(id+'.js',context)
    }
   }
   if(id.startsWith('@/')||id.startsWith('.')&&context.parentURL?.startsWith(root.href)){
    const base=fileURLToPath(new URL(id.startsWith('@/')?id.slice(2):id,id.startsWith('@/')?root:context.parentURL))
    for(const extension of exts){
     const path=base+extension
     if(existsSync(path)&&statSync(path).isFile())return next(pathToFileURL(path).href,context)
    }
   }
   return next(id,context)
  },
  load(url,context,next){
   if(url.startsWith(root.href)&&url.endsWith('.tsx')){
    const filename=fileURLToPath(url)
    return {format:'module',source:ts.transpileModule(readFileSync(filename,'utf8'),{
     fileName:filename,compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}
    }).outputText,shortCircuit:true}
   }
   return next(url,context)
  }
 })
 try{
  const {originalActions}=await import('../lib/migration/original-action-registry.ts')
  const entries=Object.entries(originalActions)
  assert.ok(entries.length>=150,'workflow registry must not silently shrink')
  const failures=[]
  for(const [id,load] of entries){
   try{
    const action=await load()
    assert.equal(typeof action,'function')
    assert.equal(action.name,id.split('#').at(-1),'the loader resolved another handler')
   }catch(error){failures.push(id+': '+error.message)}
  }
  assert.deepEqual(failures,[])
  assert.equal(network.mock.callCount(),0)
 }finally{hook.deregister()}
})
