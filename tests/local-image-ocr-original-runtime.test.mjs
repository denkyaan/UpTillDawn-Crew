import test from 'node:test'
import assert from 'node:assert/strict'
import {recognizeLocally} from '../lib/administration/local-document-ocr.ts'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64')
const image=new File([png],'invoice.png',{type:'image/png'})
function assetFixture(t,mode){
 const prior={document:globalThis.document,window:globalThis.window}
 const scripts=[],calls=[]
 const script=()=>{
  const entry={async:false,src:'',onload:null,onerror:null,remove(){calls.push('remove-script')}}
  scripts.push(entry)
  return entry
 }
 globalThis.window={}
 const engine={createWorker:async(lang,version,options)=>{
  calls.push(['worker',lang,version,options.workerPath,options.langPath])
  return {
   recognize:async file=>{
    calls.push(['recognize',file.name])
    for(const progress of [undefined,NaN,-0.25,0.25,3])options.logger({progress})
    return {data:{text:mode==='blank'?'   ':mode==='unreadable'?undefined:'  Factuur 102 · Brussel  ',confidence:mode==='blank'?0:undefined}}
   },
   terminate:async()=>{calls.push('terminate');if(mode==='terminate-error')throw Error('Local worker closed already')},
  }
 }}
 if(mode!=='retry')globalThis.window.Tesseract=engine
 globalThis.document={
  createElement(tag){assert.equal(tag,'script');return script()},
  head:{appendChild(entry){
   assert.equal(entry.src,'/vendor/ocr/tesseract.min.js')
   if(mode==='retry'&&scripts.length===1){queueMicrotask(()=>entry.onerror());return}
   if(mode==='retry'&&scripts.length===2){queueMicrotask(()=>entry.onload());return}
   globalThis.window.Tesseract=engine
   queueMicrotask(()=>entry.onload())
  }},
 }
 t.after(()=>{
  for(const name of ['document','window']){
   if(prior[name]===undefined)delete globalThis[name]
   else globalThis[name]=prior[name]
  }
 })
 return {scripts,calls}
}

test('Original image OCR can recover from a missing script and an empty local asset before returning editable text',async t=>{
 const f=assetFixture(t,'retry')
 await assert.rejects(recognizeLocally(image,'nld'),/local_ocr_assets_unavailable/)
 assert.deepEqual(f.calls,['remove-script'])
 await assert.rejects(recognizeLocally(image,'nld'),/local_ocr_assets_unavailable/)
 assert.equal(f.scripts.length,2)
 const progress=[]
 const result=await recognizeLocally(image,'nld',(value,status)=>progress.push([value,status]))
 assert.deepEqual(result,{kind:'image',pages:1,text:'Factuur 102 · Brussel',confidence:null})
 assert.equal(f.scripts.length,3)
 assert.deepEqual(progress,[[0,'loading'],[0,'recognizing'],[0,'recognizing'],[0,'recognizing'],[0.25,'recognizing'],[1,'recognizing'],[1,'done']])
 assert.deepEqual(f.calls.slice(1),[
  ['worker','nld',1,'/vendor/ocr/worker.min.js','/vendor/ocr/lang'],['recognize','invoice.png'],'terminate',
 ])
})

for(const mode of ['blank','unreadable'])test('Original image OCR disposes the worker for a '+mode+' invoice without guessing text',async t=>{
 const blank=assetFixture(t,mode)
 await assert.rejects(recognizeLocally(image,'fra'),/local_ocr_no_text/)
 assert.deepEqual(blank.calls.slice(-2),[['recognize','invoice.png'],'terminate'])
})
test('Original invoice image OCR enforces a smaller input limit than local briefing import',async t=>{
 const f=assetFixture(t,'terminate-error')
 const large=new File([png,new Uint8Array(5*1024*1024)],'large-invoice.png',{type:'image/png'})
 await assert.rejects(recognizeLocally(large,'eng',undefined,undefined,{maxBytes:10*1024*1024}),/local_ocr_invalid_file/)
 assert.deepEqual(f.scripts,[])
 const briefing=await recognizeLocally(large,'eng',undefined,undefined,{maxBytes:20*1024*1024})
 assert.equal(briefing.text,'Factuur 102 · Brussel')
 assert.deepEqual(f.calls.slice(-2),[['recognize','large-invoice.png'],'terminate'])
})
