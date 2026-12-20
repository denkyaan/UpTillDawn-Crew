import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {encode as encodeActionValue} from '../../lib/migration/wire.ts'
import {nativeAdminActionResponse} from '../src/api/native-admin-actions.ts'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',event='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
const workplace='ae2331f8-a3ff-4072-9805-75289af461f6'
const actionId='lib/actions/guestlist.ts#addGuestlistEntry'
const lateTransport=process.env.UPT_GUESTLIST_CREATE_LATE_TRANSPORT==='1'
let site, actionRequests=0, writes=0, syntheticEntry=false, failRead=false, checks=0
const db={auth:{getUser:async()=>({data:{user:actor},error:null})},rpc:async(name,args)=>{
 if(name==='upt_is_approved'||name==='upt_is_admin')return {data:true,error:null}
 assert.equal(name,'upt_guestlist_add_entry')
 assert.deepEqual(args,{p_event:event,p_name:'Fixture new guest',p_entry_type:'guest',p_spots:1,p_notes:undefined})
 writes++;syntheticEntry=true
 return {data:null,error:null}
}}
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,site).pathname
  if(path==='/api/migration/actions'&&req.method==='POST'){
   actionRequests++
   assert.equal(req.headers['x-uptilldawn-action-hint'],actionId)
   const chunks=[]
   for await (const chunk of req)chunks.push(chunk)
   const request=new Request(site+req.url,{method:'POST',headers:req.headers,body:Buffer.concat(chunks)})
   const answer=await nativeAdminActionResponse(request,db,actionId)
   if(lateTransport){
    await new Promise(resolve=>setTimeout(resolve,1_000))
    if(!res.destroyed){res.setHeader('content-type','application/json');res.end(JSON.stringify({value:encodeActionValue(undefined,new FormData()),refresh:true}))}
    return
   }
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
const evidence=process.env.UPT_BROWSER_EVIDENCE_ALL==='1'?builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin:site,
 fixture:'guestlist-create-deadline-review',tracked:['components/crew/guestlist-create-form.tsx']}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const labels={
  nl:['Vul de naam van de gast in.','Gast toevoegen niet bevestigd.','Gastenlijst controleren','Ik heb de resultaten gecontroleerd'],
  en:['Enter the guest’s name.','Adding the guest could not be confirmed.','Check guest list','I have checked the results'],
  fr:['Indiquez le nom de l’invité.','L’ajout de l’invité n’est pas confirmé.','Vérifier la liste d’invités','J’ai vérifié les résultats'],
  de:['Gib den Namen des Gastes ein.','Das Hinzufügen wurde nicht bestätigt.','Gästeliste prüfen','Ich habe die Ergebnisse geprüft'],
 }
 for(const [locale,[missing,warning,check,reviewed]] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   actionRequests=0;writes=0;syntheticEntry=false;failRead=true;checks=0
   if(lateTransport)await ctx.addInitScript(()=>{
    const timer=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>timer(fn,ms===12_000?325:ms,...args)
   })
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
    if(key==='event_guestlist_entries'&&loc.searchParams.get('name')){
     assert.equal(loc.searchParams.get('name'),'eq.Fixture new guest')
     assert.equal(loc.searchParams.get('event_id'),'eq.'+event)
     checks++
     if(failRead)return r.fulfill({status:503,headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'},json:{message:'unavailable'}})
    }
    assert.ok(method==='GET'||method==='HEAD'||loc.pathname.includes('/rpc/'),'no hosted write')
    let value=key==='upt_current_session_context'||key==='upt_current_profile'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     key==='events'?[{id:event,name:'Fixture event',status:'published',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z'}]:
     key==='workplaces'?[{id:workplace,event_id:event,name:'Fixture event workplace',is_active:true}]:
     key==='event_guestlist_entries'&&syntheticEntry?
       [{id:'693ee24d-b568-4733-adc1-abdc6488adac',event_id:event,name:'Fixture new guest',entry_type:'guest',spots_total:1,spots_checked_in:0,notes:null,source:'manual',source_document_name:null,last_checked_in_at:null,arrival_notified_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(value))value=value[0]??null
    return r.fulfill({json:value,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(16000)
   await evidence?.start(page)
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const create=page.locator('[data-guestlist-create]')
   const name=create.locator('input[name=name]')
   const submit=create.locator('button[type=submit]')
   await name.fill('   ')
   await submit.click()
   await create.getByRole('alert').getByText(missing,{exact:true}).waitFor()
   assert.equal(await submit.isEnabled(),true)
   assert.equal(await name.evaluate(element=>element===document.activeElement),true)
   assert.equal(await create.getByRole('button',{name:check,exact:true}).count(),0)
   assert.equal(actionRequests,0)
   await name.fill('Fixture new guest')
   assert.equal(await create.getByText(missing,{exact:true}).count(),0)
   const actionRequest=r=>new URL(r.url()).pathname==='/api/migration/actions'
   const receipt=lateTransport?page.waitForEvent('requestfailed',{predicate:actionRequest,timeout:2_000}):page.waitForResponse(actionRequest)
   await submit.click()
   const result=await receipt
   if(lateTransport)assert.match(result.failure()?.errorText??'',/abort/i)
   else{assert.equal(result.status(),409);assert.equal((await result.json()).code,'guestlist_add_unconfirmed')}
   assert.equal(writes,1)
   assert.equal(actionRequests,1)
   await create.getByRole('alert').getByText(warning,{exact:false}).waitFor()
   assert.equal(page.url(),target)
   assert.equal(await name.inputValue(),'Fixture new guest')
   assert.equal(await submit.isDisabled(),true)
   const confirm=create.getByRole('button',{name:reviewed,exact:true})
   assert.equal(await confirm.isDisabled(),true)
   const checkButton=create.getByRole('button',{name:check,exact:true})
   await checkButton.click()
   await create.getByRole('status').locator('p').waitFor()
   assert.equal(await confirm.isDisabled(),true)
   assert.ok(checks>=1)
   failRead=false
   await checkButton.click()
   await create.getByRole('listitem').getByText('Fixture new guest × 1',{exact:true}).waitFor()
   assert.equal(page.url(),target)
   assert.equal(await name.inputValue(),'Fixture new guest')
   assert.equal(await submit.isDisabled(),true)
   assert.equal(writes,1)
   await confirm.click()
   assert.equal(await submit.isEnabled(),true)
   assert.equal(writes,1)
   await evidence?.finish(page)
   console.log('PASS guestlist blank-name correction, same-page draft and safe review',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
