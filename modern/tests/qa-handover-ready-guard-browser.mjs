import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'USE_LOOPBACK_FIXTURE_ONLY')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='00000000-0000-4000-8000-000000000001'
const eventId='00000000-0000-4000-8000-000000000002'
const workplace='00000000-0000-4000-8000-000000000003'
const incoming='00000000-0000-4000-8000-000000000004'
const profile={id:actorId,role:'responsible_lead',effective_role:'responsible_lead',approved:true,account_blocked:false,is_owner:false,full_name:'Synthetic colleague'}
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:exp,expires_in:3600,user:actor}
const event={id:eventId,name:'Synthetic event',status:'published',start_at:new Date(Date.now()-3600000).toISOString(),end_at:new Date(Date.now()+3600000).toISOString()}
const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 try{
  res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(join(root,asset)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const path=origin+'/operations?event='+eventId+'&workplace='+workplace
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'handover-ready-guard-routed',
 tracked:['components/responsible/shift-handover-panel.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de']){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let hasCandidate=true
    const actualWrites=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const u=new URL(r.request().url()), method=r.request().method(), key=u.pathname.split('/').at(-1)
     if(u.origin===origin&&method==='GET'&&!u.pathname.startsWith('/api'))return r.continue()
     if(u.origin!==database){if(u.origin===origin&&method==='POST')actualWrites.push(key);return r.fulfill({status:404,json:{}})}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(['PATCH','PUT','DELETE'].includes(method)||key==='upt_save_shift_handover'){
      actualWrites.push(key);return r.fulfill({status:405,json:{},headers})
     }
     let json=key==='upt_current_session_context'||key==='profiles'?[profile]:u.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?false:
      key==='upt_my_portal_assignments'?[{portal:'events',role:'event_responsible',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='responsible_assignments'?[{event_id:eventId,workplace_id:workplace}]:
      key==='workplaces'?[{id:workplace,event_id:eventId,name:'Synthetic post'}]:
      key==='events'?[event]:
      key==='upt_handover_candidates'&&hasCandidate?[{user_id:incoming,full_name:'Synthetic replacement'}]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    await ctx.addInitScript(()=>{
     window.handoverSubmits=[]
     document.addEventListener('submit',e=>{
      if(!e.target.matches('form:has(select[name="incoming_user_id"])'))return
      e.preventDefault();e.stopImmediatePropagation()
      const fields=new FormData(e.target,e.submitter)
      window.handoverSubmits.push(Object.fromEntries(['mark_ready','incoming_user_id','equipment_notes','notes'].map(key=>[key,fields.get(key)])))
     },true)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const form=page.locator('form').filter({has:page.locator('select[name="incoming_user_id"]')})
    const chooser=form.locator('select'),ready=form.locator('button[name="mark_ready"][value="true"]')
    const draft=form.locator('button[name="mark_ready"][value="false"]')
    const change=async button=>mobile?button.tap():button.click()
    const submissions=()=>page.evaluate(()=>window.handoverSubmits)
    const open=async()=>{
     await evidence?.start(page)
     await page.goto(path,{waitUntil:'domcontentloaded'})
     await page.locator('summary[data-assigned-workplace-id="'+workplace+'"]').click()
     await chooser.waitFor()
    }
    await open()
    assert.equal(await ready.isEnabled(),true)
    await form.locator('textarea[name="notes"]').fill('Keep this draft')
    await change(ready)
    assert.deepEqual(await submissions(),[],'readiness without an incoming colleague must not submit')
    assert.equal(await chooser.evaluate(s=>s.validity.valueMissing),true)
    assert.equal(await form.locator('textarea[name="notes"]').inputValue(),'Keep this draft')
    await change(draft)
    await chooser.selectOption(incoming)
    await form.locator('textarea[name="equipment_notes"]').fill('Count verified')
    await change(ready)
    const calls=await submissions()
    assert.deepEqual(calls,[
     {mark_ready:'false',incoming_user_id:'',equipment_notes:'',notes:'Keep this draft'},
     {mark_ready:'true',incoming_user_id:incoming,equipment_notes:'Count verified',notes:'Keep this draft'},
    ])
    await evidence?.finish(page)
    hasCandidate=false
    await open()
    assert.equal(await ready.isEnabled(),false)
    await change(draft)
    assert.deepEqual(await submissions(),[{mark_ready:'false',incoming_user_id:'',equipment_notes:'',notes:''}])
    assert.equal(page.url(),path)
    assert.deepEqual(actualWrites,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,validReady:true,blankReadyBlocked:true,draftWithoutCandidate:true,localOnly:true}))
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
