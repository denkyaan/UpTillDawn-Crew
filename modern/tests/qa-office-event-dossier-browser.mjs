import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55413, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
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
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const record={id:eventId,name:'Fictief evenement',status:'closed',startAt:'2025-01-01T10:00:00Z',endAt:'2025-01-01T12:00:00Z',ended:true,registrationDeadline:null,maxJoiners:null}
 const snapshot={event:record,staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},sales:{netCents:0,merchCents:0,tokenCents:0},readiness:{responsiblesReady:false,staffingReady:false,briefingReady:false,openingReady:false,inventoryReady:false,noOpenIncidents:true}}
 const labels={
  nl:['Administratie tijdelijk niet beschikbaar','Opnieuw proberen','Post-event rapport','Niet beschikbaar'],
  fr:['Administration temporairement indisponible','Réessayer','Rapport après événement','Indisponible'],
  en:['Administration temporarily unavailable','Try again','Post-event report','Unavailable'],
  de:['Verwaltung vorübergehend nicht verfügbar','Erneut versuchen','Veranstaltungsbericht','Nicht verfügbar'],
 }
 for(const [locale,[temporary,retry,reportTitle,unknown]] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='snapshot-down',writes=0,reportReads=new Set()
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||key==='upt_admin_event_lifecycle_set'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_event_command_snapshot'){
     if(stage==='snapshot-down')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture snapshot interrupted'},headers})
     if(stage==='denied')return r.fulfill({status:403,json:{code:'42501',message:'fixture denied'},headers})
     return r.fulfill({status:200,json:snapshot,headers})
    }
    const reportSource=['shifts','work_sessions','incidents'].includes(key)&&loc.searchParams.get('event_id')==='eq.'+eventId
    if(reportSource){
     reportReads.add(key)
     if(stage==='report-down')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture report interrupted'},headers})
     const responseHeaders={...headers,'access-control-expose-headers':'content-range','content-range':stage==='truncated'&&key==='work_sessions'?'0-0/2':stage==='truncated'&&key==='incidents'?'0-3/4':'*/0'}
     if(method==='HEAD')return r.fulfill({status:200,headers:responseHeaders})
     const json=stage==='truncated'&&key==='work_sessions'?[{user_id:actorId,started_at:record.startAt,ended_at:record.endAt}]:[]
     return r.fulfill({status:200,json,headers:responseHeaders})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_admin_event_lifecycle_get'?{}:
     key==='upt_event_readiness_details'?{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]}:
     key==='events'?[{id:eventId,name:record.name,status:record.status,created_by:actorId,start_at:record.startAt,end_at:record.endAt,venue:'Fictieve zaal'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(),path=origin+'/portals/administration/modules/events/'+eventId+'/command'
   page.setDefaultTimeout(15000)
   await page.goto(path,{waitUntil:'domcontentloaded'})
   await page.getByRole('heading',{name:temporary,exact:true}).waitFor()
   assert.equal(page.url(),path)
   assert.equal(reportReads.size,0,'temporary snapshot outage may not start end-report reads')
   const retryLink=page.getByRole('link',{name:retry,exact:true})
   stage='report-down'
   await (mobile?retryLink.tap():retryLink.click())
   const panel=page.locator('[data-event-end-report]')
   await panel.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
   await panel.getByRole('status').waitFor()
   assert.equal(page.url(),path)
   assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,4),[unknown,unknown,unknown,unknown])
   assert.deepEqual([...reportReads].sort(),['incidents','shifts','work_sessions'])
   stage='truncated'
   await page.reload()
   await panel.getByRole('status').waitFor()
   const partial=(await panel.locator('b').allTextContents()).slice(0,4)
   assert.deepEqual(partial,['0',unknown,unknown,'4'])
   stage='verified-empty'
   await page.reload()
   await panel.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
   assert.equal(await panel.getByRole('status').count(),0)
   assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,4).map(v=>v.match(/\d+/g)),[['0'],['0'],['0','0'],['0']])
   stage='denied'
   reportReads.clear()
   await page.reload()
   await page.waitForURL(origin+'/portals/administration/modules/events')
   assert.equal(reportReads.size,0,'confirmed denial must not start end-report reads')
   assert.equal(writes,0)
   console.log('PASS Office exact dossier retry, denied guard, unknown vs zero end report',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
