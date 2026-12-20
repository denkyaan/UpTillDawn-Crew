import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='635fed14-00f9-4add-ae55-000000000001',eventId='635fed14-00f9-4add-ae55-000000000002'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Synthetic crew',verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const id=n=>'635fed14-00f9-4add-ae55-'+String(n).padStart(12,'0')
const sessions=Array.from({length:101},(_,i)=>({id:id(i+100),user_id:actorId,event_id:eventId,shift_id:null,started_at:i===100?'2034-01-02T15:05:00Z':'2034-01-02T10:00:00Z',ended_at:i===100?'2034-01-02T16:10:00Z':'2034-01-02T11:00:00Z'}))
const corrections=Array.from({length:101},(_,i)=>({id:id(i+300),user_id:actorId,field_name:'started_at',original_value:'2034-01-01T10:00:00Z',corrected_value:'2034-01-01T10:30:00Z',corrected_at:'2034-01-02T11:00:00Z',reason:'Synthetic reason '+i}))
const pause={id:id(500),work_session_id:sessions.at(-1).id,user_id:actorId,started_at:'2034-01-02T15:15:00Z',ended_at:'2034-01-02T15:30:00Z'}
const deadlineOnly=process.env.UPT_TIME_RECORDS_DEADLINES_ONLY==='1'
const beforeDeadline=process.env.UPT_TIME_RECORDS_DEADLINES_BEFORE==='1'
const copy={
 nl:['Tijdregistraties','Recente correctiegeschiedenis','Volgende','Vorige','Opnieuw proberen','Tijdregistraties konden niet volledig worden geladen.'],
 fr:['Enregistrements de temps','Historique récent des corrections','Suivant','Précédent','Réessayer','Les enregistrements de temps n’ont pas pu être entièrement chargés.'],
 en:['Time records','Recent correction history','Next','Previous','Try again','Time records could not be fully loaded.'],
 de:['Zeiterfassungen','Letzte Korrekturhistorie','Weiter','Zurück','Erneut versuchen','Zeiterfassungen konnten nicht vollständig geladen werden.'],
}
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
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'time-records-pagination-routed',
 tracked:['app/(app)/admin/time-records/page.tsx','app/(app)/portals/administration/timesheets/page.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const scopes=['/admin/management/timesheets','/portals/administration/timesheets','/admin/time-records']
 const verifyLocale=async ([locale,[recordLabel,auditLabel,next,previous,retry,warning]])=>Promise.all((beforeDeadline?[false]:[false,true]).map(async mobile=>{
  // Each portal starts with its own signed session and no remembered role.
  for(const base of beforeDeadline?scopes.slice(0,1):scopes){
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let fault='',writes=0,held=null
    const offsets=[]
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range, Retry-After','retry-after':'0'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||1000)
     const page=(rows,total=rows.length)=>{
      const data=rows.slice(offset,offset+limit)
      return r.fulfill({status:200,json:data,headers:{...headers,'content-range':(data.length?`${offset}-${offset+data.length-1}`:'*')+'/'+total}})
     }
     if(fault==='stall-'+key){held?.(key);return}
     if(key===fault)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
     if(key==='work_sessions'){offsets.push([key,offset]);return page(sessions)}
     if(key==='time_corrections'){offsets.push([key,offset]);return page(corrections)}
     if(key==='break_sessions')return loc.searchParams.get('work_session_id')?.includes(pause.work_session_id)?page([pause],fault==='partial'?2:1):page([])
     let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='events'?[{id:eventId,name:'Synthetic event'}]:key==='upt_visible_operational_profiles'?[profile]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const p=await ctx.newPage();p.setDefaultTimeout(13_000)
    const tap=target=>mobile?target.tap():target.click()
    const embedded=base!=='/admin/time-records'
    const url=origin+base+(embedded?'?mode=corrections':'')
    const separator=embedded?'&':'?'
    const records=p.getByRole('region',{name:recordLabel,exact:true})
    const audit=p.getByRole('region',{name:auditLabel,exact:true})
    const status=records.getByRole('alert')
    await evidence?.start(p)
    if(deadlineOnly||beforeDeadline||(locale==='nl'&&!mobile&&!embedded)){
     if(beforeDeadline)await p.clock.install()
     const entry=[url,separator,'session_page=2&audit_page=2'].join('')
     for(const scenario of beforeDeadline?['break_sessions']:['break_sessions','work_sessions','time_corrections']){
      const original=Promise.withResolvers()
      held=original.resolve;fault='stall-'+scenario
      await p.goto(entry,{waitUntil:'domcontentloaded'})
      let timer
      try{
       assert.equal(await Promise.race([original.promise,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Expected signed time-correction read never started: '+[locale,mobile,base,scenario,p.url()].join(' / '))),5000)
       })]),scenario)
      }finally{clearTimeout(timer)}
      if(beforeDeadline)await p.clock.fastForward(4700)
      const delayed=scenario==='time_corrections'?audit:records
      const intact=scenario==='time_corrections'?records:audit
      const again=delayed.getByRole('alert').getByRole('link',{name:retry,exact:true})
      if(beforeDeadline){
       await assert.rejects(again.waitFor({timeout:1800}),{name:'TimeoutError'})
       console.log('Reproduced late read blocking both time-correction panels',scenario)
       break
      }
      await again.waitFor()
      await intact.locator('article').first().waitFor()
      assert.equal(await delayed.locator('article').count(),0)
      assert.equal(new URL(await again.getAttribute('href'),origin).href,entry)
      assert.equal(p.url(),entry)
      held=null;fault=''
      await tap(again)
      await Promise.all([records.locator('article').first().waitFor(),audit.locator('article').first().waitFor()])
      assert.equal(p.url(),entry)
      assert.equal(writes,0)
      console.log('PASS stalled time-correction read preserves its independent panel',scenario,locale,mobile?'mobile':'desktop',base)
     }
     if(deadlineOnly||beforeDeadline){
      await evidence?.finish(p)
      continue
     }
    }
    await p.goto(url,{waitUntil:'domcontentloaded'})
    await records.locator('article').first().waitFor()
    assert.equal(await records.locator('article').count(),100)
    assert.equal(await audit.locator('article').count(),100)
    const old=records.locator('[data-current-correction-times]').filter({hasText:'16:05'})
    assert.equal(await old.count(),0)
    await tap(records.getByRole('link',{name:next,exact:true}))
    await p.waitForURL(url+separator+'session_page=2')
    await old.waitFor({state:'attached'})
    await records.getByText(({nl:'Pagina 2',fr:'Page 2',en:'Page 2',de:'Seite 2'})[locale],{exact:true}).waitFor()
    assert.equal(await records.locator('article').count(),1)
    assert.equal(await records.locator('form[data-time-correction]').count(),2)
    await tap(audit.getByRole('link',{name:next,exact:true}))
    const current=url+separator+'session_page=2&audit_page=2'
    await p.waitForURL(current)
    await audit.getByText('Synthetic reason 100',{exact:false}).waitFor()
    assert.equal(await audit.locator('article').count(),1)
    for(const mode of ['partial','break_sessions']){
     fault=mode
     await p.reload({waitUntil:'domcontentloaded'})
     await status.getByText(warning,{exact:true}).waitFor()
     assert.equal(await records.locator('form').count(),0,'incomplete pause data must not render editable session totals')
     await audit.getByText('Synthetic reason 100',{exact:false}).waitFor()
     assert.equal(await p.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     fault=''
     await tap(status.getByRole('link',{name:retry,exact:true}))
     await old.waitFor({state:'attached'})
     assert.equal(p.url(),current)
    }
    await tap(records.getByRole('link',{name:previous,exact:true}))
    await p.waitForURL(url+separator+'audit_page=2')
    await old.waitFor({state:'detached'})
    await records.locator('article').first().waitFor()
    assert.equal(await records.locator('article').count(),100)
    await audit.getByText('Synthetic reason 100',{exact:false}).waitFor()
    assert.ok(offsets.some(([key,offset])=>key==='work_sessions'&&offset===100))
    assert.ok(offsets.some(([key,offset])=>key==='time_corrections'&&offset===100))
    assert.equal(writes,0)
    await evidence?.finish(p)
    console.log('PASS older records, audit, and scoped recovery',locale,mobile?'mobile':'desktop',base)
   }finally{await ctx.close()}
  }
 }))
 const locales=beforeDeadline?Object.entries(copy).slice(0,1):Object.entries(copy)
 const concurrency=deadlineOnly?2:1
 for(let from=0;from<locales.length;from+=concurrency)await Promise.all(locales.slice(from,from+concurrency).map(verifyLocale))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
