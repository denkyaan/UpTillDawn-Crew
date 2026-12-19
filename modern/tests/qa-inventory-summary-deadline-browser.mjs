// Isolated Main with synthetic database responses and no write operations.
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
const origin='http://127.0.0.1:'+(process.env.UPT_INVENTORY_LABELS_ONLY==='1'?'55324':process.env.UPT_INVENTORY_DETAILS_ONLY==='1'?'55323':process.env.UPT_INVENTORY_SCOPE_ONLY==='1'?'55322':'55320')
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(Number(new URL(origin).port),'127.0.0.1',r))
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'inventory-summary-deadline-routed',
 tracked:['app/(app)/portals/administration/modules/[slug]/page.tsx'],
}):null
const baseline=process.env.UPT_INVENTORY_SUMMARY_BEFORE==='1'
const scopeOnly=process.env.UPT_INVENTORY_SCOPE_ONLY==='1'
const detailsOnly=process.env.UPT_INVENTORY_DETAILS_ONLY==='1'
const labelsOnly=process.env.UPT_INVENTORY_LABELS_ONLY==='1'
const words={
 nl:['Afwijkingstotalen zijn tijdelijk niet beschikbaar.','Opnieuw proberen','Volgende'],
 fr:['Les totaux des écarts sont temporairement indisponibles.','Réessayer','Suivante'],
 en:['Discrepancy totals are temporarily unavailable.','Try again','Next'],
 de:['Abweichungssummen sind vorübergehend nicht verfügbar.','Erneut versuchen','Weiter'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[missing,retry,next]] of Object.entries(words)){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   let release=()=>{}
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    const selected={id:eventId,name:'Fixture active event'}
    let writes=0,mode='stalled',started=0,details=0,catalogueReads=0,scopedReads=0,labelsReads=0
    await ctx.route('**/*',async r=>{
     const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
     if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
     if(url.origin!==database){if(method==='POST')writes++;return r.fulfill({status:404,json:{}})}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     let json=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]
     if(key==='events'){
      json=[selected]
      if(url.searchParams.get('id')?.startsWith('in.')){
       labelsReads++
       if(mode==='details-labels-stalled')return
       if(mode==='details-labels-invalid')return r.fulfill({json:[null,{id:eventId,name:'Unconfirmed fixture event'}],headers})
      }
      if(url.searchParams.get('id')==='eq.'+eventId&&url.searchParams.get('select')==='id,name'){
       scopedReads++
       if(mode==='scope-both-stalled')return
      }
      if((r.request().headers().prefer||'').includes('count=exact')){
       catalogueReads++
       if(mode==='scope-catalogue-stalled'||mode==='scope-both-stalled')return
       return r.fulfill({status:200,json,headers:{...headers,'content-range':'0-0/1','access-control-expose-headers':'Content-Range'}})
      }
     }
     if(key==='upt_administration_inventory_discrepancy_summary'){
      assert.equal(url.searchParams.get('p_event'),eventId)
      started++
      if(mode==='stalled'){
       await new Promise(resolve=>{release=resolve})
       return r.abort().catch(()=>{})
      }
      if(mode==='failed')return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      const total=mode==='boundary'?100:101
      json={total_items:String(total),groups:[{event_id:eventId,event_name:selected.name,items:String(total),missing:'3',damaged:'1'}]}
     }
     if(key==='inventory_items'&&url.searchParams.get('select')?.startsWith('id,name,missing_quantity')){
      assert.equal(url.searchParams.get('event_id'),'eq.'+eventId)
      details++
      if(mode==='details-stalled')return
      if(mode==='details-invalid')return r.fulfill({json:[{id:'inventory-unknown-row',name:'Fixture broken item',damaged_quantity:0,event_id:eventId}],headers})
      const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||100)
      const total=mode==='failed'?100:101
      json=Array.from({length:total},(_,i)=>({id:'inventory-fixture-'+i,name:'Fixture material '+(i+1),missing_quantity:0,damaged_quantity:0,event_id:eventId})).slice(offset,offset+limit)
     }
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    await page.clock.install()
    const touch=l=>mobile?l.tap():l.click()
    for(const path of ['/admin/management/inventory','/portals/administration/modules/inventory']){
     const url=origin+path+'?event='+eventId
     if(labelsOnly){
      mode='details-labels-invalid';details=0;labelsReads=0
      await evidence?.start(page)
      await page.goto(url,{waitUntil:'domcontentloaded'})
      const records=page.locator('#administration-live-records')
      await records.getByText('Fixture material 1',{exact:false}).first().waitFor({timeout:5_000})
      assert.equal(labelsReads,1)
      assert.ok(await records.getByText('Fixture active event',{exact:false}).count()>0)
      assert.equal(await records.getByText('Unconfirmed fixture event',{exact:false}).count(),0)
      assert.equal(page.url(),url)
      assert.equal(writes,0)
      await evidence?.finish(page)
      console.log('PASS invalid supplemental event labels do not erase the confirmed material list',path,locale,mobile?'mobile':'desktop')
      continue
     }
     if(detailsOnly){
      await evidence?.start(page)
      const records=page.locator('#administration-live-records')
      const first=records.getByText('Fixture material 1',{exact:false}).first()
      const warning=records.locator('[data-inventory-records-unavailable]')
      for(const problem of ['details-stalled','details-invalid','details-labels-stalled']){
       mode=problem;details=0;labelsReads=0
       await page.goto(url,{waitUntil:'domcontentloaded'})
       for(let i=0;i<60&&details===0;i++)await new Promise(r=>setTimeout(r,50))
       assert.equal(details,1)
       if(problem==='details-labels-stalled'){
        for(let i=0;i<60&&labelsReads===0;i++)await new Promise(r=>setTimeout(r,50))
        assert.equal(labelsReads,1)
        await page.clock.fastForward(3_200)
        await first.waitFor({timeout:5_000})
        assert.equal(await warning.count(),0)
        continue
       }
       if(problem==='details-stalled')await page.clock.fastForward(6_600)
       await warning.getByRole('alert').waitFor({timeout:5_000})
       assert.equal(await records.getByText('Fixture broken item',{exact:false}).count(),0)
       assert.equal(await first.count(),0)
       assert.equal(page.url(),url)
       mode='recovered'
       await touch(warning.getByRole('link',{name:retry,exact:true}))
       await first.waitFor()
       await warning.waitFor({state:'hidden'})
       assert.equal(page.url(),url)
       assert.equal(writes,0)
      }
      await evidence?.finish(page)
      console.log('PASS stalled or invalid material lists and optional labels recover safely',path,locale,mobile?'mobile':'desktop')
      continue
     }
     if(scopeOnly){
      mode='scope-catalogue-stalled';catalogueReads=0;scopedReads=0;details=0
      await evidence?.start(page)
      await page.goto(url,{waitUntil:'domcontentloaded'})
      for(let i=0;i<60&&catalogueReads===0;i++)await new Promise(r=>setTimeout(r,50))
      assert.equal(catalogueReads,1)
      await page.clock.fastForward(5_500)
      const section=page.locator('section').filter({has:page.getByRole('heading',{name:({
       nl:'Filter op evenement',fr:'Filtrer par événement',en:'Filter by event',de:'Nach Veranstaltung filtern',
      })[locale],exact:true})})
      const outage=section.getByRole('alert')
      await outage.waitFor({timeout:5_000})
      await page.locator('#administration-live-records').getByText('Fixture material 1',{exact:false}).first().waitFor()
      assert.equal(catalogueReads,1)
      assert.equal(scopedReads,1)
      assert.equal(details,1)
      assert.equal(page.url(),url)
      mode='recovered'
      const retryControl=section.getByRole('link',{name:retry,exact:true})
      await touch(retryControl)
      await section.getByRole('link',{name:'Fixture active event',exact:true}).waitFor()
      await outage.waitFor({state:'hidden'})
      assert.equal(page.url(),url)
      assert.equal(writes,0)
      mode='scope-both-stalled';catalogueReads=0;scopedReads=0;details=0
      await page.goto(url,{waitUntil:'domcontentloaded'})
      for(let i=0;i<60&&catalogueReads===0;i++)await new Promise(r=>setTimeout(r,50))
      assert.equal(catalogueReads,1)
      await page.clock.fastForward(4_300)
      for(let i=0;i<60&&scopedReads===0;i++)await new Promise(r=>setTimeout(r,50))
      assert.equal(scopedReads,1)
      await page.clock.fastForward(2_900)
      await outage.waitFor({timeout:5_000})
      assert.equal(await page.locator('#administration-live-records').count(),0)
      assert.equal(await page.locator('[data-inventory-scope-unavailable]').count(),0,'unconfirmed is not confirmed missing')
      assert.equal(details,0)
      assert.equal(page.url(),url)
      mode='recovered'
      await touch(retryControl)
      await outage.waitFor({state:'hidden'})
      await page.locator('#administration-live-records').getByText('Fixture material 1',{exact:false}).first().waitFor()
      assert.equal(page.url(),url)
      assert.equal(writes,0)
      await evidence?.finish(page)
      console.log('PASS stalled inventory event catalogue recovers without switching scope',path,locale,mobile?'mobile':'desktop')
      continue
     }
     mode='stalled';started=0;details=0
     await evidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     for(let i=0;i<80&&started===0;i++)await new Promise(r=>setTimeout(r,100))
     assert.equal(started,1)
     const first=page.locator('#administration-live-records').getByText('Fixture material 1',{exact:false}).first()
     const forward=page.getByRole('link',{name:next,exact:true})
     if(!baseline){
      for(let i=0;i<80&&details===0;i++)await new Promise(r=>setTimeout(r,100))
      assert.ok(details>0,'the list read begins independently of the summary')
     }
     await page.clock.fastForward(8050)
     if(baseline){
      assert.equal(await first.count(),0)
      release()
      mode='failed'
      await page.goto(url,{waitUntil:'domcontentloaded'})
      await first.waitFor()
      await forward.waitFor()
      assert.equal(writes,0)
      console.log('REPRO optional summary blocks inventory; full final page then offers an empty next page',path,locale,mobile?'mobile':'desktop')
      continue
     }
     await first.waitFor()
     const warning=page.locator('[data-inventory-summary-unavailable]')
     await warning.getByRole('status').getByText(missing,{exact:false}).waitFor()
     assert.equal(await page.getByText('Fixture material 101',{exact:false}).count(),0)
     await forward.waitFor()
     assert.equal(new URL(await forward.getAttribute('href'),origin).searchParams.get('event'),eventId)
     mode='recovered'
     release()
     await touch(warning.getByRole('link',{name:retry,exact:true}))
     await first.waitFor()
     assert.equal(await warning.count(),0)
     assert.equal(page.url(),url)
     mode='failed'
     await page.reload()
     await warning.getByRole('status').waitFor()
     await first.waitFor()
     assert.equal(await forward.count(),0,'exactly full final page is not a next page')
     assert.equal(await page.getByText('Fixture material 100',{exact:false}).count(),1)
     assert.equal(writes,0)
     await evidence?.finish(page)
     console.log('PASS independent inventory summary recovery and lookahead stay in the selected event',path,locale,mobile?'mobile':'desktop')
    }
   }finally{release();await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
