import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const port=55414, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'office-work-queue-routed',
 tracked:['components/administration/operational-work-queue.tsx'],
}):null
const recoveryCopy={
 nl:['Dossiers konden niet worden geladen.','Dit dossier is niet beschikbaar binnen je huidige toegang.','Terug naar dossiers'],
 en:['Unable to load cases.','This case is unavailable with your current access.','Back to cases'],
 fr:['Impossible de charger les dossiers.','Ce dossier est indisponible avec votre accès actuel.','Retour aux dossiers'],
 de:['Vorgänge konnten nicht geladen werden.','Dieser Vorgang ist mit deinem aktuellen Zugriff nicht verfügbar.','Zurück zu den Vorgängen'],
}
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
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={
  nl:['Taken beheren','Dossiers zijn tijdelijk niet beschikbaar.','Je hebt geen toegang tot deze dossiers.','Opnieuw proberen'],
  fr:['Gérer les tâches','Les dossiers sont temporairement indisponibles.','Vous n’avez pas accès à ces dossiers.','Réessayer'],
  en:['Manage tasks','Cases are temporarily unavailable.','You do not have access to these cases.','Try again'],
  de:['Aufgaben verwalten','Die Vorgänge sind vorübergehend nicht verfügbar.','Du hast keinen Zugriff auf diese Vorgänge.','Erneut versuchen'],
 }
 const title='Fictief dossier, tijdelijke toegangstest'
 const catalogueOnly=process.env.UPT_WORK_QUEUE_EVENT_CATALOGUE_ONLY==='1'
 const movementsOnly=process.env.UPT_WORK_QUEUE_MOVEMENTS_ONLY==='1'
 const movementsBefore=process.env.UPT_WORK_QUEUE_MOVEMENTS_BEFORE==='1'
 const stalledOnly=process.env.UPT_WORK_QUEUE_STALLED_READS_ONLY==='1'
 const oldest='77aa86bc-306a-4f69-be21-2fcff741642e'
 const eventChoices=Array.from({length:501},(_,n)=>n===500?{id:oldest,name:'Fixture older event'}:{id:'fixture-event-'+n,name:'Fixture newer event '+n})
 const eventError={nl:'Evenementen konden niet worden geladen.',en:'Unable to load events.',fr:'Impossible de charger les événements.',de:'Veranstaltungen konnten nicht geladen werden.'}
 const originPath=origin+'/portals/administration/modules/tasks?case='+caseId+'&status=open'
 for(const [locale,[tasks,temporary,denial,retry]] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='temporary', protectedReads=0,writes=0,catalogue=false,brokenTail=false,kind='tasks',stalled=''
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||key==='admin_operational_obligations'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='events'&&loc.searchParams.get('select')==='id,name'&&loc.searchParams.get('order')?.startsWith('start_at')){
     if(stalled==='events')return
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||100)
     const list=catalogue?eventChoices:[]
     const rows=list.slice(offset,offset+limit)
     if(brokenTail&&offset>0)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'Content-Range',
      'content-range':(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/'+list.length}})
    }
    const summaryKey=key==='tasks'&&loc.searchParams.get('select')==='id,title,status'?'tasks':
     key==='inventory_movements'?'logistics':
     key==='events'&&loc.searchParams.get('select')==='id,name,status,start_at'?'permits':null
    if(movementsOnly&&summaryKey==='logistics'){
     if(!movementsBefore){
      assert.equal(loc.searchParams.get('order'),'created_at.desc,id.desc')
      assert.equal(loc.searchParams.get('limit'),'50')
     }
     return r.fulfill({status:200,headers,json:stalled==='duplicate-movements'?[{id:caseId},{id:caseId}]:[{id:caseId}]})
    }
    if(summaryKey&&stalled==='summary-'+summaryKey)return
    if(summaryKey&&stalled==='confirmed-'+summaryKey)return r.fulfill({status:200,headers,json:[{id:caseId,title:'Confirmed task summary',name:'Confirmed permits summary',status:'open'}]})
    if(key==='upt_can_manage_administration'&&stage==='temporary')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture role unavailable'},headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?true:key==='upt_can_manage_administration'?stage!=='denied':
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if(key==='admin_operational_obligations'){
     protectedReads++
     if(stalled==='cases')return
     assert.ok(['ready','readFault','missing','overview'].includes(stage))
     assert.equal(loc.searchParams.get('kind'),'eq.'+kind)
     assert.equal(loc.searchParams.get('id'),stage==='overview'?null:'eq.'+caseId)
     if(stage==='readFault')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     json=stage==='missing'?[]:[{id:caseId,title,details:'Only a signed fixture',due_at:'2034-01-19T13:00:00Z',status:'open',review_note:null,created_by:actorId,updated_at:'2026-01-01T10:00:00Z'}]
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(15000)
   const checkCatalogue=async()=>{
    catalogue=true
    stage='overview'
    const routes=['/portals/administration/modules/tasks','/portals/administration/modules/permits','/portals/administration/modules/logistics','/admin/management/permits','/admin/management/logistics']
    for(const target of routes){
     kind=target.split('/').at(-1)
     const location=origin+target+'?status=open'
     const queue=page.locator('#administration-work-queue')
     const select=queue.locator('select[name="event"]')
     await page.goto(location,{waitUntil:'domcontentloaded'})
     await select.waitFor()
     assert.equal(await select.locator(`option[value="${oldest}"]`).count(),1,'older events must remain selectable')
     await select.selectOption(oldest)
     assert.equal(await select.inputValue(),oldest)
     brokenTail=true
     await page.reload({waitUntil:'domcontentloaded'})
     const alert=queue.getByRole('alert').filter({hasText:eventError[locale]})
     await alert.waitFor()
     assert.equal(await select.count(),0,'a partial catalogue must not enable an unlinked create')
     await queue.getByText(title,{exact:true}).waitFor()
     assert.doesNotMatch(await queue.textContent(),/PRIVATE/)
     brokenTail=false
     const link=queue.getByRole('link',{name:retry,exact:true})
     await (mobile?link.tap():link.click())
     await select.waitFor()
     assert.equal(await select.locator(`option[value="${oldest}"]`).count(),1)
     assert.equal(page.url(),location)
     assert.equal(writes,0)
     console.log('PASS work queue complete and partial event catalogue',target,locale,mobile?'mobile':'desktop')
    }
    catalogue=false;stage='temporary';kind='tasks';protectedReads=0
   }
   if(movementsOnly){
    stage='overview';kind='logistics'
    const fragments={
     nl:['Bewegingen konden niet worden geladen.','1 recente bewegingen beschikbaar'],
     fr:['Impossible de charger les mouvements.','1 mouvements récents disponibles'],
     en:['Unable to load movements.','1 recent movements available'],
     de:['Bewegungen konnten nicht geladen werden.','1 aktuelle Bewegungen verfügbar'],
    }
    for(const target of ['/portals/administration/modules/logistics','/admin/management/logistics']){
     const location=origin+target+'?status=open'
     const queue=page.locator('#administration-work-queue')
     const shell=page.locator('[data-qa-control="work-queue-summary-retry"]')
     stalled='duplicate-movements'
     await page.goto(location,{waitUntil:'domcontentloaded'})
     await queue.getByText(title,{exact:true}).waitFor()
     if(movementsBefore){
      const inflated=fragments[locale][1].replace(/^1/,'2')
      await page.getByText(inflated,{exact:true}).waitFor()
      console.log('REPRO duplicated logistics movement counted twice',target,locale,mobile?'mobile':'desktop')
      continue
     }
     await shell.getByRole('alert').getByText(fragments[locale][0],{exact:true}).waitFor()
     assert.equal(await page.getByText(fragments[locale][1].replace(/^1/,'2'),{exact:true}).count(),0)
     stalled=''
     const link=shell.getByRole('link',{name:retry,exact:true})
     await (mobile?link.tap():link.click())
     await page.getByText(fragments[locale][1],{exact:true}).waitFor()
     await queue.getByText(title,{exact:true}).waitFor()
     assert.equal(page.url(),location)
     assert.equal(await shell.count(),0)
     assert.equal(writes,0)
     console.log('PASS logistics movement count recovery',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(stalledOnly){
    stage='overview';catalogue=true
    const [caseError]=recoveryCopy[locale]
    await page.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>timer(fn,[3500,3700].includes(ms)?650:ms,...a)})
    const selected=['/portals/administration/modules/tasks','/admin/management/permits','/portals/administration/modules/logistics']
    for(const target of selected){
     kind=target.split('/').at(-1)
     const location=origin+target+'?status=open'
     const queue=page.locator('#administration-work-queue')
     const select=queue.locator('select[name="event"]')
     for(const source of ['events','cases']){
      stalled=source
      await page.goto(location,{waitUntil:'domcontentloaded'})
      const alert=queue.getByRole('alert').filter({hasText:source==='events'?eventError[locale]:caseError})
      await alert.waitFor({timeout:5000})
      assert.equal(await select.count(),source==='events'?0:1)
      assert.equal(await queue.getByText(title,{exact:true}).count(),source==='events'?1:0)
      assert.equal(page.url(),location)
      const link=queue.getByRole('link',{name:retry,exact:true})
      stalled=''
      await (mobile?link.tap():link.click())
      await queue.getByText(title,{exact:true}).waitFor()
      await select.waitFor()
      assert.equal(await select.locator('option[value="'+oldest+'"]').count(),1)
      assert.equal(page.url(),location)
      assert.equal(writes,0)
      console.log('PASS work queue stalled read and retry',source,target,locale,mobile?'mobile':'desktop')
     }
    }
    for(const entry of ['tasks','permits','logistics']){
     kind=entry
     const location=origin+'/portals/administration/modules/'+entry+'?status=open'
     const queue=page.locator('#administration-work-queue')
     const shell=page.locator('[data-qa-control="work-queue-summary-retry"]')
     stalled='summary-'+entry
     await page.goto(location,{waitUntil:'domcontentloaded'})
     await shell.getByRole('alert').waitFor({timeout:5000})
     await queue.getByText(title,{exact:true}).waitFor()
     await queue.locator('select[name="event"]').waitFor()
     assert.equal(page.url(),location)
     stalled='confirmed-'+entry
     const link=shell.getByRole('link',{name:retry,exact:true})
     await (mobile?link.tap():link.click())
     if(entry==='logistics'){
      const fragments={nl:'1 recente bewegingen beschikbaar',fr:'1 mouvements récents disponibles',en:'1 recent movements available',de:'1 aktuelle Bewegungen verfügbar'}
      await page.getByText(fragments[locale],{exact:true}).waitFor()
     }else{
      await page.getByText('Confirmed '+(entry==='tasks'?'task':'permits')+' summary',{exact:true}).waitFor()
     }
     await queue.getByText(title,{exact:true}).waitFor()
     assert.equal(page.url(),location)
     assert.equal(await shell.count(),0)
     assert.equal(writes,0)
     console.log('PASS work queue independent summary and retry',entry,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   await evidence?.start(page)
   await checkCatalogue()
   await evidence?.finish(page)
   if(catalogueOnly)continue
   await evidence?.start(page)
   await page.goto(originPath,{waitUntil:'domcontentloaded'})
   const queue=page.locator('#administration-work-queue'), button=page.getByRole('link',{name:tasks,exact:true})
   await queue.getByRole('alert').getByText(temporary,{exact:true}).waitFor()
   assert.equal(await queue.locator('form').count(),0)
   assert.equal(protectedReads,0)
   await (mobile?button.tap():button.click())
   await page.waitForURL(originPath+'#administration-work-queue')
   const retryLink=queue.getByRole('link',{name:retry,exact:true})
   stage='ready'
   await evidence?.finish(page)
   await evidence?.start(page)
   await (mobile?retryLink.tap():retryLink.click())
   await queue.getByText(title,{exact:true}).waitFor()
   assert.equal(page.url().split('#')[0],originPath)
   assert.ok(await queue.locator('form').count()>0)
   assert.ok(protectedReads>0)
   await evidence?.finish(page)
   const [readFailed,unavailable,back]=recoveryCopy[locale]
   stage='readFault'
   await evidence?.start(page)
   await page.reload()
   await queue.getByRole('alert').getByText(readFailed,{exact:true}).waitFor()
   assert.equal(await queue.getByText(title,{exact:true}).count(),0)
   assert.doesNotMatch(await queue.textContent(),/PRIVATE/)
   await evidence?.finish(page)
   stage='ready'
   await (mobile?retryLink.tap():retryLink.click())
   await queue.getByText(title,{exact:true}).waitFor()
   assert.equal(page.url().split('#')[0],originPath)
   stage='missing'
   await evidence?.start(page)
   await page.reload()
   await queue.getByRole('status').getByText(unavailable,{exact:true}).waitFor()
   const backLink=queue.getByRole('link',{name:back,exact:true})
   assert.equal(await backLink.getAttribute('href'),'/portals/administration/modules/tasks?page=1')
   await evidence?.finish(page)
   stage='overview'
   await (mobile?backLink.tap():backLink.click())
   await queue.getByText(title,{exact:true}).waitFor()
   assert.equal(page.url().split('#')[0],origin+'/portals/administration/modules/tasks?page=1')
   stage='ready'
   await page.goto(originPath,{waitUntil:'domcontentloaded'})
   await queue.getByText(title,{exact:true}).waitFor()
   stage='denied'
   const previousReads=protectedReads
   await evidence?.start(page)
   await page.reload()
   await queue.getByRole('alert').getByText(denial,{exact:true}).waitFor()
   assert.equal(await queue.locator('form').count(),0)
   assert.equal(await retryLink.count(),0)
   assert.equal(await queue.getByText(title,{exact:true}).count(),0)
   assert.equal(protectedReads,previousReads)
   assert.equal(writes,0)
   assert.equal(page.url().split('#')[0],originPath)
   await evidence?.finish(page)
   console.log('PASS Office work queue anchor, retry, case scope, confirmed denial:',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
