import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55416, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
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
 const record={id:eventId,name:'Fictief evenement',status:'draft',startAt:'2035-01-01T10:00:00Z',endAt:'2035-01-01T12:00:00Z',ended:false,registrationDeadline:null,maxJoiners:null}
 const snapshot={event:record,staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},sales:{netCents:0,merchCents:0,tokenCents:0},readiness:{responsiblesReady:false,staffingReady:false,briefingReady:false,openingReady:false,inventoryReady:false,noOpenIncidents:true}}
 const labels={nl:'Kassategels',fr:'Tuiles de caisse',en:'Register tiles',de:'Kassenkacheln'}
 for(const [locale,heading] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let layouts=0,catalogues=0,writes=0,stage='template'
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||/(?:save|assign|set|configure)_/.test(key)))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_register_layout_library_list'){assert.equal(stage,'template');layouts++}
    if(key==='upt_own_register_admin_snapshot'){
     assert.equal(stage,'catalogue')
     assert.equal(r.request().postDataJSON().p_event,eventId)
     catalogues++
     return r.fulfill({status:200,json:{mode:null,station:null,canConfigure:true,canArchive:true,canEdit:true,workplaces:[],stock:[],tiles:[]},headers})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_event_command_snapshot'?snapshot:
     key==='upt_admin_event_lifecycle_get'?{}:
     key==='upt_event_readiness_details'?{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]}:
     key==='events'?[{id:eventId,name:record.name,status:record.status,created_by:actorId,start_at:record.startAt,end_at:record.endAt,venue:'Fictieve zaal'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(), adminPath=origin+'/events/'+eventId+'/command'
   page.setDefaultTimeout(7500)
   for(const [step,url,expectedStage] of [['defaultTiles','/sales?tab=register&scope=template','template'],['catalogueStock','/sales?event='+eventId+'&tab=register','catalogue']]){
    stage=expectedStage
    await page.goto(adminPath,{waitUntil:'domcontentloaded'})
    const link=page.locator('#event-step-'+step+' a')
    await link.waitFor({state:'attached'})
    assert.equal(await link.getAttribute('href'),url)
    const details=page.locator('details').filter({has:link})
    assert.equal(await details.count(),1)
    if(await details.getAttribute('open')===null){
     const summary=details.locator(':scope > summary')
     await (mobile?summary.tap():summary.click())
    }
    const read=page.waitForResponse(response=>response.url().endsWith(expectedStage==='catalogue'?'/upt_own_register_admin_snapshot':'/upt_register_layout_library_list')&&response.ok())
    await (mobile?link.tap():link.click())
    await page.waitForURL(origin+url)
    await page.getByRole('heading',{name:heading,exact:true,level:1}).waitFor()
    await read
    if(expectedStage==='catalogue')assert.equal(await page.locator('select[name="event"]').inputValue(),eventId)
    else await page.locator('nav a[aria-current="page"][href="/sales?tab=register&scope=template"]').waitFor()
   }
   assert.ok(layouts>0)
   assert.ok(catalogues>0)
   assert.equal(writes,0)
   console.log('PASS existing Admin register destinations via checklist controls:',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
