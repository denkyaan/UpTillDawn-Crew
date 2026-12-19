import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='41c1d478-d738-4648-8824-f9ccf21ca701'
const pendingId='41c1d478-d738-4648-8824-f9ccf21ca702'
const staffId='41c1d478-d738-4648-8824-f9ccf21ca703'
const blankId='41c1d478-d738-4648-8824-f9ccf21ca704'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',real_is_admin:true,approved:true,account_blocked:false,is_owner:false,full_name:'Fictional Admin',email:actor.email,verified_email:actor.email}
const person=(id,full_name,approved,role='staff')=>({id,full_name,approved,role,account_blocked:false,profile_photo_url:null,email:'fixture@example.invalid'})
const people=[person(actorId,'Fictional Admin',true,'admin'),person(staffId,'Fictional Crew',true),person(blankId,'  ',true),person(pendingId,'Fictional Pending',false)]
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const sess={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at:exp,expires_in:3600,user:actor}
const copy={
 nl:['Accountaanvragen konden niet worden geladen.','Opnieuw proberen','DEFINITIEF VERWIJDEREN','Account definitief verwijderen?','Annuleren'],
 fr:['Les demandes de compte n’ont pas pu être chargées.','Réessayer','SUPPRIMER DÉFINITIVEMENT','Supprimer définitivement le compte ?','Annuler'],
 en:['Account requests could not be loaded.','Try again','DELETE PERMANENTLY','Permanently delete account?','Cancel'],
 de:['Kontoanträge konnten nicht geladen werden.','Erneut versuchen','ENDGÜLTIG LÖSCHEN','Konto endgültig löschen?','Abbrechen'],
}
const approvalNotices={
 nl:['De goedkeuring kon niet worden bevestigd.','de verplichte profielstap kon niet worden bevestigd.'],
 en:['Approval could not be confirmed.','the required profile step could not be confirmed.'],
 fr:['L’approbation n’a pas pu être confirmée.','l’étape obligatoire de profil n’a pas pu être confirmée.'],
 de:['Die Genehmigung konnte nicht bestätigt werden.','der erforderliche Profilschritt konnte nicht bestätigt werden.'],
}
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 const mime=asset.endsWith('.html')?'text/html':asset.endsWith('.js')?'application/javascript':asset.endsWith('.css')?'text/css':'application/octet-stream'
 try{const file=await readFile(join(dist,asset));res.setHeader('content-type',mime+'; charset=utf-8');res.end(file)}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin,fixture:'personnel-recovery-and-confirmation'})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[unavailable,retry,remove,heading,cancel]] of Object.entries(copy))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   let mode='malformed',writes=0,reads=0
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(sess),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',request=>{
    const loc=new URL(request.request().url()),method=request.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return request.continue()
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range','content-range':'*/0'}
    if(method==='OPTIONS')return request.fulfill({status:204,headers})
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data')return request.fulfill({json:{value:[]},headers})
    if(loc.origin!==database){if(method!=='GET')writes++;return request.fulfill({status:404,json:{},headers})}
    if(key==='upt_admin_personnel_details_v2'){
     reads++
     const rows=mode==='malformed'?{partial:true}:mode==='malformed-row'?[null]:people
     const bounds=Array.isArray(rows)?{'content-range':rows.length?`0-${rows.length-1}/${rows.length}`:'*/0','access-control-expose-headers':'Content-Range'}:{}
     return request.fulfill({json:rows,headers:{...headers,...bounds}})
    }
    if(loc.pathname==='/auth/v1/user')return request.fulfill({json:actor,headers})
    if(['PUT','PATCH','DELETE'].includes(method)||(method==='POST'&&!loc.pathname.includes('/rpc/')))writes++
    let json=['upt_current_session_context','upt_current_profile'].includes(key)?[profile]:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_current_profile_completion'?[{required:false,completed:true}]:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:[]
    if((request.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return request.fulfill({json,headers})
   })
   const p=await context.newPage()
   p.setDefaultTimeout(7500)
   const interact=locator=>mobile?locator.tap():locator.click()
   await evidence?.start(p)
   for(const [path,failure] of [['/personnel?user=','malformed'],['/portals/administration/personnel?view=approvals&user=','malformed-row']]){
    mode=failure
    const target=origin+path+pendingId,initial=reads
    await p.goto(target,{waitUntil:'domcontentloaded'})
    const banner=p.getByRole('alert').filter({hasText:unavailable})
    await banner.waitFor()
    assert.ok(reads>initial)
    assert.equal(await p.locator('#approval-focus').count(),0)
    assert.equal(await p.locator('form input[name="personnel_origin"]').count(),0)
    mode='ok'
    await interact(banner.getByRole('link',{name:retry,exact:true}))
    await p.locator('#approval-focus').getByRole('heading',{name:'Fictional Pending',exact:true}).waitFor()
    assert.equal(p.url(),target)
    assert.equal(await p.locator('#approval-focus input[name="personnel_origin"]').inputValue(),path.startsWith('/personnel')?'admin':'administration')
   }
   for(const base of ['/personnel?','/portals/administration/personnel?view=approvals&']){
    for(const [index,feedback] of ['approval_unconfirmed','profile_gate_unconfirmed'].entries()){
     mode=index===0?'ok':'malformed-row'
     const destination=origin+base+'feedback='+feedback
     await p.goto(destination,{waitUntil:'domcontentloaded'})
     await p.getByRole('alert').filter({hasText:approvalNotices[locale][index]}).waitFor()
     assert.equal(p.url(),destination)
    }
   }
   mode='ok'
   const crew=origin+'/crew?user='+staffId
   await p.goto(crew,{waitUntil:'domcontentloaded'})
   const card=p.locator('#personnel-focus')
   await card.getByRole('heading',{name:'Fictional Crew',exact:true}).waitFor()
   const open=card.getByRole('button',{name:remove,exact:true}).first()
   await interact(open)
   const active=p.getByRole('dialog',{name:heading,exact:true})
   await active.waitFor()
   const confirmation=active.getByRole('textbox'),submit=active.getByRole('button',{name:remove,exact:true})
   assert.equal(await submit.isEnabled(),false)
   await confirmation.fill('Wrong name');assert.equal(await submit.isEnabled(),false)
   await confirmation.fill('Fictional Crew');assert.equal(await submit.isEnabled(),true)
   await interact(active.getByRole('button',{name:cancel,exact:true}))
   await active.waitFor({state:'hidden'})
   await interact(open)
   await active.waitFor()
   assert.equal(await confirmation.inputValue(),'')
   assert.equal(await submit.isEnabled(),false)
   await p.keyboard.press('Escape')
   await active.waitFor({state:'hidden'})
   assert.equal(p.url(),crew)
   const blank=p.locator('article').filter({has:p.locator('dialog input[name="user_id"][value="'+blankId+'"]')})
   await interact(blank.getByRole('button',{name:remove,exact:true}).first())
   await active.waitFor()
   assert.equal(await submit.isEnabled(),false)
   await interact(active.getByRole('button',{name:cancel,exact:true}))
   assert.equal(writes,0,'only read-scoped data and canceled dialogs; no account changes')
   await evidence?.finish(p)
   console.log('PASS personnel recovery and canceled confirmation',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
