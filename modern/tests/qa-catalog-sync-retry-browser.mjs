import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeCatalogActionResponse} from '../src/api/native-catalog-event-actions.ts'
import {workplaceCatalogUnconfirmedCopy} from '../../lib/events/workplace-catalog-creation-copy.ts'
import {nativeWaveTwoActionResponse} from '../src/api/native-platform-actions.ts'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',event='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
const itemId='lib/actions/workplace-catalog.ts#createCatalogItem'
const testWorkplace='ad2331f8-a3ff-4072-9805-75289af461f6'
const createId='lib/actions/workplace-catalog.ts#createCatalogWorkplace',retryId='lib/actions/workplace-catalog.ts#syncCatalogToEvent'
const words={
 nl:['OPNIEUW SYNCHRONISEREN','Catalogus bewaard. Synchronisatie niet volledig bevestigd.','Catalogus gesynchroniseerd.'],
 en:['SYNC AGAIN','Catalog saved. Sync not fully confirmed.','Catalog synced.'],
 fr:['RESYNCHRONISER','Catalogue enregistré. Synchronisation non entièrement confirmée.','Catalogue synchronisé.'],
 de:['ERNEUT SYNCHRONISIEREN','Katalog gespeichert. Sync nicht vollständig bestätigt.','Katalog synchronisiert.'],
}
const retryReadCopy={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
const readRecoveryOnly=process.env.UPT_CATALOG_READ_RECOVERY_ONLY==='1'
const writeRecoveryOnly=process.env.UPT_CATALOG_WRITE_RECOVERY_ONLY==='1'
let site,syncReply=null,received=[],calls=[]
const mockDb={auth:{getUser:async()=>({data:{user:actor},error:null})},
 rpc:async(name,args)=>{
  calls.push([name,args])
  if(name==='upt_is_approved'||name==='upt_is_admin')return {data:true,error:null}
  if(name==='upt_create_workplace_catalog'||name==='upt_create_workplace_catalog_item')return {data:writeRecoveryOnly?null:testWorkplace,error:null}
  assert.equal(name,'upt_sync_workplace_catalog_to_event')
  assert.deepEqual(args,{p_event:event})
  return {data:syncReply,error:null}
 },
 from:table=>{
  assert.equal(table,'events')
  return {select:()=>({neq:()=>({gte:async()=>({data:[{id:event}],error:null,count:1})})})}
 },
}
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,site).pathname
  if(path==='/api/migration/actions'&&req.method==='POST'){
   const action=req.headers['x-uptilldawn-action-hint']
   assert.ok(action===createId||action===retryId||action===itemId)
   received.push(action)
   const chunks=[]
   for await (const chunk of req)chunks.push(chunk)
   const request=new Request(site+req.url,{method:'POST',headers:req.headers,body:Buffer.concat(chunks)})
   const answer=action===retryId?await nativeWaveTwoActionResponse(request,mockDb,action):await nativeCatalogActionResponse(request,mockDb,action)
   res.statusCode=answer.status
   for(const [key,value]of answer.headers)res.setHeader(key,value)
   res.end(await answer.text());return
  }
  if(path==='/api/migration/view-data'&&req.method==='POST'){res.setHeader('content-type','application/json');res.end(JSON.stringify({value:[]}));return}
  if(path.startsWith('/api/')){res.statusCode=404;res.end();return}
  const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
  const types={js:'application/javascript; charset=utf-8',html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json'}
  res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(join(dist,asset)))
 }catch(error){res.statusCode=500;res.end(String(error))}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
