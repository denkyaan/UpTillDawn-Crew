// Exact built Main candidate with synthetic signed roles and loopback RPCs only.
// No credentials, real records, payments or hosted mutations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database))
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161'
const archived='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d',expires=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,user:actor}

const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const authz=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
const event={id:eventId,name:'Synthetic event',status:'draft',start_at:'2034-01-03T19:00:00Z'}
const drinks='84359cfb-67c5-4579-8994-efc8b7b589c8'
const custom='84359cfb-67c5-4579-8994-efc8b7b589c9'
const inactive='84359cfb-67c5-4579-8994-efc8b7b589ca'
const archiveBefore=process.env.UPT_PRICE_ARCHIVE_BEFORE==='1'
const archiveOnly=archiveBefore||process.env.UPT_PRICE_ARCHIVE_ONLY==='1'
const archiveId='84359cfb-67c5-4579-8994-efc8b7b589dd'
const archiveFixture={id:archiveId,event_id:eventId,workplace_id:custom,kind:'technical',is_active:true,title:'Prijslijst · Foxtrot',file_name:'Fictieve prijslijst.txt',storage_path:'synthetic-price-list.txt'}
const confirmOnly=process.env.UPT_PRICE_WORKPLACE_CONFIRMED_ONLY==='1'
const names={nl:'Drank',en:'Drinks',fr:'Boissons',de:'Getränke'}
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'sales-price-workplace-names-routed',
 tracked:['components/sales/sales-report.tsx','components/sales/price-list-files.tsx','components/sales/price-list-save-form.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const only=process.env.UPT_PRICE_WORKPLACE_LOCALE
 if(only)assert.ok(Object.hasOwn(names,only))
 for(const [locale,drinkName] of Object.entries(names)){
  if(only&&only!==locale)continue
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const docs=[],writes=[],attempts=[]
    let releaseSave,failListCheck=false,archiveVisible=true
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
      'access-control-expose-headers':'Content-Range, Retry-After','retry-after':'0'}
    const messages={
     nl:'Opslaan van het document is niet bevestigd.',en:'Document saving could not be confirmed.',
     fr:'L’enregistrement du document n’est pas confirmé.',de:'Das Speichern des Dokuments ist nicht bestätigt.',
    }
    await ctx.route('**/*',async r=>{
     const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
     if(url.origin===origin&&method==='GET'&&!url.pathname.startsWith('/api'))return r.continue()
     if(url.origin===origin&&url.pathname==='/api/migration/actions'&&method==='POST'){
      const action=r.request().headers()['x-uptilldawn-action-hint']
      if(archiveOnly){
       assert.equal(action,'lib/actions/uptilldawn.ts#archiveEventDocument')
       assert.match(r.request().postData()??'',new RegExp(archiveId))
       attempts.push(action)
       return r.fulfill({status:409,json:{code:'event_document_archive_unconfirmed',error:'Archive outcome not confirmed'}})
      }
      const file=action==='lib/actions/uptilldawn.ts#createPriceListDocument'
      assert.ok(file||action==='lib/actions/uptilldawn.ts#createPriceListTextEntry')
      assert.match(r.request().postData()??'',file?/price-fixture\.txt/:/Draft price 123/)
      attempts.push(action)
      if(confirmOnly){
       await new Promise(resolve=>{releaseSave=resolve})
       return r.fulfill({json:{value:["undefined"],refresh:true}})
      }
      return r.fulfill({status:409,json:{code:'document_unconfirmed',error:messages[locale]}})
     }
     if(url.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(!['GET','HEAD'].includes(method)&&!(method==='POST'&&url.pathname.startsWith('/rest/v1/rpc/upt_')&&!url.pathname.match(/create|save|archive|update|delete/)))writes.push([method,key])
     if(key==='event_documents'){
      docs.push([url.searchParams.get('event_id'),url.searchParams.get('workplace_id')])
      if(failListCheck)return r.fulfill({status:503,json:{message:'unconfirmed fixture list'},headers})
      if(archiveOnly&&archiveVisible&&url.searchParams.get('workplace_id')==='in.('+custom+')')
       return r.fulfill({json:[archiveFixture],headers:{...headers,'content-range':'0-0/1'}})
     }
     let data=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?authz:key==='event_members'?[{event_id:eventId}]:
      key==='events'?[event]:key==='workplaces'?[{id:drinks,name:drinkName,is_active:true},
       {id:custom,name:'Foxtrot',is_active:true},{id:inactive,name:'Merch old',is_active:false}]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(data))data=data[0]??null
     return r.fulfill({status:200,json:data,headers:{...headers,...(['event_documents','sales_transactions'].includes(key)?{'content-range':'*/0'}:{})}})
    })
    for(const portal of ['/sales','/portals/administration/sales']){
     const page=await ctx.newPage();page.setDefaultTimeout(7500)
     await evidence?.start(page)
     const base=origin+portal+'?event='+eventId
     const panel=page.locator('[data-tour="price-lists"]')
     const go=async(target)=>{
      await page.goto(target,{waitUntil:'domcontentloaded'})
      await panel.waitFor()
      assert.equal(page.url(),target)
     }
     await go(base)
     await panel.getByRole('heading',{name:drinkName,exact:true}).waitFor()
     assert.equal(await panel.locator('[name=price_list_text]').count(),1)
     assert.equal(await panel.getByRole('heading',{name:'Foxtrot',exact:true}).count(),0)
     assert.equal(await panel.getByRole('heading',{name:'Merch old',exact:true}).count(),0)
     assert.deepEqual(docs.at(-1),['eq.'+eventId,'in.('+drinks+')'])
     await go(base+'&workplace='+custom)
     await panel.getByRole('heading',{name:'Foxtrot',exact:true}).waitFor()
     assert.equal(await panel.locator('[name=price_list_text]').count(),1)
     assert.equal(await panel.getByRole('heading',{name:drinkName,exact:true}).count(),0)
     assert.deepEqual(docs.at(-1),['eq.'+eventId,'in.('+custom+')'])
     if(archiveOnly){
      const files=panel.locator('[data-price-list-files]')
      const archiveButton=files.locator('form').getByRole('button')
      const trigger=target=>mobile?target.tap():target.click()
      const submitArchive=()=>Promise.all([
       page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']?.endsWith('#archiveEventDocument')),
       trigger(archiveButton),
      ])
      await files.getByText(archiveFixture.file_name,{exact:true}).waitFor()
      const before=attempts.length
      await submitArchive()
      if(archiveBefore){
       await files.waitFor({state:'detached',timeout:4500})
       assert.equal(attempts.length,before+1)
       assert.equal(await files.getByRole('alert').count(),0)
       assert.equal(page.url(),base+'&workplace='+custom)
       console.log('REPRO uncertain price archive removes the workspace without local recovery',locale,mobile?'mobile':'desktop',portal)
       await page.close()
       continue
      }
      const notice=files.getByRole('alert')
      await notice.waitFor()
      assert.equal(await archiveButton.isDisabled(),true)
      const retry=files.locator('button[type=button]')
      failListCheck=true
      await trigger(retry)
      await files.getByRole('status').waitFor()
      assert.equal(await archiveButton.isDisabled(),true)
      await files.getByText(archiveFixture.file_name,{exact:true}).waitFor()
      failListCheck=false
      await trigger(retry)
      await archiveButton.and(page.locator('button:not([disabled])')).waitFor()
      assert.equal(attempts.length,before+1,'checking a still-present row is not a second archive')
      await submitArchive()
      await notice.waitFor()
      archiveVisible=false
      await trigger(retry)
      await files.getByText(archiveFixture.file_name,{exact:true}).waitFor({state:'detached'})
      assert.equal(attempts.length,before+2,'only the two explicit archive clicks wrote')
      assert.equal(page.url(),base+'&workplace='+custom)
      assert.ok(writes.every(([method,key])=>method==='POST'&&key==='work-media'),'only signed URL reads bypass the action fixture')
      await evidence?.finish(page)
      console.log('PASS price archive read-before-retry with no replay',locale,mobile?'mobile':'desktop',portal)
      await page.close()
      archiveVisible=true
      continue
     }
     const textField=panel.locator('[name=price_list_text]')
     const submit=panel.locator('form').filter({has:page.locator('[name=price_list_text]')}).getByRole('button')
     await textField.fill('Draft price 123')
     const recheck=panel.locator('[data-price-list-files] button[type=button]')
     const fileField=panel.locator('[name=document]')
     const upload=panel.locator('form').filter({has:page.locator('[name=document]')}).locator('button')
     async function submitFixture(button,action){
      const response=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']?.endsWith('#'+action))
      if(!confirmOnly){
       const [res]=await Promise.all([response,mobile?button.tap():button.click()])
       return res
      }
      try{
       await (mobile?button.tap():button.click())
       await page.waitForFunction(()=>document.querySelector('[data-tour="price-lists"] form[aria-busy="true"]'))
       assert.equal(await button.isDisabled(),true)
       for(let i=0;i<100&&!releaseSave;i++)await new Promise(resolve=>setTimeout(resolve,20))
       assert.equal(typeof releaseSave,'function')
       releaseSave()
       releaseSave=null
       return await response
      }catch(error){releaseSave?.();await response.catch(()=>null);throw error}
     }
     const attempt=await submitFixture(submit,'createPriceListTextEntry')
     assert.equal(attempt.status(),confirmOnly?200:409)
     if(!confirmOnly){
      await panel.getByRole('alert').filter({hasText:messages[locale]}).waitFor({timeout:2200})
      assert.equal(await textField.inputValue(),'Draft price 123')
      assert.equal(await submit.isDisabled(),true)
      const before=attempts.length
      failListCheck=true
      await recheck.waitFor()
      await (mobile?recheck.tap():recheck.click())
      await panel.locator('[data-price-list-files]').getByRole('status').waitFor()
      assert.equal(await submit.isDisabled(),true,'a failed recheck cannot release the save')
      failListCheck=false
      await(mobile?recheck.tap():recheck.click())
      await page.waitForFunction(()=>!document.querySelector('[data-tour="price-lists"] form')?.querySelector('fieldset')?.disabled)
      assert.equal(await textField.inputValue(),'Draft price 123')
      assert.equal(attempts.length,before,'recheck must be read-only and preserve the draft')
      assert.equal(page.url(),base+'&workplace='+custom)
     }else{
      await page.waitForFunction(()=>document.querySelector('[name=price_list_text]')?.value==='')
      await textField.waitFor()
      assert.equal(await panel.getByRole('alert').filter({hasText:messages[locale]}).count(),0)
     }
     await fileField.setInputFiles({name:'price-fixture.txt',mimeType:'text/plain',buffer:Buffer.from('Fictitious file')})
     const fileAttempt=await submitFixture(upload,'createPriceListDocument')
     assert.equal(fileAttempt.status(),confirmOnly?200:409)
     if(!confirmOnly){
      await panel.locator('form').filter({has:page.locator('[name=document]')}).getByRole('alert').filter({hasText:messages[locale]}).waitFor()
      assert.equal(await fileField.evaluate(input=>input.files[0]?.name),'price-fixture.txt')
      assert.equal(await upload.isDisabled(),true)
      const before=attempts.length
      await (mobile?recheck.tap():recheck.click())
      await page.waitForFunction(()=>!document.querySelector('[data-tour="price-lists"] [name=document]')?.closest('fieldset')?.disabled)
      assert.equal(await fileField.evaluate(input=>input.files[0]?.name),'price-fixture.txt')
      assert.equal(attempts.length,before,'examining the list never retries the upload')
     }else{
      await page.waitForFunction(()=>document.querySelector('[data-tour="price-lists"] [name=document]')?.files.length===0)
      assert.equal(await panel.getByRole('alert').filter({hasText:messages[locale]}).count(),0)
     }
     assert.equal(attempts.length,portal==='/sales'?2:4)
     assert.equal(page.url(),base+'&workplace='+custom)
     console.log(confirmOnly?'PASS confirmed price-list text and file clear once without changing route':'PASS price-list text and file uncertainty stays in form, same route and draft',locale,mobile?'mobile':'desktop',portal)
     const before=docs.length
     await go(base+'&workplace='+inactive)
     assert.equal(await panel.locator('[name=price_list_text]').count(),0)
     // A confirmed save invalidates the previous list. Its late refresh may arrive
     // during navigation; the inactive workplace itself must never be queried.
     if(!confirmOnly)assert.equal(docs.length,before)
     else assert.ok(docs.slice(before).every(query=>
      query[0]==='eq.'+eventId&&query[1]==='in.('+custom+')'))
     assert.deepEqual(writes,[])
     await evidence?.finish(page)
     console.log('PASS price lists for localized Drinks and selected custom active workplaces',locale,mobile?'mobile':'desktop',portal)
     await page.close()
    }
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
