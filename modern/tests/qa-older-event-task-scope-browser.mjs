import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {decode} from '../../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'

const port=Number(process.env.UPT_TASK_BROWSER_FIXTURE_PORT||'55494'), origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',oldEvent='d4e22682-f91f-4d6e-85ea-677123ef9161'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'older-event-task-pagination',
 tracked:['app/(app)/admin/management/event-tasks/page.tsx','lib/event-tasks-workspace.ts'],
}):null
const createEventCopy={
 nl:["Maak eerst een evenement aan voordat je een evenementtaak toevoegt.","Geen beschikbare medewerkers gevonden."],
 fr:["Créez d’abord un événement avant d’ajouter une tâche événementielle.","Aucun membre disponible."],
 en:["Create an event before adding an event task.","No available members found."],
 de:["Erstelle zuerst ein Event, bevor du eine Eventaufgabe hinzufügst.","Keine verfügbaren Mitarbeiter gefunden."],
}
const errors={nl:['Filter','Evenementen konden niet geladen worden.','Taken konden niet geladen worden.'],fr:['Filtrer','Chargement des événements impossible.','Chargement des tâches impossible.'],en:['Filter','Unable to load events.','Unable to load tasks.'],de:['Filtern','Events konnten nicht geladen werden.','Aufgaben konnten nicht geladen werden.']}
const dependentErrors={
 nl:['Medewerkers konden niet geladen worden.','Toewijzingen konden niet geladen worden.'],
 fr:['Impossible de charger les membres.','Impossible de charger les affectations.'],
 en:['Unable to load members.','Unable to load assignments.'],
 de:['Mitarbeiter konnten nicht geladen werden.','Zuweisungen konnten nicht geladen werden.'],
}
const lookupCopy={
 nl:['Het gekozen evenement kon niet worden gecontroleerd.','Opnieuw proberen'],
 fr:['Impossible de vérifier l’événement sélectionné.','Réessayer'],
 en:['Could not verify the selected event.','Try again'],
 de:['Das ausgewählte Event konnte nicht überprüft werden.','Erneut versuchen'],
}
const allAssignedCopy={
 nl:['Medewerker toevoegen','Alle beschikbare medewerkers zijn al toegewezen.','Kies een medewerker'],
 fr:['Ajouter un membre','Tous les membres disponibles sont déjà affectés.','Choisir un membre'],
 en:['Add member','All available crew are already assigned.','Choose a crew member'],
 de:['Mitarbeiter hinzufügen','Alle verfügbaren Mitarbeiter sind bereits zugewiesen.','Mitarbeiter wählen'],
}
const extraCrew='2d6d2fb0-a981-4bdb-b075-3ed33c1e5563'
const taskId='f1d2bff0-087d-4c79-9a4e-6cc40f0fe700'
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const paths=['/admin/management/event-tasks','/portals/administration/modules/tasks']
 for(const [locale,[unverified,retry]] of Object.entries(lookupCopy)){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let unavailable=false,taskReads=0,allAssigned=true,catalogOffline=false,tasksOffline=false,assignmentSaved=false,directoryFailure=null,assignmentsOffline=false
    const writes=[]
    let defaultEvent=false, noEvents=false, noEligibleCrew=false
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      const payload=await new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}).formData()
      const args=decode(JSON.parse(String(payload.get('_args'))),payload)
      const action='app/(app)/admin/management/event-tasks/page.tsx#updateAssignment'
      assert.equal(r.request().headers()['x-uptilldawn-action-hint'],action)
      assert.equal(payload.get('_id'),action)
      assert.ok(Array.isArray(args)&&args[0] instanceof FormData)
      assert.deepEqual([...args[0]],[['task_id',taskId],['user_id',extraCrew]])
      const receipt=await finalOperationsActionResponse(new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}),{
       auth:{getUser:async()=>({data:{user:actor},error:null})},
       async rpc(name,input){
        if(name==='upt_current_session_context')return {data:[profile],error:null}
        if(name==='upt_is_admin'){
         assert.deepEqual(input,{uid:actorId})
         return {data:true,error:null}
        }
        assert.equal(name,'upt_assign_task')
        assert.deepEqual(input,{p_task:taskId,p_user:extraCrew})
        writes.push(input.p_user)
        assignmentSaved=true
        return {data:'00000000-0000-4000-8000-000000000034',error:null}
       },
       from(table){
        assert.equal(table,'tasks')
        return {
         select(fields){assert.equal(fields,'id,event_id');return this},
         eq(field,value){assert.deepEqual([field,value],['id',taskId]);return this},
         retry(enabled){assert.equal(enabled,false);return this},
         abortSignal(signal){assert.equal(signal.aborted,false);return this},
         async maybeSingle(){return {data:{id:taskId,event_id:oldEvent},error:null}},
        }
       },
      },action)
      assert.equal(receipt.status,200)
      return r.fulfill({status:receipt.status,body:await receipt.text(),headers:{'content-type':receipt.headers.get('content-type')}})
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:[]
     if(defaultEvent&&key==='events'&&loc.searchParams.has('start_at')&&/^id(?:,name)?$/.test(loc.searchParams.get('select')||'')){
      json=noEvents?null:{id:oldEvent,name:'Fixture upcoming event outside catalogue'}
     }else if(key==='events'&&loc.searchParams.get('select')==='id,name'){
      if(loc.searchParams.get('id')==='eq.'+oldEvent){
       assert.equal(method,'GET')
       if(unavailable)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
       json=[{id:oldEvent,name:'Selected legacy fixture'}]
      }else if(catalogOffline)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      else if(noEvents)json=[]
      else json=Array.from({length:200},(_,i)=>({id:'other-'+i,name:'Fixture newer event '+i}))
     }
     if(key==='tasks'&&loc.searchParams.get('select')?.includes('title,description,event_id,created_at')){
      taskReads++
      if(tasksOffline)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      const scoped=loc.searchParams.getAll('event_id').includes('eq.'+oldEvent)
      const offset=Number(loc.searchParams.get('offset')||0)
      const rows=Array.from({length:31},(_,i)=>({id:i===0?taskId:'fixture-task-'+i,title:scoped?'Fixture scoped task '+i:'Fixture unrelated task '+i,description:'Fixture only',event_id:oldEvent}))
      json=rows.slice(offset,offset+31)
     }
     if(key==='event_members'||key==='event_availability'){
      if(key==='event_members'&&directoryFailure==='stall')return
      if(key==='event_members'&&directoryFailure==='denied')return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      json=noEligibleCrew?[]:(allAssigned?[actorId]:[actorId,extraCrew]).map(user_id=>({user_id}))
     }
     if(key==='upt_visible_operational_profiles')
      json=(allAssigned?[actorId]:[actorId,extraCrew]).map(id=>({id,full_name:id===actorId?'Fixture assigned crew':'Fixture extra crew'}))
     if(key==='task_assignments'&&loc.searchParams.get('select')?.includes('task_id,user_id')){
      if(assignmentsOffline)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      json=[{id:'00000000-0000-4000-8000-000000000033',task_id:taskId,user_id:actorId,status:'COMPLETED',confirmed_at:'2026-03-01T10:00:00Z'}]
      if(assignmentSaved)json.push({id:'00000000-0000-4000-8000-000000000034',task_id:taskId,user_id:extraCrew,status:'NOT STARTED',confirmed_at:null})
     }
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const touch=l=>mobile?l.tap():l.click()
    for(const path of paths){
     const isOffice=path.includes('/portals/')
     if(process.env.UPT_EVENT_TASK_DEFAULT_ONLY==='1'){
      defaultEvent=true
      noEvents=false
      noEligibleCrew=false
      const defaultTarget=origin+path+(isOffice?'?view=event-management':'')
      await evidence?.start(page)
      await page.goto(defaultTarget,{waitUntil:'domcontentloaded'})
      const create=page.locator('section').filter({has:page.locator('input[name=event_id]')}).last()
      await create.locator('input[name=event_id]').waitFor({state:'attached'})
      assert.equal(await create.locator('input[name=event_id]').inputValue(),oldEvent)
      assert.match(await create.innerText(),/Fixture upcoming event outside catalogue/,'creation names the verified upcoming event, not its UUID')
      assert.doesNotMatch(await create.innerText(),new RegExp(oldEvent))
      assert.equal(await page.locator('select[name=event] option[value="'+oldEvent+'"]').textContent(),'Fixture upcoming event outside catalogue')
      assert.equal(await page.locator('select[name=event]').inputValue(),'','the all-events filter is not changed by the creation default')
      await page.getByText('Fixture unrelated task 0',{exact:true}).waitFor()
      await evidence?.finish(page)
      const [empty,unavailableCrew]=createEventCopy[locale]
      noEligibleCrew=true
      await page.reload({waitUntil:'domcontentloaded'})
      await page.getByText(unavailableCrew,{exact:false}).waitFor()
      assert.equal(await page.locator('input[name=event_id]').count(),0)
      noEvents=true
      await page.reload({waitUntil:'domcontentloaded'})
      await page.getByText(empty,{exact:true}).waitFor()
      assert.equal(await page.locator('input[name=event_id]').count(),0)
      assert.equal(page.url(),defaultTarget)
      assert.deepEqual(writes,[])
      console.log('PASS confirmed upcoming event, no staff and no event remain distinct',path,locale,mobile?'mobile':'desktop')
      continue
     }
     const target=origin+path+'?event='+oldEvent+(isOffice?'&view=event-management':'')
     allAssigned=true
     assignmentSaved=false
     const baselineWrites=writes.length
     await evidence?.start(page)
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await page.getByText('Fixture scoped task 0',{exact:true}).waitFor()
     const [addMember,allAssignedHint,assigneeLabel]=allAssignedCopy[locale]
     const task=page.getByText('Fixture scoped task 0',{exact:true}).locator('..')
     {
      await touch(task.locator('summary'))
      const fields=await page.locator('select[name=event], select[name=user_id][multiple], input[name=title]:visible, textarea[name=description]:visible').evaluateAll(elements=>elements.map(el=>{
       const id=el.getAttribute('aria-describedby')
       const hint=id&&document.getElementById(id)
       return {id,text:hint?.textContent?.trim(),visible:Boolean(hint?.getClientRects().length),matches:id?Array.from(document.querySelectorAll('[id]')).filter(item=>item.id===id).length:0}
      }))
      assert.equal(fields.length,6,'event filter, staff selection and both sets of task fields appear')
      assert.equal(new Set(fields.map(field=>field.id)).size,6,'each visible field has its own help ID')
      for(const field of fields)assert.ok(field.text&&field.visible&&field.matches===1,'field needs a visible and unique description')
      const limits=await page.locator('input[name=title]:visible, textarea[name=description]:visible').evaluateAll(elements=>elements.map(el=>document.getElementById(el.getAttribute('aria-describedby'))?.textContent))
      assert.match(limits[0],/200/)
      assert.match(limits[1],/4[. ]?000/)
      assert.deepEqual(limits.slice(0,2),limits.slice(2))
      assert.equal(page.url(),target)
      assert.equal(writes.length,baselineWrites)
      console.log('PASS event task creation and editing field guides',path,locale,mobile?'mobile':'desktop')
      if(process.env.UPT_EVENT_TASK_FIELDS_ONLY==='1'){
       await evidence?.finish(page)
       continue
      }
     }
     assert.equal(await task.getByRole('button',{name:addMember,exact:true}).count(),0,'avoid offering an action with no possible choice')
     await task.getByText(allAssignedHint,{exact:true}).waitFor()
     assert.equal(await task.getByText('Fixture assigned crew',{exact:false}).count(),1)
     allAssigned=false
     await page.reload({waitUntil:'domcontentloaded'})
     await task.getByRole('button',{name:addMember,exact:true}).waitFor()
     const newAssignee=task.getByRole('combobox',{name:assigneeLabel,exact:true})
     assert.deepEqual(await newAssignee.locator('option').evaluateAll(options=>options.map(option=>option.value)),['',extraCrew])
     assert.equal(await task.getByText(allAssignedHint,{exact:true}).count(),0)
     await newAssignee.selectOption(extraCrew)
     await touch(task.getByRole('button',{name:addMember,exact:true}))
     await task.getByText('Fixture extra crew',{exact:false}).waitFor()
     assert.equal(page.url(),target)
     assert.deepEqual(writes.slice(baselineWrites),[extraCrew])
     await page.reload({waitUntil:'domcontentloaded'})
     await task.getByText('Fixture extra crew',{exact:false}).waitFor()
     await task.getByText(allAssignedHint,{exact:true}).waitFor()
     assert.equal(await task.getByRole('button',{name:addMember,exact:true}).count(),0)
     const select=page.locator('select[name=event]')
     assert.equal(await select.inputValue(),oldEvent)
     assert.equal(await select.locator('option:checked').textContent(),'Selected legacy fixture')
     const next=page.locator('nav a[href*="page=2"]')
     await next.waitFor()
     const nextUrl=new URL(await next.getAttribute('href'),origin)
     assert.equal(nextUrl.searchParams.get('event'),oldEvent)
     assert.equal(nextUrl.searchParams.get('view'),isOffice?'event-management':null)
     await touch(next)
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(page.url(),nextUrl.href)
     assert.equal(await page.getByText(/Fixture unrelated task/).count(),0)
     taskReads=0
     unavailable=true
     await page.reload()
     await page.getByRole('status').getByText(unverified,{exact:true}).waitFor()
     assert.equal(taskReads,0)
     assert.doesNotMatch(await page.locator('main').last().textContent(),/PRIVATE/)
     unavailable=false
     await touch(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(page.url(),nextUrl.href)
     const [filter,catalogError,tasksError]=errors[locale]
     catalogOffline=true
     await page.reload()
     await page.getByText(catalogError,{exact:true}).waitFor()
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(await page.getByRole('button',{name:filter,exact:true}).isDisabled(),true)
     assert.equal(await page.locator('select[name=event]').inputValue(),oldEvent)
     catalogOffline=false
     await touch(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(await page.getByRole('button',{name:filter,exact:true}).isEnabled(),true)
     assert.equal(page.url(),nextUrl.href)
     tasksOffline=true
     await page.reload()
     await page.getByText(tasksError,{exact:true}).waitFor()
     assert.equal(await page.getByText('Fixture scoped task 30',{exact:true}).count(),0)
     tasksOffline=false
     await touch(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(page.url(),nextUrl.href)
     const [directoryUnavailable,assignmentsUnavailable]=dependentErrors[locale]
     directoryFailure=locale==='nl'&&mobile&&!isOffice?'stall':'denied'
     await page.reload({waitUntil:'domcontentloaded'})
     await page.getByText(directoryUnavailable,{exact:true}).waitFor()
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(await page.getByRole('button',{name:addMember,exact:true}).count(),0)
     assert.doesNotMatch(await page.locator('main').last().textContent(),/PRIVATE/)
     directoryFailure=null
     await touch(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(await page.getByText(directoryUnavailable,{exact:true}).count(),0)
     assert.equal(page.url(),nextUrl.href)
     assignmentsOffline=true
     await page.reload()
     await page.getByText(assignmentsUnavailable,{exact:true}).waitFor()
     assert.equal(await page.getByRole('button',{name:addMember,exact:true}).count(),0)
     assignmentsOffline=false
     await touch(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText('Fixture scoped task 30',{exact:true}).waitFor()
     assert.equal(await page.getByText(assignmentsUnavailable,{exact:true}).count(),0)
     assert.equal(page.url(),nextUrl.href)
     assert.deepEqual(writes.slice(baselineWrites),[extraCrew])
     await evidence?.finish(page)
     console.log('PASS native assignment and recovery stay in the same event, page and portal',path,locale,mobile?'mobile':'desktop')
    }
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
