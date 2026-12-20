import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const id=(n)=>'9523a056-e505-4a43-8c17-'+String(n).padStart(12,'0')
const [actorId,event,other,post,target,foreign,promo,regular,note,check,foreignCheck]=Array.from({length:11},(_,i)=>id(i+1))
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const translations={
 nl:'Deze melding is niet beschikbaar binnen je huidige werkcontext. Hieronder staat wat je wel kunt openen.',
 fr:'Cette notification n’est pas disponible dans votre contexte de travail actuel. Les éléments accessibles sont affichés ci-dessous.',
 en:'This notification is not available in your current work context. Available items are shown below.',
 de:'Diese Meldung ist in deinem aktuellen Arbeitskontext nicht verfügbar. Unten findest du die verfügbaren Einträge.',
}
const managerOnly=process.env.UPT_MANAGER_TASK_TARGET_ONLY==='1'
const staffScopeOnly=process.env.UPT_STAFF_TASK_SCOPE_ONLY==='1'
const managerShiftOnly=process.env.UPT_MANAGER_TASK_SHIFT_ONLY==='1'
const shiftUnavailable={nl:'Je shift kon niet worden gecontroleerd. Probeer opnieuw.',en:'Your shift could not be checked. Try again.',fr:'Votre service n’a pas pu être vérifié. Réessayez.',de:'Deine Schicht konnte nicht überprüft werden. Versuche es erneut.'}
const reproduceTaskForm=process.env.UPT_MANAGER_TASK_FORM_BEFORE==='1'
const taskFormCopy={
 nl:['Taaknaam','Gebruik een korte, herkenbare naam.','Omschrijving (optioneel)','Beschrijf wat er moet gebeuren en tegen wanneer.'],
 en:['Task name','Use a short, recognisable name.','Description (optional)','Describe what needs to happen and by when.'],
 fr:['Nom de la tâche','Choisissez un nom court et facile à reconnaître.','Description (facultative)','Indiquez ce qui doit être fait et pour quand.'],
 de:['Aufgabenname','Verwende einen kurzen, eindeutigen Namen.','Beschreibung (optional)','Beschreibe, was bis wann erledigt werden soll.'],
}
const managerRetry={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
const confirmLabels={nl:'TAAK BEVESTIGEN',en:'CONFIRM TASK',fr:'CONFIRMER LA TÂCHE',de:'AUFGABE BESTÄTIGEN'}
const path=(task=target,eventId=event,workplace=post)=>'/tasks?event='+eventId+'&workplace='+workplace+'&task='+task+'#task-'+task
const task=(taskId,eventId,title,portal_scope='event_operations',user_id=actorId)=>({
 id:id(100+Number(taskId.slice(-2))),user_id,portal_scope,status:'NOT STARTED',confirmed_at:null,
 tasks:{id:taskId,title,description:null,event_id:eventId,workplace_id:post},
})
const tasks=[task(regular,event,'Fixture ordinary task',null),task(target,event,'Fixture notified task'),
 task(foreign,other,'Fixture wrong event task'),task(promo,event,'Fixture promotion task','promotion'),task(id(50),event,'Fixture other user task','event_operations',id(51))]
const locTime=(diff)=>new Date(Date.now()+diff).toISOString()
const sheet=(checkId,eventId,title)=>({id:checkId,event_id:eventId,workplace_id:post,title,description:null,kind:'opening',status:'open'})
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const shiftEvidence=managerShiftOnly&&process.env.UPT_TASK_SHIFT_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'manager-task-shift-retry',
 tracked:['app/(app)/tasks/manager-page.tsx']
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_STAFF_TASK_BEFORE==='1'
 for(const [locale,missing] of Object.entries(translations)){
  await Promise.all((old?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role='staff',shiftMode='both',assignmentOutage=false,managerCase='',scopeReply=null
    const managerReads=[]
    const reads=[],actions=[],scopeReads=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(['task_assignments','operational_checklists','work_attachments','checklist_items'].includes(key))reads.push([key,loc.search])
     if(method==='POST'&&/upt_(confirm_task_assignment|update_task_status)/.test(key))actions.push(key)
     const shift=(event_id)=>({event_id,workplace_id:post,scheduled_start:locTime(-1800000),scheduled_end:locTime(1800000)})
     if(scopeReply?.[0]===key)scopeReads.push(loc.search)
     if(scopeReply?.[0]===key&&loc.searchParams.get('select')===scopeReply[1])
      return r.fulfill({status:200,json:scopeReply[2],headers})
     if(shiftMode==='unavailable'&&key==='shifts'&&loc.searchParams.get('select')==='event_id,workplace_id'&&loc.searchParams.has('scheduled_end'))
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(key==='task_assignments'&&assignmentOutage)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(managerCase&&key==='task_assignments'&&loc.searchParams.get('select')?.includes('tasks!inner')){
      assert.equal(loc.searchParams.get('id'),null,'never perform a notification-ID lookup')
      assert.equal(loc.searchParams.get('tasks.event_id'),'eq.'+event)
      assert.equal(loc.searchParams.get('tasks.workplace_id'),'eq.'+post)
      assert.equal(loc.searchParams.get('or'),'(portal_scope.is.null,portal_scope.eq.event_operations)')
      const offset=Number(loc.searchParams.get('offset')||0)
      managerReads.push(offset)
      const rows=offset===0?Array.from({length:500},(_,i)=>({...task(id(i+1500),event,'Fixture scoped task '+i),id:id(i+2500)})):
       managerCase==='short'?[]:[tasks[1]]
      return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'Content-Range',
       'content-range':(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/501'}})
     }
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?1:
      key==='crew_notifications'?[{id:note,title:'Fixture inbox task',body:null,link:path(),kind:'task_assignment',created_at:locTime(0),read_at:null}]:
      key==='event_members'?[{event_id:event}]:
      key==='events'?[{id:event,name:'Fixture event',start_at:locTime(-7200000),end_at:locTime(7200000)},{id:other,name:'Other event',start_at:locTime(-7200000),end_at:locTime(7200000)}]:
      key==='shifts'?(shiftMode==='both'?[shift(event),shift(other)]:[shift(other)]):
      key==='responsible_assignments'?[{event_id:event,workplace_id:post}]:
      key==='workplaces'?[{id:post,event_id:event,name:'Fixture post',events:{name:'Fixture event'}}]:
      key==='task_assignments'?(managerCase?[tasks[0]]:tasks):
      key==='operational_checklists'?[sheet(check,event,'Fixture current checklist'),sheet(foreignCheck,other,'Fixture other checklist')]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const goto=url=>page.goto(origin+url,{waitUntil:'domcontentloaded'}),touch=link=>mobile?link.tap():link.click()
    const blocked=page.locator('[data-staff-task-target-unavailable]')
    const taskArticle=page.locator('#task-'+target)
    const checkManager=async()=>{
     const roles=managerOnly?['admin','responsible_lead']:[(locale==='fr'||locale==='de')===mobile?'admin':'responsible_lead']
     for(const managerRole of roles){
      role=managerRole;managerCase='complete';managerReads.length=0
      const url=path().replace('#','&case='+managerRole+'#')
      await goto(url)
      await taskArticle.waitFor()
      const [name,nameHelp,description,descriptionHelp]=taskFormCopy[locale]
      const titleField=page.locator('input[name="title"]')
      const detailField=page.locator('textarea[name="description"]')
      await titleField.waitFor()
      await detailField.waitFor()
      assert.equal(await titleField.getAttribute('required'),'')
      assert.equal(await detailField.getAttribute('required'),null)
      if(reproduceTaskForm){
       assert.equal(await titleField.getAttribute('aria-describedby'),null)
       assert.equal(await detailField.getAttribute('aria-describedby'),null)
      }else{
       await page.getByRole('textbox',{name,exact:true}).waitFor()
       await page.getByRole('textbox',{name:description,exact:true}).waitFor()
       assert.equal(await page.locator('#'+await titleField.getAttribute('aria-describedby')).textContent(),nameHelp)
       assert.equal(await page.locator('#'+await detailField.getAttribute('aria-describedby')).textContent(),descriptionHelp)
      }
      assert.equal(page.url(),origin+url)
      assert.deepEqual(managerReads,[0,500])
      managerCase='short';managerReads.length=0
      await page.reload({waitUntil:'domcontentloaded'})
      const panel=page.locator('[data-task-target-retry]')
      await panel.getByRole('alert').waitFor()
      await page.getByText('Fixture ordinary task',{exact:true}).waitFor()
      assert.equal(await taskArticle.count(),0)
      managerCase='complete'
      await touch(panel.getByRole('link',{name:managerRetry[locale],exact:true}))
      await taskArticle.waitFor()
      assert.equal(page.url().split('#')[0],(origin+url).split('#')[0])
      await page.waitForFunction(taskId=>document.activeElement?.id==='task-'+taskId,target)
      assert.deepEqual(managerReads,[0,500,0,500])
      managerReads.length=0
      const unavailable=path(target,id(90),post)
      await goto(unavailable)
      await page.getByText(missing,{exact:true}).waitFor()
      assert.equal(await taskArticle.count(),0)
      assert.deepEqual(managerReads,[])
      assert.deepEqual(actions,[])
      console.log(locale,mobile?'mobile':'desktop','manager task link and retry remain scoped',role)
     }
    }
    if(managerShiftOnly){
     role='responsible_lead'
     shiftMode='unavailable'
     await shiftEvidence?.start(page)
     await goto(path())
     const fallback=page.locator('[data-manager-task-shift-retry]')
     await fallback.getByRole('alert').getByText(shiftUnavailable[locale],{exact:true}).waitFor({timeout:5000})
     assert.equal(await taskArticle.count(),0)
     assert.equal(page.url(),origin+path())
     shiftMode='both'
     await touch(fallback.getByRole('link',{name:managerRetry[locale],exact:true}))
     await taskArticle.waitFor()
     assert.equal(page.url().split('#')[0],(origin+path()).split('#')[0])
     assert.deepEqual(actions,[])
     await shiftEvidence?.finish(page)
     console.log('PASS manager task shift outage recovers without changing portal',locale,mobile?'mobile':'desktop')
     return
    }
    if(managerOnly){await checkManager();return}
    if(staffScopeOnly){
     const main=page.locator('[data-staff-tasks-hydrated]'),retry=main.getByRole('alert').getByRole('button')
     for(const [table,fields,bad] of [
      ['events','id,end_at',[{id:event,end_at:'unconfirmed'}]],
      ['event_members','event_id',[{event_id:null}]],
      ['shifts','event_id,workplace_id,scheduled_start,scheduled_end',[{event_id:event,scheduled_start:locTime(1000),scheduled_end:locTime(-1000)}]],
      ['task_assignments','id,user_id,portal_scope,status,confirmed_at,tasks(id,title,description,event_id,workplace_id)',[null]],
      ['operational_checklists','id,event_id,workplace_id,title,description,kind,status',[null]],
     ]){
      scopeReply=[table,fields,bad]
      scopeReads.length=0
      const before=reads.length
      if(page.url()===origin+path())await page.reload({waitUntil:'domcontentloaded'})
      else await goto(path())
      try{await retry.waitFor()}catch(error){
       throw new Error(`${table} ${locale} ${mobile?'mobile':'desktop'}: ${JSON.stringify(scopeReads)}`,{cause:error})
      }
      assert.equal(await taskArticle.count(),0)
      assert.equal(await blocked.count(),0)
      if(['events','event_members','shifts'].includes(table))assert.deepEqual(reads.slice(before),[])
      scopeReply=null
      await Promise.all([
       page.waitForResponse(response=>[new URL(response.url()).pathname,response.request().method()].join(' ')==='/rest/v1/work_attachments GET'),
       page.waitForResponse(response=>[new URL(response.url()).pathname,response.request().method()].join(' ')==='/rest/v1/checklist_items GET'),
       touch(retry)
      ])
      await taskArticle.waitFor()
      assert.equal(page.url(),origin+path())
     }
     assert.deepEqual(actions,[])
     console.log('PASS 5 malformed staff reads recover in place',locale,mobile?'mobile':'desktop')
     return
    }
    await goto('/notifications')
    const notification=page.getByRole('article').filter({hasText:'Fixture inbox task'}).locator('a[href^="/tasks?"]')
    await notification.waitFor()
    await touch(notification)
    await page.getByText('Fixture notified task',{exact:true}).waitFor()
    if(old){
     assert.equal(await taskArticle.count(),0)
     await page.getByText('Fixture wrong event task',{exact:true}).waitFor()
     console.log('Reproduced prior ignored inbox task anchor and unrelated event task')
     return
    }
    await page.waitForFunction(targetId=>document.activeElement?.id==='task-'+targetId,target)
    assert.equal(page.url(),origin+path())
    assert.equal(await taskArticle.getByText('Fixture notified task',{exact:true}).count(),1)
    assert.equal(await taskArticle.getByRole('button',{name:confirmLabels[locale],exact:true}).count(),1)
    assert.equal(await blocked.count(),0)
    await page.getByText('Fixture current checklist',{exact:true}).waitFor()
    for(const unrelated of ['Fixture wrong event task','Fixture other checklist','Fixture promotion task','Fixture other user task']){
     assert.equal(await page.getByText(unrelated,{exact:true}).count(),0)
    }
    const query=(table)=>new URLSearchParams(reads.find(([key])=>key===table)?.[1]||'')
    // The inbox shell can read a badge count on the same table before the task
    // route mounts. Identify the list by its projection, then verify every list request.
    const taskListReads=reads.filter(([table])=>table==='task_assignments')
      .map(([,search])=>new URLSearchParams(search))
      .filter(query=>query.get('select')?.includes('portal_scope,status,confirmed_at,tasks('))
    assert.ok(taskListReads.length,'the signed task list was requested')
    for(const request of taskListReads){
     assert.equal(request.get('user_id'),'eq.'+actorId)
     assert.equal(request.get('or'),'(portal_scope.is.null,portal_scope.eq.event_operations)')
    }
    assert.equal(query('operational_checklists').get('event_id'),'in.('+event+')')
    assert.ok(query('work_attachments').get('task_id')?.includes(target))
    assert.ok(!query('work_attachments').get('task_id')?.includes(foreign))
    for(const url of [path(foreign,other),path(target,event,id(90)),path(promo)]){
     await goto(url)
     await blocked.getByText(missing,{exact:true}).waitFor()
     await page.getByText('Fixture ordinary task',{exact:true}).waitFor()
     assert.equal(await taskArticle.count(),0)
     assert.equal(page.url(),origin+url)
    }
    const otherOwner=path().replace('#','&user='+id(92)+'#')
    await goto(otherOwner)
    await blocked.getByText(missing,{exact:true}).waitFor()
    assert.equal(await taskArticle.count(),0)

    shiftMode='other'
    const readsAt=reads.length
    await goto(path())
    await blocked.getByText(missing,{exact:true}).waitFor()
    assert.equal(await page.locator('[data-action="task-confirm"]').count(),0)
    assert.deepEqual(reads.slice(readsAt),[])
    shiftMode='both'

    assignmentOutage=true
    await page.reload({waitUntil:'domcontentloaded'})
    const retry=page.locator('[data-staff-tasks-hydrated] [role=alert]').getByRole('button')
    await retry.waitFor({timeout:24000})
    assert.equal(await blocked.count(),0)
    assignmentOutage=false
    await touch(retry)
    await taskArticle.waitFor()
    assert.equal(await blocked.count(),0)
    assert.equal(page.url(),origin+path())
    assert.deepEqual(actions,[])
    console.log(locale,mobile?'mobile':'desktop','signed inbox tap, exact task focus, same-role event checks and retry')
    await checkManager()
   }finally{await ctx.close()}
  }))
  if(old)break
 }
 shiftEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
