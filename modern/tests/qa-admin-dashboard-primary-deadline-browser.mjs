import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const pagingOnly=process.env.UPT_ADMIN_APPROVED_PAGES_ONLY==='1'
const retryCopy={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', caseId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'admin-live-dashboard-primary-deadline',
 tracked:['app/(app)/admin/page.tsx','components/admin/live-operations-timers.tsx','components/admin/action-center.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

 const operatorId='c907f923-6ba7-4e16-bd59-32b86c599677'
 const workplaceId='9aa97922-c3cc-4ff4-965e-b4576a402b85'
 const shiftId='03ca607f-0c28-42d3-90e1-584e3db189ac'
 const upcomingId='ff7001ff-56e7-422d-a288-1caa381acc60'
 const upcomingShiftId='aa82e92d-a268-4a56-8629-5bc16246261f'
 const instant=Date.now(), stamp=offset=>new Date(instant+offset).toISOString()
 const start=stamp(-7200000),end=stamp(7200000),pause=stamp(-300000)
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.addInitScript(()=>{
    Object.defineProperty(AbortSignal,'timeout',{value:undefined})
    const nativeFetch=fetch.bind(window)
    window.stalledDashboardReads=0
    window.fetch=(input,init)=>{
     const url=new URL(input instanceof Request?input.url:String(input),location.href)
     if(location.search.includes('stall=1')&&url.pathname.endsWith('/rest/v1/task_assignments')&&url.searchParams.get('select')?.includes('tasks!inner')){
      window.stalledDashboardReads++
      return new Promise(()=>{}) // A transport may not respect AbortSignal.
     }
     return nativeFetch(input,init)
    }
   })
   let writes=0,paging='normal'
   const checkOffsets=[],breakOffsets=[]
   let breakPaging='normal'
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'content-range'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(!['GET','HEAD'].includes(method)&&!loc.pathname.includes('/rpc/')){
     writes++;return r.fulfill({status:405,json:{},headers})
    }
    const crew={id:operatorId,role:'staff',full_name:'Fictieve barcollega'}
    const upcoming={id:upcomingId,role:'staff',full_name:'Fixture upcoming crew'}
    const operation={id:caseId,event_id:caseId,workplace_id:workplaceId,user_id:operatorId,requested_at:start}
    let json=({
     upt_current_session_context:[profile],user:actor,upt_is_admin:true,upt_can_manage_administration:true,
     upt_my_portal_assignments:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],
     upt_chat_unread_total:0,upt_notification_badge_count:0,
     events:[{id:caseId,name:'Fictieve nachtplanning',start_at:start,end_at:end,status:'published'}],
     work_sessions:[{...operation,shift_id:shiftId,started_at:start}],
     shifts:[{...operation,id:shiftId,scheduled_start:start,scheduled_end:end,role_name:'Bar',status:'published'},
      {...operation,id:upcomingShiftId,user_id:upcomingId,scheduled_start:stamp(900000),scheduled_end:end,role_name:'Bar',status:'published'}],
     break_sessions:[{id:caseId,work_session_id:caseId,started_at:pause,ended_at:null}],
     workplaces:[{id:workplaceId,event_id:caseId,name:'Fictieve drankpost'}],
     upt_admin_operational_profiles:[crew,upcoming],
     check_ins:[operation],
     incidents:[{...operation,message:'Fictieve open hulpvraag',status:'open',urgency:'urgent',created_at:start}],
    })[key]??[]
    if(key==='check_ins'&&loc.searchParams.get('status')==='eq.approved'){
     const from=Number(loc.searchParams.get('offset')||0)
     checkOffsets.push(from)
     const rows=paging==='normal'?[operation]:Array.from({length:501},(_,n)=>({
      ...operation,id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
      user_id:n===500?operatorId:'00000000-0000-4001-8000-'+String(n).padStart(12,'0'),
     }))
     json=paging==='partial'&&from>0?[]:rows.slice(from,from+500)
     headers['content-range']=(json.length?`${from}-${from+json.length-1}`:'*')+'/'+rows.length
    }else if(key==='break_sessions'&&loc.searchParams.has('work_session_id')){
     const from=Number(loc.searchParams.get('offset')||0)
     breakOffsets.push(from)
     const rows=breakPaging==='normal'?json:Array.from({length:501},(_,n)=>({
      id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
      work_session_id:caseId,started_at:stamp(-7000000+n),ended_at:n===500?null:stamp(-6999999+n),
     }))
     json=breakPaging==='partial'&&from>0?[]:rows.slice(from,from+500)
     headers['content-range']=(json.length?`${from}-${from+json.length-1}`:'*')+'/'+rows.length
    }else if((r.request().headers().prefer||'').includes('count=exact'))headers['content-range']='*/'+(key==='task_assignments'?2:0)
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   await page.clock.install({time:new Date(instant)})
   // Use real wall time for the test watchdog; only the browser clock advances.
   const assertLive=async()=>{
    await page.locator('main h1').waitFor({timeout:4500})
    await page.getByText('Fictieve nachtplanning',{exact:true}).first().waitFor().catch(async error=>{console.error(page.url(),(await page.locator('main').first().innerText()).slice(0,1000));throw error})
    await page.getByText('Fictieve open hulpvraag',{exact:true}).first().waitFor()
    const running=page.locator('article').filter({hasText:'Fictieve barcollega'}).filter({has:page.locator('span.bg-amber-500\\/20')})
    await running.waitFor()
    assert.match(await running.locator('span').innerText(),/^(?:PAUZE|PAUSE|BREAK)$/)
    const actions=page.locator('#actiecentrum')
    const checkin=actions.locator('a[href^="/operations"]').filter({hasText:'Fictieve barcollega'}).and(actions.locator('a[href*="focus=checkin"]')).first()
    await checkin.waitFor()
    const target=new URL(await checkin.getAttribute('href'),origin)
    assert.equal(target.pathname,'/operations')
    assert.ok([...target.searchParams.values()].includes(caseId))
    assert.ok([...target.searchParams.values()].includes(workplaceId))
    assert.ok([...target.searchParams.values()].includes('checkin'))
    assert.equal(await actions.locator('a[href^="/incidents"]').filter({hasText:'Fictieve open hulpvraag'}).count(),1)
    assert.equal(await actions.getByText('Fixture upcoming crew',{exact:false}).count(),0,'upcoming shift is not overdue')
    return checkin
   }
   if(pagingOnly||(locale==='nl'&&!mobile)){
    await evidence?.start(page)
    const target=origin+'/admin?checkins=paged'
    const missing=page.locator('main section a[href="/operations"][aria-label]').last()
    const alert=page.locator('#actiecentrum a[href*="focus=missing-checkin"]')
    const partial=page.locator('[data-admin-overview-partial]')
    paging='full'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await missing.getByText('0',{exact:true}).waitFor()
    assert.deepEqual(checkOffsets,[0,500])
    assert.equal(await alert.count(),0)
    paging='partial'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await missing.getByText('—',{exact:true}).waitFor()
    assert.equal(await alert.count(),0)
    await page.getByText('Fictieve open hulpvraag',{exact:true}).first().waitFor()
    paging='full'
    const retry=partial.getByRole('link',{name:retryCopy[locale],exact:true})
    await (mobile?retry.tap():retry.click())
    await missing.getByText('0',{exact:true}).waitFor()
    assert.equal(page.url(),target)
    assert.equal(await partial.count(),0)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS approved check-in pagination and same-route recovery',locale,mobile?'mobile':'desktop')
    paging='normal'
    breakPaging='full';breakOffsets.length=0
    const breakTarget=origin+'/admin?breaks=paged'
    await evidence?.start(page)
    await page.goto(breakTarget,{waitUntil:'domcontentloaded'})
    await assertLive()
    assert.deepEqual(breakOffsets,[0,500])
    breakPaging='partial'
    await page.goto(breakTarget,{waitUntil:'domcontentloaded'})
    await partial.waitFor()
    await page.getByText('Fictieve open hulpvraag',{exact:true}).first().waitFor()
    assert.equal(await page.locator('article').filter({hasText:'Fictieve barcollega'}).filter({has:page.locator('span.bg-amber-500\\/20')}).count(),0)
    breakPaging='full'
    await (mobile?retry.tap():retry.click())
    await assertLive()
    assert.equal(page.url(),breakTarget)
    assert.equal(await partial.count(),0)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS scheduled pause pagination and same-route recovery',locale,mobile?'mobile':'desktop')
    if(pagingOnly)continue
    breakPaging='normal'
   }
   await evidence?.start(page)
   const finalPrimary=page.waitForResponse(response=>response.url().endsWith('/rpc/upt_operational_alerts'))
   await page.goto(origin+'/admin?stall=1',{waitUntil:'domcontentloaded'})
   await page.waitForFunction(()=>window.stalledDashboardReads>0,null,{timeout:9500})
   await finalPrimary
   await page.clock.fastForward(15100)
   await assertLive()
   await page.locator('[data-admin-overview-partial]').waitFor()
   assert.equal(await page.locator('main a[href^="/tasks"]').getByText('—',{exact:true}).count(),1)
   await page.goto(origin+'/admin',{waitUntil:'domcontentloaded'})
   const checkin=await assertLive()
   assert.equal(await page.locator('[data-admin-overview-partial]').count(),0)
   await page.locator('#actiecentrum a[href^="/tasks"]').waitFor()
   await (mobile?checkin.tap():checkin.click())
   await page.waitForURL(u=>u.pathname==='/operations'&&[...u.searchParams.values()].includes('checkin'))
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS Admin overview keeps active shift, paused crew and working action links when a primary read stalls',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
