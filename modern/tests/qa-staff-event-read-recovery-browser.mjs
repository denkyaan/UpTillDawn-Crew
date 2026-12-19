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
const first='5c9e64a1-f3f9-4bf1-a8fb-64139c7c9128', second='5549992f-4f07-42e5-b7cd-8537b396d08a'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const future=(n)=>new Date(Date.now()+3600_000*n).toISOString()
const row=(id,name,max_joiners)=>({id,name,venue:null,address:null,start_at:future(2),end_at:future(6),registration_deadline:future(1),max_joiners,status:'published'})
const rows=[row(first,'Fixture Alpha',2),row(second,'Fixture Bravo',5)]
const copy={
 nl:['Evenementen konden niet worden geladen.','Opnieuw proberen','Geen evenementen beschikbaar.','Documenten konden niet worden geladen.','Geen toegankelijke documenten voor dit evenement.','Maximaal 2 bevestigde deelnemers'],
 fr:['Impossible de charger les événements.','Réessayer','Aucun événement disponible.','Impossible de charger les documents.','Aucun document accessible pour cet événement.','Maximum de 2 participants confirmés'],
 en:['Could not load events.','Try again','No events available.','Could not load documents.','No accessible documents for this event.','Up to 2 confirmed participants'],
 de:['Veranstaltungen konnten nicht geladen werden.','Erneut versuchen','Keine Veranstaltungen verfügbar.','Dokumente konnten nicht geladen werden.','Keine zugänglichen Dokumente für diese Veranstaltung.','Höchstens 2 bestätigte Teilnehmende'],
}
const before=process.env.UPT_STAFF_EVENT_READ_BEFORE==='1'
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'staff-event-read-recovery-routed',
 tracked:['components/crew/staff-events-client.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,labels] of Object.entries(copy))await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let events=null,docs=null
   const documentReads=[],scopes=[],writes=[]
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(method==='POST'&&!['upt_current_session_context','upt_current_profile','upt_chat_unread_total','upt_notification_badge_count','upt_event_staff_capacity','upt_is_admin','upt_is_approved','upt_my_portal_assignments'].includes(key))writes.push(key)
    let json=loc.pathname==='/auth/v1/user'?actor:['upt_current_session_context','upt_current_profile'].includes(key)?[profile]:
     ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:[]
    if(key==='events'&&loc.searchParams.get('select')?.includes('registration_deadline'))json=events
    if(key==='event_documents'){
     documentReads.push(loc.searchParams.get('event_id'))
     json=docs
    }
    if(key==='upt_event_staff_capacity'){
     scopes.push(r.request().postDataJSON().p_event_ids)
     json=[{event_id:first,confirmed:2},{event_id:first,confirmed:0},{event_id:second,confirmed:0}]
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(),errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   page.setDefaultTimeout(7500)
   await evidence?.start(page)
   const url=origin+'/events?event='+first
   await page.goto(url,{waitUntil:'domcontentloaded'})
   const touch=target=>mobile?target.tap():target.click()
   if(before){
    await page.getByText(labels[2],{exact:true}).waitFor()
    console.log('Reproduced false empty staff event list',locale,mobile?'mobile':'desktop')
    return
   }
   const retry=label=>page.getByRole('alert').filter({hasText:label}).getByRole('button',{name:labels[1],exact:true})
   await retry(labels[0]).waitFor()
   assert.equal(await page.getByText(labels[2],{exact:true}).count(),0)
   events=rows
   await touch(retry(labels[0]))
   const focus=page.locator('details').filter({has:page.getByText('Fixture Alpha',{exact:true})})
   const other=page.locator('details').filter({has:page.getByText('Fixture Bravo',{exact:true})})
   await focus.locator('summary').waitFor()
   assert.equal(await focus.getAttribute('open'),'')
   assert.equal(await other.getAttribute('open'),null)
   await other.getByText('0/5',{exact:true}).waitFor()
   await focus.getByText(labels[5],{exact:true}).waitFor()
   assert.equal(await focus.getByText('0/2',{exact:true}).count(),0)
   assert.deepEqual(scopes,[[first,second]])
   await retry(labels[3]).waitFor()
   assert.equal(await page.getByText(labels[4],{exact:true}).count(),0)
   assert.deepEqual(documentReads,['eq.'+first])
   docs=[null]
   await touch(retry(labels[3]))
   await retry(labels[3]).waitFor()
   assert.deepEqual(documentReads,['eq.'+first,'eq.'+first])
   assert.equal(await focus.locator('summary').getByText('Fixture Alpha',{exact:true}).isVisible(),true)
   assert.equal(await page.getByText(labels[4],{exact:true}).count(),0)
   assert.deepEqual(errors,[])
   // Closing a deep-linked card must stop rendering its document controls.
   await touch(focus.locator('summary'))
   await retry(labels[3]).waitFor({state:'detached'})
   assert.equal(await focus.getAttribute('open'),null)
   docs=[]
   await touch(focus.locator('summary'))
   await focus.getByText(labels[4],{exact:true}).waitFor()
   assert.deepEqual(documentReads,['eq.'+first,'eq.'+first,'eq.'+first])
   await touch(other.locator('summary'))
   await other.getByText(labels[4],{exact:true}).waitFor()
   assert.deepEqual(documentReads,['eq.'+first,'eq.'+first,'eq.'+first,'eq.'+second])
   assert.equal(page.url(),url)
   assert.deepEqual(writes,[])
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log('PASS unavailable vs empty events and documents, exact capacity and collapsible focused card',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
 if(!before)evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
