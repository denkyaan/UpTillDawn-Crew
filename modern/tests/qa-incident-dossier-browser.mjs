import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55427, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', one='41c1d478-d738-4648-8824-f9ccf21ca701'
const two='d4e22682-f91f-4d6e-85ea-677123ef9161', unavailable='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const record=(id,name)=>({id,name,status:'draft',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z'})
const events=[record(one,'Synthetic Alpha'),record(two,'Synthetic Beta')]
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const incident=(id,event_id,message)=>({id,event_id,workplace_id:workplace,message,user_id:actorId,reporter_id:actorId,
 status:'open',created_at:'2034-01-01T10:00:00Z',category:'other',urgency:'normal'})
const alpha=incident('6ebe57fe-949f-4e31-bb5f-da5b0456de88',one,'Synthetic incident Alpha')
const bravo=incident('482657fe-949f-4e31-bb5f-da5b0456de88',two,'Synthetic incident Bravo')
const labels={
 nl:['Dit evenement is niet beschikbaar voor incidentcontrole. Er worden geen meldingen van een ander evenement getoond.','Opnieuw proberen'],
 fr:['Le suivi des incidents est indisponible pour cet événement. Aucun signalement d’un autre événement n’est affiché.','Réessayer'],
 en:['Incident review is unavailable for this event. Reports from other events are not shown.','Try again'],
 de:['Für diese Veranstaltung können keine Vorfälle geprüft werden. Meldungen anderer Veranstaltungen werden nicht angezeigt.','Erneut versuchen'],
}
const actionLabels={nl:['ERKENNEN','OPGELOST'],en:['ACKNOWLEDGE','MARK RESOLVED'],fr:['ACCUSER RÉCEPTION','MARQUER COMME RÉSOLU'],de:['BESTÄTIGEN','ALS GELÖST MARKIEREN']}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_INCIDENTS_BEFORE==='1'
 const paths=['/incidents','/portals/administration/modules/incidents']
 for(const [locale,[missing,retry]] of Object.entries(labels)){
  await Promise.all((old?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role='admin', outage=false
    const reads=[],writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    const shift={id:'fixture-shift',event_id:two,workplace_id:workplace,scheduled_start:'2025-01-01T00:00:00Z',
     scheduled_end:'2034-01-02T00:00:00Z',events:{name:'Synthetic Beta'},workplaces:{name:'Fixture post B'}}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     const exact=loc.searchParams.get('id')
     if(key==='incidents'){
      const incoming=loc.searchParams.get('event_id')
      reads.push([incoming,loc.searchParams.get('limit')])
      if(incoming)assert.match(r.request().headers().prefer,/count=exact/)
      if(incoming&&outage)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      const rows=incoming==='eq.'+unavailable?[]:[alpha,bravo] // extra row verifies defensive scope in the rendered output
      return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'content-range','content-range':rows.length?'0-1/2':'*/0'}})
     }
     if(method==='POST'&&/incident.*(resolve|ack|report)/.test(key))writes.push(key)
     let matching=exact?.startsWith('eq.')?events.filter(e=>e.id===exact.slice(3)):events
     if(key==='events'&&exact==='eq.'+two&&role==='admin'){
      assert.equal(loc.searchParams.has('start_at'),false,'Admin dossier includes completed non-archived events')
      matching=matching.map(e=>({...e,status:'closed'}))
     }
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_work_context'&&role!=='admin'?[{...shift,shift_id:shift.id,event_name:'Synthetic Beta',workplace_name:'Fixture post B'}]:
      key==='shifts'&&role!=='admin'?[shift]:
      key==='responsible_assignments'?[{event_id:two,workplace_id:workplace}]:
      key==='events'?matching:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const goto=url=>page.goto(url,{waitUntil:'domcontentloaded'}), touch=target=>mobile?target.tap():target.click()
    const blocked=page.locator('[data-incident-dossier-unavailable]')
    const list=page.locator('article').filter({hasText:bravo.message})
    for(const path of paths){
     const target=origin+path+'?event='+two+(old?'':'&scope=dossier')
     reads.length=0
     await goto(target)
     await list.waitFor()
     if(old){
      assert.ok(reads.some(([event,limit])=>event===null&&limit==='100'))
      assert.equal(await page.getByText(alpha.message,{exact:true}).count(),1)
      console.log('Reproduced prior mixed event incident list',path)
      continue
     }
     assert.ok(reads.length>0&&reads.every(([event,limit])=>event==='eq.'+two&&limit==='100'))
     assert.equal(await page.getByText(alpha.message,{exact:true}).count(),0)
     await page.locator('[data-incident-dossier]').waitFor()
     for(const label of actionLabels[locale])await list.getByRole('button',{name:label,exact:true}).waitFor()
     outage=true
     await page.reload()
     const retryLink=blocked.getByRole('link',{name:retry,exact:true})
     await retryLink.waitFor()
     assert.equal(await list.count(),0)
     assert.doesNotMatch(await blocked.textContent(),/PRIVATE/)
     outage=false
     await touch(retryLink)
     await list.waitFor()
     assert.equal(page.url(),target)
     await goto(origin+path+'?event='+unavailable+'&scope=dossier')
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.equal(await list.count(),0)
     assert.equal(await page.getByText(alpha.message,{exact:true}).count(),0)
     // Existing notifications keep their exact anchor/selection in the general list.
     await goto(origin+path+'?event='+two+'&workplace='+workplace+'&incident='+bravo.id)
     await page.locator('#incident-'+bravo.id).waitFor()
     assert.equal(await page.locator('[data-incident-dossier]').count(),0)
     assert.equal(await page.getByText(alpha.message,{exact:true}).count(),1)
    }
    if(!old){
     role='responsible_lead'
     await goto(origin+'/incidents?event='+two+'&scope=dossier')
     await list.waitFor()
     assert.equal(await page.getByText(alpha.message,{exact:true}).count(),0)
     await goto(origin+'/incidents?event='+one+'&scope=dossier')
     await blocked.getByText(missing,{exact:true}).waitFor()
     role='staff'
     await goto(origin+'/incidents?event='+two)
     await list.waitFor()
     assert.equal(await page.locator('[data-incident-dossier]').count(),0)
     for(const label of actionLabels[locale])assert.equal(await list.getByRole('button',{name:label,exact:true}).count(),0)
     assert.deepEqual(writes,[])
     console.log('PASS incident dossier event read, same-portal retry, notifications and role boundaries',locale,mobile?'mobile':'desktop')
    }
   }finally{await ctx.close()}
  }))
  if(old)break
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
