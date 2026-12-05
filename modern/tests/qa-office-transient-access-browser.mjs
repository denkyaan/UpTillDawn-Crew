import {officeDraftControls as draft} from './office-draft-controls.mjs'
// Run against the locally built Main candidate with VITE_SUPABASE_URL set to
// http://127.0.0.1:55321 and a synthetic publishable key. All DB requests are
// intercepted so no credentials, live Supabase, mutation, or provider is used.
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const origin='http://127.0.0.1:55320'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const root=fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55320,'127.0.0.1',r))
let browser
try {
browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
const draftOnly=process.argv.includes('--draft-only')
const paths=draftOnly||process.argv.includes('--inbox-only')?[]:['rosters','counterparties','finance','modules/ai','modules/artists/new','modules/artists/'+eventId,'modules/artists/'+eventId+'/agreement','modules/invoices/'+eventId]
const titles={nl:'Administratie tijdelijk niet beschikbaar',fr:'Administration temporairement indisponible',en:'Administration temporarily unavailable',de:'Verwaltung vorübergehend nicht verfügbar'}
for(const [locale,title] of Object.entries(titles))for(const mobile of [false,true])for(const path of paths){
 const ctx=await browser.newContext({locale:locale==='en'?'en-GB':locale+'-BE',serviceWorkers:'block',...(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{})})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  let reads=0,passed=0,failed=0,protectedReads=0
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method()
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
   const key=loc.pathname.split('/').at(-1)
   if(/^\/rest\/v1\/(admin_roster_proposals|admin_counterparties|admin_artist_bookings|admin_financial_documents|admin_artist_agreement_versions|rpc\/upt_administration_finance_summary)$/.test(loc.pathname))protectedReads++
   let status=200
   let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:[]
   if(key==='upt_my_portal_assignments'){
    reads++
    if(reads===1){ passed++; json=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}] }
    else{failed++;status=400;json={code:'PGRST000',message:'fixture role read temporarily unavailable'}}
   }
   await r.fulfill({status,json,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}})
  })
  const page=await ctx.newPage(),target=origin+'/portals/administration/'+path
  await page.goto(target,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:title,exact:true}).waitFor({state:'visible',timeout:8500})
  assert.equal(page.url(),target)
  assert.ok(passed===1&&failed===1)
  assert.equal(protectedReads,0,'protected content must not load before the detail-page check')
  assert.equal(await page.locator('main[ data-no-translate ] [role="alert"] a').count(),1)
  console.log('PASS',locale,mobile?'mobile':'desktop',path,reads)
 }finally{await ctx.close()}
}
const inboxLabels={
 nl:['Alles als gelezen (alle pagina’s)','Alle meldingen verwijderen','Annuleren','Ongelezen'],
 fr:['Tout marquer comme lu (toutes les pages)','Supprimer toutes les notifications','Annuler','Non lues'],
 en:['Mark all as read (all pages)','Remove all notifications','Cancel','Unread'],
 de:['Alle als gelesen markieren (alle Seiten)','Alle Mitteilungen entfernen','Abbrechen','Ungelesen'],
}
for(const [locale,[readAll,removeAll,cancel,unreadLabel]] of draftOnly?[]:Object.entries(inboxLabels))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  let boxes=0,samples=0,writes=0,unread=true,validCount=false
  const requests=[]
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(method==='POST'&&(loc.pathname.startsWith('/api/')||key==='upt_manage_own_notification_inbox'))writes++
   if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   requests.push([method,key,loc.searchParams.get('select')])
   const officeInbox=key==='crew_notifications'&&loc.searchParams.get('kind')==='neq.error_report'
   if(key==='upt_notification_badge_count')return r.fulfill({status:validCount?200:503,json:validCount?Number(unread):{code:'PGRST000',message:'fixture badge temporarily unavailable'},headers})
   let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:
    key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]
   if(officeInbox){
    assert.equal(loc.searchParams.get('user_id'),'eq.'+id)
    assert.equal(loc.searchParams.get('kind'),'neq.error_report')
    const row={id:eventId,title:'Fixture notification',body:null,kind:'briefing',link:null,created_at:'2026-01-01T10:00:00Z',read_at:unread?null:'2026-01-01T10:00:00Z'}
    if(loc.searchParams.get('select')==='read_at'){samples++;json=[{read_at:row.read_at}]}
    else{boxes++;json=Number(loc.searchParams.get('offset'))>0?[]:[row]}
   }
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage(),path=origin+'/portals/administration/modules/notifications'
  page.setDefaultTimeout(7500)
  const read=page.getByRole('button',{name:readAll,exact:true})
  const remove=page.getByRole('button',{name:removeAll,exact:true})
  const tap=target=>mobile?target.tap():target.click()
  await page.goto(path)
  await remove.waitFor().catch(async error=>{console.error({boxes,samples,requests,url:page.url(),body:(await page.locator('body').innerText()).slice(0,2000)});throw error})
  await page.getByRole('link',{name:unreadLabel,exact:true}).waitFor()
  assert.equal(await read.isVisible(),true,'an unavailable count must not hide an action for a visible unread item')
  await page.goto(path+'?page=9&scope=administration')
  await remove.waitFor()
  assert.equal(await read.isVisible(),true,'an out-of-range page must not hide actions for existing unread items')
  assert.equal(await page.getByText('Fixture notification',{exact:true}).count(),0)
  await tap(remove)
  await tap(page.getByRole('button',{name:cancel,exact:true}))
  await remove.waitFor()
  assert.equal(writes,0,'cancel may not start an inbox write')
  unread=false
  validCount=true
  await page.goto(path+'?page=9&scope=administration')
  await remove.waitFor()
  await page.getByRole('link',{name:unreadLabel+' (0)',exact:true}).waitFor()
  assert.equal(await read.count(),0,'confirmed zero unread must hide the mark-all control')
  assert.equal(page.url(),path+'?page=9&scope=administration')
  assert.ok(samples>=2&&boxes>=3)
  console.log('PASS Office inbox recovery',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}

