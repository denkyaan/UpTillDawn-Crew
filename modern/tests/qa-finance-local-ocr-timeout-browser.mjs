import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const previousEventId='79aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const clipboardBefore=process.env.UPT_OCR_CLIPBOARD_BEFORE==='1'
const clipboardCopy={
 nl:['Kopieer tekst','Gekopieerd','Kopiëren lukte niet. Selecteer de tekst en kopieer die handmatig.'],
 fr:['Copier le texte','Copié','La copie a échoué. Sélectionnez le texte et copiez-le manuellement.'],
 en:['Copy text','Copied','Could not copy. Select the text and copy it manually.'],
 de:['Text kopieren','Kopiert','Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn manuell.'],
}
const labels={
 nl:['Factuur of bon lezen · lokaal op je toestel','Document lokaal lezen','Lokaal lezen duurde te lang.'],
 fr:['Lire une facture ou un reçu · sur cet appareil','Lire localement','Délai de lecture dépassé.'],
 en:['Read invoice or receipt · on this device','Read document locally','Reading timed out.'],
 de:['Rechnung oder Beleg lesen · auf diesem Gerät','Dokument lokal lesen','Zeitlimit beim Lesen erreicht.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[title,label,timeout]] of Object.entries(labels))for(const mobile of clipboardBefore?[false]:[false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let changes=0,unexpected=0
   await page.addInitScript(()=>{
    const timer=window.setTimeout.bind(window)
    window.setTimeout=(callback,delay,...args)=>timer(callback,delay===180_000?330:delay,...args)
    window.ocrClipboardCalls=0
    window.ocrClipboardAllowed=false
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{
     window.ocrClipboardCalls++
     if(!window.ocrClipboardAllowed)throw new DOMException('Denied in fixture','NotAllowedError')
     window.ocrCopiedText=text
    }}})
    window.ocrWorkerRuns=0
    window.ocrStoppedWorkers=0
    window.Tesseract={createWorker:async()=>{
     const first=++window.ocrWorkerRuns===1
     return {
      recognize:async()=>first?new Promise(resolve=>{window.finishOldOcr=()=>{
       resolve({data:{text:'Late result must be ignored',confidence:80}})
      }}):{data:{text:'Synthetic locally read invoice text',confidence:94}},
      terminate:async()=>{window.ocrStoppedWorkers++},
     }
    }}
   })
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&loc.pathname==='/vendor/ocr/pdf.min.mjs')return r.fulfill({contentType:'application/javascript',body:`
     export const GlobalWorkerOptions={}
     export const getDocument=()=>({
      promise:Promise.resolve({
       numPages:1,
       getPage:async()=>({
        getTextContent:async()=>({items:window.ocrScanPdf?[]:[{str:'Synthetic selectable PDF text needs no image OCR worker.'}]}),
        getViewport:({scale})=>({width:(window.ocrWidePdf?12000:200)*scale,height:(window.ocrWidePdf?8000:120)*scale}),
        render:({canvas})=>{window.ocrPdfCanvas=canvas;window.ocrRenderedDimensions=[canvas.width,canvas.height];return {promise:Promise.resolve()}},
       }),
       destroy:async()=>{window.ocrClosedPdf=(window.ocrClosedPdf||0)+1},
      }),
      destroy:async()=>{},
     })
    `})
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
     const key=r.request().postDataJSON().id
     return r.fulfill({json:{value:key==='external-services-view'?{access:{ok:false},lookup:{available:false,rows:[]},events:null,oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}}:[]}})
    }
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/')))){changes++}
    if(loc.origin!==database){if(loc.origin!==origin)unexpected++;return r.fulfill({status:404,json:{}})}
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event,{...event,id:previousEventId,name:'Fictief vorig evenement'}]:
     key==='upt_administration_finance_summary'?{documents:'0',drafts:'0',paid_cents:'0',outstanding_cents:'0',overdue_cents:'0',overdue_1_30:'0',overdue_31_60:'0',overdue_61_plus:'0'}:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':Array.isArray(json)&&json.length?'0-'+(json.length-1)+'/'+json.length:'*/0','access-control-expose-headers':'Content-Range'}})
   })




   for(const path of ['/admin/management/finance','/portals/administration/finance']){
    const target=origin+path
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const section=page.getByRole('region',{name:title,exact:true})
    const start=section.getByRole('button',{name:label,exact:true})
    const file=section.locator('input[type="file"]')
    const tap=target=>mobile?target.tap({timeout:15000}):target.click({timeout:15000})
    const buffer=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])
    await file.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer},{timeout:10000}).catch(async err=>{console.error(path,(await page.locator('main').last().innerText()).slice(0,2000));throw err})
    await tap(start)
    await section.getByRole('alert').filter({hasText:timeout}).waitFor({timeout:15000})
    assert.equal(await page.evaluate(()=>window.ocrStoppedWorkers),1)
    assert.match(await file.inputValue(),/fixture\.png$/)
    await page.evaluate(()=>window.finishOldOcr())
    await tap(start)
    await section.locator('textarea[readonly]').waitFor({timeout:15000})
    assert.equal(await section.locator('textarea[readonly]').inputValue(),'Synthetic locally read invoice text')
    assert.equal(await section.getByRole('alert').count(),0)
    assert.equal(await page.evaluate(()=>window.ocrStoppedWorkers),2)
    const [copy,copied,copyFailed]=clipboardCopy[locale]
    const copyButton=section.getByRole('button',{name:copy,exact:true})
    await tap(copyButton)
    await page.waitForFunction(()=>window.ocrClipboardCalls===1)
    if(clipboardBefore){
     assert.equal(await section.getByText(copyFailed,{exact:true}).count(),0)
     assert.equal(await section.getByRole('button',{name:copied,exact:true}).count(),0)
     console.log('Reproduced prior silent clipboard denial',path,locale)
     continue
    }
    await section.getByText(copyFailed,{exact:true}).waitFor()
    const result=section.locator('textarea[readonly]')
    assert.deepEqual(await result.evaluate(node=>[node.selectionStart,node.selectionEnd]),[0,'Synthetic locally read invoice text'.length])
    await page.evaluate(()=>{window.ocrClipboardAllowed=true})
    await tap(copyButton)
    await section.getByRole('button',{name:copied,exact:true}).waitFor()
    assert.equal(await page.evaluate(()=>window.ocrCopiedText),'Synthetic locally read invoice text')
    assert.equal(await section.getByText(copyFailed,{exact:true}).count(),0)
    await file.setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nfixture')})
    await tap(start)
    await section.locator('textarea[readonly]').waitFor({timeout:15000})
    assert.equal(await section.locator('textarea[readonly]').inputValue(),'Synthetic selectable PDF text needs no image OCR worker.')
    assert.deepEqual(await page.evaluate(()=>[window.ocrWorkerRuns,window.ocrClosedPdf]),[2,1])
    await page.evaluate(()=>{window.ocrScanPdf=true;window.ocrWidePdf=true})
    await file.setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nfixture')})
    await tap(start)
    await section.locator('textarea[readonly]').waitFor({timeout:15000})
    assert.equal(await section.locator('textarea[readonly]').inputValue(),'Synthetic locally read invoice text')
    assert.deepEqual(await page.evaluate(()=>[window.ocrWorkerRuns,window.ocrStoppedWorkers,window.ocrClosedPdf,window.ocrPdfCanvas.width,window.ocrPdfCanvas.height]),[3,3,2,0,0])
    const [width,height]=await page.evaluate(()=>window.ocrRenderedDimensions)
    assert.ok(width*height<=2_800_000&&width<=4096&&height<=4096)
    assert.equal(page.url(),target)
    assert.equal(changes+unexpected,0,'The local file must never be uploaded or sent to external OCR')
    console.log('PASS local OCR timeout recovery and same-file retry',path,locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
