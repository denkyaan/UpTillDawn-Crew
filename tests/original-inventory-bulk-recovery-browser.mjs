import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:
   "import {createRoot} from 'react-dom/client';import {InventoryBulkReceiptForm} from './components/administration/inventory-bulk-receipt-form';"+
   "const query=new URLSearchParams(location.search);window.fixtureReceipts=[];window.fixtureOutcome=query.get('outcome')||'ok';"+
   "const complete=Number(sessionStorage.getItem('receiptCount')||0);const suffix=String(complete+1);"+
   "createRoot(document.querySelector('main')).render(<InventoryBulkReceiptForm request={'request-'+suffix} document='fixture-invoice' locale={query.get('locale')}"+
   "proposals={complete===0?Array.from({length:50},(_,i)=>({line:'line-'+(i+1),item:'item-'+i,itemName:'Fixture item '+(i+1),description:'Invoice item',quantity:1})):["+
   "{line:'line-51',item:'item-50',itemName:'Fixture item 51',description:'Invoice item',quantity:2}]}/>);"},
 bundle:true,jsx:'automatic',write:false,
 plugins:[{name:'mock-synthetic-receipt',setup(builder){
  builder.onResolve({filter:/^@\/lib\/actions\/admin-inventory-batch$/},()=>({path:'test-receipt',namespace:'fixture'}))
  builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:
   "export async function receiveAdminInventoryBatch(previous,data){"+
   "const payload=Object.fromEntries(data);window.fixtureReceipts.push(payload);"+
   "if(data.get('intent')==='check')return {ok:false,code:'not_found',count:0};"+
   "if(window.fixtureOutcome==='ambiguous')return {ok:true,code:null,count:1};"+
   "if(window.fixtureOutcome==='transport')throw Error('Synthetic interrupted connection');"+
   "if(['rejected','denied','invalid'].includes(window.fixtureOutcome))return {ok:false,code:window.fixtureOutcome,count:0};"+
   "const rows=JSON.parse(payload.rows);sessionStorage.setItem('receiptCount','1');return {ok:true,code:null,count:rows.length}}"}))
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
 nl:['Ontvangen regels','Voorstellen vernieuwen','Ontvangst controleren'],
 fr:['Lignes reçues','Actualiser les suggestions','Vérifier la réception'],
 en:['Received lines','Refresh suggestions','Check receipt'],
 de:['Erhaltene Positionen','Vorschläge aktualisieren','Wareneingang prüfen'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const outcomes=await Promise.all(Object.entries(labels).flatMap(([locale,[done,refresh,check]])=>[false,true].map(async mobile=>{
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844}})
  page.setDefaultTimeout(2500)
  try{
   await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
   const open=outcome=>page.goto(base+'/?'+new URLSearchParams({locale,outcome}))
   const confirm=()=>page.getByRole('checkbox').check()
   const post=()=>page.locator('button[type=submit]').filter({hasNotText:check}).click()
   await open('ok')
   await post()
   assert.deepEqual(await page.evaluate(()=>window.fixtureReceipts),[])
   await confirm()
   await post()
   await page.getByText(done+': 50',{exact:true}).waitFor()
   const [first]=await page.evaluate(()=>window.fixtureReceipts)
   assert.equal(JSON.parse(first.rows).length,50)
   const link=page.getByRole('link',{name:refresh,exact:true})
   await link.click()
   await page.getByText('Invoice item → Fixture item 51',{exact:true}).waitFor()
   assert.deepEqual(await page.evaluate(()=>window.fixtureReceipts),[])
   await confirm()
   await post()
   await page.getByText(done+': 1',{exact:true}).waitFor()
   const [second]=await page.evaluate(()=>window.fixtureReceipts)
   assert.deepEqual(JSON.parse(second.rows),[{line:'line-51',item:'item-50',quantity:2}])
   assert.notEqual(first.request,second.request)
   await page.evaluate(()=>sessionStorage.clear())
   await open('ambiguous')
   await confirm()
   await post()
   await page.getByRole('alert').waitFor()
   assert.equal(await link.count(),0)
   assert.equal(await page.getByRole('checkbox').count(),0)
   await page.getByRole('button',{name:check,exact:true}).click()
   await page.getByRole('checkbox').waitFor()
   const [unconfirmed,checked]=await page.evaluate(()=>window.fixtureReceipts)
   assert.equal(checked.intent,'check')
   assert.equal(checked.request,unconfirmed.request)
   await page.evaluate(()=>{window.fixtureOutcome='ok'})
   await confirm()
   await post()
   await page.getByText(done+': 50',{exact:true}).waitFor()
   const [, , replay]=await page.evaluate(()=>window.fixtureReceipts)
   assert.equal(replay.request,unconfirmed.request)
   assert.equal(replay.rows,unconfirmed.rows)
   await page.evaluate(()=>sessionStorage.clear())
   await open('rejected')
   await confirm()
   await post()
   await page.getByRole('alert').waitFor()
   assert.equal(await link.count(),1)
   assert.equal(await page.getByRole('checkbox').count(),0)
   for(const outcome of ['invalid','denied','transport']){
    await open(outcome)
    await confirm()
    await post()
    await page.getByRole('alert').waitFor()
    assert.equal(await link.count(),0)
    assert.equal(await page.getByRole('checkbox').count(),outcome==='transport'?0:1)
    assert.equal(await page.getByRole('button',{name:check,exact:true}).count(),outcome==='transport'?1:0)
   }
   return locale+'/'+(mobile?'mobile':'desktop')
  }finally{await page.close()}
 })))
 console.log('PASS original bulk receipt refresh, exact check/reconfirmation, and rejection:',outcomes.join(', '))
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
