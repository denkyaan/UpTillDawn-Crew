import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {getDefaultRoleUiRules} from '../../lib/role-ui.ts'

const port=55428, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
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
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const titles={nl:'Help & ondersteuning',fr:'Aide et assistance',en:'Help & support',de:'Hilfe & Unterstützung'}
 for(const [locale,title] of Object.entries(titles))for(const role of ['staff','responsible_lead'])for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let writes=0,ruleReads=0,phase='initial',releaseStale,staleDispatched,secondDispatched
   const first=new Promise(resolve=>{staleDispatched=resolve})
   const second=new Promise(resolve=>{secondDispatched=resolve})
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&!loc.pathname.includes('/view-data'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='role_ui_rules'){
     ruleReads++
     const rows=getDefaultRoleUiRules(role)
     if(phase==='hold'){
      phase='new'
      const barrier=new Promise(resolve=>{releaseStale=resolve})
      staleDispatched()
      await barrier
      return r.fulfill({status:200,json:rows,headers}).catch(()=>{})
     }
     if(phase==='new'){
      secondDispatched()
      return r.fulfill({status:200,json:rows.map(row=>row.feature_key==='events'?{...row,visible:false}:row),headers})
     }
     if(phase==='outage')return r.fulfill({status:503,json:{message:'fixture unavailable'},headers})
     if(phase==='malformed')return r.fulfill({status:200,json:rows.map(row=>row.feature_key==='events'?{...row,visible:'false'}:row),headers})
     return r.fulfill({status:200,json:rows,headers})
    }
    const shift={id:shiftId,event_id:eventId,workplace_id:workplaceId,scheduled_start:'2026-01-01T00:00:00Z',scheduled_end:'2035-01-01T00:00:00Z',events:{name:'Fixture event'},workplaces:{name:'Fixture workplace'}}
    let json=key==='upt_current_session_context'?[{...profile,role,effective_role:role}]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[{id:eventId,name:'Fixture event',address:'',start_at:shift.scheduled_start,end_at:shift.scheduled_end,status:'active'}]:
     []
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   const open=()=>page.goto(origin+'/help',{waitUntil:'domcontentloaded'})
   const card=(dest)=>page.locator('section a[href="/'+dest+'"]')
   const initialRules=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/role_ui_rules')&&r.status()===200)
   await open()
   await initialRules
   await page.getByRole('heading',{name:title,exact:true}).waitFor()
   await card('events').waitFor()
   assert.ok(ruleReads>0)
   const reload=()=>page.evaluate(()=>dispatchEvent(new Event('uptilldawn-role-rules-updated')))
   phase='hold'
   await reload()
   await first
   await reload()
   await second
   await card('events').waitFor({state:'detached'})
   releaseStale()
   await page.waitForTimeout(300)
   assert.equal(await card('events').count(),0,'late earlier role rules must not restore a disabled help link')
   for(const failure of ['outage','malformed']){
    phase=failure
    const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/role_ui_rules'))
    await reload()
    assert.equal((await response).status(),failure==='outage'?503:200)
    await page.waitForTimeout(150)
    assert.equal(await card('events').count(),0,'unconfirmed refresh must retain the latest confirmed role rules')
   }
   phase='initial'
   await reload()
   await card('events').waitFor()
   await (mobile?card('events').tap():card('events').click())
   await page.waitForURL(origin+'/events')
   assert.equal(await page.locator('[data-feature-hidden="true"]').count(),0)
   assert.equal(writes,0)
   console.log('PASS Help keeps latest role rules',locale,role,mobile?'mobile':'desktop')
  } finally {await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
