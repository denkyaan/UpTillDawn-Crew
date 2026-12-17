import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeCatalogActionResponse} from '../src/api/native-catalog-event-actions.ts'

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
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[rejected,uncertain,reload]] of Object.entries(copy))await Promise.all([false,true].map(async mobile=>{
  for(const office of [false,true])for(const apply of [false,true]){
   const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,timezoneId:'UTC'})
   try{
    const action='lib/actions/events.ts#'+(apply?'applyEventTemplate':'captureEventTemplate')
    let writes=0, sync=0, persisted=false,mode='rejected'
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
       if(name==='upt_capture_event_template'||name==='upt_apply_event_template_v2'){
        writes++
        assert.equal(args.p_name,draft)
        if(apply)assert.equal(args.p_template,templateId)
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
          const reply=mode==='rejected'?{data:null,error:{code:'23505',message:'PRIVATE diagnostic'}}:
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
      const result=await nativeCatalogActionResponse(req,fixture,action)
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
    const path=(office?'/portals/administration/modules/events?view=management&':'/events?')+'event='+eventId
    const page=await ctx.newPage();page.setDefaultTimeout(12000)
    const click=button=>mobile?button.tap():button.click()
    await page.goto(origin+path)
    const form=page.locator('#eventbeheer form').filter({has:page.locator(apply?'select[name=template_id]':'input[name=template_name]')})
    const name=form.locator(apply?'input[name=name]':'input[name=template_name]'), submit=form.locator('button[type=submit]')
    const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/migration/actions')
    if(apply){
     await form.locator('select[name=template_id]').selectOption(templateId)
     for(const [field,value] of [['start_at','2034-01-03T10:00'],['end_at','2034-01-03T18:00']])
      await form.locator('input[name='+field+']').locator('..').locator('input[type=datetime-local]').fill(value)
    }else await form.locator('select[name=event_id]').selectOption(eventId)
    await name.fill(draft)
    const [denied]=await Promise.all([response(),click(submit)])
    assert.equal(denied.status(),200)
    await form.getByRole('alert').filter({hasText:rejected}).waitFor()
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
    await click(form.getByRole('button',{name:reload,exact:true}))
    if(apply)await page.getByRole('heading',{name:draft,exact:true}).waitFor()
    else await page.locator('#eventbeheer select[name=template_id] option[value='+JSON.stringify(storedId)+']').waitFor({state:'attached'})
    assert.equal(page.url(),origin+path)
    assert.equal(writes,2)
    assert.equal(sync,0)
    console.log('PASS event template rejection and uncertainty recover in place',apply?'apply':'capture',office?'administration':'admin',locale,mobile?'mobile':'desktop')
   }finally{await ctx.close()}
  }
 }))
}finally{await browser.close();await new Promise(r=>server.close(r))}
