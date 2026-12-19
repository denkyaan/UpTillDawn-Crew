import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'counterparty-recovery-routed',
 tracked:['app/(app)/portals/administration/counterparties/page.tsx'],
}):null
const paths=[adminAdministrationHref('admin-counterparties'),'/portals/administration/counterparties']
const before=process.env.UPT_COUNTERPARTY_RECOVERY_BEFORE==='1'
const malformedFieldsBefore=process.env.UPT_COUNTERPARTY_FIELDS_BEFORE==='1'
const unconfirmedWriteBefore=process.env.UPT_COUNTERPARTY_WRITE_BEFORE==='1'
const writeMode=process.env.UPT_COUNTERPARTY_WRITE==='1'
const stalled=process.env.UPT_COUNTERPARTY_STALLED_READS==='1'
const labels={
 nl:['Relaties konden niet worden geladen.','De gekozen relatie kon niet worden geladen.','Opnieuw proberen','Deze relatie is niet meer beschikbaar.','Terug naar de lijst'],
 fr:['Impossible de charger les contacts.','Impossible de charger le contact sélectionné.','Réessayer','Ce contact n’est plus disponible.','Retour à la liste'],
 en:['Could not load counterparties.','Could not load the selected counterparty.','Try again','This counterparty is no longer available.','Back to the list'],
 de:['Kontakte konnten nicht geladen werden.','Der ausgewählte Kontakt konnte nicht geladen werden.','Erneut versuchen','Dieser Kontakt ist nicht mehr verfügbar.','Zurück zur Liste'],
}
const contact='b2750f5e-ca56-4d3e-83cf-63ccaeb2a722'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[listError,recordError,retry,notFound,back]] of Object.entries(labels))for(const mobile of [false,true]){
  if((before||malformedFieldsBefore||unconfirmedWriteBefore)&&(locale!=='nl'||mobile))continue
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  const writes=[]
  let outage='', malformed='', missing=false, acceptWrite=false
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     writes.push(r.request().headers()['x-upt-original-action']??'action')
     if(writeMode&&acceptWrite)return r.fulfill({json:{value:['object',[['saved',['value',true]]]],refresh:false}})
     if(unconfirmedWriteBefore||writeMode){
      // A mock response offers no receipt for the deliberate synthetic write.
      return r.fulfill({status:503,json:{error:'platform_operation_unknown'}})
     }
     return r.fulfill({status:403,json:{}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const exact=key==='admin_counterparties'&&loc.searchParams.get('id')==='eq.'+contact
    if(key==='admin_counterparties'&&outage===(exact?'record':'list')){
     if(stalled)return
     return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    }
    if(key==='admin_counterparties'&&malformed===(exact?'record':'list')){
     const json=exact?[{id:'96645fd1-9c0a-4355-9d26-e07fcbaa3962',kind:'supplier',name:'Wrong fixture'}]:{unexpected:[]}
     return r.fulfill({status:200,json,headers})
    }
    if(exact&&malformed==='fields'){
     const json=[{id:contact,name:'Fixture Supplier',kind:'supplier',vat_number:null,
      enterprise_number:null,email:'fixture@example.invalid',street_address:{unexpected:'wrong address'},
      postal_code:null,city:null,country_code:null}]
     return r.fulfill({status:200,json,headers})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='events'?[event]:
     key==='admin_counterparties'&&!(exact&&missing)?[{id:contact,name:'Fixture Supplier',kind:'supplier',vat_number:null,
      enterprise_number:null,email:'fixture@example.invalid',street_address:null,postal_code:null,city:null,country_code:null}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'0-0/'+(Array.isArray(json)?json.length:1)}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   const goto=async target=>{await evidence?.start(page);await page.goto(target,{waitUntil:'domcontentloaded'})}
   const list=page.locator('article').getByText('Fixture Supplier',{exact:true})
   const edit=page.locator('form').filter({has:page.locator('input[name="id"]')})
   for(const pathOf of before?paths.slice(0,1):paths){
    const target=origin+pathOf+'?q=Fixture&kind=supplier&page=2'
    const editUrl=target+'&edit='+contact
    if(unconfirmedWriteBefore){
     await goto(target)
     const form=page.locator('form').filter({has:page.locator('input[name="name"]'),hasNot:page.locator('input[name="id"]')})
     await form.locator('input[name="name"]').fill('Fictieve niet-bevestigde leverancier')
     const submit=form.getByRole('button',{name:'Opslaan',exact:true})
     const reply=page.waitForResponse(response=>response.url()===origin+'/api/migration/actions')
     await tap(submit)
     assert.equal((await reply).status(),503)
     const variant=await Promise.race([
      page.waitForURL(url=>url.href!==target,{timeout:3500}).then(()=> 'navigated'),
      page.getByText('Fout melden',{exact:false}).first().waitFor({timeout:3500}).then(()=> 'error boundary'),
     ]).catch(()=> 'stayed')
     if(variant==='stayed'){
      assert.equal(await submit.isEnabled(),true)
      await tap(submit)
      await page.waitForFunction(()=>document.querySelector('input[name="name"]')!==null)
      assert.equal(writes.length,2,'synthetic write can be repeated without a confirmed first result')
     }else{
      assert.equal(writes.length,1)
      assert.equal(await form.locator('input[name="name"]').count(),0,'the unconfirmed draft is no longer reachable')
     }
     console.log('Reproduced unconfirmed counterparty action',pathOf,variant,writes.length)
     writes.length=0
     continue
    }
    if(malformedFieldsBefore){
     malformed='fields'
     await goto(editUrl)
     await edit.locator('input[name="street_address"]').waitFor()
     assert.equal(await edit.locator('input[name="street_address"]').inputValue(),'[object Object]')
     assert.deepEqual(writes,[])
     console.log('Reproduced malformed address offered as editable counterparty data',pathOf)
     continue
    }
    if(writeMode){
     const [reload,saved]={
      nl:['Controleer de lijst met relaties','Relatie opgeslagen.'],
      fr:['Vérifier la liste des contacts','Contact enregistré.'],
      en:['Check the counterparty list','Counterparty saved.'],
      de:['Kontaktliste prüfen','Kontakt gespeichert.'],
     }[locale]
     for(const update of [false,true]){
      const here=update?editUrl:target
      const form=update?edit:page.locator('form').filter({has:page.locator('input[name="name"]'),hasNot:page.locator('input[name="id"]')})
      const name=form.locator('input[name="name"]')
      const submit=form.locator('button[type="submit"]')
      acceptWrite=false
      const start=writes.length
      await goto(here)
      await name.fill('Fictieve lokale invoer')
      await tap(submit)
      const review=form.getByRole('button',{name:reload,exact:true})
      await review.waitFor()
      assert.equal(page.url(),here)
      assert.equal(await submit.isDisabled(),true)
      assert.equal(await name.inputValue(),'Fictieve lokale invoer')
      assert.equal(writes.length,start+1)
      acceptWrite=true
      await tap(review)
      await name.waitFor()
      await review.waitFor({state:'hidden'})
      assert.equal(page.url(),here)
      assert.equal(writes.length,start+1,'read-only review must not repeat the write')
      await name.fill('Fictieve gecontroleerde invoer')
      await tap(submit)
      await form.getByText(saved,{exact:true}).waitFor()
      assert.equal(page.url(),here)
      assert.equal(writes.length,start+2)
      assert.equal(await name.inputValue(),update?'Fictieve gecontroleerde invoer':'')
     }
     console.log('PASS counterparty create and edit need read-only review after an unconfirmed outcome',pathOf,locale,mobile?'mobile':'desktop')
     writes.length=0
     continue
    }
    outage='list'
    await goto(target)
    if(before){
     await page.getByText('Opslaan of laden mislukt.',{exact:true}).waitFor()
     assert.equal(await page.getByRole('link',{name:retry,exact:true}).count(),0)
     console.log('Reproduced list read failure presenting a save-or-load warning without recovery')
     outage='';missing=true
     await goto(target+'&edit='+contact)
     await list.waitFor()
     assert.equal(await edit.count(),0)
     assert.equal(await page.getByRole('alert').count(),0)
     await evidence?.finish(page)
     console.log('Reproduced absent selected record silently leaving the editing path')
     continue
    }
    const panel=kind=>page.locator('[data-counterparty-read-state="'+kind+'"]')
    const recover=async (target,kind,label)=>{
     const p=panel(kind),link=p.getByRole('link',{name:retry,exact:true})
     await p.getByText(label,{exact:true}).waitFor({timeout:stalled?8500:12000})
     assert.equal(page.url(),target)
     assert.doesNotMatch(await p.textContent(),/PRIVATE/)
     outage=''
     await evidence?.finish(page)
     await evidence?.start(page)
     await tap(link)
     await p.waitFor({state:'detached'})
     await (kind==='record'?edit:list).waitFor()
     assert.equal(page.url(),target)
     await evidence?.finish(page)
    }
    await recover(target,'list',listError)
    await list.waitFor()
    outage='record'
    await goto(editUrl)
    await list.waitFor()
    assert.equal(await edit.count(),0)
    await recover(editUrl,'record',recordError)
    assert.equal(await edit.locator('input[name="name"]').inputValue(),'Fixture Supplier')
    malformed='fields'
    await goto(editUrl)
    await panel('record').waitFor()
    assert.equal(await edit.count(),0)
    await list.waitFor()
    assert.equal(page.url(),editUrl)
    await evidence?.finish(page)
    malformed='record'
    await goto(editUrl)
    await panel('record').waitFor()
    assert.equal(await edit.count(),0)
    await evidence?.finish(page)
    malformed='list'
    await goto(target)
    await panel('list').waitFor()
    assert.equal(await list.count(),0)
    await evidence?.finish(page)
    malformed=''
    missing=true
    await goto(editUrl)
    const absent=panel('missing')
    await absent.getByText(notFound,{exact:true}).waitFor()
    assert.equal(await edit.count(),0)
    await evidence?.finish(page)
    await evidence?.start(page)
    await tap(absent.getByRole('link',{name:back,exact:true}))
    await absent.waitFor({state:'detached'})
    await list.waitFor()
    assert.equal(page.url(),target)
    await evidence?.finish(page)
    assert.deepEqual(writes,[])
    missing=false
    console.log('PASS filtered counterparty list, read retry and missing record stay in one portal',pathOf,locale,mobile?'mobile':'desktop')
   }
  }catch(error){console.error('Admin-only counterparty fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
