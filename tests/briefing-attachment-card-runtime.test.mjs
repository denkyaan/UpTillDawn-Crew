import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'

const source=new URL('../components/crew/briefing-attachment-card.tsx',import.meta.url)
const key=Symbol.for('upt.briefing-attachment.fixture')
const state='globalThis[Symbol.for("upt.briefing-attachment.fixture")]'
const mocks={
 react:`
  export const useState=initial=>{const f=${state},i=f.index++;
   if(!f.state.has(i))f.state.set(i,initial);
   return [f.state.get(i),next=>f.state.set(i,typeof next==='function'?next(f.state.get(i)):next)]
  };
  export const useEffect=callback=>${state}.effects.push(callback);
  export const useRef=current=>({current})
 `,
 '@/lib/supabase/crew-client':'export const createClient=()=>'+state+'.db',
}
const loader=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==source.href)return next(id,context)
  if(Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==source.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(source,'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSourceMap:true,inlineSources:true,
  }}).outputText}
 },
})
const {BriefingAttachmentCard}=await import(source.href).finally(()=>loader.deregister())
const path='briefings/synthetic.png'
const initial={url:'https://fixture.invalid/start',expiresAt:5000}
const file=(type='image/png',extra={})=>({path,mime:type,locale:'en',initial:null,...extra})
const descendants=function*(node){
 if(!node||typeof node!=='object')return
 if(Array.isArray(node)){for(const child of node)yield* descendants(child);return}
 yield node
 yield* descendants(node.props?.children)
}
function setup(t,respond=async()=>({data:null,error:{message:'unavailable'}})){
 const f={calls:[],state:new Map(),effects:[],index:0}
 f.db={storage:{from(bucket){return {createSignedUrl(path,seconds){f.calls.push([bucket,path,seconds]);return respond()}}}}}
 globalThis[key]=f
 t.after(()=>delete globalThis[key])
 f.render=props=>{f.index=0;f.effects.length=0;return BriefingAttachmentCard(props)}
 return f
}
const button=tree=>[...descendants(tree)].find(node=>node.type==='button')
const text=tree=>[...descendants(tree)].find(node=>node.props.role==='status')?.props.children

test('a same-card media retry never duplicates a signing request and confirms only an exact new link',async t=>{
 const pending=Promise.withResolvers()
 let answer=()=>pending.promise
 const f=setup(t,()=>answer())
 const metadata=file()
 const tree=f.render(metadata)
 assert.equal(text(tree),'Attachment unavailable.')
 const retry=button(tree)
 assert.equal(retry.props.children,'Reload attachment')
 assert.equal(retry.props.disabled,false)
 const first=retry.props.onClick()
 await retry.props.onClick()
 assert.deepEqual(f.calls,[['work-media',path,300]])
 const working=f.render(metadata)
 assert.equal(text(working),'Loading attachment…')
 assert.equal(button(working).props.disabled,true)
 pending.resolve({data:null,error:{message:'fixture unavailable'}})
 await first
 assert.equal(text(f.render(metadata)),'Attachment unavailable.')
 answer=async()=>({data:{signedUrl:'https://fixture.invalid/fresh'},error:null})
 await button(f.render(metadata)).props.onClick()
 const refreshed=f.render(metadata)
 assert.equal(refreshed.props.href,'https://fixture.invalid/fresh')
 assert.equal(button(refreshed),undefined)
 assert.deepEqual(f.calls,[['work-media',path,300],['work-media',path,300]])
})

test('expired, missing and outdated media each recover without hiding other instructions',t=>{
 for(const mime of ['image/png','video/mp4','application/pdf','application/other']){
  const f=setup(t)
  const tree=f.render(file(mime,{initial}))
  const media=[...descendants(tree)].find(node=>node.type==='img'||node.type==='video')
  if(media){
   assert.equal(media.props.src,initial.url)
   const newer={...initial,url:'https://fixture.invalid/newer'}
   f.state.set(0,newer)
   media.props.onError()
   assert.equal(f.state.get(0),newer)
   f.state.set(0,initial)
   media.props.onError()
   assert.equal(f.state.get(0),null)
  }else{
   assert.equal(tree.props.href,initial.url)
   assert.equal([...descendants(tree)].some(node=>node.props.children==='PDF'),mime==='application/pdf')
  }
 }
 const f=setup(t)
 const initialEmpty=f.render(file('image/png',{path:''}))
 assert.equal(text(initialEmpty),'Attachment unavailable.')
 assert.equal(button(initialEmpty),undefined)
 assert.deepEqual(f.calls,[])
})

test('the card clears only its matching link at expiry and cancels its own timer on re-render',t=>{
 const f=setup(t)
 t.mock.timers.enable({apis:['setTimeout','Date'],now:5000})
 try{
  f.render(file('image/png',{initial}))
  const stop=f.effects[0]()
  t.mock.timers.tick(1)
  assert.equal(f.state.get(0),null)
  stop()
  const future={url:initial.url,expiresAt:5250}
  f.state.set(0,future)
  f.render(file())
  const cancel=f.effects[0]()
  cancel()
  t.mock.timers.tick(400)
  assert.equal(f.state.get(0),future)
  assert.deepEqual(f.calls,[])
 }finally{t.mock.timers.reset()}
})
