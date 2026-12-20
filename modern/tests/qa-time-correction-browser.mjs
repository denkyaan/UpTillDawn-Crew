import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {chromium} from 'playwright'

const port=55469, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const id=n=>'ad200001-93ec-4925-a770-'+String(n).padStart(12,'0')
const [actorId,eventId,summer,autumn,pause,correction]=[1,2,3,4,5,6].map(id)
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const exp=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:exp,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const words={
 nl:['Deze Belgische tijd bestaat niet door het zomeruur.','Welke keer bedoel je?','Huidige tijden controleren','Dit tijdstip is al opgeslagen.'],
 fr:['Cette heure belge n’existe pas lors du passage à l’heure d’été.','Quelle occurrence ?','Vérifier les horaires actuels','Cette heure est déjà enregistrée.'],
 en:['This Belgian time does not exist when the clocks move forward.','Which occurrence?','Check current times','This time is already saved.'],
 de:['Diese belgische Uhrzeit gibt es wegen der Sommerzeitumstellung nicht.','Welches Vorkommen?','Aktuelle Zeiten prüfen','Diese Zeit ist bereits gespeichert.'],
}
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'time-correction-recovery'})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[missing,choice,check,same]] of Object.entries(words))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,timezoneId:mobile?'Asia/Tokyo':'America/New_York',serviceWorkers:'block',
   viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const sessionRow=(key,start,end)=>({id:key,user_id:actorId,event_id:eventId,shift_id:null,started_at:start,ended_at:end})
   const sessions=[sessionRow(summer,'2026-07-12T15:00:00Z','2026-07-12T21:00:00Z'),
    sessionRow(autumn,'2026-10-24T20:00:00Z','2026-10-25T05:30:00Z')]
   const breaks=[{...sessionRow(pause,'2026-07-12T19:00:00Z','2026-07-12T19:30:00Z'),work_session_id:summer}]
   const writes=[],reads=[]
   let lost=false,wrongRow=false,invalidCalendar=false
   const firstWrite=Promise.withResolvers()
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS',
    'access-control-expose-headers':'Retry-After, Content-Range','retry-after':'0'}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_admin_correct_time'){
     const input=r.request().postDataJSON()
     assert.equal(method,'POST')
     const row=[...sessions,...breaks].find(row=>row.id===input.p_target_id)
     assert.ok(row)
     writes.push(input)
     if(writes.length===1)await firstWrite.promise
     row[input.p_field_name]=input.p_corrected_value
     return lost&&!mobile?r.fulfill({status:503,json:{message:'PRIVATE diagnostic'},headers}):r.fulfill({status:200,json:lost?'00000000-0000-0000-0000-000000000000':correction,headers})
    }
    const matchId=loc.searchParams.get('id')
    if(matchId&&['work_sessions','break_sessions'].includes(key)){
     reads.push([key,matchId])
     const row=[...sessions,...breaks].find(row=>'eq.'+row.id===matchId)
     return r.fulfill({status:200,json:[wrongRow?{...row,id:id(99)}:invalidCalendar?{...row,started_at:'2026-02-31T12:00:00Z'}:row],headers})
    }
    const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='work_sessions'?sessions:key==='break_sessions'?breaks:
     key==='upt_visible_operational_profiles'?[profile]:key==='events'?[{id:eventId,name:'Fictieve eventuren'}]:[]
    const single=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')
    const count=Array.isArray(json)?json.length:null
    const responseHeaders=count===null?headers:{...headers,'content-range':count?'0-'+(count-1)+'/'+count:'*/0'}
    return r.fulfill({status:200,json:single&&Array.isArray(json)?json[0]??null:json,headers:responseHeaders})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(13_000)
   const before=process.env.UPT_TIME_CORRECTION_BEFORE==='1'
   const crew=origin+'/admin/time-records',office=origin+'/portals/administration/timesheets?mode=corrections'
   const path=!before&&mobile?office:crew
   await evidence?.start(page)
   await page.goto(path,{waitUntil:'domcontentloaded'})
   const forms=page.locator(before?'form:has(input[name="reason"])':'form[data-time-correction]')
   const work=forms.nth(0),pauseForm=forms.nth(1),winter=forms.nth(2)
   const field=(f,name)=>f.locator('[name="'+name+'"]')
   const tap=x=>mobile?x.tap():x.click()
   const enter=async(f,value)=>{
    await field(f,'value').fill(value)
    await field(f,'reason').fill('Fictieve correctie')
   }
   await enter(work,'2026-07-12T19:00')
   const begin=page.waitForRequest(req=>req.url().includes('/rpc/upt_admin_correct_time'))
   const end=page.waitForResponse(res=>res.url().includes('/rpc/upt_admin_correct_time'))
   await tap(work.getByRole('button').first())
   await begin
   try{
    await page.locator('form[data-time-correction][aria-busy=true]').waitFor({timeout:2000})
    for(const input of ['field','value','reason'])
     assert.equal(await field(work,input).isDisabled(),true,'an in-flight correction must not accept another draft')
    assert.equal(await field(winter,'reason').isEnabled(),true,'an independent correction remains available')
   }finally{firstWrite.resolve()}
   await end
   await work.getByRole('button').first().waitFor()
   await page.waitForFunction(()=>!document.querySelector('form[data-time-correction] input[name="reason"]')?.disabled)
   assert.deepEqual(writes.at(-1),{p_target_type:'work_session',p_target_id:summer,p_field_name:'started_at',p_corrected_value:'2026-07-12T17:00:00.000Z',p_reason:'Fictieve correctie'})
   await enter(work,'2026-03-29T02:15')
   await work.getByText(missing,{exact:true}).waitFor()
   await tap(work.getByRole('button').first())
   assert.equal(writes.length,1)
   await enter(winter,'2026-10-25T02:15')
   const occurrence=winter.locator('select[data-time-occurrence]')
   await occurrence.waitFor()
   assert.equal(await occurrence.getAttribute('aria-label'),choice)
   await tap(winter.getByRole('button').first())
   assert.equal(writes.length,1,'no implicit autumn offset')
   await occurrence.selectOption(mobile?'later':'earlier')
   await tap(winter.getByRole('button').first())
   await page.waitForFunction(()=>document.querySelectorAll('form[data-time-correction]')[2]?.querySelector('input[name="value"]')?.value==='')
   assert.equal(writes.at(-1).p_corrected_value,mobile?'2026-10-25T01:15:00.000Z':'2026-10-25T00:15:00.000Z')
   lost=true
   await field(pauseForm,'field').selectOption('ended_at')
   await enter(pauseForm,'2026-07-12T21:45')
   await tap(pauseForm.getByRole('button').first())
   const retry=pauseForm.getByRole('button',{name:check,exact:true})
   await retry.waitFor()
   assert.equal(await pauseForm.getByRole('button').first().isEnabled(),false)
   assert.doesNotMatch(await pauseForm.innerText(),/PRIVATE/)
   wrongRow=true
   await tap(retry)
   await page.waitForFunction(()=>[...document.querySelectorAll('form[data-time-correction]')][1]?.querySelector('button[type="button"]')?.disabled===false)
   assert.equal(await retry.count(),1)
   assert.equal(writes.length,3)
   wrongRow=false;invalidCalendar=true
   await tap(retry)
   await page.waitForFunction(()=>[...document.querySelectorAll('form[data-time-correction]')][1]?.querySelector('button[type="button"]')?.disabled===false)
   assert.equal(await retry.count(),1,'impossible date must not unlock an unconfirmed correction')
   assert.equal(writes.length,3)
   invalidCalendar=false
   await tap(retry)
   await retry.waitFor({state:'hidden'})
   assert.equal(await field(pauseForm,'reason').inputValue(),'Fictieve correctie')
   assert.equal(await field(pauseForm,'value').inputValue(),'2026-07-12T21:45')
   assert.deepEqual(reads,[['break_sessions','eq.'+pause],['break_sessions','eq.'+pause],['break_sessions','eq.'+pause]])
   assert.equal(writes.at(-1).p_corrected_value,'2026-07-12T19:45:00.000Z')
   await tap(pauseForm.getByRole('button').first())
   await pauseForm.getByText(same,{exact:true}).waitFor()
   assert.equal(writes.length,3,'read reconciliation must not replay or audit a no-op')
   assert.equal(page.url(),path)
   const other=path===crew?office:crew
   await page.goto(other,{waitUntil:'domcontentloaded'})
   await forms.first().waitFor()
   assert.equal(page.url(),other)
   assert.equal(writes.length,3,'opening same tool in other existing portal only reads')
   await evidence?.finish(page)
   console.log('PASS Brussels correction, exact retry without replay',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
