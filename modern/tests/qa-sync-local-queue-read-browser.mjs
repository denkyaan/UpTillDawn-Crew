import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const db='http://127.0.0.1:54321'
const pendingOutcome={
 nl:'Synchronisatie geprobeerd. Onbevestigde acties en bestanden blijven in de wachtrij.',
 fr:'Synchronisation tentée. Les actions et fichiers non confirmés restent dans la file.',
 en:'Synchronization attempted. Unconfirmed actions and files remain in the queue.',
 de:'Synchronisierung versucht. Unbestätigte Aktionen und Dateien bleiben in der Warteschlange.',
}
const confirmedOutcome={
 nl:'Synchronisatie opnieuw uitgevoerd. Alleen serverbevestigde acties zijn verwijderd uit de wachtrij.',
 fr:'Synchronisation relancée. Seules les actions confirmées par le serveur ont été retirées de la file.',
 en:'Synchronization rerun. Only server-confirmed actions were removed from the queue.',
 de:'Synchronisierung erneut ausgeführt. Nur serverbestätigte Aktionen wurden aus der Warteschlange entfernt.',
}
const operationId='10000000-0000-4000-8000-000000000033'
const targetId='10000000-0000-4000-8000-000000000034'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='e14bc031-134c-4a81-a7b1-319cd46fbd37'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const copy={
 nl:['De lokale wachtrij kon niet worden gecontroleerd. De status van acties en bestanden is onbekend.','Lokale wachtrij herladen','Geen openstaande synchronisatieacties of bestanden.','Definitief uit wachtrij verwijderen'],
 fr:['Impossible de vérifier la file locale. L’état des actions et des fichiers est inconnu.','Recharger la file locale','Aucune action ou fichier en attente de synchronisation.','Supprimer définitivement de la file'],
 en:['The local queue could not be checked. The status of actions and files is unknown.','Reload local queue','No pending synchronization actions or files.','Permanently remove from queue'],
 de:['Die lokale Warteschlange konnte nicht geprüft werden. Der Status von Aktionen und Dateien ist unbekannt.','Lokale Warteschlange neu laden','Keine ausstehenden Synchronisierungsaktionen oder Dateien.','Endgültig aus Warteschlange entfernen'],
}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const syncPaths=['/sync','/portals/promotion/sync','/portals/administration/sync']
const evidence=builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'local-queue-read-recovery',allSources:true,
})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[failed,reload,empty,item]] of Object.entries(copy)){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const writes=[]
    let confirmOperation=false
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,DELETE,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_sync_operation'&&r.request().postDataJSON()?.p_id===operationId){
      writes.push(key)
      const args=r.request().postDataJSON()
      assert.equal(args.p_id,operationId);assert.equal(args.p_type,'task')
      assert.equal(args.p_payload.assignment_id,targetId)
      return respond(200,confirmOperation?{id:targetId}:null)
     }
     if(['PATCH','DELETE','PUT'].includes(method)||['upt_sync_operation','upt_send_chat_message_operation_v2','upt_send_chat_photo_message_operation_v2','upt_attach_incident_photo'].includes(key))writes.push(key)
     let json=key==='upt_current_session_context'?[{id:actorId,email:actor.email,full_name:'Fixture Person',role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner'].includes(key)?false:
      key==='upt_can_manage_administration'?true:
      key==='upt_my_portal_assignments'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_staff',approved:true,revoked_at:null},{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    await ctx.addInitScript(()=>{
     const original=IDBFactory.prototype.open
     IDBFactory.prototype.open=function(name,...args){
      if(name==='uptilldawn-operations'){
       const mode=window.sessionStorage.getItem('hold-fixture-queue')
       if(mode==='blocked')throw new DOMException('Fixture queue is temporarily unreadable','InvalidStateError')
       if(mode==='stalled')return Object.create(null)
      }
      return original.call(this,name,...args)
     }
    })
    const page=await ctx.newPage()
    await page.goto(origin+'/settings',{waitUntil:'domcontentloaded'})
    const seedOperation=(id,mode)=>page.evaluate(({id,mode,operationId,targetId})=>new Promise((resolve,reject)=>{
     const request=indexedDB.open('uptilldawn-operations',2)
     request.onupgradeneeded=()=>{
      for(const store of ['operations','uploads'])
       if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store,{keyPath:'id'})
     }
     request.onerror=()=>reject(request.error)
     request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction('operations','readwrite')
      const operation=mode?{id:operationId,userId:id,type:'task',payload:{assignment_id:targetId,status:'done'},createdAt:Date.now(),attempts:0}
       :{id:'local-fixture-text',userId:id,type:'message',payload:{body:'local fixture only'},createdAt:Date.now(),attempts:0}
      tx.objectStore('operations').put(operation)
      tx.onerror=()=>reject(tx.error)
      tx.oncomplete=()=>{db.close();sessionStorage.setItem('hold-fixture-queue','blocked');resolve()}
     }
    }),{id,mode,operationId,targetId})
    const mode=async value=>page.evaluate(value=>sessionStorage.setItem('hold-fixture-queue',value),value)
    for(const path of syncPaths){
      await mode('ready')
      await seedOperation(actorId,true)
      confirmOperation=false
      const start=writes.length
      await page.goto(origin+path+'?source=profile',{waitUntil:'domcontentloaded'})
      const panel=page.locator('[data-sync-center]')
      const reloadButton=panel.getByRole('button',{name:reload,exact:true})
      const click=button=>mobile?button.tap():button.click()
      await reloadButton.waitFor()
      await mode('ready')
      await click(reloadButton)
      await panel.locator('article').waitFor()
      assert.deepEqual(writes.slice(start),[])
      const retry=panel.getByRole('button').first()
      await click(retry)
      await panel.getByText(pendingOutcome[locale],{exact:true}).waitFor()
      assert.equal(await panel.getByText(confirmedOutcome[locale],{exact:true}).count(),0)
      assert.equal(await panel.locator('article').count(),1)
      assert.deepEqual(writes.slice(start),['upt_sync_operation'])
      confirmOperation=true
      await click(retry)
      await panel.locator('article').waitFor({state:'detached'})
      await panel.getByText(confirmedOutcome[locale],{exact:true}).waitFor()
      assert.deepEqual(writes.slice(start),['upt_sync_operation','upt_sync_operation'])
      assert.equal(page.url(),origin+path+'?source=profile')
      console.log('PASS partial sync is honest and explicit retry restores the same action',path,locale,mobile?'mobile':'desktop')
    }
    const outcomeWrites=writes.length
    await seedOperation(actorId,false)
    await evidence?.start(page)
    for(const path of syncPaths){
     await mode(path==='/sync'?'blocked':'stalled')
     await page.goto(origin+path+'?source=profile',{waitUntil:'domcontentloaded'})
     const panel=page.locator('[data-sync-center]')
     const unavailable=panel.getByRole('alert').filter({hasText:failed})
     await unavailable.waitFor({timeout:12_000})
     assert.equal(await panel.getByText(empty,{exact:true}).count(),0)
     assert.equal(await panel.locator('article').count(),0)
     await mode('ready')
     const repair=panel.getByRole('button',{name:reload,exact:true})
     await (mobile?repair.tap():repair.click())
     await panel.getByRole('button',{name:item,exact:true}).waitFor()
     assert.equal(await unavailable.count(),0)
     assert.equal(page.url(),origin+path+'?source=profile')
     await mode('blocked')
     await page.evaluate(()=>window.dispatchEvent(new Event('crew-queue-change')))
     await unavailable.waitFor()
     assert.equal(await panel.getByRole('button',{name:item,exact:true}).isDisabled(),true)
     assert.equal(await panel.getByText(empty,{exact:true}).count(),0)
     assert.deepEqual(writes.slice(outcomeWrites),[])
     console.log('PASS local queue read recovery without replay or removal',path,locale,mobile?'mobile':'desktop')
    }
    await evidence?.finish(page)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