site='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const locales=process.env.UPT_CATALOG_SYNC_BROWSER_LOCALE?[process.env.UPT_CATALOG_SYNC_BROWSER_LOCALE]:Object.keys(words)
 for(const locale of locales)for(const mobile of [false,true]){
  const [retryLabel,warning,done]=words[locale]
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   syncReply=null;received=[];calls=[]
   let readMode=readRecoveryOnly?'unavailable':'ready'
   const route=mobile?'/portals/administration/modules/inventory?scope=standard':'/inventory?event='+event
   const target=site+route
   const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,real_is_admin:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},{name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===site)return r.continue()
    if(loc.origin!==dbOrigin)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':site,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(readMode==='unavailable'){
     if(!mobile&&key==='workplace_catalog')return r.fulfill({status:503,headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'},json:{code:'PGRST000',message:'fixture unavailable'}})
     if(mobile&&key==='workplace_catalog_items')return
    }
    assert.ok(method==='GET'||method==='HEAD'||loc.pathname.includes('/rpc/'),'no hosted write')
    let value=key==='upt_current_session_context'||key==='upt_current_profile'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     key==='events'?[{id:event,name:'Fixture event',status:'published'}]:
     key==='workplace_catalog'&&writeRecoveryOnly?[{id:testWorkplace,name:'Fixture catalog workplace',is_active:true,sort_order:0,minimum_staff:0,target_staff:0,maximum_staff:null}]:
     key==='workplaces'?[{id:'ae2331f8-a3ff-4072-9805-75289af461f6',event_id:event,name:'Fixture event workplace',is_active:true}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(value))value=value[0]??null
    return r.fulfill({json:value,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(22000)
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const checkRead=async()=>{
    const recovery=page.locator('[data-catalog-read-retry]')
    const link=recovery.getByRole('link',{name:retryReadCopy[locale],exact:true})
    await link.waitFor()
    assert.equal(page.url(),target)
    assert.equal(await page.locator('[data-catalog-create]').count(),0)
    assert.equal(await page.locator('[data-catalog-retry]').count(),0)
    assert.equal(await page.getByText('Nog geen standaardwerkplekken.',{exact:false}).count(),0)
    if(!mobile)await page.getByRole('heading',{name:'Fixture event workplace',exact:true}).waitFor()
    readMode='ready'
    await link.click()
    await page.locator('[data-catalog-create]').locator('xpath=..').locator('summary').waitFor()
    await recovery.waitFor({state:'detached'})
    assert.equal(page.url(),target)
    console.log('PASS unavailable catalog is never an empty catalog; same-route recovery',locale,mobile?'administration mobile':'inventory desktop')
   }
   if(readRecoveryOnly){
    await checkRead()
    assert.deepEqual(received,[])
    assert.deepEqual(calls,[])
    continue
   }

   if(writeRecoveryOnly){
    for(const [selector,action] of [['[data-catalog-create]',createId],['[data-catalog-create-material]',itemId]]){
     const form=page.locator(selector)
     await form.locator('xpath=..').locator('summary').click()
     const name=form.locator('[name=name]')
     await name.fill('Fixture to retain')
     const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===action),
      form.getByRole('button').click(),
     ])
     assert.equal(response.status(),409)
     await form.getByRole('alert').getByText(workplaceCatalogUnconfirmedCopy[locale],{exact:true}).waitFor()
     assert.equal(await name.inputValue(),'Fixture to retain')
     assert.equal(page.url(),target)
    }
    assert.deepEqual(received,[createId,itemId])
    assert.deepEqual(calls.map(([name])=>name),['upt_is_approved','upt_is_admin','upt_create_workplace_catalog','upt_is_approved','upt_is_admin','upt_create_workplace_catalog_item'])
    console.log('PASS unconfirmed workplace and material stay in form without sync or replay',locale,mobile?'administration mobile':'inventory desktop')
    continue
   }
   const create=page.locator('[data-catalog-create]')
   const retry=page.locator('[data-catalog-retry]').getByRole('button',{name:retryLabel,exact:true})
   await retry.waitFor()
   await create.locator('xpath=..').locator('summary').click()
   await create.getByRole('textbox').first().fill('Fixture workplace')
   await create.getByRole('button').click()
   await page.getByText(warning,{exact:true}).waitFor()
   assert.equal(page.url(),target)
   assert.deepEqual(received,[createId])
   assert.equal(calls.filter(([name])=>name==='upt_create_workplace_catalog').length,1)
   syncReply={workplaces:1,items:-1}
   const [unconfirmed]=await Promise.all([
    page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===retryId),
    retry.click(),
   ])
   assert.equal(unconfirmed.status(),200)
   assert.match(await unconfirmed.headerValue('set-cookie'),/^upt-save-success=catalog_sync_incomplete;/)
   assert.deepEqual(received,[createId,retryId])
   await page.getByText(warning,{exact:true}).waitFor()
   syncReply={workplaces:1,items:0}
   await retry.click()
   await page.getByText(done,{exact:true}).waitFor()
   assert.equal(page.url(),target)
   assert.deepEqual(received,[createId,retryId,retryId])
   assert.equal(calls.filter(([name])=>name==='upt_create_workplace_catalog').length,1)
   assert.equal(calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event').length,3)
   console.log('PASS saved catalog with partial event sync, followed by isolated retry',locale,mobile?'administration mobile':'inventory desktop')
   readMode='unavailable'
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await checkRead()
   assert.deepEqual(received,[createId,retryId,retryId])

  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
