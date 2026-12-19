import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d', shiftId='22712aba-2273-4ad0-9c0f-d0e828eb86e2', workplaceId='20894b90-415e-4e06-9b9c-38405d9e2764'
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
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=observedBrowserBundleEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'general-help-navigable-routes',
})
const unavailableCopy={
 nl:/Deze functie is verborgen voor jouw rol/,
 fr:/Cette fonction est masquée pour votre rôle/,
 en:/This feature is hidden for your role/,
 de:/Diese Funktion ist für deine Rolle/,
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const titles={nl:'Help & ondersteuning',fr:'Aide et assistance',en:'Help & support',de:'Hilfe & Unterstützung'}
 const checkDevice=async(locale,title,role,mobile)=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let active=false,writes=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&!loc.pathname.includes('/view-data'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const shift={id:shiftId,event_id:eventId,workplace_id:workplaceId,scheduled_start:'2026-01-01T00:00:00Z',scheduled_end:'2035-01-01T00:00:00Z',events:{name:'Fixture event'},workplaces:{name:'Fixture workplace'}}
    let json=key==='upt_current_session_context'?[{...profile,role,effective_role:role}]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[{id:eventId,name:'Fixture event',address:'',start_at:shift.scheduled_start,end_at:shift.scheduled_end,status:'active'}]:
     key==='shifts'?(active?[shift]:[]):
     key==='upt_current_work_context'?(active?[{...shift,shift_id:shiftId,event_name:'Fixture event',workplace_name:'Fixture workplace'}]:[]):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   await evidence?.start(page)
   page.setDefaultTimeout(7500)
   const open=()=>page.goto(origin+'/help',{waitUntil:'domcontentloaded'})
   const card=(dest)=>page.locator('section a[href="/'+dest+'"]')
   const tapOrClick=locator=>mobile?locator.tap():locator.click()
   await open()
   await page.getByRole('heading',{name:title,exact:true}).waitFor()
   await card('events').waitFor()
   assert.equal(await card('briefings').count(),0)
   assert.equal(await card('operations').count(),0)
   const explanations=page.locator('article').filter({hasText:unavailableCopy[locale]})
   await explanations.first().waitFor()
   assert.equal(await explanations.count(),2)
   assert.equal(await explanations.locator('a, button, [tabindex]').count(),0,
    'an unavailable Help card must explain itself without a dead interactive control')
   await tapOrClick(card('events'))
   await page.waitForURL(origin+'/events')
   assert.equal(await page.locator('[data-feature-hidden="true"]').count(),0)
   active=true
   await open()
   await card('briefings').waitFor()
   await tapOrClick(card('briefings'))
   await page.waitForURL(origin+'/briefings')
   await open()
   await card('operations').waitFor()
   await tapOrClick(card('operations'))
   await page.waitForURL(origin+'/operations')
   assert.equal(await page.locator('[data-feature-hidden="true"]').count(),0)
   active=false
   await open()
   await card('settings').waitFor()
   await tapOrClick(card('settings'))
   await page.waitForURL(origin+'/settings')
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS Help offers links only to usable routes',locale,role,mobile?'mobile':'desktop')
  } finally {await ctx.close()}
 }
 for(const [locale,title] of Object.entries(titles))for(const role of ['staff','responsible_lead']){
  // Wait for both isolated device contexts to close, even if one fails.
  const devices=await Promise.allSettled([false,true].map(mobile=>checkDevice(locale,title,role,mobile)))
  const failure=devices.find(result=>result.status==='rejected')
  if(failure)throw failure.reason
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
