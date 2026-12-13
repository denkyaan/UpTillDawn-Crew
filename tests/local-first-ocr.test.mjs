import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {isSupportedLocalOcrLanguage,recognizeLocally} from "../lib/administration/local-document-ocr.ts"

const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8")

test("local OCR refuses malformed or mismatched inputs before any browser assets or provider requests",async()=>{
 for(const code of ["nld","fra","eng","deu"])assert.equal(isSupportedLocalOcrLanguage(code),true)
 for(const code of ["","NLD","ita",null,"eng,../../"])assert.equal(isSupportedLocalOcrLanguage(code),false)
 const invalid=new File([new Uint8Array(12)],"invoice.png",{type:"image/png"})
 await assert.rejects(recognizeLocally(invalid,"eng"),/local_ocr_unsupported_file/)
 const wrongType=new File([new TextEncoder().encode("%PDF-1.7\nABCDEFG")],"invoice.png",{type:"image/png"})
 await assert.rejects(recognizeLocally(wrongType,"eng"),/local_ocr_unsupported_file/)
 const tooBig=new File([new Uint8Array(5*1024*1024+1)],"invoice.png",{type:"image/png"})
 await assert.rejects(recognizeLocally(tooBig,"eng"),/local_ocr_invalid_file/)
 await assert.rejects(recognizeLocally(invalid,"ita"),/local_ocr_invalid_language/)
})

