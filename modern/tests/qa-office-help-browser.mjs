import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55406, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const office='/portals/administration/modules/notifications', help='/portals/administration/modules/incidents?help=1'
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d', shiftId='22712aba-2273-4ad0-9c0f-d0e828eb86e2', workplaceId='20894b90-415e-4e06-9b9c-38405d9e2764'
const obsoleteEvent='6e14903a-abdf-4789-a968-fe31f450d5c7', obsoleteWorkplace='fb1c435f-6fc5-4454-bd75-c2357294ada7'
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
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={nl:['HELP','Hulp melden','Geen actieve shift'],fr:['AIDE','Demander de l’aide','Aucun service actif'],en:['HELP','Request help','No active shift'],de:['HILFE','Hilfe anfordern','Keine aktive Schicht']}
 for(const [locale,[cta,title,noShift]] of Object.entries(copies))for(const mobile of [true,false]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:mobile?{width:390,height:844}:{width:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let active=true, staleContext=false, permitted=true, writes=0, protectedReads=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST')writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const shift={id:shiftId,event_id:eventId,workplace_id:workplaceId,scheduled_start:'2026-01-01T00:00:00Z',scheduled_end:'2035-01-01T00:00:00Z',events:{name:'Fixture event'},workplaces:{name:'Fixture workplace'}}
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_can_manage_administration'?permitted:
     key==='upt_my_portal_assignments'?(permitted?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]):
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[{id:eventId,name:'Fixture event',address:'Fixture emergency address'}]:
     key==='shifts'?(active?[shift]:[]):
     key==='upt_current_work_context'?(staleContext?[{...shift,shift_id:shiftId,event_id:obsoleteEvent,workplace_id:obsoleteWorkplace,event_name:'Obsolete event',workplace_name:'Obsolete workplace'}]:active?[{...shift,shift_id:shiftId,event_name:'Fixture event',workplace_name:'Fixture workplace'}]:[]):[]
    if(key==='incidents')protectedReads++
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   if(mobile){
    await page.goto(origin+office,{waitUntil:'domcontentloaded'})
    const button=page.getByRole('link',{name:cta,exact:true})
    await button.waitFor()
    assert.equal(await button.getAttribute('href'),help,'Mobile HELP must keep the current Office portal')
    await button.tap()
   }else await page.goto(origin+help,{waitUntil:'domcontentloaded'})
   await page.waitForURL(origin+help)
   await page.getByRole('heading',{name:title,exact:true}).waitFor()
   assert.equal(await page.locator('a[href="'+help+'"]').count(),0,'no duplicate floating help link inside its own workspace')
   assert.ok(protectedReads>0)
   staleContext=true
   await page.goto(origin+help+'&event='+obsoleteEvent,{waitUntil:'domcontentloaded'})
   await page.locator('select[name="event"]').waitFor()
   assert.equal(await page.locator('select[name="event"]').inputValue(),eventId)
   assert.equal(await page.locator('select[name="workplace"]').inputValue(),workplaceId)
   await page.getByText('Fixture emergency address',{exact:true}).waitFor()
   assert.equal(await page.getByText('Obsolete workplace',{exact:true}).count(),0)
   await page.goto(origin+help,{waitUntil:'domcontentloaded'})
   await page.locator('select[name="workplace"]').waitFor()
   active=false
   await page.reload()
   await page.getByRole('heading',{name:noShift,exact:true}).waitFor()
   assert.equal(page.url(),origin+help)
   assert.equal(writes,0)
   const prev=protectedReads
   await page.goto(origin+help.split('?')[0])
   await page.waitForURL(origin+'/portals/administration/modules/logistics')
   assert.equal(protectedReads,prev,'crew help does not unlock the original Admin incident route')
   permitted=false
   await page.goto(origin+help)
   await page.waitForURL(origin+'/portals')
   assert.equal(protectedReads,prev,'revoked Office role must not query incident content')
   console.log('PASS Office HELP tap, same-portal obsolete event recovery, no-shift and revoked access',locale,mobile?'mobile':'desktop')
  } finally {await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
