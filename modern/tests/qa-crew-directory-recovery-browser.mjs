import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const approvalsOnly=process.env.UPT_PERSONNEL_APPROVALS_ONLY==='1'
const beforePages=process.env.UPT_CREW_PAGES_BEFORE==='1',pagesOnly=beforePages||process.env.UPT_CREW_PAGES_ONLY==='1'
const beforeProfiles=process.env.UPT_CREW_PROFILES_BEFORE==='1',profilesOnly=beforeProfiles||process.env.UPT_CREW_PROFILES_ONLY==='1'
const port=approvalsOnly||pagesOnly||profilesOnly?0:55446, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'crew-directory-read-recovery-routed',
 tracked:['app/(app)/crew/page.tsx'],
}):null
const colleague={id:'f2ce260f-a0de-46ab-a168-ddc9ed585b53',full_name:'Crew fixture',phone_number:null,approved:true,role:'staff',account_blocked:false,profile_photo_url:null}
const deadlineOnly=process.env.UPT_CREW_READ_DEADLINE_ONLY==='1'
const blockedColleague={...colleague,id:'f2ce260f-a0de-46ab-a168-ddc9ed585b54',full_name:'Blocked fixture',approved:false,account_blocked:true}
const pendingColleague={...colleague,id:'f2ce260f-a0de-46ab-a168-ddc9ed585b55',full_name:'Pending fixture',approved:false,account_blocked:false}
const blockLabels={
 nl:['Blokkeren','Deblokkeren','Status controleren','Wijziging niet bevestigd. Controleer de status voordat je het opnieuw probeert.'],
 fr:['Bloquer','Débloquer','Vérifier le statut','La modification n’est pas confirmée. Vérifiez son statut avant de réessayer.'],
 en:['Block','Unblock','Check status','The change was not confirmed. Check its status before trying again.'],
 de:['Sperren','Entsperren','Status prüfen','Die Änderung ist nicht bestätigt. Prüfe den Status, bevor du es erneut versuchst.'],
}
const copy={
 nl:['Personeelslijst kon niet worden geladen.','Personeelsgegevens konden niet worden geladen.','Opnieuw proberen','actief','Komende shifts niet beschikbaar','Openstaande toewijzingen niet beschikbaar','Portaalrollen niet beschikbaar','komende shifts','openstaande toewijzingen','Reden voor blokkering (optioneel)'],
 fr:['Impossible de charger la liste du personnel.','Impossible de charger les données du personnel.','Réessayer','en service','Services à venir indisponibles','Missions ouvertes indisponibles','Rôles des portails indisponibles','services à venir','missions ouvertes','Motif du blocage (facultatif)'],
 en:['Could not load the staff directory.','Could not load staff details.','Try again','active','Upcoming shifts unavailable','Open assignments unavailable','Portal roles unavailable','upcoming shifts','open assignments','Reason for blocking (optional)'],
 de:['Die Personalliste konnte nicht geladen werden.','Personaldaten konnten nicht geladen werden.','Erneut versuchen','aktiv','Anstehende Schichten nicht verfügbar','Offene Zuweisungen nicht verfügbar','Portalrollen nicht verfügbar','anstehende Schichten','offene Zuweisungen','Grund für die Sperre (optional)'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,words] of (beforePages?Object.entries(copy).slice(0,1):Object.entries(copy)))for(const mobile of (beforePages?[false]:[false,true])){
 const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  let stage='',isAdmin=false,writes=0,localActionAttempts=0
  const requests=[],directoryOffsets=[],profileOffsets=[]
  if(deadlineOnly||approvalsOnly)await ctx.addInitScript(()=>{
   const original=globalThis.setTimeout
   globalThis.setTimeout=(fn,ms,...args)=>original(fn,ms===6500||ms===1200||ms===8000?220:ms,...args)
  })
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   const photoRequest=loc.pathname.includes('/storage/v1/object/sign/profile-photos')
   if(!photoRequest&&!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
   if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&stage==='receipt'){
    localActionAttempts++
    assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'lib/actions/personnel.ts#setPersonnelBlock')
    return r.fulfill({status:409,json:{code:'crew_confirmation_unconfirmed',error:blockLabels[locale][3]}})
   }
   if(loc.origin!==database)return r.fulfill({status:404,json:{}})
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Retry-After','retry-after':'0'}
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   if(stage==='stall:'+key||(stage==='stall:photo'&&photoRequest)){
    requests.push(key)
    return
   }
   if(stage==='malformedOffice'&&key==='upt_crew_directory')return r.fulfill({status:200,json:null,headers})
   if(stage===key)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
   const json=key==='upt_current_session_context'?[isAdmin?{...profile,role:'admin',effective_role:'admin'}:profile]:loc.pathname==='/auth/v1/user'?actor:
    key==='upt_is_admin'?isAdmin:key==='upt_my_portal_assignments'?[{portal:'events',role:'event_staff',approved:true,revoked_at:null},...(approvalsOnly?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]) ]:
    key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
    key==='upt_admin_personnel_details_v2'?[stage==='stall:photo'?{...colleague,profile_photo_url:'fixture.png'}:colleague,blockedColleague,stage==='stall:photo'?{...pendingColleague,profile_photo_url:'pending-fixture.png'}:pendingColleague]:key==='upt_crew_directory'?[colleague]:[]
   if(['upt_admin_personnel_details_v2','upt_crew_directory'].includes(key)&&!approvalsOnly&&
      (stage.startsWith('profile-pages')||r.request().headers().prefer?.includes('count=exact'))){
    const from=Number(loc.searchParams.get('offset')||0),limit=Math.min(500,Number(loc.searchParams.get('limit')||500))
    profileOffsets.push([key,from])
    const rows=stage.startsWith('profile-pages')?Array.from({length:501},(_,n)=>n===500?colleague:{
     ...pendingColleague,id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
     full_name:'A Fixture '+String(n).padStart(3,'0'),
    }):json
    const data=stage==='profile-pages-partial'&&from>0?[]:rows.slice(from,from+limit)
    return r.fulfill({status:200,json:data,headers:{...headers,'content-range':(data.length?`${from}-${from+data.length-1}`:'*')+'/'+rows.length,
     'access-control-expose-headers':'Content-Range, Retry-After'}})
   }
   if(['shifts','task_assignments','portal_role_assignments'].includes(key)&&!approvalsOnly){
    const from=Number(loc.searchParams.get('offset')||0),limit=Math.min(500,Number(loc.searchParams.get('limit')||500))
    directoryOffsets.push([key,from])
    const full=stage==='full-pages'||stage==='partial-task-page'
    const rows=full?Array.from({length:501},(_,n)=>({id:String(n),user_id:key==='portal_role_assignments'&&n<500?'other-fixture-'+n:colleague.id,
     role:'administrative_staff',portal:'administration',approved:true,revoked_at:null,status:'PENDING',role_name:'Fixture shift',
     scheduled_start:'2034-01-02T10:00:00Z',scheduled_end:'2034-01-02T12:00:00Z',events:{name:'Fixture event'},workplaces:{name:'Fixture workplace'}})):[]
    const data=stage==='partial-task-page'&&key==='task_assignments'&&from>0?[]:rows.slice(from,from+limit)
    return r.fulfill({status:200,json:data,headers:{...headers,'content-range':(data.length?`${from}-${from+data.length-1}`:'*')+'/'+rows.length,
     'access-control-expose-headers':'Content-Range, Retry-After'}})
   }
   if(approvalsOnly&&['portal_role_assignments','upt_organization_leadership','upt_personnel_role_slots'].includes(key)){
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'*/0','access-control-expose-headers':'Content-Range, Retry-After'}})
   }
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage();page.setDefaultTimeout(7500)
  const url=origin+'/crew?user='+colleague.id
  const [staffError,adminError,retryLabel,active,shiftsUnknown,tasksUnknown,portalsUnknown,shifts,tasks,reason]=words
  const retry=page.getByRole('link',{name:retryLabel,exact:true})
  const card=page.locator('article').filter({has:page.getByRole('heading',{name:colleague.full_name,exact:true})})
  if(profilesOnly||(!pagesOnly&&!approvalsOnly&&!deadlineOnly&&locale==='nl'&&!mobile)){
   for(const adminView of beforeProfiles?[true]:[false,true]){
    isAdmin=adminView;stage='profile-pages';profileOffsets.length=0
    const directory=adminView?'upt_admin_personnel_details_v2':'upt_crew_directory'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    if(beforeProfiles){
     await page.getByText('0 '+active,{exact:true}).waitFor()
     assert.equal(await card.count(),0)
     console.log('Reproduced capped directory omitting active personnel from page two')
     break
    }
    await card.waitFor()
    if(adminView)await page.getByText('1 '+active,{exact:true}).waitFor()
    assert.deepEqual(profileOffsets.filter(([name])=>name===directory).map(([,from])=>from),[0,500])
    stage='profile-pages-partial'
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await page.getByRole('alert').getByText(adminView?adminError:staffError,{exact:true}).waitFor()
    assert.equal(await card.count(),0)
    stage='profile-pages'
    await (mobile?retry.tap():retry.click())
    await card.waitFor()
    assert.equal(page.url(),url)
    assert.equal(writes,0)
    console.log('PASS complete personnel profile pagination',locale,mobile?'mobile':'desktop',adminView?'admin':'staff')
    await evidence?.finish(page)
   }
   if(profilesOnly)continue
   stage=''
  }
  if(pagesOnly||(!approvalsOnly&&!deadlineOnly&&locale==='nl'&&!mobile)){
   isAdmin=true;stage='full-pages';directoryOffsets.length=0
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   if(beforePages){
    await card.getByText('500 '+tasks,{exact:true}).waitFor()
    assert.equal(await card.getByText('501 '+tasks,{exact:true}).count(),0)
    console.log('Reproduced capped task list appearing as the complete personnel count')
    continue
   }
   await card.getByText('501 '+tasks,{exact:true}).waitFor()
   await card.getByText('501 '+shifts,{exact:true}).waitFor()
   for(const table of ['shifts','task_assignments','portal_role_assignments'])
    assert.deepEqual(directoryOffsets.filter(([name])=>name===table).map(([,from])=>from),[0,500])
   stage='partial-task-page'
   await page.goto(url,{waitUntil:'domcontentloaded'})
   await card.getByText(tasksUnknown,{exact:true}).waitFor()
   await card.getByText('501 '+shifts,{exact:true}).waitFor()
   assert.equal(await card.getByText('500 '+tasks,{exact:true}).count(),0)
   stage='full-pages'
   await (mobile?retry.tap():retry.click())
   await card.getByText('501 '+tasks,{exact:true}).waitFor()
   assert.equal(page.url(),url)
   assert.equal(writes,0)
   console.log('PASS personnel shifts, tasks and roles use complete paginated data',locale,mobile?'mobile':'desktop')
   if(pagesOnly){await evidence?.finish(page);continue}
   await evidence?.finish(page)
   stage=''
  }
  if(approvalsOnly){
   const approvalError={nl:'Accountaanvragen konden niet worden geladen.',fr:'Les demandes de compte n’ont pas pu être chargées.',en:'Account requests could not be loaded.',de:'Kontoanträge konnten nicht geladen werden.'}[locale]
   const directoryError={nl:'De personeelslijst kon niet worden geladen.',fr:'Impossible de charger le personnel.',en:'Could not load staff directory.',de:'Das Personalverzeichnis konnte nicht geladen werden.'}[locale]
   const pending=page.getByRole('heading',{name:pendingColleague.full_name,exact:true})
   const office=origin+'/portals/administration/personnel'
   isAdmin=true
   for(const approvalsUrl of [origin+'/personnel?user='+pendingColleague.id,office+'?view=approvals&user='+pendingColleague.id]){
    stage='stall:upt_admin_personnel_details_v2'
    const before=requests.length
    await page.goto(approvalsUrl,{waitUntil:'domcontentloaded'})
    await page.getByText(approvalError,{exact:true}).waitFor({timeout:2600})
    assert.equal(requests.length,before+1)
    assert.equal(await pending.count(),0)
    stage='stall:upt_personnel_role_slots'
    await (mobile?retry.tap():retry.click())
    await pending.waitFor({timeout:2600})
    assert.equal(requests.length,before+2)
    assert.equal(await page.locator('select[name=role_one]').count(),0)
    stage='stall:photo'
    await page.goto(approvalsUrl,{waitUntil:'domcontentloaded'})
    await pending.waitFor({timeout:2600})
    assert.equal(requests.length,before+3)
    assert.equal(await page.locator('article').filter({has:pending}).locator('img').count(),0)
    assert.equal(page.url(),approvalsUrl)
   }
   isAdmin=false
   stage='malformedOffice'
   await page.goto(office,{waitUntil:'domcontentloaded'})
   await page.getByRole('alert').getByText(directoryError,{exact:true}).waitFor({timeout:2600})
   assert.equal(await page.getByText(colleague.full_name,{exact:true}).count(),0)
   stage=''
   const officeRetry=page.getByRole('button',{name:retryLabel,exact:true})
   await (mobile?officeRetry.tap():officeRetry.click())
   await page.getByText(colleague.full_name,{exact:true}).waitFor()
   assert.equal(page.url(),office)
   assert.equal(writes,0)
   console.log('PASS Actual Admin and Administration approvals and staff directory recover in place',locale,mobile?'mobile':'desktop')
   continue
  }
  if(deadlineOnly){
   for(const [key,text] of [['upt_crew_directory',staffError],['upt_admin_personnel_details_v2',adminError]]){
    isAdmin=key==='upt_admin_personnel_details_v2'
    stage='stall:'+key
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await page.getByRole('alert').getByText(text,{exact:true}).waitFor({timeout:2600})
    assert.equal(requests.filter(value=>value===key).length,1)
    assert.equal(await card.count(),0)
    stage=''
    await (mobile?retry.tap():retry.click())
    await card.waitFor()
    assert.equal(page.url(),url)
   }
   for(const [key,text] of [['shifts',shiftsUnknown],['task_assignments',tasksUnknown],['portal_role_assignments',portalsUnknown]]){
    stage='stall:'+key
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await card.waitFor({timeout:2600})
    await page.getByRole('status').getByText(text,{exact:true}).waitFor()
    assert.equal(requests.filter(value=>value===key).length,1)
    assert.equal(await page.getByText('1 '+active,{exact:true}).count(),1)
   }
   stage='stall:photo'
   const photosBefore=requests.length
   await page.goto(url,{waitUntil:'domcontentloaded'})
   await card.waitFor({timeout:2600})
   assert.equal(requests.length,photosBefore+1)
   assert.equal(await card.locator('img').count(),0)
   assert.equal(page.url(),url)
   assert.equal(writes,0)
   console.log('PASS Six personnel reads stay bounded; denied media never blocks or replays',locale,mobile?'mobile':'desktop')
   continue
  }
  for(const [failed,text] of [['upt_crew_directory',staffError],['upt_admin_personnel_details_v2',adminError]]){
   isAdmin=failed==='upt_admin_personnel_details_v2'
   stage=failed
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   await page.getByRole('alert').getByText(text,{exact:true}).waitFor()
   assert.equal(await page.getByText('0 '+active,{exact:true}).count(),0)
   assert.equal(await card.count(),0)
   stage=''
   await evidence?.finish(page)
   await evidence?.start(page)
   await (mobile?retry.tap():retry.click())
   await card.waitFor()
   assert.equal(await retry.count(),0)
   assert.equal(page.url(),url)
   await evidence?.finish(page)
  }
  assert.equal(await page.getByText('1 '+active,{exact:true}).count(),1)
  await page.getByLabel(reason,{exact:true}).waitFor()
  assert.ok(await page.getByLabel(reason,{exact:true}).getAttribute('aria-describedby'))
  for(const [failed,label] of [['shifts',shiftsUnknown],['task_assignments',tasksUnknown],['portal_role_assignments',portalsUnknown]]){
   stage=failed
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   await page.getByRole('status').getByText(label,{exact:true}).waitFor()
   await card.waitFor()
   assert.equal(await page.getByText('1 '+active,{exact:true}).count(),1)
   if(failed==='shifts')assert.equal(await card.getByText('0 '+shifts,{exact:true}).count(),0)
   if(failed==='task_assignments')assert.equal(await card.getByText('0 '+tasks,{exact:true}).count(),0)
   stage=''
   await evidence?.finish(page)
   await evidence?.start(page)
   await (mobile?retry.tap():retry.click())
   await card.getByText('0 '+shifts,{exact:true}).waitFor()
   await card.getByText('0 '+tasks,{exact:true}).waitFor()
   assert.equal(await retry.count(),0)
   assert.equal(await card.getAttribute('id'),'personnel-focus')
   assert.equal(page.url(),url)
   await evidence?.finish(page)
   assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
  }
  assert.equal(writes,0)
  const [block,unblock,check,unknown]=blockLabels[locale]
  const blockedCard=page.locator('article').filter({has:page.getByRole('heading',{name:blockedColleague.full_name,exact:true})})
  await blockedCard.getByRole('button',{name:unblock,exact:true}).waitFor()
  assert.equal(await page.getByRole('heading',{name:pendingColleague.full_name,exact:true}).count(),0)
  assert.equal(await page.getByText('1 '+active,{exact:true}).count(),1)
  stage='receipt'
  const reasonField=card.getByRole('textbox',{name:reason,exact:true})
  const submit=card.getByRole('button',{name:block,exact:true})
  await reasonField.fill('Fictieve notitie')
  await (mobile?submit.tap():submit.click())
  await card.getByRole('alert').getByText(unknown,{exact:true}).waitFor()
  assert.equal(await reasonField.inputValue(),'Fictieve notitie')
  assert.equal(await submit.isDisabled(),true)
  const readOnly=card.getByRole('link',{name:check,exact:true})
  stage=''
  await (mobile?readOnly.tap():readOnly.click())
  await card.waitFor()
  assert.equal(page.url(),url)
  assert.equal(localActionAttempts,1)
  assert.equal(writes,1)
  const approvalsUrl=origin+'/personnel?user='+pendingColleague.id
  await page.goto(approvalsUrl,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:pendingColleague.full_name,exact:true}).waitFor()
  assert.equal(await page.getByRole('heading',{name:blockedColleague.full_name,exact:true}).count(),0)
  assert.equal(page.url(),approvalsUrl)
  assert.equal(writes,1)


  console.log('PASS Actual Crew directory failure, Admin partial data recovery, correct active count and optional reason',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
