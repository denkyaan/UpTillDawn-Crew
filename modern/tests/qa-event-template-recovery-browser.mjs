import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeCatalogActionResponse} from '../src/api/native-catalog-event-actions.ts'
import {nativeWaveTwoActionResponse} from '../src/api/native-platform-actions.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port




const eventId='4c1b6201-4044-478e-b90f-c1f4195ebfc0'
const event={id:eventId,name:'Synthetic event',start_at:'2034-01-02T10:00:00Z',end_at:'2034-01-02T18:00:00Z',status:'draft',checkin_radius_m:100,venue:'Fixture venue'}
const templateId='4c1b6201-4044-478e-b90f-c1f4195ebfc9'

const template={id:templateId,name:'Synthetic template',sections:['workplaces']}
const storedId='4c1b6201-4044-478e-b90f-c1f4195ebfdb'
const draft='Persistent fixture draft'
const copy={
 nl:[/templateactie is geweigerd/i,/wijziging is niet bevestigd/i,'Overzicht opnieuw laden'],
 fr:[/action sur le modèle a été refusée/i,/modification n’est pas confirmée/i,'Recharger le tableau'],
 en:[/template action was rejected/i,/change is unconfirmed/i,'Reload overview'],
 de:[/Aktion wurde abgelehnt/i,/Änderung ist nicht bestätigt/i,'Übersicht neu laden'],
}
const invalidDraft={
 nl:/kies een geldig evenement of template/i,
 fr:/choisissez un événement ou un modèle valide/i,
 en:/choose a valid event or template/i,
 de:/wähle ein gültiges event oder eine vorlage/i,
}
const platform=process.env.UPT_PLATFORM_TEMPLATE_APPLY_ONLY==='1'
const ambiguityOnly=process.env.UPT_TEMPLATE_AMBIGUITY_ONLY==='1'
const accessible={
 nl:['Naam nieuw evenement','Begindatum en -tijd','Einddatum en -tijd',/Lokale tijd van dit toestel/],
 en:['New event name','Start date and time','End date and time',/Local time on this device/],
 fr:['Nom du nouvel événement','Date et heure de début','Date et heure de fin',/Heure locale de cet appareil/],
 de:['Name der neuen Veranstaltung','Startdatum und -zeit','Enddatum und -zeit',/Ortszeit dieses Geräts/],
}
const selectionLabels={
 nl:['Bronevenement','Templatenaam','Evenementtemplate'],
 en:['Source event','Template name','Event template'],
 fr:['Événement source','Nom du modèle','Modèle d’événement'],
 de:['Quellveranstaltung','Vorlagenname','Veranstaltungsvorlage'],
}
const platformRejected={nl:/wijziging is geweigerd/i,en:/change was declined/i,fr:/modification a été refusée/i,de:/Änderung wurde abgelehnt/i}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[rejected,uncertain,reload]] of Object.entries(copy))await Promise.all([false,true].map(async mobile=>{
  for(const office of [false,true])for(const apply of platform?[true]:[false,true]){
   const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,timezoneId:'UTC'})
   try{
    const action=(platform?'lib/actions/platform.ts#':'lib/actions/events.ts#')+(apply?'applyEventTemplate':'captureEventTemplate')
    let writes=0, sync=0, persisted=false,mode='rejected',expectedName=draft
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      const headers=new Headers(r.request().headers())
      headers.set('Origin',origin);headers.set('Cookie','uptilldawn-language='+locale)
      assert.equal(headers.get('X-UpTillDawn-Action-Hint'),action)
      const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
      const fixture={auth:{getUser:async()=>({data:{user:{id:actorId}},error:null})},rpc(name,args){
       if(name==='upt_capture_event_template'||name==='upt_apply_event_template_v2'||name==='upt_apply_event_template'){
        writes++
        assert.equal(args.p_name,expectedName)
        if(apply){
         assert.equal(args.p_template,templateId)
         assert.equal(args.p_start,'2034-01-03T10:00:00.000Z')
         assert.equal(args.p_end,'2034-01-03T18:00:00.000Z')
        }
        else{
         assert.equal(args.p_event,eventId)
         assert.deepEqual(args.p_sections,['workplaces','briefing','tasks','checklists','inventory'])
        }
        let noRetry=false,signal
        const write={
         retry(enabled){assert.equal(enabled,false);noRetry=true;return write},
         abortSignal(s){assert.ok(s instanceof AbortSignal);signal=s;return write},
         then(resolve,reject){
          assert.ok(noRetry&&signal)
          if(mode!=='rejected')persisted=true
          const reply=mode==='rejected'?{data:null,error:{code:platform?'23514':'23505',message:'PRIVATE diagnostic'}}:
           {data:mode==='uncertain'?null:storedId,error:null}
          return Promise.resolve(reply).then(resolve,reject)
         },
        }
        return write
       }
       if(name==='upt_sync_workplace_catalog_to_event'){
        sync++
        assert.equal(args.p_event,storedId)
        return Promise.resolve({data:{workplaces:0,items:0},error:null})
       }
       return Promise.resolve({data:name==='upt_is_approved'||name==='upt_is_admin',error:null})
      }}
      const result=await (platform?nativeWaveTwoActionResponse(req,fixture,action):nativeCatalogActionResponse(req,fixture,action))
      return r.fulfill({status:result.status,json:await result.json()})
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     const events=[event,...(apply&&persisted?[{...event,id:storedId,name:draft}]:[])]
     const templates=[template,...(!apply&&persisted?[{...template,id:storedId,name:draft}]:[])]
     const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
      key==='profiles'?[profile]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      key==='events'?events:key==='event_templates'?templates:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
     const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
     return r.fulfill({status:200,json:result,headers})
    })
    const path=platform?(office?'/portals/administration/modules/settings?platform=1':'/admin/platform'):(office?'/portals/administration/modules/events?view=management&':'/events?')+'event='+eventId
    const page=await ctx.newPage();page.setDefaultTimeout(12000)
    const click=button=>mobile?button.tap():button.click()
    await page.goto(origin+path)
    if(platform)await click(page.getByText(template.name,{exact:true}))
    const form=page.locator(platform?'form':'#eventbeheer form').filter({has:page.locator(platform?'input[name=template_id]':apply?'select[name=template_id]':'input[name=template_name]')})
    const name=form.locator(apply?'input[name=name]:not([type=hidden])':'input[name=template_name]:not([type=hidden])'), submit=form.locator('button[type=submit]')
    const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/migration/actions')
    if(apply){
     if(!platform){
      const selection=form.getByLabel(selectionLabels[locale][2],{exact:true})
      assert.ok(await selection.getAttribute('aria-describedby'))
      await selection.selectOption(templateId)
     }
     const [eventLabel,startLabel,endLabel,timeHelp]=accessible[locale]
     assert.equal(await form.getByLabel(eventLabel,{exact:true}).count(),1)
     assert.ok((await name.getAttribute('aria-describedby'))?.endsWith('-name-help'))
     for(const [label,value] of [[startLabel,'2034-01-03T10:00'],[endLabel,'2034-01-03T18:00']]){
      const date=form.getByLabel(label,{exact:true})
      const description=await date.evaluate(element=>document.getElementById(element.getAttribute('aria-describedby'))?.textContent)
      assert.match(description,timeHelp)
      await date.fill(value)
     }
    }else{
     const [eventLabel,nameLabel]=selectionLabels[locale]
     const eventSelect=form.getByLabel(eventLabel,{exact:true})
     assert.ok(await eventSelect.getAttribute('aria-describedby'))
     assert.ok(await form.getByLabel(nameLabel,{exact:true}).getAttribute('aria-describedby'))
     await eventSelect.selectOption(eventId)
    }
    await name.fill(draft)
    const attempt=()=>!platform?click(submit):form.evaluate(el=>{
     const action=el.querySelector('button[type=submit]')
     el.requestSubmit(action)
     el.requestSubmit(action)
    })
    if(!platform){
     await form.evaluate((el,key)=>{
      const stale=document.createElement('input')
      stale.type='hidden';stale.name=key;stale.value='Old fixture draft';stale.dataset.fixtureStale='1'
      el.appendChild(stale)
     },apply?'name':'template_name')
     const [duplicate]=await Promise.all([response(),attempt()])
     assert.equal(duplicate.status(),200)
     await form.getByRole('alert').filter({hasText:invalidDraft[locale]}).waitFor()
     assert.equal(await name.inputValue(),draft)
     assert.equal(await submit.isEnabled(),true)
     assert.equal(writes,0)
     assert.equal(sync,0)
     assert.equal(page.url(),origin+path)
     await form.locator('[data-fixture-stale]').evaluate(el=>el.remove())
     console.log('PASS ambiguous template draft keeps input and never writes',apply?'apply':'capture',office?'administration':'admin',locale,mobile?'mobile':'desktop')
     if(ambiguityOnly)continue
    }
    const [denied]=await Promise.all([response(),attempt()])
    assert.equal(denied.status(),platform?422:200)
    await form.getByRole('alert').filter({hasText:platform?platformRejected[locale]:rejected}).waitFor()
    assert.equal(await name.inputValue(),draft)
    assert.equal(await submit.isEnabled(),true)
    assert.equal(writes,1)
    assert.equal(persisted,false)
    mode='uncertain'
    const [lost]=await Promise.all([response(),click(submit)])
    assert.equal(lost.status(),409)
    await form.getByRole('alert').filter({hasText:uncertain}).waitFor()
    assert.equal(await submit.isDisabled(),true)
    assert.equal(await name.inputValue(),draft)
    assert.equal(writes,2)
    assert.equal(sync,0)
    assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    const afterReload=page.waitForNavigation({waitUntil:'domcontentloaded'})
    await click(form.getByRole('button',{name:reload,exact:true}))
    await afterReload
    if(platform)await page.getByText(draft,{exact:true}).first().waitFor({state:'attached'})
    else if(apply)await page.getByRole('heading',{name:draft,exact:true}).waitFor()
    else await page.locator('#eventbeheer select[name=template_id] option[value='+JSON.stringify(storedId)+']').waitFor({state:'attached'})
    assert.equal(page.url(),origin+path)
    assert.equal(writes,2)
    assert.equal(sync,0)
    if(platform){
     mode='success'
     expectedName='Separate confirmed fixture event'
     await click(page.getByText(template.name,{exact:true}))
     await name.fill(expectedName)
     const [,_start,_end]=accessible[locale]
     await form.getByLabel(_start,{exact:true}).fill('2034-01-03T10:00')
     await form.getByLabel(_end,{exact:true}).fill('2034-01-03T18:00')
     const destination=office?'/portals/administration/modules/events?view=management':'/events'
     const [saved]=await Promise.all([response(),page.waitForURL(origin+destination),click(submit)])
     assert.equal(saved.status(),200)
     assert.equal(writes,3)
     assert.equal(sync,0)
    }
    console.log('PASS event template rejection and uncertainty recover in place',apply?'apply':'capture',office?'administration':'admin',locale,mobile?'mobile':'desktop')
   }finally{await ctx.close()}
  }
 }))
}finally{await browser.close();await new Promise(r=>server.close(r))}
