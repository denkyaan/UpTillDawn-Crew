import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from 'playwright'
import {decode} from '../../lib/migration/wire.ts'
import {inventoryBatchRowRequest} from '../../lib/administration/inventory-batch-outcome.ts'
import {megaPeopleResponse} from '../src/api/native-mega-people-actions.ts'

const purchaseOnly=process.env.UPT_INVENTORY_PURCHASE_CONFIRMATION_ONLY==='1'
const linePaging=process.env.UPT_INVENTORY_LINE_PAGING_ONLY==='1'
const beforePaging=process.env.UPT_INVENTORY_LINE_PAGING_BEFORE==='1'
const port=linePaging?55469:purchaseOnly?55468:55463, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`
const [actorId,eventId,doc,lineA,lineB,itemA,itemB]=[1,2,3,4,5,6,7].map(id)
const route='/portals/administration/modules/inventory?event='+eventId
const action='lib/actions/admin-inventory-batch.ts#receiveAdminInventoryBatch'
const purchase='components/administration/inventory-receipts.tsx#receive'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const to64=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:to64({alg:'HS256'})+'.'+to64({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const lines=[{id:lineA,document_id:doc,description:'Fixture cola',quantity:2},{id:lineB,document_id:doc,description:'Fixture water',quantity:3}]
const olderLine={...lines[1],id:id(999),description:'Fixture later invoice line'}
const manyLines=[...Array.from({length:500},(_,n)=>({id:id(100+n),document_id:doc,description:'Fixture earlier line '+n,quantity:1})),olderLine]
const stock=[{id:itemA,event_id:eventId,name:'Fixture cola',is_active:true,available_quantity:0,missing_quantity:0,damaged_quantity:0},{id:itemB,event_id:eventId,name:'Fixture water',is_active:true,available_quantity:0,missing_quantity:0,damaged_quantity:0}]
const invoice={id:doc,document_number:'BULK-A',event_id:eventId,kind:'purchase_invoice',status:'approved'}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const labels={
 nl:['Alle voorgestelde materialen ontvangen','De voorraadboeking is niet bevestigd. Controleer eerst of deze ontvangst al geboekt is.','Ontvangst controleren','Ontvangen regels: 2','Bevestig dezelfde ontvangst opnieuw'],
 en:['Receive all suggested items','The stock update is unconfirmed. First check whether this receipt was already posted.','Check receipt','Received lines: 2','Reconfirm the same receipt'],
 fr:['Réceptionner tous les articles proposés','La mise à jour du stock n’est pas confirmée. Vérifiez d’abord si cette réception a été enregistrée.','Vérifier la réception','Lignes reçues: 2','Reconfirmer la même réception'],
 de:['Alle vorgeschlagenen Artikel übernehmen','Die Bestandsbuchung ist nicht bestätigt. Prüfe zuerst, ob dieser Wareneingang bereits gebucht wurde.','Wareneingang prüfen','Erhaltene Positionen: 2','Denselben Wareneingang erneut bestätigen'],
}
const manualReadLabels={
 nl:['Aankoopgegevens konden niet worden geladen.','Ontvangsten konden niet worden gecontroleerd.','Opnieuw proberen','Ontvangst boeken'],
 en:['Unable to load purchase records.','Unable to verify receipts.','Try again','Record receipt'],
 fr:['Impossible de charger les achats.','Impossible de vérifier les réceptions.','Réessayer','Enregistrer la réception'],
 de:['Einkäufe konnten nicht geladen werden.','Wareneingänge konnten nicht geprüft werden.','Erneut versuchen','Eingang buchen'],
}
const purchaseLabels={
 nl:['De voorraadboeking is niet bevestigd. Controleer de inventaris vóór je opnieuw probeert.','Bevestig dezelfde ontvangst opnieuw','Volledig ontvangen.'],
 fr:['La réception n’est pas confirmée. Vérifiez le stock avant de réessayer.','Reconfirmer la même réception','Réception complète.'],
 en:['The receipt is unconfirmed. Check inventory before trying again.','Reconfirm the same receipt','Fully received.'],
 de:['Der Eingang ist nicht bestätigt. Prüfe den Bestand, bevor du es erneut versuchst.','Denselben Wareneingang erneut bestätigen','Vollständig erhalten.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[send,unknown,check,received,retry]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+to64(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let stage='post',manualRead='',stalls=0,writes=0,reads=0,committed=[],original=null,brokenTail=true,tailReads=0,bulkTailReads=0
   let purchaseCalls=0,purchaseArgs=null
   const pending=[]
   const missingFirst=locale==='en'||locale==='de'
   const authz=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
   const db={
    auth:{getUser:async()=>({data:{user:actor},error:null})},
    rpc(name,args){
     if(name==='upt_receive_invoice_inventory')return {retry(retry){
      assert.equal(retry,false)
      return {abortSignal:async signal=>{
       assert.equal(signal.aborted,false)
       assert.equal(args.p_line,lineA)
       assert.equal(args.p_item,itemA)
       assert.equal(args.p_quantity,2)
       purchaseCalls++
       if(purchaseCalls===1){
        purchaseArgs=args
        committed=[{request_id:args.p_request,line_id:lineA,item_id:itemA,quantity:2,received_by:actorId}]
        return {data:null,error:null}
       }
       assert.deepEqual(args,purchaseArgs)
       return {data:false,error:null}
      }}
     }}
     return (async()=>{
     if(name==='upt_current_session_context')return {data:[profile],error:null}
     if(name==='upt_can_manage_administration'||name==='upt_is_admin')return {data:true,error:null}
     assert.equal(name,'upt_admin_receive_inventory_batch')
     if(original)assert.deepEqual(args,original)
     else original=args
     assert.equal(args.p_document,doc)
     assert.equal(args.p_rows.length,2)
     writes++
     if(missingFirst&&writes===1)return {data:null,error:{code:'504'}}
     if(!committed.length)committed=args.p_rows.map(row=>({request_id:inventoryBatchRowRequest(args.p_request,row.line,row.item),line_id:row.line,item_id:row.item,quantity:row.quantity,received_by:actorId}))
     return {data:2,error:null}
     })()
    },
    from(table){
     const conditions=[]
     const query={
      select(){return query},eq(...condition){conditions.push(condition);return query},in(...condition){conditions.push(condition);return query},
      then(done){
       if(table==='admin_financial_lines'){
        assert.deepEqual(conditions,[['document_id',doc],['id',[lineA,lineB]]])
        return done({data:lines,error:null})
       }
       assert.equal(table,'admin_inventory_receipts')
       reads++
       const ids=original.p_rows.map(row=>inventoryBatchRowRequest(original.p_request,row.line,row.item))
       assert.deepEqual(conditions,[['received_by',actorId],['request_id',ids]])
       return done({data:stage==='partial'?committed.slice(0,1):committed,error:null})
      },
     }
     return query
    },
   }
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
   const isManualRead=req=>{
    const url=new URL(req.url()),key=url.pathname.split('/').at(-1),select=url.searchParams.get('select')
    return url.origin===database&&req.method()==='GET'&&(
     manualRead==='lines'&&key==='admin_financial_lines'&&select==='id,document_id,description,quantity'&&url.searchParams.get('order')==='id.asc'||
     manualRead==='history'&&key==='admin_inventory_receipts'&&select==='request_id,line_id,quantity'&&url.searchParams.get('order')==='request_id.asc')
   }
   await context.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),method=req.method(),key=url.pathname.split('/').at(-1)
    if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
    if(purchaseOnly&&url.origin===origin&&url.pathname==='/api/migration/actions'&&req.headers()['x-uptilldawn-action-hint']===purchase){
     const source={headers:{origin,'sec-fetch-site':'same-origin','content-type':req.headers()['content-type'],'accept-language':locale},method:'POST',body:req.postDataBuffer()}
     const response=await finalAdminDetailsResponse(new Request(req.url(),source),db,purchase)
     assert.equal(response.status,purchaseCalls===1?409:200)
     return r.fulfill({status:response.status,body:await response.text(),contentType:'application/json'})
    }
    if(url.origin===origin&&url.pathname==='/api/migration/actions'&&req.headers()['x-uptilldawn-action-hint']===action){
     const source={headers:{origin,'sec-fetch-site':'same-origin','content-type':req.headers()['content-type']},method:'POST',body:req.postDataBuffer()}
     const body=await new Request(req.url(),source).formData()
     const [,fields]=decode(JSON.parse(body.get('_args')),body)
     const write=fields.get('intent')!=='check'
     const response=await megaPeopleResponse(new Request(req.url(),source),db,action)
     assert.equal(response.status,200)
     if(write&&writes===1&&!missingFirst)return r.abort('failed')
     return r.fulfill({status:response.status,body:await response.text(),contentType:'application/json'})
    }
    if(url.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(linePaging&&key==='admin_financial_lines'){
     const offset=Number(url.searchParams.get('offset')||0)
     const limit=Number(url.searchParams.get('limit'))
     assert.equal(limit,500)
     const order=url.searchParams.get('order')
     assert.ok(['id.asc','document_id.asc,id.asc'].includes(order))
     if(offset>0){
      assert.equal(offset,500)
      if(order==='id.asc')tailReads++
      else bulkTailReads++
      if(brokenTail)return r.fulfill({status:503,headers,json:{message:'unavailable'}})
     }
     const data=manyLines.slice(offset,offset+limit)
     return r.fulfill({status:200,json:data,headers:{...headers,'content-range':`${offset}-${offset+data.length-1}/${manyLines.length}`}})
    }
    if(isManualRead(req)){
     assert.equal(method,'GET')
     stalls++
     console.log("Simulated pending individual inventory read",manualRead,locale,mobile?"mobile":"desktop")
     return new Promise(resolve=>pending.push(async()=>{await r.abort().catch(()=>{});resolve()}))
    }
    const data=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_my_portal_assignments'?authz:key==='events'?[{id:eventId,name:'Fixture concert',status:'draft',start_at:'2034-01-01T19:00:00Z'}]:
     key==='admin_financial_documents'?[invoice]:key==='admin_financial_lines'?lines:key==='inventory_items'?
      (linePaging?[...stock,{...stock[0],id:id(47),name:olderLine.description}]:stock):
     key==='admin_inventory_receipts'&&(writes>1||purchaseCalls>1)?committed:[]
    const single=(req.headers().accept||'').includes('application/vnd.pgrst.object')
    return r.fulfill({status:200,json:single&&Array.isArray(data)?data[0]??null:data,
     headers:Array.isArray(data)?{...headers,'content-range':data.length?`0-${data.length-1}/${data.length}`:'*/0'}:headers})
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   const tap=target=>mobile?target.tap():target.click()
   const [loadError,historyError,readRetry,recordReceipt]=manualReadLabels[locale]
   const manual=page.locator('#inventory-receipts')
   const bulk=page.locator('#inventory-bulk-receipts')
   const manualForm=manual.getByRole('button',{name:recordReceipt,exact:true})
   if(linePaging){
    await page.goto(origin+route,{waitUntil:'domcontentloaded'})
    const summary=manual.locator('summary').filter({hasText:/^BULK-A$/})
    if(beforePaging){
     await tap(summary)
     await manual.getByText('Fixture earlier line 0 · 1',{exact:true}).waitFor()
     assert.equal(await manual.getByText('Fixture later invoice line · 3',{exact:true}).count(),0)
     assert.equal(await manualForm.count(),500)
     assert.equal(tailReads,0)
     console.log('REPRO manual receiving offers a partial invoice without its later line',locale,mobile?'mobile':'desktop')
     continue
    }
    await manual.getByRole('alert').getByText(loadError,{exact:true}).waitFor()
    assert.equal(tailReads,1)
    assert.equal(await summary.count(),0)
    assert.equal(await manualForm.count(),0)
    await bulk.getByRole('alert').waitFor()
    assert.equal(await bulk.locator('summary').count(),0)
    assert.equal(bulkTailReads,1)
    brokenTail=false
    await tap(manual.getByRole('link',{name:readRetry,exact:true}))
    await tap(summary)
    await manual.getByText('Fixture later invoice line · 3',{exact:true}).waitFor()
    assert.equal(await manualForm.count(),501)
    assert.equal(await manual.locator('input[name=quantity]').last().getAttribute('max'),'3')
    assert.equal(tailReads,2)
    await tap(bulk.locator('summary').filter({hasText:'BULK-A'}))
    await bulk.getByText('Fixture later invoice line',{exact:false}).first().waitFor()
    assert.equal(bulkTailReads,2)
    assert.equal(writes+purchaseCalls,0)
    assert.equal(page.url(),origin+route)
    console.log('PASS full manual and bulk invoice receiving after a second-page failure',locale,mobile?'mobile':'desktop')
    continue
   }
   if(purchaseOnly){
    const [notConfirmed,reconfirm,completed]=purchaseLabels[locale]
    await page.goto(origin+route,{waitUntil:'domcontentloaded'})
    const summary=manual.locator('summary').filter({hasText:/^BULK-A$/})
    await tap(summary)
    const form=manual.locator('form').first()
    const quantity=form.locator('input[name=quantity]')
    const rejection={
     nl:'Ontvangst geweigerd. Controleer de factuur en het resterende aantal.',
     fr:'Réception refusée. Vérifiez la facture et la quantité restante.',
     en:'Receipt declined. Check the invoice and remaining quantity.',
     de:'Eingang abgelehnt. Prüfe die Rechnung und die Restmenge.',
    }[locale]
    await quantity.fill('2e0')
    await tap(manualForm.first())
    await form.getByRole('alert').getByText(rejection,{exact:true}).waitFor()
    assert.equal(purchaseCalls,0)
    assert.equal(await quantity.isEnabled(),true)
    await quantity.fill('2')
    await tap(manualForm.first())
    await form.getByRole('alert').getByText(notConfirmed,{exact:true}).waitFor()
    assert.equal(await form.locator('input[name=quantity]').inputValue(),'2')
    assert.equal(await form.locator('input[name=quantity]').isDisabled(),true)
    assert.equal(await manual.getByText(completed,{exact:true}).count(),0)
    assert.equal(page.url(),origin+route)
    assert.equal(purchaseCalls,1)
    await tap(form.getByRole('button',{name:reconfirm,exact:true}))
    // Wait for that line to refresh. Its receipt was committed exactly once.
    await manual.getByText(completed,{exact:true}).waitFor({state:'attached'})
    assert.equal(purchaseCalls,2)
    assert.equal(committed.length,1)
    assert.equal(page.url(),origin+route)
    console.log('PASS individual inventory confirmation without duplicate stock',locale,mobile?'mobile':'desktop')
    continue
   }
   for(const kind of ['lines','history']){
    manualRead=kind
    const before=stalls
    const request=page.waitForRequest(isManualRead,{timeout:15000})
    await page.goto(origin+route,{waitUntil:'domcontentloaded'})
    await request
    await manual.getByRole('alert').filter({hasText:kind==='lines'?loadError:historyError}).waitFor({timeout:6000})
    assert.equal(stalls,before+1)
    assert.equal(await manualForm.count(),0)
    await bulk.locator('summary').filter({hasText:'BULK-A'}).waitFor()
    if(kind==='history'){
     await tap(manual.locator('summary').filter({hasText:/^BULK-A$/}))
     await manual.getByText('Fixture cola · 2',{exact:true}).waitFor()
    }
    manualRead=''
    await tap(manual.getByRole('link',{name:readRetry,exact:true}))
    await manual.locator('summary').filter({hasText:/^BULK-A$/}).waitFor()
    await Promise.all(pending.splice(0).map(stop=>stop()))
    await tap(manual.locator('summary').filter({hasText:/^BULK-A$/}))
    await manualForm.first().waitFor()
    assert.equal(await manual.getByRole('alert').count(),0)
    assert.equal(page.url(),origin+route)
    assert.equal(writes,0)
   }
   console.log('PASS individual inventory read recovery',locale,mobile?'mobile':'desktop')
   await tap(page.locator('summary').filter({hasText:/^.+: BULK-A/}))
   const form=page.locator('[data-bulk-inventory-receipt]')
   await tap(form.getByRole('checkbox'))
   await tap(form.getByRole('button',{name:send,exact:true}))
   await form.getByText(unknown,{exact:true}).waitFor()
   assert.equal(await form.getByRole('button',{name:send,exact:true}).count(),0)
   assert.equal(writes,1)
   if(!missingFirst){
    stage='partial'
    await tap(form.getByRole('button',{name:check,exact:true}))
    await page.locator('[data-bulk-inventory-receipt] button[name=intent]:not([disabled])').waitFor()
    assert.equal(reads,1);assert.equal(writes,1)
    assert.equal(await form.getByText(received,{exact:true}).count(),0)
    stage='complete'
    await tap(form.getByRole('button',{name:check,exact:true}))
    await form.getByText(received,{exact:true}).waitFor()
    assert.equal(reads,2);assert.equal(writes,1)
   }else{
    await tap(form.getByRole('button',{name:check,exact:true}))
    const same=form.getByRole('button',{name:retry,exact:true})
    await same.waitFor()
    assert.equal(writes,1);assert.equal(reads,1)
    await tap(form.getByRole('checkbox'))
    await tap(same)
    // An ordinary confirmed write refreshes the inventory and consumes the proposal.
    await form.waitFor({state:'detached'})
    assert.equal(writes,2)
   }
   assert.equal(committed.length,2)
   assert.equal(page.url(),origin+route)
   console.log(JSON.stringify({locale,mobile,missingFirst,writes,reads,localized:true,bookedRows:committed.length}))
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
