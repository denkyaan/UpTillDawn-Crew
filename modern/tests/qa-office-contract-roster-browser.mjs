import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const port=55421, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const originalMapping=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'
const evidence=builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,
 fixture:originalMapping?'office-contract-original':'office-contract-route-runtime',
 tracked:originalMapping?[
 'components/administration/artist-contract-roster.tsx',
 'app/(app)/portals/administration/modules/contracts/page.tsx',
 'app/(app)/portals/administration/modules/[slug]/page.tsx',
 'app/(app)/portals/administration/modules/artists/new/page.tsx',
 ]:['modern/src/original/runtime.tsx']})

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const copies={
 nl:['Artiesten en contractdossiers','Het gekozen evenement is niet beschikbaar.','Contractdossiers konden niet worden geladen.','Opnieuw proberen','Geen contractdossiers gevonden.','Nieuw contract opstellen','Alle contractdossiers tonen'],
 fr:['Artistes et dossiers contractuels','L’événement sélectionné est indisponible.','Impossible de charger les dossiers.','Réessayer','Aucun dossier contractuel.','Créer un contrat','Voir tous les dossiers'],
 en:['Artists and contract cases','The selected event is unavailable.','Unable to load contract cases.','Try again','No contract cases found.','Create contract','Show all contract cases'],
 de:['Künstler und Vertragsakten','Die gewählte Veranstaltung ist nicht verfügbar.','Vertragsakten konnten nicht geladen werden.','Erneut versuchen','Keine Vertragsakten gefunden.','Vertrag erstellen','Alle Vertragsakten anzeigen'],
}
const draftHeadings={nl:'Nieuw DJ-contract',fr:'Nouveau contrat DJ',en:'New DJ contract',de:'Neuer DJ-Vertrag'}
const bookingId='2398592a-cb8d-4c43-b2b7-bb070754d5cf', missingId='39b5abdd-744e-44cf-afb5-027a14cabf7e'
const path=origin+'/portals/administration/modules/contracts', selected=path+'?event='+eventId.toUpperCase()
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,words] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const eventReads=[],caseReads=[]
   let errorAt='',empty=false,writes=0,draftReadinessReads=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST')return r.fulfill({status:200,json:{value:[]}})
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='events')eventReads.push(loc.searchParams.get('id'))
    if(key==='admin_artist_bookings'){
     if(method!=='GET')writes++
     if(loc.searchParams.get('select')==='id'&&loc.searchParams.get('limit')==='1'&&!loc.searchParams.has('event_id'))draftReadinessReads++
     else caseReads.push(loc.searchParams.get('event_id'))
    }
    if(key===errorAt&&(key!=='admin_artist_bookings'||loc.searchParams.has('event_id')))return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture unavailable'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'&&loc.searchParams.get('id')==='eq.'+eventId?[{id:eventId,name:'Synthetic event'}]:
     key==='admin_artist_bookings'&&!empty&&loc.searchParams.get('event_id')==='eq.'+eventId?[{id:bookingId,artist_name:'Synthetic artist',status:'negotiating'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    if(Array.isArray(json)&&(r.request().headers().prefer||'').includes('count=exact')){
     const start=Number(loc.searchParams.get('offset')||0)
     return r.fulfill({status:200,json,headers:{...headers,'content-range':(json.length?`${start}-${start+json.length-1}`:'*')+'/'+json.length,
      'access-control-expose-headers':'Content-Range'}})
    }
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   await evidence?.start(page)
   const roster=page.locator('section').filter({has:page.getByRole('heading',{name:words[0],exact:true})})
   const create=roster.getByRole('link',{name:words[5],exact:true})
   for(const invalid of ['?event='+missingId,'?event=invalid','?event=','?event='+eventId+'&event='+missingId]){
    await page.goto(path+invalid,{waitUntil:'domcontentloaded'})
    await roster.getByText(words[1],{exact:false}).waitFor()
    assert.equal(await create.count(),0)
    assert.equal(await roster.getByRole('link',{name:words[6]}).getAttribute('href'),'/portals/administration/modules/contracts')
    assert.deepEqual(caseReads,[])
   }
   assert.deepEqual(eventReads,['eq.'+missingId])
   errorAt='events'
   await page.goto(selected,{waitUntil:'domcontentloaded'})
   await roster.getByRole('alert').getByText(words[2],{exact:true}).waitFor()
   assert.deepEqual(caseReads,[])
   assert.equal(await create.count(),0,'no draft when the event itself could not be verified')
   errorAt='admin_artist_bookings'
   const retry=roster.getByRole('link',{name:words[3],exact:true})
   await (mobile?retry.tap():retry.click())
   await roster.getByRole('alert').getByText(words[2],{exact:true}).waitFor()
   assert.equal(page.url(),selected)
   const retries=caseReads.length
   assert.ok(retries>=1&&caseReads.every(x=>x==='eq.'+eventId))
   assert.equal(await create.count(),1,'a list outage must not block drafting for a verified event')
   assert.equal(await create.getAttribute('href'),'/portals/administration/modules/artists/new?contract=1&event='+eventId)
   assert.equal(await roster.getByText(words[4],{exact:true}).count(),0,'a failed read is never presented as an empty list')
   empty=true;errorAt=''
   await (mobile?retry.tap():retry.click())
   await roster.getByText(words[4],{exact:true}).waitFor()
   assert.equal(await create.getAttribute('href'),'/portals/administration/modules/artists/new?contract=1&event='+eventId)
   empty=false
   await page.reload({waitUntil:'domcontentloaded'})
   const linked=roster.getByRole('link',{name:'Synthetic artist',exact:true})
   await linked.waitFor()
   assert.equal(await linked.getAttribute('href'),'/portals/administration/modules/artists/'+bookingId+'/agreement')
   assert.equal(page.url(),selected)
   assert.equal(draftReadinessReads,0,'roster never consults draft readiness')
   assert.equal(caseReads.length,retries+2)
   assert.ok(caseReads.every(x=>x==='eq.'+eventId))
   // Follow the real link during a roster read outage, without submitting the draft.
   errorAt='admin_artist_bookings'
   await page.reload({waitUntil:'domcontentloaded'})
   await roster.getByRole('alert').getByText(words[2],{exact:true}).waitFor()
   await (mobile?create.tap():create.click())
   await page.getByRole('heading',{name:draftHeadings[locale],exact:true}).waitFor()
   const draft=page.locator('main[data-booking-create="contract"]')
   assert.equal(await draft.getAttribute('data-booking-create-state'),'ready')
   assert.equal(await draft.locator('select[name="event_id"]').inputValue(),eventId)
   assert.ok(draftReadinessReads>=1,'actual draft readiness is verified')
   const back=draft.locator('[data-booking-create-back]')
   await (mobile?back.tap():back.click())
   await roster.getByRole('alert').getByText(words[2],{exact:true}).waitFor()
   assert.equal(page.url(),path+'?event='+eventId)
   assert.ok(caseReads.every(x=>x==='eq.'+eventId))
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,exactEventOnly:true,neverFallBack:true,outageRetry:true,trueEmpty:true,casesLinked:true,draftOpensDuringScopedListOutage:true}))
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
