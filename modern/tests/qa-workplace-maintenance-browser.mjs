import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {megaCrewEventResponse} from '../src/api/native-mega-crew-event-actions.ts'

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
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'workplace-maintenance'})


const eventId='4c1b6201-4044-478e-b90f-c1f4195ebfc0'
const workplaceId='4c1b6201-4044-478e-b90f-c1f4195ebfc1'
const archivedEvent='4c1b6201-4044-478e-b90f-c1f4195ebfc2'
const otherId='4c1b6201-4044-478e-b90f-c1f4195ebfc3'
const start='2034-01-02T10:00:00Z',end='2034-01-02T18:00:00Z'
const event={id:eventId,name:'Synthetic event',start_at:start,end_at:end,status:'draft'}
const workplace={id:workplaceId,event_id:eventId,name:'Bar Fixture',description:'Original text',sort_order:0,is_active:true,
 minimum_staff:1,target_staff:2,maximum_staff:4,default_shift_start:start,default_shift_end:end}
const other={...workplace,id:otherId,name:'Active sibling'}
const action='lib/actions/uptilldawn.ts#updateWorkplace'
const copy={
 nl:['Inactieve werkplekken','Inactieve werkplekken konden niet worden geladen.','Werkplekken opnieuw laden',/minimum ≤ doel ≤ maximum/,/wijziging is niet opgeslagen/i,/opslag niet bevestigd/i],
 fr:['Postes inactifs','Impossible de charger les postes inactifs.','Recharger les postes',/minimum ≤ objectif ≤ maximum/,/modification n’a pas été enregistrée/i,/enregistrement non confirmé/i],
 en:['Inactive workplaces','Inactive workplaces could not be loaded.','Reload workplaces',/minimum ≤ target ≤ maximum/,/change was not saved/i,/save not confirmed/i],
 de:['Inaktive Arbeitsplätze','Inaktive Arbeitsplätze konnten nicht geladen werden.','Arbeitsplätze neu laden',/Minimum ≤ Ziel ≤ Maximum/,/Änderung wurde nicht gespeichert/i,/Speichern nicht bestätigt/i],
}
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[title,readFailure,reload,capacity,rejected,uncertain]] of Object.entries(copy)){
  await Promise.all([false,true].map(async mobile=>{
   for(const office of [false,true]){
    const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,timezoneId:'UTC'})
    try{
     let current={...workplace},readMode='ok',writeMode='rejected',inactiveReads=0,lookups=0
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
         assert.equal(name,'workplaces')
         let values
         const q={
          update(patch){values=patch;return q},
          eq(key,id){assert.deepEqual([key,id],key==='id'?['id',workplaceId]:['event_id',eventId]);return q},
          select(columns){assert.equal(columns,values?'id':'event_id');return q},
          retry(enabled){assert.equal(enabled,false);return q},
          abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
          async single(){lookups++;return {data:{event_id:eventId},error:null}},
          async maybeSingle(){
           mutations.push(values)
           if(writeMode==='rejected')return {data:null,error:{code:'23514',message:'PRIVATE diagnostic'}}
           current={...current,...values}
           return {data:writeMode==='uncertain'?null:{id:workplaceId},error:null}
          },
         }
         return q
        }
       }
       const result=await megaCrewEventResponse(req,fixture,action)
       return r.fulfill({status:result.status,json:await result.json()})
      }
      if(loc.origin!==database)return r.fulfill({status:404,json:{}})
      const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
      if(method==='OPTIONS')return r.fulfill({status:204,headers})
      assert.ok(method==='GET'||method==='HEAD'||(method==='POST'&&loc.pathname.startsWith('/rest/v1/rpc/')))
      let workRows=[current,other]
      if(key==='workplaces'&&loc.searchParams.get('is_active')==='eq.false'){
       inactiveReads++
       assert.equal(loc.searchParams.get('events.status'),'neq.archived')
       if(readMode==='failed')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
       workRows=[...(current.is_active?[]:[current]),{...other,event_id:archivedEvent,id:archivedEvent,is_active:false,name:'Archived excluded'}]
      }else if(key==='workplaces'&&loc.searchParams.get('is_active')==='eq.true')workRows=workRows.filter(row=>row.is_active)
      const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
       key==='profiles'?[profile]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
       ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
       key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
       key==='events'?[event]:key==='workplaces'?workRows:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
      const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
      return r.fulfill({status:200,json:result,headers})
     })
     const path=(office?'/portals/administration/modules/workplaces':'/workplaces')+'?event='+eventId+'&workplace='+workplaceId
     const page=await ctx.newPage()
     page.setDefaultTimeout(12000)
     const click=button=>mobile?button.tap():button.click()
     const card=page.locator('#workplace-'+workplaceId)
     const sibling=page.locator('#workplace-'+otherId)
     const warning=page.locator('[data-workplace-maintenance-failure]')
     const maintenance=page.locator('[data-workplace-maintenance]')
     const form=card.locator('form').filter({has:page.locator('input[name=is_active]')})
     const name=form.locator('input[name=name]'),active=form.locator('input[name=is_active]')
     const submit=form.locator('button[type=submit]')
     const open=()=>click(card.locator('details').filter({has:page.locator('input[name=is_active]')}).locator('summary'))
     const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/migration/actions')
     await evidence?.start(page)
     await page.goto(origin+path)
     await open()
     const draft='Reviewed fixture workplace'
     await name.fill(draft)
     await form.locator('input[name=minimum_staff]').fill('3')
     const [invalid]=await Promise.all([response(),click(submit)])
     assert.equal(invalid.status(),200)
     await form.getByRole('alert').filter({hasText:capacity}).waitFor()
     assert.equal(await name.inputValue(),draft)
     assert.equal(lookups,0)
     await form.locator('input[name=minimum_staff]').fill('1')
     await active.uncheck()
     const [declined]=await Promise.all([response(),click(submit)])
     assert.equal(declined.status(),200)
     await form.getByRole('alert').filter({hasText:rejected}).waitFor()
     assert.equal(await name.inputValue(),draft)
     assert.equal(await submit.isEnabled(),true)
     assert.equal(current.is_active,true)
     writeMode='confirmed'
     const [deactivated]=await Promise.all([response(),click(submit)])
     assert.equal(deactivated.status(),200)
     await maintenance.getByRole('heading',{name:title,exact:true}).waitFor()
     assert.equal(page.url(),origin+path)
     await maintenance.locator('#workplace-'+workplaceId).waitFor()
     assert.equal(await card.getByRole('link').count(),0)
     assert.equal(await card.locator('form').count(),1)
     assert.equal(await page.getByText('Archived excluded',{exact:true}).count(),0)
     await sibling.locator('[data-workplace-name]').waitFor()
     assert.equal(mutations.length,2)
     readMode='failed'
     await page.reload()
     await warning.getByRole('status').getByText(readFailure,{exact:true}).waitFor()
     await sibling.locator('[data-workplace-name]').waitFor()
     assert.equal(await maintenance.count(),0)
     readMode='ok'
     await click(warning.getByRole('link',{name:reload,exact:true}))
     await maintenance.getByRole('heading',{name:title,exact:true}).waitFor()
     await open()
     assert.equal(await name.inputValue(),draft)
     assert.equal(await active.isChecked(),false)
     writeMode='uncertain'
     await active.check()
     const [lost]=await Promise.all([response(),click(submit)])
     assert.equal(lost.status(),409)
     await form.getByRole('alert').filter({hasText:uncertain}).waitFor()
     assert.equal(await submit.isDisabled(),true)
     assert.equal(await active.isChecked(),true)
     assert.equal(mutations.length,3)
     assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     await click(form.getByRole('button',{name:reload,exact:true}))
     await card.locator('[data-workplace-name]').waitFor()
     assert.equal(await maintenance.count(),0)
     assert.ok(await card.getByRole('link').count()>0)
     assert.equal(page.url(),origin+path)
     assert.equal(mutations.length,3)
     assert.ok(inactiveReads>=4)
     await evidence?.finish(page)
     console.log('PASS workplace validation, inactive maintenance, reactivation and same-portal recovery',office?'administration':'admin',locale,mobile?'mobile':'desktop')
    }finally{await ctx.close()}
   }
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