for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale:'de-DE',timezoneId:'Europe/Brussels',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:'de',url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  const oldDraft={id:eventId,name:'Existing synthetic draft',status:'draft',start_at:'2034-01-03T14:00:00Z',end_at:'2034-01-03T15:00:00Z',venue:'Existing hall',created_by:id}
  let actionPosts=0,geocodes=0
  await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
   if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
   if(url.origin===origin&&url.pathname==='/api/geocode/autocomplete')geocodes++
   if(url.origin===origin&&url.pathname==='/api/migration/actions'&&method==='POST')actionPosts++
   if(url.origin!==database)return r.fulfill({status:404,json:{}})
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   let json=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:
    key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:key==='events'?[oldDraft]:[]
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage(),path=origin+'/portals/administration/modules/events'
  await page.goto(path)
  await page.getByText(oldDraft.name,{exact:true}).waitFor()
  const disclosure=page.locator(draft.summary)
  await (mobile?disclosure.tap():disclosure.click())
  assert.equal(await page.locator('input[name="venue"]').count(),2,'reproduce ambiguous document-wide selector')
  assert.equal(await page.locator(draft.form).count(),1)
  for(const [selector,value] of [[draft.name,'New synthetic draft'],[draft.venue,'New hall'],[draft.starts,'2034-01-03T19:00'],[draft.ends,'2034-01-03T21:00']]){
   const field=page.locator(selector)
   assert.equal(await field.count(),1)
   assert.ok(await field.isEnabled())
   await field.fill(value)
   assert.equal(await field.inputValue(),value)
  }
  const input=await page.locator(draft.form).evaluate(node=>Object.fromEntries(new FormData(node)))
  for(const [key,value] of Object.entries({name:'New synthetic draft',venue:'New hall',start_at:'2034-01-03T18:00:00.000Z',end_at:'2034-01-03T20:00:00.000Z'}))assert.equal(input[key],value)
  assert.ok(!input.event_id,'create must not update the existing fixture')
  assert.equal(await page.locator('input[name="venue"]').last().inputValue(),oldDraft.venue)
  assert.ok(await page.locator(draft.save).isEnabled())
  assert.equal(actionPosts+geocodes,0)
  assert.equal(page.url(),path)
  console.log('PASS isolated signed draft controls with existing editable draft',mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}
}finally{await browser?.close();server.close()}
