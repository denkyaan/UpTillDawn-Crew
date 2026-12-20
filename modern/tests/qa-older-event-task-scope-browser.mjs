import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const port=55494, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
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
const errors={nl:['Filter','Evenementen konden niet geladen worden.','Taken konden niet geladen worden.'],fr:['Filtrer','Chargement des événements impossible.','Chargement des tâches impossible.'],en:['Filter','Unable to load events.','Unable to load tasks.'],de:['Filtern','Events konnten nicht geladen werden.','Aufgaben konnten nicht geladen werden.']}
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
    let unavailable=false,taskReads=0,writes=0,allAssigned=true,catalogOffline=false,tasksOffline=false
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(method==='POST'&&(loc.pathname==='/api/migration/actions'||/task.*(assign|update|create)/.test(key)))writes++
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:[]
     if(key==='events'&&loc.searchParams.get('select')==='id,name'){
      if(loc.searchParams.get('id')==='eq.'+oldEvent){
       assert.equal(method,'GET')
       if(unavailable)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
       json=[{id:oldEvent,name:'Selected legacy fixture'}]
      }else if(catalogOffline)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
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
     if(key==='event_members'||key==='event_availability')
      json=(allAssigned?[actorId]:[actorId,extraCrew]).map(user_id=>({user_id}))
     if(key==='upt_visible_operational_profiles')
      json=(allAssigned?[actorId]:[actorId,extraCrew]).map(id=>({id,full_name:id===actorId?'Fixture assigned crew':'Fixture extra crew'}))
     if(key==='task_assignments'&&loc.searchParams.get('select')?.includes('task_id,user_id'))
      json=[{id:'00000000-0000-4000-8000-000000000033',task_id:taskId,user_id:actorId,status:'COMPLETED',confirmed_at:'2026-03-01T10:00:00Z'}]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const touch=l=>mobile?l.tap():l.click()
    for(const path of paths){
     const isOffice=path.includes('/portals/')
     const target=origin+path+'?event='+oldEvent+(isOffice?'&view=event-management':'')
     allAssigned=true
     await evidence?.start(page)
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await page.getByText('Fixture scoped task 0',{exact:true}).waitFor()
     const [addMember,allAssignedHint,assigneeLabel]=allAssignedCopy[locale]
     const task=page.getByText('Fixture scoped task 0',{exact:true}).locator('..')
     assert.equal(await task.getByRole('button',{name:addMember,exact:true}).count(),0,'avoid offering an action with no possible choice')
     await task.getByText(allAssignedHint,{exact:true}).waitFor()
     assert.equal(await task.getByText('Fixture assigned crew',{exact:false}).count(),1)
     allAssigned=false
     await page.reload({waitUntil:'domcontentloaded'})
     await task.getByRole('button',{name:addMember,exact:true}).waitFor()
     const newAssignee=task.getByRole('combobox',{name:assigneeLabel,exact:true})
     assert.deepEqual(await newAssignee.locator('option').evaluateAll(options=>options.map(option=>option.value)),['',extraCrew])
     assert.equal(await task.getByText(allAssignedHint,{exact:true}).count(),0)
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
     await evidence?.finish(page)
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
     assert.equal(writes,0)
     console.log('PASS older task event stays selected on page 2 and after a read failure',path,locale,mobile?'mobile':'desktop')
    }
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
