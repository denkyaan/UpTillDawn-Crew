import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',event='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
const unavailable=(r,headers)=>r.fulfill({status:503,headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'},json:{message:'unavailable'}})
const malformedGuestBefore=process.env.UPT_GUESTLIST_MALFORMED_ROW_BEFORE==='1'
const backstageOnly=process.env.UPT_GUESTLIST_BACKSTAGE_MALFORMED_ONLY==='1'
const backstageBefore=backstageOnly&&process.env.UPT_GUESTLIST_BACKSTAGE_MALFORMED_BEFORE==='1'
const guestId='693ee24d-b568-4733-adc1-abdc6488adac'
const workplace='ae2331f8-a3ff-4072-9805-75289af461f6'
let site, evidence, writes=0, checks=0
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,site).pathname
  if(path==='/api/migration/actions'&&req.method==='POST'){writes++;res.statusCode=405;res.end();return}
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
if(process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all')evidence=builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin:site,fixture:'guestlist-recovery-routes',tracked:['app/(app)/guestlist/page.tsx']})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const retryLabels={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
 for(const [locale,retry] of (backstageBefore?Object.entries(retryLabels).slice(0,1):Object.entries(retryLabels)))
 for(const mobile of (backstageBefore?[false]:[false,true])){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   writes=0;checks=0
   let readMode=mobile?'entries-hang':'entries-error'
   if(backstageOnly)readMode='backstage-flag-string'
   const route='/guestlist?event='+event+'&workplace='+workplace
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
    if(key==='event_guestlist_entries'&&loc.searchParams.get('select')?.includes('source_document_name')){
     assert.equal(loc.searchParams.get('event_id'),'eq.'+event)
     checks++
     if(readMode==='entries-hang')return
     if(readMode==='entries-error')return unavailable(r,headers)
     if(readMode==='entries-partial')return r.fulfill({json:[
      {id:'693ee24d-b568-4733-adc1-abdc6488adac',event_id:event,name:'Fixture new guest',entry_type:'guest',spots_total:1,spots_checked_in:0,notes:null,source:'manual',source_document_name:null,last_checked_in_at:null,arrival_notified_at:null},
      {id:'693ee24d-b568-4733-adc1-abdc6488adad',event_id:event,entry_type:'guest',spots_total:1,spots_checked_in:0},
     ],headers})
    }
    if(readMode==='backstage-error'&&key==='artist_backstage_checklists')return unavailable(r,headers)
    if(backstageOnly&&key==='artist_backstage_checklists'){
     const fixture={guestlist_entry_id:guestId,event_id:event,drinks:'Fixture waters',hospitality_notes:null,
      drinks_ready:false,artist_received:false,drinks_ready_at:null,artist_received_at:null}
     const rows=readMode==='backstage-duplicate'?[fixture,{...fixture,drinks_ready:true}]:[readMode==='backstage-flag-string'?
      {...fixture,drinks_ready:'false'}:readMode==='backstage-invalid-time'?{...fixture,drinks_ready_at:'2034-02-31T12:00:00Z'}:
      readMode==='backstage-metadata-object'?{...fixture,hospitality_notes:{draft:'Unconfirmed fixture'}}:fixture]
     return r.fulfill({json:rows,headers:{...headers,'access-control-expose-headers':'Content-Range','content-range':`0-${rows.length-1}/${rows.length}`}})
    }
    if(readMode==='settings-error'&&key==='event_guestlist_settings')return unavailable(r,headers)
    assert.ok(method==='GET'||method==='HEAD'||loc.pathname.includes('/rpc/'),'no hosted write')
    let value=key==='upt_current_session_context'||key==='upt_current_profile'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     key==='events'?[{id:event,name:'Fixture event',status:'published',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z'}]:
     key==='workplaces'?[{id:workplace,event_id:event,name:'Fixture event workplace',is_active:true}]:
     key==='event_guestlist_entries'&&readMode!=='empty'?
       [{id:guestId,event_id:readMode==='wrong-event'?workplace:event,name:'Fixture new guest',entry_type:backstageOnly?'artist':'guest',spots_total:1,spots_checked_in:0,notes:null,source:'manual',source_document_name:null,last_checked_in_at:null,arrival_notified_at:null,is_active:true}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(value))value=value[0]??null
    return r.fulfill({json:value,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(16000)
   await evidence?.start(page)
   const warning=part=>page.locator('[data-guestlist-read-retry="'+part+'"]')
   const guest=page.locator('#artist-693ee24d-b568-4733-adc1-abdc6488adac')
   const zeros=page.getByText('0/0',{exact:true})
   if(backstageOnly){
    const ready=page.locator('[data-backstage-flag=drinks]')
    for(const mode of (backstageBefore?['backstage-flag-string']:
     ['backstage-flag-string','backstage-duplicate','backstage-invalid-time','backstage-metadata-object'])){
     readMode=mode
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await guest.waitFor()
     if(backstageBefore){
      await ready.waitFor()
      assert.equal(await ready.isChecked(),true)
      assert.equal(await warning('backstage').count(),0)
      console.log('REPRO unchecked artist drinks falsely appear ready when the checklist receives a string instead of a flag')
      break
     }
     await warning('backstage').getByRole('status').waitFor()
     assert.equal(await ready.count(),0)
     assert.equal(await page.locator('[data-app-error=true]').count(),0)
     readMode='ok'
     const link=warning('backstage').getByRole('link',{name:retry,exact:true})
     if(mobile)await link.tap();else await link.click()
     await ready.waitFor()
     assert.equal(await ready.isChecked(),false)
     await guest.waitFor()
     assert.equal(page.url(),target)
     assert.equal(await warning('backstage').count(),0)
     assert.equal(writes,0)
    }
    if(!backstageBefore)console.log('PASS invalid backstage statuses stay unconfirmed and same-event retry restores the checklist',locale,mobile?'mobile':'desktop')
    await evidence?.finish(page)
    continue
   }
   if(malformedGuestBefore){
    readMode='entries-partial'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await page.locator('[data-app-error=true]').waitFor()
    assert.equal(await warning('entries').count(),0)
    console.log('REPRO incomplete same-event guest row makes entrance route unavailable',locale,mobile)
    continue
   }
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await warning('entries').getByRole('status').waitFor()
   assert.equal(await zeros.count(),0)
   assert.equal(await guest.count(),0)
   assert.equal(await page.locator('[data-guestlist-create]').count(),1)
   assert.ok(checks>0)
   readMode='ok'
   await warning('entries').getByRole('link',{name:retry,exact:true}).click()
   await guest.waitFor()
   assert.equal(page.url(),target)
   assert.equal(await warning('entries').count(),0)
   assert.equal(writes,0)
   console.log('PASS unavailable guestlist is not empty and recovers on the same event',locale,mobile?'mobile':'desktop')

   readMode='entries-partial'
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await warning('entries').getByRole('status').waitFor()
   assert.equal(await guest.count(),0)
   assert.equal(await zeros.count(),0)
   readMode='ok'
   await warning('entries').getByRole('link',{name:retry,exact:true}).click()
   await guest.waitFor()
   assert.equal(page.url(),target)
   assert.equal(writes,0)
   console.log('PASS incomplete same-event rows recover without a false entrance count',locale,mobile?'mobile':'desktop')

   readMode='empty'
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await zeros.first().waitFor()
   assert.equal(await zeros.count(),2)
   assert.equal(await warning('entries').count(),0)
   assert.equal(writes,0)
   console.log('PASS a verified empty list still shows zero',locale,mobile?'mobile':'desktop')

   if(locale==='nl'){
    readMode='wrong-event'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await warning('entries').getByRole('status').waitFor()
    assert.equal(await guest.count(),0)
    assert.equal(await zeros.count(),0)
    readMode='backstage-error'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await warning('backstage').getByRole('status').waitFor()
    await guest.waitFor()
    readMode='ok'
    await warning('backstage').getByRole('link',{name:retry,exact:true}).click()
    await guest.waitFor()
    assert.equal(await warning('backstage').count(),0)
    assert.equal(page.url(),target)
    readMode='settings-error'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await warning('settings').getByRole('status').waitFor()
    assert.equal(await page.locator('select[name=workplace_id]').count(),0)
    await guest.waitFor()
    readMode='ok'
    await warning('settings').getByRole('link',{name:retry,exact:true}).click()
    await page.locator('select[name=workplace_id]').waitFor()
    assert.equal(page.url(),target)
    assert.equal(writes,0)
    console.log('PASS independent backstage settings and checklist recover without hiding the guestlist',locale,mobile?'mobile':'desktop')
   }
   await evidence?.finish(page)
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
