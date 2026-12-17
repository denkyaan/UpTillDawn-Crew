import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeWaveTwoActionResponse} from '../src/api/native-platform-actions.ts'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='1024e591-0935-4535-86aa-fd01f44302b7'
const event='2670f44a-375c-40ee-bf67-f56755cb48ae',optional='ad4bb2be-bbdb-40d0-9831-8c75aaef277e'
const foreign='c08dce8f-75b2-4179-af9b-b0300f1b1a99'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const translations={
 nl:['Klaar voor het evenement','Het gekozen evenement is niet beschikbaar.','Opnieuw proberen'],
 fr:['Prêt pour l’événement','L’événement sélectionné est indisponible.','Réessayer'],
 en:['Ready for the event','The selected event is unavailable.','Try again'],
 de:['Bereit für die Veranstaltung','Die ausgewählte Veranstaltung ist nicht verfügbar.','Erneut versuchen'],
}
const requiredSteps=['briefing','safety','map','workplace','responsible','inventory']
const evidence=(completed,ready=false,briefingsCurrent=true)=>({required:true,completed,requiredCount:7,completedCount:completed.length,ready,briefingsCurrent})
const row=(id,name,onboarding_required,start)=>({id,name,onboarding_required,start_at:'2034-01-0'+start+'T10:00:00Z',end_at:'2034-01-0'+start+'T12:00:00Z',status:'published'})
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_ONBOARDING_BEFORE==='1'
 const copy={nl:/wijziging niet bevestigd/i,fr:/modification n’est pas confirmée/i,en:/change was not confirmed/i,de:/änderung ist nicht bestätigt/i}
 const action='lib/actions/onboarding.ts#completeEventOnboardingStep'
 for(const [locale,[ready,missing,retry]] of Object.entries(translations)){
  await Promise.all((old?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let response={ready:true},incomplete=null
    const statusRequests=[],mutations=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      const headers=new Headers(r.request().headers())
      headers.set('Origin',origin);headers.set('Cookie','uptilldawn-language='+locale)
      const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
      const dbFixture={
       auth:{getUser:async()=>({data:{user:{id:actorId}},error:null})},
       rpc:async(name,args)=>{
        if(name==='upt_is_approved')return {data:true,error:null}
        assert.equal(name,'upt_complete_event_onboarding_step')
        assert.deepEqual(args,{p_event:event,p_step:'confirmed'})
        mutations.push(args)
        if(mutations.length===1)return {data:{unknown:true},error:null}
        response=evidence([...requiredSteps,'confirmed'],true)
        return {data:null,error:null}
       },
      }
      const result=await nativeWaveTwoActionResponse(req,dbFixture,action)
      return r.fulfill({status:result.status,json:await result.json()})
     }
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_event_onboarding_status')statusRequests.push(r.request().postDataJSON().p_event)
     if(key==='upt_complete_event_onboarding_step')mutations.push(r.request().postDataJSON())
     let json=key==='upt_current_session_context'?[{id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='event_members'?(incomplete==='members'?[null]:[{event_id:event},{event_id:optional}]):
      key==='events'?(incomplete==='events'?[null]:[row(event,'Fixture event preparation',true,1),row(optional,'Fixture optional preparation',false,2),...(old?[]:[row(foreign,'Fixture foreign event',true,3)])]):
      key==='upt_event_onboarding_status'?response:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(16000)
    const href=id=>origin+'/onboarding?event='+id
    const goto=id=>page.goto(href(id),{waitUntil:'domcontentloaded'}),touch=link=>mobile?link.tap():link.click()
    const unavailable=page.locator('[data-onboarding-status-unavailable]')
    const readyHeading=page.getByRole('heading',{name:ready,exact:true})
    const write=page.locator('form').filter({has:page.locator('input[name=step]')})
    const finish=write.filter({has:page.locator('input[name=step][value=confirmed]')}).getByRole('button')
    if(!old){
     incomplete='members'
     await goto(event)
     const unavailablePage=page.locator('main').getByRole('link',{name:retry,exact:true})
     await unavailablePage.waitFor()
     assert.equal(await write.count(),0)
     assert.equal(statusRequests.length,0)
     incomplete='events'
     await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname==='/rest/v1/events'),touch(unavailablePage)])
     await unavailablePage.waitFor()
     assert.equal(page.url(),href(event))
     assert.equal(statusRequests.length,0)
     incomplete=null
    }
    await goto(old?foreign:event)
    if(old){
     await readyHeading.waitFor()
     assert.equal(page.url(),href(foreign))
     assert.deepEqual(statusRequests,[event])
     assert.equal(await write.count(),6)
     console.log('Reproduced prior foreign event fallback plus false ready on incomplete HTTP success')
     return
    }
    await unavailable.getByRole('alert').waitFor()
    assert.equal(await readyHeading.count(),0)
    assert.equal(await write.count(),0)
    assert.deepEqual(statusRequests,[event])

    response=evidence(['map'],false,false)
    const retryLink=unavailable.getByRole('link',{name:retry,exact:true})
    await touch(retryLink)
    const briefing=page.locator('a[href="/briefings?event='+event+'"]')
    await briefing.waitFor()
    assert.equal(page.url(),href(event))
    assert.equal(await finish.isDisabled(),true)
    assert.equal(await page.locator('input[name=step][value=briefing]').count(),0)

    response=evidence(requiredSteps)
    await page.reload({waitUntil:'domcontentloaded'})
    await finish.waitFor()
    assert.equal(await finish.isEnabled(),true)
    assert.equal(await readyHeading.count(),0)
    assert.equal(await write.locator('input[name=event_id]').inputValue(),event)

    const actionResponse=()=>page.waitForResponse(result=>new URL(result.url()).pathname==='/api/migration/actions')
    const [uncertain]=await Promise.all([actionResponse(),touch(finish)])
    assert.equal(uncertain.status(),409)
    await page.getByText(copy[locale]).first().waitFor()
    assert.equal(await readyHeading.count(),0)
    assert.equal(page.url(),href(event))
    assert.equal(mutations.length,1)
    assert.equal(await finish.isEnabled(),true)
    const [accepted]=await Promise.all([actionResponse(),touch(finish)])
    assert.equal(accepted.status(),200)
    await readyHeading.waitFor()
    assert.equal(mutations.length,2)
    assert.equal(await write.count(),0)
    assert.ok(statusRequests.length>=4&&statusRequests.every(id=>id===event))
    const currentCount=statusRequests.length
    await goto(foreign)
    await page.getByText(missing,{exact:false}).waitFor()
    assert.equal(await readyHeading.count(),0)
    assert.equal(await write.count(),0)
    assert.equal(await page.getByText('Fixture foreign event',{exact:true}).count(),0)
    assert.equal(statusRequests.length,currentCount)
    const optionalLink=page.getByRole('link',{name:'Fixture optional preparation',exact:true})
    await touch(optionalLink)
    await page.getByRole('heading',{name:'Fixture optional preparation',exact:true}).waitFor()
    assert.equal(await page.locator('a[aria-current=page]').getAttribute('href'),'/onboarding?event='+optional)
    assert.equal(await readyHeading.count(),0)
    assert.equal(await unavailable.count(),0)
    assert.equal(await write.count(),0)
    assert.equal(statusRequests.length,currentCount)
    assert.deepEqual(mutations,[{p_event:event,p_step:'confirmed'},{p_event:event,p_step:'confirmed'}])
    console.log(locale,mobile?'mobile':'desktop','onboarding read recovery, uncertain response remains local, confirmed user retry')
   }finally{await ctx.close()}
  }))
  if(old)break
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
