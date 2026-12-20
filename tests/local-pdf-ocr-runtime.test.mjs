import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {recognizeLocally} from '../lib/administration/local-document-ocr.ts'

const scope=Symbol.for('upt.local-pdf-ocr.fixture')
const stub='data:text/javascript,'+encodeURIComponent(`export const GlobalWorkerOptions={};
export function getDocument(input){return globalThis[Symbol.for('upt.local-pdf-ocr.fixture')](input)}`)
const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='/vendor/ocr/pdf.min.mjs')return {url:stub,shortCircuit:true}
 return nextResolve(specifier,context)
}})
test.after(()=>hook.deregister())

const file=new File(['%PDF-1.7\nSynthetic invoice'], 'fixture.pdf',{type:'application/pdf'})
const longText='Fixture invoice has selectable text and needs no recognition.'
function fixture(t,pages,{canvas=true,scanText='  Synthetic scan  ',confidence=91}={}){
 const receipts=[],canvases=[]
 const old=globalThis.window
 globalThis.window={Tesseract:{createWorker:async(lang,mode,options)=>{
  receipts.push(['worker',lang,mode,options.workerPath,options.langPath])
  return {
   recognize:async image=>{
    receipts.push(['recognize',image.width,image.height])
    options.logger({progress:2})
    return {data:{text:scanText,confidence}}
   },
   terminate:async()=>receipts.push(['terminate']),
  }
 }},document:{createElement:tag=>{
  assert.equal(tag,'canvas')
  const result={width:0,height:0,getContext:()=>canvas?{}:null}
  canvases.push(result)
  return result
 }}}
 globalThis[scope]=input=>{
  assert.ok(input.data instanceof Uint8Array)
  for(const key of ['isEvalSupported','disableAutoFetch','disableStream'])
   assert.equal(input[key],key==='isEvalSupported'?false:true)
  return {promise:Promise.resolve({numPages:pages.length,
   getPage:async n=>{
    const p=pages[n-1]
    return {getTextContent:async()=>({items:p.text?[{str:p.text},{}]:[]}),
     getViewport:({scale})=>p.viewport?.(scale)??({width:p.width*scale,height:p.height*scale}),
     render:({canvas})=>{receipts.push(['render',canvas.width,canvas.height]);return {promise:Promise.resolve()}},
    }
   },
   destroy:async()=>receipts.push(['release-document']),
  }),destroy:async()=>receipts.push(['release-loading-task'])}
 }
 t.after(()=>{if(old===undefined)delete globalThis.window;else globalThis.window=old;delete globalThis[scope]})
 return {receipts,canvases}
}

test('selectable PDF text never starts OCR or allocates a canvas',async t=>{
 const f=fixture(t,[{text:longText,width:100,height:100}])
 assert.deepEqual(await recognizeLocally(file,'nld'),{text:longText,pages:1,confidence:null,kind:'pdf'})
 assert.deepEqual(f.receipts,[['release-document']])
 assert.deepEqual(f.canvases,[])
})

test('oversized scanned PDF pages stay within a fixed pixel and edge budget',async t=>{
 const f=fixture(t,[{text:longText,width:100,height:100},{width:12000,height:8000},{width:10000,height:300}])
 const progress=[]
 assert.deepEqual(await recognizeLocally(file,'fra',(value,status)=>progress.push([value,status])),
  {text:longText+'\n\n  Synthetic scan  \n\n  Synthetic scan',pages:3,confidence:91,kind:'pdf'})
 const rendered=f.receipts.filter(([kind])=>kind==='render')
 assert.equal(rendered.length,2)
 for(const [,width,height] of rendered){
  assert.ok(width*height<=2_800_000,'canvas to OCR must fit the documented pixel budget')
  assert.ok(width<=4096&&height<=4096,'very wide or tall pages must fit the renderer')
 }
 assert.equal(f.receipts.filter(([kind])=>kind==='worker').length,1)
 assert.equal(f.receipts.filter(([kind])=>kind==='release-document').length,1)
 assert.deepEqual(f.canvases.map(c=>[c.width,c.height]),[[0,0],[0,0]])
 assert.ok(progress.every(([n])=>n>=0&&n<=1))
 assert.deepEqual(progress.at(-1),[1,'done'])
})

test('a PDF outside the page limit is released without rendering',async t=>{
 const f=fixture(t,Array.from({length:13},()=>({width:100,height:100})))
 await assert.rejects(recognizeLocally(file,'eng'),/local_ocr_pdf_pages_exceeded/)
 assert.deepEqual(f.receipts,[['release-document']])
})

