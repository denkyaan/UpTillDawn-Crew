import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {megaOperationsResponse} from '../src/api/native-mega-operations-actions.ts'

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
const eventName='Synthetic capacity fixture'
const event={checkin_radius_m:100,id:eventId,name:eventName,venue:'Fixture venue',address:null,start_at:new Date(Date.now()+86400000).toISOString(),end_at:new Date(Date.now()+104400000).toISOString(),status:'draft',max_joiners:1}

const action='lib/actions/uptilldawn.ts#updateEvent'
const copy={
 nl:[/aanmelddeadline mag niet/i,/wijziging is niet bevestigd/i,'Overzicht opnieuw laden','Wijziging bevestigd.'],
 fr:[/date limite d’inscription/i,/modification n’est pas confirmée/i,'Recharger le tableau','Modification confirmée.'],
 en:[/deadline cannot be after/i,/change is unconfirmed/i,'Reload overview','Change confirmed.'],
 de:[/anmeldefrist darf nicht/i,/änderung ist nicht bestätigt/i,'Übersicht neu laden','Änderung bestätigt.'],
}
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[deadline,uncertainty,reload,saved]] of Object.entries(copy)){
  await Promise.all([false,true].map(async mobile=>{
   for(const office of [false,true]){
    const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,timezoneId:'UTC'})
    try{
     let current={...event},mode='uncertain'
     const mutations=[]
     await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
     await ctx.routeWebSocket('**/*',ws=>ws.close())
     await ctx.route('**/*',async r=>{
      const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
      if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
      if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
       const headers=new Headers(r.request().headers())
       headers.set('Origin',origin);headers.set('Cookie','uptilldawn-language='+locale)
       const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
       const fixture={
        auth:{getUser:async()=>({data:{user:{id:actorId}},error:null})},
        rpc:async name=>({data:name==='upt_current_session_context'?[profile]:name==='upt_is_admin',error:null}),
        from(name){
         assert.equal(name,'events')
         let values
         const q={
          update(patch){values=patch;return q},
          eq(key,id){assert.equal(key,'id');assert.equal(id,eventId);return q},
          select(columns){assert.equal(columns,'id');return q},
          retry(enabled){assert.equal(enabled,false);return q},
          abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
          async maybeSingle(){
           mutations.push(values)
           current={...current,...values}
           return {data:mode==='uncertain'?null:{id:eventId},error:null}
          },
         }
         return q
        }
       }
       const result=await megaOperationsResponse(req,fixture,action)
       return r.fulfill({status:result.status,json:await result.json()})
      }
      if(loc.origin!==database)return r.fulfill({status:404,json:{}})
      const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
      if(method==='OPTIONS')return r.fulfill({status:204,headers})
      assert.ok(method==='GET'||method==='HEAD'||(method==='POST'&&loc.pathname.startsWith('/rest/v1/rpc/')))
      const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
       key==='profiles'?[profile]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
       ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
       key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
       key==='events'?[current]:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
      const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
      return r.fulfill({status:200,json:result,headers})
     })
     const path=(office?'/portals/administration/modules/events?view=management&':'/events?')+'event='+eventId
     const page=await ctx.newPage()
     page.setDefaultTimeout(12000)
     const click=button=>mobile?button.tap():button.click()
     const form=page.locator('#eventbeheer form').filter({has:page.locator('input[name=name][aria-label]')}).filter({has:page.locator('input[name=radius]')})
     const name=form.locator('input[name=name]')
     const submit=form.locator('button[type=submit]')
     const open=()=>click(page.locator('#eventbeheer details').filter({has:page.locator('input[name=name][aria-label]')}).last().locator(':scope > summary'))
     const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/migration/actions')
     await page.goto(origin+path)
     await open()
     const draft='Reviewed local event'
     await name.fill(draft)
     await form.locator('input[name=registration_deadline]').locator('..').locator('input[type=datetime-local]').fill('2099-01-01T10:00')
     const [declined]=await Promise.all([response(),click(submit)])
     assert.equal(declined.status(),200)
     await form.getByRole('alert').filter({hasText:deadline}).waitFor()
     assert.equal(await name.inputValue(),draft)
     assert.equal(mutations.length,0)
     await form.locator('input[name=registration_deadline]').locator('..').locator('input[type=datetime-local]').fill('')
     const [lost]=await Promise.all([response(),click(submit)])
     assert.equal(lost.status(),409)
     await form.getByRole('alert').filter({hasText:uncertainty}).waitFor()
     assert.equal(await submit.isDisabled(),true)
     assert.equal(await name.inputValue(),draft)
     assert.equal(mutations.length,1)
     assert.equal(page.url(),origin+path)
     await click(form.getByRole('button',{name:reload,exact:true}))
     await page.getByRole('heading',{name:draft,exact:true}).waitFor()
     await open()
     assert.equal(await name.inputValue(),draft)
     assert.equal(mutations.length,1)
     mode='confirmed'
     const fresh='Confirmed local event'
     await name.fill(fresh)
     const [accepted]=await Promise.all([response(),click(submit)])
     assert.equal(accepted.status(),200)
     await form.getByRole('status').filter({hasText:saved}).waitFor()
     assert.equal(mutations.length,2)
     assert.equal(page.url(),origin+path)
     console.log('PASS event edit validation, persisted uncertainty and same-portal recovery',office?'administration':'admin',locale,mobile?'mobile':'desktop')
    }finally{await ctx.close()}
   }
  }))
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
