import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence,observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 try{
  const file=await readFile(join(dist,asset))
  res.setHeader('content-type',asset.endsWith('.html')?'text/html':asset.endsWith('.js')?'application/javascript':asset.endsWith('.css')?'text/css':'application/octet-stream')
  res.end(file)
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='41c1d478-d738-4648-8824-f9ccf21ca702',caseId='41c1d478-d738-4648-8824-f9ccf21ca703'
const signed={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const sess={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at:exp,expires_in:3600,user:signed}
const noApproved={nl:'Dit evenement heeft geen goedgekeurde uren om te exporteren.',fr:'Aucune heure approuvée à exporter pour cet événement.',en:'This event has no approved hours to export.',de:'Für diese Veranstaltung gibt es keine genehmigten Stunden zum Exportieren.'}
const malformedOnly=process.env.UPT_PAYROLL_MALFORMED_ONLY==='1'
const beforeMalformed=process.env.UPT_PAYROLL_MALFORMED_BEFORE==='1'
const pagedOnly=process.env.UPT_PAYROLL_PAGINATION_ONLY==='1'
const downloadOnly=process.env.UPT_PAYROLL_DOWNLOAD_ONLY==='1'
const feedback={nl:'Loonexport tijdelijk niet beschikbaar.',fr:'Export de paie temporairement indisponible.',en:'Payroll export temporarily unavailable.',de:'Lohnexport vorübergehend nicht verfügbar.'}
const pageControls={
 nl:['Volgende','Vorige'],fr:['Suivant','Précédent'],en:['Next','Previous'],de:['Weiter','Zurück'],
}
const emptyPage={nl:'Geen evenementen op deze pagina.',fr:'Aucun événement sur cette page.',en:'No events on this page.',de:'Keine Veranstaltungen auf dieser Seite.'}
const oldEventId='41c1d478-d738-4648-8824-f9ccf21ca900'
const pagedEvents=[...Array.from({length:100},(_,i)=>({
 id:'41c1d478-d738-4648-8824-f9ccf21cb'+String(i).padStart(3,'0'),name:'Fictional recent fixture '+i,
})),{id:oldEventId,name:'Fictional older payroll event'}]
const copy={
 nl:['Evenementen konden niet worden geladen.','Opnieuw proberen','Geen evenementen beschikbaar voor loonexport.','Payroll-export van goedgekeurde uren'],
 fr:['Impossible de charger les événements.','Réessayer','Aucun événement disponible pour l’export de paie.','Export des heures approuvées pour la paie'],
 en:['Unable to load events.','Try again','No events are available for payroll export.','Approved hours for payroll export'],
 de:['Veranstaltungen konnten nicht geladen werden.','Erneut versuchen','Keine Veranstaltungen für den Lohnexport verfügbar.','Genehmigte Stunden für Lohnexport'],
}
const evidence=malformedOnly?observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin,fixture:'scoped-payroll-list-recovery'}):process.env.UPT_LOCAL_ROUTE_SOURCE_MAP?await builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist,origin,fixture:'office-event-list-recovery-routed',
 tracked:['app/(app)/portals/administration/modules/[slug]/page.tsx','components/administration/operational-work-queue.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const availableRoutes=['staff','logistics','permits','tasks']
 for(const [lang,[failure,retry,empty,payroll]] of Object.entries(copy))await Promise.all([false,true].map(async mobile=>{
  if(beforeMalformed&&(lang!=='nl'||mobile))return
  const ctx=await browser.newContext({locale:lang,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(sess),url:origin},{name:'uptilldawn-language',value:lang,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let adminMode=false,state='error',reads=0,unexpectedWrites=0,downloads=0,downloadState='blocked'
   let rangeMisses=0,countReads=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(downloadOnly&&loc.origin===origin&&loc.pathname==='/api/administration/payroll/export'){
     assert.equal(method,'GET')
     assert.equal(loc.searchParams.get('event'),eventId)
     downloads++
     if(downloadState==='blocked')return r.fulfill({status:409,json:{error:'payroll_unavailable',diagnostic:'PRIVATE diagnostic'}})
     if(downloadState==='empty')return r.fulfill({status:422,json:{error:'no_approved_timesheets'}})
     if(downloadState==='not-csv')return r.fulfill({status:200,json:{legacy:'Not CSV'}})
     return r.fulfill({status:200,body:'"Name";"Time"\r\n"Fictional";"1"\r\n',headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="approved-payroll-'+eventId+'.csv"'}})
    }
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(['PATCH','DELETE','PUT'].includes(method)||(method==='POST'&&!loc.pathname.includes('/rpc/')))unexpectedWrites++
    if(key==='events'){
     reads++
     if(pagedOnly&&state==='paged'&&method==='HEAD'&&loc.searchParams.get('select')==='id'){
      countReads++
      assert.equal(r.request().headers().prefer,'count=exact')
      return r.fulfill({status:200,body:'',headers:{...headers,'content-range':'*/'+pagedEvents.length,'access-control-expose-headers':'Content-Range'}})
     }
     if(pagedOnly&&state==='paged'&&method==='GET'&&loc.searchParams.get('select')==='id,name'&&
        Number(loc.searchParams.get('offset'))>=pagedEvents.length){
      rangeMisses++
      assert.equal(r.request().headers().prefer,'count=exact')
      return r.fulfill({status:416,json:{code:'PGRST103',message:'Requested range not satisfiable',details:'Fixture range does not exist'},
       headers:{...headers,'content-range':'*/'+pagedEvents.length,'access-control-expose-headers':'Content-Range'}})
     }

     if(malformedOnly&&loc.searchParams.get('select')==='id,name'){
      if(state==='stalled')return
      if(state==='malformed')return r.fulfill({json:{partial:true},headers})
      if(state==='wrong-row')return r.fulfill({json:[{id:eventId,name:null}],headers})
     }
     if(state==='error')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    }
    const role=adminMode?'admin':'staff'
    const profile={id,role,effective_role:role,full_name:'Fictieve gebruiker',approved:true,account_blocked:false,is_owner:false,verified_email:signed.email}
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?signed:
     key==='upt_administration_payroll_export_readiness'?{state:'ready',approved:1,submitted:0,rejected:0,sessions:1}:
     key==='upt_is_admin'?adminMode:key==='upt_can_manage_administration'?true:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
     ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='events'&&state==='ready'?[{id:eventId,name:'Fictional selected event',status:'draft',start_at:'2026-01-02T00:00:00Z'}]:
     key==='events'&&state==='partial-paged'?[pagedEvents[0]]:
     key==='events'&&state==='paged'?pagedEvents.slice(Number(loc.searchParams.get('offset')||0),Number(loc.searchParams.get('offset')||0)+Number(loc.searchParams.get('limit')||101)):
     key==='admin_operational_obligations'?[{id:caseId,title:'Fictional existing case',status:'open',details:'Fixture note',due_at:'2026-01-04T00:00:00Z',review_note:null,created_by:id,updated_at:'2026-01-02T00:00:00Z'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    if(key==='events'&&Array.isArray(json)){
     const offset=Number(loc.searchParams.get('offset')||0),total=['paged','partial-paged'].includes(state)?pagedEvents.length:json.length
     const range=(json.length?`${offset}-${offset+json.length-1}`:'*')+'/'+total
     return r.fulfill({json,headers:{...headers,'content-range':range,'access-control-expose-headers':'Content-Range'}})
    }
    return r.fulfill({json,headers:{...headers,'content-range':'0-0/1'}})
   })
   const p=await ctx.newPage()
   p.setDefaultTimeout(7500)
   const tap=target=>mobile?target.tap():target.click()
   for(const role of ['administration','admin']){
    adminMode=role==='admin'
    for(const slug of (downloadOnly?['staff','timesheets']:pagedOnly||malformedOnly?['staff']:availableRoutes)){
     if(adminMode&&slug==='tasks')continue
     const path=adminMode?'/admin/management/'+(slug==='staff'?'payroll':slug):slug==='timesheets'?'/portals/administration/timesheets':'/portals/administration/modules/'+slug
     const target=origin+path+(slug==='staff'?'?view=confirm':slug==='timesheets'?'?event='+eventId:'?status=open&page=1')
     const scope=slug==='staff'?p.locator('section').filter({has:p.getByRole('heading',{name:payroll,exact:true})}):slug==='timesheets'?p.locator('section[data-payroll-status="ready"]'):p.locator('#administration-work-queue')
     const retryLink=scope.getByRole('link',{name:retry,exact:true})
     const events=scope.locator('select[name="event"]')
     const exportLink=scope.locator('a[href^="/api/administration/payroll/export"]')
     if(malformedOnly){
      const navigate=()=>p.goto(target,{waitUntil:'domcontentloaded'})
      const problem=scope.getByRole('alert').filter({hasText:failure})
      state='malformed'
      await evidence?.start(p)
      await navigate()
      if(beforeMalformed){
       await scope.getByText(empty,{exact:true}).waitFor()
       assert.equal(await retryLink.count(),0)
       console.log('REPRO: malformed payroll list appears empty on',path)
       continue
      }
      await problem.waitFor()
      assert.equal(await scope.getByText(empty,{exact:true}).count(),0)
      state='wrong-row'
      await tap(retryLink)
      await problem.waitFor()
      assert.equal(await exportLink.count(),0)
      state='ready'
      await tap(retryLink)
      await exportLink.filter({hasText:'Fictional selected event · CSV'}).waitFor()
      assert.equal(await exportLink.getAttribute('href'),'/api/administration/payroll/export?event='+eventId)
      assert.equal(p.url(),target)
      state='empty'
      await navigate()
      await scope.getByText(empty,{exact:true}).waitFor()
      assert.equal(await retryLink.count(),0)
      if(!mobile){
       await p.clock.install()
       const request=p.waitForRequest(r=>new URL(r.url()).searchParams.get('select')==='id,name')
       state='stalled'
       await Promise.all([navigate(),request])
       await p.clock.fastForward(8000)
       await problem.waitFor()
       assert.equal(await exportLink.count(),0)
       state='ready'
       await tap(retryLink)
       await exportLink.waitFor()
       assert.equal(p.url(),target)
      }
      await evidence?.finish(p)
      console.log('PASS payroll retry distinguishes partial and verified data',path,lang,mobile?'mobile':'desktop')
      continue
     }
     if(downloadOnly){
      state='ready'
      downloadState='blocked'
      const before=downloads
      await p.goto(target,{waitUntil:'domcontentloaded'})
      await exportLink.waitFor()
      const failed=p.waitForResponse(r=>r.url().includes('/api/administration/payroll/export'))
      await tap(exportLink)
      await failed
      assert.equal(p.url(),target,'a failed export must not navigate away from payroll')
      const status=scope.getByRole('alert').filter({hasText:feedback[lang]})
      await status.waitFor()
      assert.equal(await p.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
      downloadState='empty'
      await tap(exportLink)
      await scope.getByRole('alert').filter({hasText:noApproved[lang]}).waitFor()
      downloadState='not-csv'
      await tap(exportLink)
      await status.waitFor()
      assert.equal(p.url(),target)
      downloadState='valid'
      const filePromise=p.waitForEvent('download')
      await tap(exportLink)
      const file=await filePromise
      assert.equal(file.suggestedFilename(),'approved-payroll-'+eventId+'.csv')
      assert.equal((await readFile(await file.path(),'utf8')).includes('"Fictional";"1"'),true)
      assert.equal(p.url(),target)
      assert.equal(await status.count(),0)
      assert.equal(downloads-before,4)
      console.log('PASS payroll download recovery',lang,mobile?'mobile':'desktop',role,slug)
      continue
     }
     if(slug==='staff'){
      state='paged'
      await evidence?.start(p)
      await p.goto(origin+path,{waitUntil:'domcontentloaded'})
      await exportLink.first().waitFor()
      assert.equal(await exportLink.count(),100)
      assert.equal(await exportLink.filter({hasText:'Fictional older payroll event'}).count(),0)
      const [next,previous]=pageControls[lang]
      const paging=scope.getByRole('navigation')
      await paging.getByRole('link',{name:next,exact:true}).waitFor()
      await tap(paging.getByRole('link',{name:next,exact:true}))
      await exportLink.filter({hasText:'Fictional older payroll event'}).waitFor()
      assert.equal(await exportLink.count(),1)
      assert.equal(await exportLink.getAttribute('href'),'/api/administration/payroll/export?event='+oldEventId)
      assert.equal(p.url(),origin+path+'?page=2')
      assert.equal(await paging.getByRole('link',{name:next,exact:true}).count(),0)
      state='error'
      await evidence?.finish(p)
      await evidence?.start(p)
      await p.reload({waitUntil:'domcontentloaded'})
      await scope.getByRole('alert').filter({hasText:failure}).waitFor()
      assert.equal(await exportLink.count(),0)
      state='paged'
      await evidence?.finish(p)
      await evidence?.start(p)
      await tap(retryLink)
      await exportLink.filter({hasText:'Fictional older payroll event'}).waitFor()
      assert.equal(p.url(),origin+path+'?page=2','retry keeps the older payroll page')
      await tap(paging.getByRole('link',{name:previous,exact:true}))
      await exportLink.filter({hasText:'Fictional recent fixture 0 · CSV'}).waitFor()
      assert.equal(await exportLink.count(),100)
      assert.equal(p.url(),origin+path+'?page=1')
      await evidence?.finish(p)
      console.log('PASS older payroll event pagination',lang,mobile?'mobile':'desktop',role)
      if(pagedOnly){
       state='partial-paged'
       await p.goto(origin+path+'?page=1',{waitUntil:'domcontentloaded'})
       await scope.getByRole('alert').filter({hasText:failure}).waitFor()
       assert.equal(await exportLink.count(),0)
       assert.equal(await paging.getByRole('link',{name:next,exact:true}).count(),0)
       state='paged'
       await tap(retryLink)
       await exportLink.first().waitFor()
       assert.equal(await exportLink.count(),100)
       const previousCalls=[rangeMisses,countReads]
       await p.goto(origin+path+'?page=9999',{waitUntil:'domcontentloaded'})
       await scope.getByText(emptyPage[lang],{exact:true}).waitFor()
       const back=paging.getByRole('link',{name:previous,exact:true})
       assert.equal(await back.getAttribute('href'),path+'?page=2')
       assert.deepEqual([rangeMisses,countReads],previousCalls.map(count=>count+1))
       assert.equal(await exportLink.count(),0)
       await tap(back)
       await exportLink.filter({hasText:'Fictional older payroll event'}).waitFor()
       assert.equal(p.url(),origin+path+'?page=2')
       assert.equal(unexpectedWrites,0)
       console.log('PASS payroll confirmation and vanished-page recovery',lang,mobile?'mobile':'desktop',role)
       continue
      }

     }
     state='error'
     const before=reads
     await evidence?.start(p)
     await p.goto(target,{waitUntil:'domcontentloaded'})
     await scope.getByRole('alert').filter({hasText:failure}).waitFor()
     assert.ok(reads>before)
     assert.equal(await scope.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     assert.equal(await (slug==='staff'?exportLink:events).count(),0,'unverified selection never looks like an empty successful list')
     if(slug!=='staff')await scope.getByText('Fictional existing case',{exact:true}).waitFor()
     state='ready'
     await evidence?.finish(p)
     await evidence?.start(p)
     await tap(retryLink)
     if(slug==='staff'){
      await exportLink.waitFor()
      assert.equal(await exportLink.getAttribute('href'),'/api/administration/payroll/export?event='+eventId)
     }else{
      await events.waitFor()
      assert.equal(await events.locator('option[value="'+eventId+'"]').textContent(),'Fictional selected event')
     }
     assert.equal(p.url(),target,'retry stays inside the same portal and view')
     assert.equal(await retryLink.count(),0)
     if(slug==='staff'||slug==='permits'){
      state='empty'
      await evidence?.finish(p)
      await evidence?.start(p)
      await p.reload({waitUntil:'domcontentloaded'})
      if(slug==='staff'){
       await scope.getByText(empty,{exact:true}).waitFor()
       assert.equal(await exportLink.count(),0)
      }else{
       await events.waitFor()
       assert.equal(await events.locator('option').count(),1)
       assert.equal(await events.inputValue(),'','a verified empty event list still allows a case without an event')
      }
      assert.equal(await retryLink.count(),0)
     }
     await evidence?.finish(p)
     console.log('PASS event-read recovery',lang,mobile?'mobile':'desktop',role,slug)
    }
   }
   assert.equal(unexpectedWrites,0)
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
