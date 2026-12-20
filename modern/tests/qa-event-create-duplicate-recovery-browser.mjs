import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeCatalogActionResponse} from '../src/api/native-catalog-event-actions.ts'

import {megaCrewEventResponse} from '../src/api/native-mega-crew-event-actions.ts'
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const fixtureFacebook='https://www.facebook.com/events/1234567890/'
let unavailableReads=0
const originalFetch=globalThis.fetch
globalThis.fetch=(input,init)=>{
 const url=new URL(typeof input==='object'&&'url' in input?input.url:input)
 if(url.href===fixtureFacebook){unavailableReads++;return Promise.resolve(new Response('PRIVATE provider diagnostic',{status:503}))}
 assert.ok(url.hostname==='127.0.0.1'||url.hostname==='localhost','External network must not be used')
 return originalFetch(input,init)
}
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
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




const eventId='4c1b6201-4044-478e-b90f-c1f4195ebfc0'
const event={id:eventId,name:'Synthetic event',start_at:'2034-01-02T10:00:00Z',end_at:'2034-01-02T18:00:00Z',status:'draft',checkin_radius_m:100,venue:'Fixture venue'}
const storedId='4c1b6201-4044-478e-b90f-c1f4195ebfdb'
const draft='Persistent fixture draft'

const copy={
 nl:[/evenement is niet opgeslagen/i,/wijziging is niet bevestigd/i,'Overzicht opnieuw laden'],
 fr:[/événement n’a pas été enregistré/i,/modification n’est pas confirmée/i,'Recharger le tableau'],
 en:[/event was not saved/i,/change is unconfirmed/i,'Reload overview'],
 de:[/Veranstaltung wurde nicht gespeichert/i,/Änderung ist nicht bestätigt/i,'Übersicht neu laden'],
}
const importCopy={nl:/facebook-evenement kon niet worden opgehaald/i,fr:/impossible de récupérer l’événement facebook/i,en:/could not load the facebook event/i,de:/facebook-veranstaltung konnte nicht geladen werden/i}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
for(const [locale,[rejected,uncertain,reload]] of Object.entries(copy))await Promise.all([false,true].map(async mobile=>{
 for(const office of [false,true])for(const duplicate of [false,true]){
 if(process.env.QA_EVENT_IMPORT_ONLY&&(duplicate||office||mobile||locale!=='en'))continue
 const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,timezoneId:'UTC'})
 try{
 const action=duplicate?'lib/actions/uptilldawn.ts#duplicateEvent':'lib/actions/events.ts#createEvent'
 let writes=0,sync=0, persisted=false,mode='rejected'
 const reply=()=>mode==='rejected'?{data:null,error:{code:'23505',message:'PRIVATE diagnostic'}}:{data:null,error:null}
 const operation=()=>{
  let limited=false,abort
  const q={
   retry(value){assert.equal(value,false);limited=true;return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);abort=signal;return q},
   then(ok,err){assert.ok(limited&&abort);if(mode!=='rejected')persisted=true;return Promise.resolve(reply()).then(ok,err)},
   single(){return q},
  };return q
 }
 await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
 await ctx.routeWebSocket('**/*',ws=>ws.close())
 await ctx.route('**/*',async r=>{
  const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
  if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
  if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
   const headers=new Headers(r.request().headers())
   headers.set('Origin',origin);headers.set('Cookie','uptilldawn-language='+locale)
   assert.equal(headers.get('X-UpTillDawn-Action-Hint'),action)
   const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
   const db={auth:{getUser:async()=>({data:{user:{id:actorId}},error:null})},
    from(name){assert.equal(name,'events');return {insert(row){
     assert.equal(row.name,draft);assert.equal(row.facebook_event_url,null);writes++
     return {select:field=>{assert.equal(field,'id');return operation()}}
    }}},
    rpc(name,args){
     if(name==='upt_duplicate_event'){writes++;assert.equal(args.p_name,draft);assert.equal(args.p_event,eventId);return operation()}
     if(name==='upt_sync_workplace_catalog_to_event')sync++
     return Promise.resolve({data:name==='upt_current_session_context'?[profile]:name==='upt_is_approved'||name==='upt_is_admin',error:null})
    }}
   const result=await (duplicate?nativeCatalogActionResponse(req,db,action):megaCrewEventResponse(req,db,action))
   return r.fulfill({status:result.status,json:await result.json()})
  }
  if(loc.origin!==database)return r.fulfill({status:404,json:{}})
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  if(method==='OPTIONS')return r.fulfill({status:204,headers})
  const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
   key==='profiles'?[profile]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
   ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
   key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
   key==='events'?[event,...(persisted?[{...event,id:storedId,name:draft}]:[])]:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
  const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
  return r.fulfill({status:200,json:result,headers})
 })
 const path=(office?'/portals/administration/modules/events?view=management&':'/events?')+'event='+eventId
 const page=await ctx.newPage();page.setDefaultTimeout(12000)
 const click=button=>mobile?button.tap():button.click()
 await page.goto(origin+path)
 const form=duplicate?page.locator('#eventbeheer form').filter({has:page.locator('input[name=name]')}).filter({has:page.locator('input[name=event_id]')}).filter({has:page.locator('input[name=start_at]')}).filter({hasNot:page.locator('input[name=registration_deadline]')}):page.locator('#event-aanmaken')
 if(duplicate)await form.evaluate(f=>{for(let p=f.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true})
 for(const [field,value] of [['start_at','2034-01-03T10:00'],['end_at','2034-01-03T18:00']])
  await form.locator('input[name='+field+']').locator('..').locator('input[type=datetime-local]').fill(value)
 const name=form.locator('input[name=name]'),submit=form.locator('button[type=submit]')
 const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/migration/actions')
 await name.fill(draft)
 if(!duplicate){
  const link=form.locator('input[name=facebook_event_url]')
  await link.fill(fixtureFacebook)
  const [unavailable]=await Promise.all([response(),click(submit)])
  assert.equal(unavailable.status(),200)
  await form.getByRole('alert').filter({hasText:importCopy[locale]}).waitFor()
  assert.equal(await submit.isEnabled(),true)
  assert.equal(await name.inputValue(),draft)
  assert.equal(await link.inputValue(),fixtureFacebook)
  assert.equal(await page.getByText('PRIVATE provider diagnostic',{exact:false}).count(),0)
  assert.equal(writes,0);assert.equal(sync,0)
  await link.fill('')
 }
 const [denied]=await Promise.all([response(),click(submit)])
 assert.equal(denied.status(),200)
 await form.getByRole('alert').filter({hasText:rejected}).waitFor()
 assert.equal(await submit.isEnabled(),true)
 assert.equal(await name.inputValue(),draft)
 assert.equal(writes,1);assert.equal(persisted,false)
 mode='uncertain'
 const [lost]=await Promise.all([response(),click(submit)])
 assert.equal(lost.status(),409)
 await form.getByRole('alert').filter({hasText:uncertain}).waitFor()
 assert.equal(await submit.isDisabled(),true)
 assert.equal(await name.inputValue(),draft)
 assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
 assert.equal(writes,2);assert.equal(sync,0)
 await click(form.getByRole('button',{name:reload,exact:true}))
 await page.getByRole('heading',{name:draft,exact:true}).waitFor()
 assert.equal(page.url(),origin+path)
 assert.equal(writes,2);assert.equal(sync,0)
 console.log('PASS event create or duplicate recovers in place',office?'administration':'admin',duplicate?'duplicate':'create',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
 }
}))
}finally{globalThis.fetch=originalFetch;await browser.close();await new Promise(r=>server.close(r))}
assert.equal(unavailableReads,process.env.QA_EVENT_IMPORT_ONLY?1:16)
