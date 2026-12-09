import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {adminAdministrationHref,adminAdministrationLabel} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const staffId="5c8d4478-71db-4d3e-a9bf-bfc1918c24cd",sheetId="b2750f5e-ca56-4d3e-83cf-63ccaeb2a722";
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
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
const rosterPath=adminAdministrationHref('admin-rosters'), timesheetsPath=adminAdministrationHref('admin-timesheets')
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  let rosterWrites=0,reviewWrites=0,reviewed=false
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'app/(app)/portals/administration/rosters/page.tsx#createProposal')
     rosterWrites++
     return r.fulfill({status:200,json:{value:['undefined'],refresh:true}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_review_timesheet'){
     assert.deepEqual(r.request().postDataJSON(),{p_timesheet:sheetId,p_approve:true})
     reviewWrites++;reviewed=true
     return r.fulfill({status:200,json:true,headers})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event]:
     key==='timesheets'?[{id:sheetId,event_id:eventId,user_id:staffId,status:reviewed?'approved':'submitted',submitted_at:'2034-01-03T14:00:00Z'}]:
     key==='upt_administration_timesheet_labels'?[{event_id:eventId,event_name:event.name,user_id:staffId,crew_name:'Fixture medewerker'}]:
     key==='admin_roster_proposals'&&rosterWrites?[{id:'ca33f575-24f3-4f11-829e-8ee3ae3b416e',title:'Fixture roster',status:'draft',event_id:eventId,proposed_start:'2035-01-01T10:00:00Z',proposed_end:'2035-01-01T12:00:00Z'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':key==='timesheets'?'0-0/26':'0-0/'+(Array.isArray(json)?json.length:1)}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   const path=target=>page.waitForURL(u=>u.pathname===target,{timeout:12_000})
   const nav=mobile?page.locator('nav').filter({has:page.locator('#role-navigation-subtabs')}):page.locator('aside nav')
   const group=key=>page.locator(`nav [data-role-category="${key}"]:visible`)
   const open=async(category,key)=>{
    await tap(group(category))
    const link=nav.getByRole('link',{name:adminAdministrationLabel(key,locale),exact:true})
    assert.equal(await link.getAttribute('href'),adminAdministrationHref(key))
    await tap(link)
    await path(adminAdministrationHref(key))
   }
   const otherPortals=[]
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))otherPortals.push(frame.url())})
   await page.goto(origin+'/admin')
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   await open('events','admin-rosters')
   const form=page.locator('main form').filter({has:page.locator('input[name="title"]')})
   await form.locator('input[name="title"]').fill('Fixture roster')
   await form.locator('input[name="start"]').fill('2035-01-01T11:00')
   await form.locator('input[name="end"]').fill('2035-01-01T13:00')
   await tap(form.locator('button'))
   await page.getByText('Fixture roster',{exact:true}).waitFor()
   assert.equal(rosterWrites,1)
   await open('work','admin-timesheets')
   await tap(page.locator(`main a[href="${timesheetsPath}?page=2"]`))
   await page.waitForURL(u=>u.pathname===timesheetsPath&&u.searchParams.get('page')==='2')
   await tap(page.locator(`main article a[href*="mode=review"]`))
   await page.locator('[data-timesheet-id="'+sheetId+'"]').waitFor()
   assert.equal(new URL(page.url()).searchParams.get('event'),eventId)
   await tap(page.locator('[data-action="timesheet-approve"]'))
   await page.locator('[data-action="timesheet-lock"]').waitFor()
   assert.equal(reviewWrites,1)
   await tap(page.locator(`a[href="${timesheetsPath}?event=${eventId}"]:visible`).first())
   await page.waitForURL(u=>u.pathname===timesheetsPath&&!u.searchParams.has('mode')&&u.searchParams.get('event')===eventId)
   await tap(page.locator('a[href*="mode=corrections"]:visible'))
   await page.waitForURL(u=>u.pathname===timesheetsPath&&u.searchParams.get('mode')==='corrections')
   await page.locator("main h1.font-black").waitFor({state:"visible"})
   const correctionBack=page.locator(`a[href="${timesheetsPath}"]:visible`)
   assert.equal(await correctionBack.count(),1)
   await tap(correctionBack)
   await page.waitForURL(u=>u.pathname===timesheetsPath&&!u.searchParams.has("mode"))
   assert.deepEqual(otherPortals,[])
   console.log('PASS roster create/refresh and timesheet page/review/approve/back/corrections',locale,mobile?'mobile':'desktop')
  }catch(error){console.error('Admin-only roster/timesheet fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