test('unavailable scan canvas releases the local worker and document',async t=>{
 const f=fixture(t,[{width:100,height:100}],{canvas:false})
 await assert.rejects(recognizeLocally(file,'deu'),/local_ocr_canvas_unavailable/)
 assert.equal(f.receipts.filter(([kind])=>kind==='render').length,0)
 assert.ok(f.receipts.some(([kind])=>kind==='terminate'))
 assert.ok(f.receipts.some(([kind])=>kind==='release-document'))
 assert.deepEqual(f.canvases.map(c=>[c.width,c.height]),[[0,0]])
})

test('invalid page dimensions fail before allocating either a canvas or OCR worker',async t=>{
 const f=fixture(t,[{width:0,height:8000}])
 await assert.rejects(recognizeLocally(file,'nld'),/local_ocr_pdf_dimensions_invalid/)
 assert.deepEqual(f.receipts,[['release-document']])
 assert.deepEqual(f.canvases,[])
})


test('local PDF OCR keeps short selectable text when the scan has no usable text',async t=>{
 const f=fixture(t,[{text:'Invoice 102',width:100,height:75}],{scanText:'',confidence:NaN})
 assert.deepEqual(await recognizeLocally(file,'nld'),{text:'Invoice 102',pages:1,confidence:null,kind:'pdf'})
 assert.equal(f.receipts.filter(([kind])=>kind==='recognize').length,1)
 assert.deepEqual(f.receipts.slice(-2),[['release-document'],['terminate']])
})

test('an entirely blank scanned page reports no text and disposes resources',async t=>{
 const f=fixture(t,[{width:100,height:75}],{scanText:'   ',confidence:0})
 const progress=[]
 await assert.rejects(recognizeLocally(file,'fra',(value,status)=>progress.push([value,status])),/local_ocr_no_text/)
 assert.ok(!progress.some(([,status])=>status==='done'))
 assert.deepEqual(f.canvases.map(c=>[c.width,c.height]),[[0,0]])
 assert.deepEqual(f.receipts.slice(-2),[['release-document'],['terminate']])
})

test('rejects empty documents and invalid layouts returned for the scaled viewport',async t=>{
 const f=fixture(t,[])
 await assert.rejects(recognizeLocally(file,'eng'),/local_ocr_pdf_pages_exceeded/)
 assert.deepEqual(f.receipts,[['release-document']])
 const invalid=fixture(t,[{viewport:scale=>scale===1?{width:500,height:400}:{width:4097,height:100}}])
 await assert.rejects(recognizeLocally(file,'eng'),/local_ocr_pdf_dimensions_invalid/)
 assert.deepEqual(invalid.receipts,[['release-document']])
 assert.deepEqual(invalid.canvases,[])
})

test('cancellation between PDF pages does not start recognition for the next page',async t=>{
 const f=fixture(t,[{text:longText,width:100,height:75},{width:100,height:75}])
 let cancelled=false
 const progress=[]
 await assert.rejects(recognizeLocally(file,'deu',(value,status)=>{
  progress.push([value,status])
  if(value===0.5)cancelled=true
 },()=>cancelled),/local_ocr_cancelled/)
 assert.deepEqual(f.receipts,[['release-document']])
 assert.deepEqual(f.canvases,[])
 assert.deepEqual(progress.at(-1),[0.5,'reading_pdf'])
})

test('closing a local PDF during opening releases the loading task and any late-arriving document without scanning',async t=>{
 const f=fixture(t,[])
 const acquired=Promise.withResolvers(),opening=Promise.withResolvers()
 globalThis[scope]=()=>{
  opening.resolve()
  return {promise:acquired.promise,destroy:async()=>f.receipts.push(['release-loading-task'])}
 }
 const close=new AbortController()
 const pending=recognizeLocally(file,'nld',undefined,undefined,{signal:close.signal})
 await opening.promise
 close.abort()
 await assert.rejects(pending,{name:'AbortError'})
 assert.deepEqual(f.receipts,[['release-loading-task']])
 acquired.resolve({numPages:1,getPage:()=>assert.fail('cancelled PDF must not read pages'),
  destroy:async()=>f.receipts.push(['release-late-document'])})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.receipts,[['release-loading-task'],['release-late-document']])
 assert.deepEqual(f.canvases,[])
})
