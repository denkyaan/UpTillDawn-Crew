import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {invoiceCsvHeader} from '../lib/administration/invoice-line-csv.ts'

const drafts=[{id:'10000000-0000-4000-8000-000000000001',label:'Fixture draft A'},
 {id:'10000000-0000-4000-8000-000000000002',label:'Fixture draft B'}]
const csv=invoiceCsvHeader+'\nFixture row,1,7.00,21\n'
const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {useState} from 'react'
  import {createRoot} from 'react-dom/client'
  import InvoiceLineCsvImport from './components/administration/invoice-line-csv-import'
  const originalDrafts=${JSON.stringify(drafts)}
  function Fixture(){
   const [drafts,setDrafts]=useState(originalDrafts)
   return <><button type="button" onClick={()=>setDrafts([originalDrafts[1]])}>Fixture remove first draft</button>
    <InvoiceLineCsvImport locale={new URLSearchParams(location.search).get('locale')} drafts={drafts}/></>
  }
  createRoot(document.querySelector('main')).render(<Fixture/>)
 `},
 jsx:'automatic',bundle:true,write:false,
 plugins:[{name:'invoice-lines-draft-local',setup(b){
  b.onResolve({filter:/^next\/navigation$/},()=>({path:'router',namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function useRouter(){return {refresh(){}}}' }))
 }}],
})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const labels={
 nl:['Regels toevoegen aan concept','Opnieuw proberen met hetzelfde bestand','Het gekozen concept is niet meer beschikbaar.'],
 en:['Add lines to draft','Retry with the same file','The selected draft is no longer available.'],
 fr:['Ajouter les lignes au brouillon','Réessayer avec le même fichier','Le brouillon sélectionné n’est plus disponible.'],
 de:['Positionen ergänzen','Mit derselben Datei erneut versuchen','Der ausgewählte Entwurf ist nicht mehr verfügbar.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[saveLabel,retryLabel,warning]] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844}})
  try{
   const writes=[]
   let lost=false
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==base)return route.abort()
    if(url.pathname!=='/api/administration/finance/invoice-lines/import')return route.continue()
    const form=await new Response(route.request().postDataBuffer(),{headers:route.request().headers()}).formData()
    const row={documentId:form.get('documentId'),requestId:form.get('requestId'),file:await form.get('file').text()}
    writes.push(row)
    if(lost){lost=false;return route.fulfill({status:503,json:{error:'fixture_write_receipt_lost'}})}
    return route.fulfill({status:200,json:{documentId:row.documentId,inserted:writes.length===1?1:0,skipped:writes.length===1?0:1}})
   })
   page.on('dialog',dialog=>dialog.accept())
   const visit=async()=>{await page.goto(base+'/?locale='+locale);await page.locator('select').waitFor()}
   const upload=async()=>{
    await page.locator('select').selectOption(drafts[0].id)
    await page.locator('input[type=file]').setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv)})
    await page.getByText('Fixture row',{exact:true}).waitFor()
   }
   const click=locator=>mobile?locator.tap():locator.click()
   const remove=()=>click(page.getByRole('button',{name:'Fixture remove first draft',exact:true}))
   const save=page.getByRole('button',{name:saveLabel,exact:true})
   await visit();await upload();await remove()
   assert.equal(await save.isDisabled(),true,'removing the selected draft must block import until the operator explicitly chooses another')
   assert.equal(await page.locator('select').inputValue(),'')
   assert.equal(await page.getByText(warning,{exact:false}).count(),1)
   assert.equal(await page.getByText('Fixture row',{exact:true}).count(),1)
   assert.deepEqual(writes,[])
   await page.locator('select').selectOption(drafts[1].id)
   await click(save)
   await page.getByText('Fixture row',{exact:true}).waitFor({state:'hidden'})
   assert.equal(writes.length,1)
   assert.equal(writes[0].documentId,drafts[1].id)
   assert.equal(writes[0].file,csv)

   writes.length=0;lost=true
   await visit();await upload();await click(save)
   const retry=page.getByRole('button',{name:retryLabel,exact:true})
   await retry.waitFor()
   await remove()
   assert.equal(await save.isDisabled(),true)
   assert.equal(await page.locator('select').isDisabled(),true)
   assert.equal(await page.locator('select').inputValue(),drafts[0].id)
   await click(retry)
   await retry.waitFor({state:'hidden'})
   assert.equal(writes.length,2)
   assert.deepEqual(writes[0],writes[1],'a confirmed explicit retry must never retarget the original attempt')
   assert.equal(writes[1].documentId,drafts[0].id)
   assert.notEqual(await page.locator('select').inputValue(),drafts[0].id)
   console.log('PASS disappearing invoice draft requires deliberate replacement; pending import stays pinned',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
