import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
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



const eventId='4c1b6201-4044-478e-b90f-c1f4195ebfc0'
const start='2034-01-02T10:00:00Z',end='2034-01-02T18:00:00Z'
const event={id:eventId,name:'Synthetic event',start_at:start,end_at:end,status:'draft',checkin_radius_m:100,venue:'Fixture venue'}
const action='lib/actions/uptilldawn.ts#addWorkplace'
const draft='Created only in the loopback fixture'
const copy={
 nl:[/wijziging is niet opgeslagen/i,/opslag niet bevestigd/i,'Werkplekken opnieuw laden'],
 fr:[/modification n’a pas été enregistrée/i,/enregistrement non confirmé/i,'Recharger les postes'],
 en:[/change was not saved/i,/save not confirmed/i,'Reload workplaces'],
 de:[/Änderung wurde nicht gespeichert/i,/Speichern nicht bestätigt/i,'Arbeitsplätze neu laden'],
}
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[rejected,uncertain,reload]] of Object.entries(copy)){
  await Promise.all([false,true].map(async mobile=>{
   for(const office of [false,true])for(const eventForm of [false,true]){
    const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,timezoneId:'UTC'})
    try{
     let current=null,mode='rejected',lookups=0
     const mutations=[]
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
       const fixture={
        auth:{getUser:async()=>({data:{user:{id:actorId}},error:null})},
        rpc:async name=>({data:name==='upt_current_session_context'?[profile]:name==='upt_is_admin',error:null}),
        from(name){
         assert.equal(name,'workplaces')
         let values
         const q={
          insert(patch){values=patch;return q},
          eq(key,id){assert.deepEqual([key,id],['event_id',eventId]);return q},
          select(columns){assert.equal(columns,values?'id':'sort_order');return q},
          order(key,sort){assert.deepEqual([key,sort],['sort_order',{ascending:false}]);return q},
          limit(n){assert.equal(n,1);return q},
          retry(enabled){assert.equal(enabled,false);return q},
          abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
          async maybeSingle(){
           if(!values){lookups++;return {data:current?{sort_order:current.sort_order}:null,error:null}}
           mutations.push(values)
           if(mode==='rejected')return {data:null,error:{code:'23505',message:'PRIVATE diagnostic'}}
           current={...values}
           return {data:mode==='uncertain'?null:{id:values.id},error:null}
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
      const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
       key==='profiles'?[profile]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
       ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
       key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
       key==='events'?[event]:key==='workplaces'&&current&&loc.searchParams.get('is_active')!=='eq.false'?[current]:
       key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
      const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
      return r.fulfill({status:200,json:result,headers})
     })
     const path=(eventForm?(office?'/portals/administration/modules/events?view=management&':'/events?'):
      (office?'/portals/administration/modules/workplaces?':'/workplaces?'))+'event='+eventId
     const page=await ctx.newPage()
     page.setDefaultTimeout(12000)
     const click=button=>mobile?button.tap():button.click()
     const form=page.locator(eventForm?'#eventbeheer form':'#werkplaatsbeheer form')
      .filter({has:page.locator('input[name=name]')}).filter({has:page.locator('input[name=default_shift_start]')})
      .filter({hasNot:page.locator('input[name=is_active]')})
     const name=form.locator('input[name=name]'),submit=form.locator('button[type=submit]')
     const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/migration/actions')
     const localTime=(field)=>form.locator('input[name='+field+']').locator('..').locator('input[type=datetime-local]')
     await page.goto(origin+path)
     if(!eventForm){
      const summary=page.locator('#werkplaatsbeheer > details').filter({has:page.locator('select[name=event_id]')}).locator(':scope > summary')
      await click(summary)
      await form.locator('select[name=event_id]').selectOption(eventId)
      await localTime('default_shift_start').fill('2034-01-02T10:00')
      await localTime('default_shift_end').fill('2034-01-02T18:00')
     }
     await name.fill(draft)
     const [declined]=await Promise.all([response(),click(submit)])
     assert.equal(declined.status(),200)
     await form.getByRole('alert').filter({hasText:rejected}).waitFor()
     assert.equal(await name.inputValue(),draft)
     assert.equal(await submit.isEnabled(),true)
     assert.equal(current,null)
     mode='uncertain'
     const [lost]=await Promise.all([response(),click(submit)])
     assert.equal(lost.status(),409)
     await form.getByRole('alert').filter({hasText:uncertain}).waitFor()
     assert.equal(await submit.isDisabled(),true)
     assert.equal(await name.inputValue(),draft)
     assert.equal(mutations.length,2)
     assert.equal(lookups,2)
     assert.equal(current.event_id,eventId)
     assert.equal(current.sort_order,0)
     assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     await click(form.getByRole('button',{name:reload,exact:true}))
     if(eventForm){await form.waitFor({state:'detached'});await page.locator('#eventbeheer').waitFor()}
     else await page.locator('#workplace-'+current.id+' [data-workplace-name]').getByText(draft,{exact:true}).waitFor()
     assert.equal(page.url(),origin+path)
     assert.equal(mutations.length,2)
     console.log('PASS new workplace keeps draft on rejection or lost receipt; explicit same-portal read',eventForm?'events':'workplaces',office?'administration':'admin',locale,mobile?'mobile':'desktop')
    }finally{await ctx.close()}
   }
  }))
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