test("stalled local OCR ends and discards late results; the same file can be read again",async t=>{
 const original=globalThis.window
 const image=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0)],"local.png",{type:"image/png"})
 let finish,terminated=0,calls=0
 const started=Promise.withResolvers()
 globalThis.window={Tesseract:{createWorker:async(_language,_mode,opts)=>{
  const first=calls++===0
  return {
   recognize:async()=>{
    if(!first)return {data:{text:" Fresh local OCR result ",confidence:94}}
    started.resolve()
    return new Promise(resolve=>{finish=()=>{
     opts.logger({progress:1})
     resolve({data:{text:"Discard this late result",confidence:80}})
    }})
   },
   terminate:async()=>{terminated++},
  }
 }}}
 t.mock.timers.enable({apis:["setTimeout"]})
 try{
  const statuses=[]
  const pending=recognizeLocally(image,"nld",(_progress,status)=>statuses.push(status))
  const rejected=assert.rejects(pending,{name:"TimeoutError"})
  await started.promise
  t.mock.timers.tick(180_000)
  await rejected
  assert.equal(terminated,1)
  finish()
  assert.deepEqual(await recognizeLocally(image,"nld"),{text:"Fresh local OCR result",pages:1,confidence:94,kind:"image"})
  assert.equal(terminated,2)
  assert.deepEqual(statuses,["loading"],"late OCR callbacks cannot update the interrupted run")
 }finally{if(original===undefined)delete globalThis.window;else globalThis.window=original}
})
test("a local OCR worker that finishes starting after the timeout is released without processing the file",async t=>{
 const original=globalThis.window
 const image=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0)],"local.png",{type:"image/png"})
 const started=Promise.withResolvers(),created=Promise.withResolvers(),closed=Promise.withResolvers()
 let attempted=false
 globalThis.window={Tesseract:{createWorker:async()=>{started.resolve();return created.promise}}}
 t.mock.timers.enable({apis:["setTimeout"]})
 try{
  const pending=recognizeLocally(image,"eng")
  const rejected=assert.rejects(pending,{name:"TimeoutError"})
  await started.promise
  t.mock.timers.tick(180_000)
  await rejected
  created.resolve({recognize:async()=>{attempted=true},terminate:async()=>closed.resolve()})
  await closed.promise
  assert.equal(attempted,false)
 }finally{if(original===undefined)delete globalThis.window;else globalThis.window=original}
})
test("stalled same-origin OCR asset is removed and a subsequent attempt loads it again",async t=>{
 const oldWindow=globalThis.window,oldDocument=globalThis.document
 const image=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0)],"local.png",{type:"image/png"})
 const appended=Promise.withResolvers()
 let adds=0,removed=0
 globalThis.window={}
 globalThis.document={
  createElement:()=>({remove:()=>removed++}),
  head:{appendChild:script=>{
   adds++
   assert.equal(script.src,"/vendor/ocr/tesseract.min.js")
   if(adds===1){appended.resolve();return}
   window.Tesseract={createWorker:async()=>({
    recognize:async()=>({data:{text:"Local retry succeeded",confidence:92}}),
    terminate:async()=>{},
   })}
   script.onload()
  }},
 }
 t.mock.timers.enable({apis:["setTimeout"]})
 try{
  const stalled=recognizeLocally(image,"nld")
  const rejected=assert.rejects(stalled,{name:"TimeoutError"})
  await appended.promise
  t.mock.timers.tick(30_000)
  await rejected
  assert.equal(removed,1)
  assert.equal((await recognizeLocally(image,"nld")).text,"Local retry succeeded")
  assert.equal(adds,2)
 }finally{
  if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow
  if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument
 }
})
test("default finance OCR is local; no app key or upload endpoint is needed",()=>{
 const page=read("app/(app)/portals/administration/finance/page.tsx")
 const panel=read("components/administration/local-document-ocr-preview.tsx")
 const engine=read("lib/administration/local-document-ocr.ts")
 assert.match(page,/import LocalDocumentOcrPreview/)
 assert.equal((page.match(/<LocalDocumentOcrPreview locale=\{locale\}(?:\s|\/>)/g)||[]).length,1)
 assert.doesNotMatch(page,/import CloudmersiveOcrPreview|<CloudmersiveOcrPreview/)
 assert.match(page,/<InvoiceLineCsvImport/)
 assert.match(panel,/recognizeLocally\(/)
 assert.match(panel,/data-no-translate/)
 assert.match(panel,/result\.text/)
 assert.doesNotMatch(panel,/fetch\s*\(|CLOUDMERSIVE_OCR_API_KEY|CloudmersiveOcrPreview/)
 assert.doesNotMatch(engine,/api\.cloudmersive\.com|CLOUDMERSIVE_OCR_API_KEY|NEXT_PUBLIC_CLOUDMERSIVE/)
 assert.match(engine,/await worker\.recognize\(file\)/)
 assert.match(engine,/await worker\.recognize\(canvas\)/)
 assert.match(engine,/page\.getTextContent\(\)/)
 assert.match(engine,/document\.numPages>maxPages/)
 assert.match(engine,/await existing\.terminate\(\)/)
 assert.match(engine,/isEvalSupported:false/)
 assert.match(engine,/const asset="\/vendor\/ocr"/)
 for(const locale of ["nl:","fr:","en:","de:"])assert.ok(panel.includes(locale),locale)
})

test("local OCR ships pinned worker/WASM/PDF/language assets on same-origin and caches for offline reuse",()=>{
 const build=read("scripts/prepare-local-ocr.mjs")
 const pkg=JSON.parse(read("package.json"))
 const sw=read("public/sw.js")
 const deploy=read(".github/workflows/deploy-main.yml")
 assert.match(build,/tesseract\.js@7\.0\.0/)
 assert.match(build,/tesseract\.js-core@7\.0\.0/)
 assert.match(build,/pdfjs-dist@5\.4\.149/)
 assert.match(build,/4\.0\.0_fast/)
 for(const language of ["nld","fra","eng","deu"])assert.ok(build.includes('"'+language+'"'),language)
 assert.match(build,/\.traineddata\.gz/)
 assert.match(build,/Unexpected asset size/)
 assert.match(build,/Invalid WASM header/)
 assert.match(build,/Invalid gzipped model/)
 assert.match(pkg.scripts["build:cloudflare"],/prepare-local-ocr\.mjs/)
 assert.match(pkg.scripts.prebuild,/prepare-local-ocr\.mjs/)
 assert.match(sw,/LOCAL_OCR_CACHE/)
 assert.match(sw,/url\.pathname\.startsWith\('\/vendor\/ocr\/'\)/)
 assert.match(sw,/cache\.put\(event\.request,response\.clone\(\)\)/)
 assert.doesNotMatch(deploy,/Live Cloudmersive OCR test|api\/diagnostics\/cloudmersive-ocr/)
})
