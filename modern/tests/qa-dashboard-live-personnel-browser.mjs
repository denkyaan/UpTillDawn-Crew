import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const event='41c1d478-d738-4648-8824-f9ccf21ca701'
const shiftId='7de0be88-5a20-49bb-b37a-73e4a31aea7c'
const sessionId='73ebf5c1-bc60-48b3-aeb4-2a5016763c16'
const outsideSession='56cd874d-8a11-48ca-878f-c202fe59cbf8'
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const outsideWorkplace='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const start=new Date(Date.now()-3600000).toISOString(),end=new Date(Date.now()+3600000).toISOString()
const activeEvent={id:event,name:'Synthetic confirmed dashboard event',status:'published',start_at:start,end_at:end}
const shift={id:shiftId,workplace_id:workplace,event_id:event,user_id:actorId,status:'active',response_status:'accepted',scheduled_start:start,scheduled_end:end}
const active={session_id:sessionId,workplace_id:workplace,full_name:'Synthetic colleague',workplace_name:'Synthetic assigned workplace',status:'PAUZE',event_id:event,started_at:start}
const outside={...active,session_id:outsideSession,workplace_id:outsideWorkplace,full_name:'Synthetic excluded colleague'}
const copy={
 nl:['Live personeelsstatus is tijdelijk niet beschikbaar.','Personeelsstatus opnieuw laden'],
 en:['Live staff status is temporarily unavailable.','Reload staff status'],
 fr:['Le statut du personnel en direct est temporairement indisponible.','Recharger le statut du personnel'],
 de:['Der Live-Personalstatus ist vorübergehend nicht verfügbar.','Personalstatus neu laden'],
}
const paused={nl:'PAUZE',en:'BREAK',fr:'PAUSE',de:'PAUSE'}
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 const mime={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',mime[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'dashboard-live-personnel',
 tracked:['app/(app)/page.tsx','components/auth/assigned-event-only.tsx','components/crew/staff-workplace-personnel.tsx','components/responsible/responsible-live-personnel.tsx'],
}):null
const baseline=process.env.UPT_DASHBOARD_REPRODUCE==='1'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const cases=baseline?[['nl',false,'staff','failed'],['nl',false,'responsible_lead','hang']]:
  Object.keys(copy).flatMap(locale=>[false,true].flatMap(mobile=>[['staff',mobile?'hang':'malformed'],['responsible_lead',mobile?'hang':'failed']]
    .map(([role,mode])=>[locale,mobile,role,mode])))
 for(const [locale,mobile,role,mode] of cases){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
   let recover=false,liveReads=0,breakReads=0
   const external=[],writes=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database){if(loc.origin!==origin)external.push(loc.origin);return r.fulfill({status:404,json:{}})}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(['PATCH','PUT','DELETE'].includes(method)||(method==='POST'&&!loc.pathname.includes('/rpc/')))writes.push([method,key])
    if(['upt_staff_workplace_live_status_visible','upt_manager_live_sessions_with_names'].includes(key)){
     liveReads++
     if(!recover&&role==='staff'){
      if(mode==='hang')return
      if(mode==='malformed')return r.fulfill({status:200,json:[{...active,status:'unknown'}],headers})
      return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
     }
     return r.fulfill({status:200,json:[active,outside],headers})
    }
    if(key==='break_sessions'&&loc.searchParams.has('work_session_id')){
     breakReads++
     assert.equal(loc.searchParams.get('work_session_id'),'in.('+sessionId+')')
     if(!recover&&mode==='hang')return
     if(!recover)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
     return r.fulfill({status:200,json:[{work_session_id:sessionId,started_at:new Date(Date.now()-60000).toISOString(),ended_at:null}],headers})
    }
    const json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Synthetic actor',email:actor.email,verified_email:actor.email}]:
     loc.pathname==='/auth/v1/user'?actor:
     key==='profiles'&&loc.searchParams.get('id')==='eq.'+actorId?[{id:actorId,full_name:'Synthetic actor',role,approved:true,language:locale}]:
     ['upt_is_admin','upt_can_manage_administration'].includes(key)?false:
     ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
     key==='responsible_assignments'?[{event_id:event,workplace_id:workplace}]:
     key==='shifts'?[shift]:
     key==='event_members'?[{event_id:event,event_role:role}]:
     key==='events'?[activeEvent]:[]
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   await evidence?.start(page)
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'})
   const list=page.locator('[data-dashboard-live-personnel]')
   const confirmed=page.getByText(activeEvent.name,{exact:true})
   if(baseline){
    for(let attempts=0;!(liveReads>=1&&(role==='staff'||breakReads>=1));attempts++){assert.ok(attempts<80,'fixture read was not reached');await new Promise(r=>setTimeout(r,100))}
    if(mode==='hang')await assert.rejects(confirmed.waitFor({timeout:4700}))
    else {
     await confirmed.waitFor({timeout:8000})
     await page.getByText('0 actief',{exact:true}).waitFor()
    }
    console.log('Reproduced original dashboard bug:',role,mode)
    continue
   }
   await confirmed.waitFor({timeout:8000})
   await page.locator('[data-next-action-link]').waitFor()
   await list.getByRole('status').getByText(copy[locale][0],{exact:true}).waitFor()
   assert.equal(await list.locator('[data-dashboard-live-count]').count(),0)
   assert.equal(await list.locator('article').count(),0)
   assert.equal(liveReads,1)
   assert.equal(breakReads,role==='staff'?0:1)
   recover=true
   await list.getByRole('button',{name:copy[locale][1],exact:true}).click()
   await list.getByText(active.full_name,{exact:true}).waitFor()
   assert.equal(await list.locator('[data-dashboard-live-count]').count(),1)
   assert.equal(await list.getByText(outside.full_name,{exact:true}).count(),0)
   const card=list.locator('article').filter({hasText:active.full_name})
   assert.equal(await card.count(),1)
   await card.getByText(paused[locale],{exact:true}).waitFor()
   if(role==='responsible_lead')await card.getByText(/^\d{2}:\d{2}:\d{2}$/).waitFor()
   assert.equal(await list.getByRole('status').count(),0)
   assert.equal(new URL(page.url()).pathname,'/')
   assert.equal(liveReads,2)
   assert.equal(breakReads,role==='staff'?0:2)
   assert.deepEqual(writes,[])
   assert.deepEqual(external,[])
   if(role==='staff'&&mobile){
    recover=false
    await page.reload({waitUntil:'domcontentloaded'})
    await list.getByRole('status').getByText(copy[locale][0],{exact:true}).waitFor()
    assert.equal(liveReads,3)
    recover=true
    await page.evaluate(()=>window.dispatchEvent(new Event('online')))
    await list.getByText(active.full_name,{exact:true}).waitFor({timeout:4000})
    assert.equal(liveReads,4)
    assert.equal(new URL(page.url()).pathname,'/')
   }
   await evidence?.finish(page)
   console.log('PASS confirmed dashboard and local live recovery',role,mode,locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
