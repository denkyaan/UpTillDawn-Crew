import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {qrAttendanceCopy} from '../../lib/qr-attendance-copy.ts'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'Loopback only')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const id='adff2d25-a13b-4c7f-9f7d-1431d02d3e61',shift='adff2d25-a13b-4c7f-9f7d-1431d02d3e62',rid='adff2d25-a13b-4c7f-9f7d-1431d02d3e63'
const user={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={...user,role:'staff',effective_role:'staff',full_name:'Synthetic staff',approved:true,account_blocked:false,verified_email:user.email}
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'qr-routed-request-recovery'})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})
 for(const [locale,t] of Object.entries(qrAttendanceCopy))await Promise.all([390,1280].map(async width=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let profileDown=true, next='shift', receiptIsValid=false
   const confirmations=[]
   const attendance=[], writes=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==db)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const respond=(status,json)=>r.fulfill({status,json,headers})
    if(key==='upt_current_profile'&&profileDown)return respond(503,{message:'Synthetic diagnostic'})
    if(key==='upt_confirm_shift'||key==='upt_acknowledge_briefing'){
     confirmations.push({key,args:r.request().postDataJSON()})
     if(!receiptIsValid)return respond(200,{unexpected:true})
     next=key==='upt_confirm_shift'?'briefings':'initial'
     return r.fulfill({status:204,headers})
    }
    if(key==='upt_qr_request'){
     const args=r.request().postDataJSON()??{}
     attendance.push(args)
     if(args.p_contact_confirmed===true){writes.push('start');return respond(502,{message:'Synthetic lost reply'})}
     if(next==='shift')return respond(200,{action:'confirm_required',kind:'shift',shift_id:shift,items:[{id:shift,title:'Fixture shift'}]})
     if(next==='briefings')return respond(200,{action:'confirm_required',kind:'briefings',event_id:shift,count:1,items:[{id:rid,title:'Fixture briefing'}]})
     if(next==='initial')return respond(200,{action:'early_reason_required',shift_id:shift})
     if(next==='contact')return respond(200,{action:'contact',kind:'start',shift_id:shift})
     if(next==='wrong')return respond(200,{action:'pending',kind:'stop',request_id:rid})
     return respond(200,{action:'pending',kind:'start',request_id:rid})
    }
    const result=loc.pathname==='/auth/v1/user'?user:['upt_current_session_context','upt_current_profile','profiles'].includes(key)?[profile]:
     key==='upt_current_profile_completion'?[{required:true,completed:true}]:['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:[]
    return respond(200,(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(result)?result[0]??null:result)
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(12000)
   await evidence?.start(page)
   await page.goto(origin+'/qr')
   const retryLink=page.getByRole('link',{name:t.retry,exact:true})
   await retryLink.waitFor()
   assert.equal(await retryLink.getAttribute('href'),'/qr')
   assert.equal(attendance.length,0)
   profileDown=false
   const activate=control=>width===390?control.tap():control.click()
   await activate(retryLink)
   for(const [kind,key,args] of [
    ['shift','upt_confirm_shift',{p_shift:shift}],
    ['briefings','upt_acknowledge_briefing',{p_briefing:rid}],
   ]){
    const confirmItem=page.locator('[data-action="qr-confirm-'+kind+'"]')
    await confirmItem.waitFor()
    const prior=attendance.length, writesBefore=confirmations.length
    receiptIsValid=false
    await activate(confirmItem)
    const verify=page.getByRole('button',{name:t.retry,exact:true})
    await verify.waitFor()
    await page.getByText(t.uncertain,{exact:true}).waitFor()
    assert.equal(attendance.length,prior,'Unconfirmed acknowledgement must stop before requesting the next step')
    assert.deepEqual(confirmations.slice(writesBefore),[{key,args}])
    await activate(verify)
    await confirmItem.waitFor()
    assert.equal(attendance.length,prior+1)
    assert.equal(confirmations.length,writesBefore+1,'Checking status must not replay the acknowledgement')
    receiptIsValid=true
    await activate(confirmItem)
    await confirmItem.waitFor({state:'hidden'})
   }
   await page.getByRole('heading',{name:t.earlyTitle,exact:true}).waitFor()
   assert.deepEqual(confirmations.map(({key})=>key),['upt_confirm_shift','upt_confirm_shift','upt_acknowledge_briefing','upt_acknowledge_briefing'])
   const reason=page.locator('#qr-early-reason')
   const submit=page.getByRole('button',{name:t.next,exact:true})
   assert.equal(await submit.isDisabled(),true)
   await reason.fill('Fictional early arrival')
   next='contact';await activate(submit)
   const confirm=page.locator('[data-action="qr-contact-yes"]')
   await confirm.waitFor()
   assert.equal(attendance.at(-1).p_early_reason,'Fictional early arrival')
   await activate(confirm)
   const check=page.getByRole('button',{name:t.retry,exact:true})
   await check.waitFor()
   assert.deepEqual(writes,['start'])
   assert.equal(await page.getByRole('heading',{name:t.sent,exact:true}).count(),0)
   next='wrong';await activate(check)
   await page.getByText(t.unresolved,{exact:true}).waitFor()
   assert.equal(await page.getByRole('heading',{name:t.pending,exact:true}).count(),0)
   next='right';await activate(check)
   await page.getByRole('heading',{name:t.pending,exact:true}).waitFor()
   assert.equal(page.url(),origin+'/qr')
   assert.equal(attendance.length,9)
   for(const args of attendance.slice(-2)){
    assert.equal(args.p_contact_confirmed,undefined)
    assert.equal(args.p_remote,false)
    assert.equal(args.p_early_reason,'Fictional early arrival')
   }
   assert.deepEqual(writes,['start'])
   await evidence?.finish(page)
   console.log('PASS routed QR acknowledgements and retry do not replay writes',locale,width)
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
