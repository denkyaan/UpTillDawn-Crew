import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55431, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d', shiftId='22712aba-2273-4ad0-9c0f-d0e828eb86e2', workplaceId='20894b90-415e-4e06-9b9c-38405d9e2764'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
import {finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'
const draftId='635fed14-00f9-4add-ae55-000000000101',foreign='635fed14-00f9-4add-ae55-000000000102'
const path='/portals/administration/modules/events'
const action='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const newer=Array.from({length:50},(_,i)=>({id:'635fed14-00f9-4add-ae55-'+String(i+1).padStart(12,'0'),status:'draft',name:'Later fixture '+i,created_by:actorId,venue:'',start_at:'2034-01-21T11:00:00Z',end_at:'2034-01-21T13:00:00Z'}))
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de']) for(const mobile of [false,true]) {
  const ctx=await browser.newContext({locale,timezoneId:'Europe/Brussels',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try {
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let exact=0,writes=0,scene
   const assignments=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
   const rpc=async(key,args)=>{
    let data
    if(key==='upt_current_session_context')data=[profile]
    else if(key==='upt_my_portal_assignments')data=assignments
    else if(key==='upt_administration_save_event_draft'){
     assert.equal(args.p_event_id,null)
     assert.equal(args.p_name,'Old signed draft fixture')
     assert.equal(args.p_start_at,'2030-01-10T09:00:00.000Z')
     assert.equal(args.p_end_at,'2030-01-10T10:00:00.000Z')
     scene={id:draftId,name:args.p_name,venue:args.p_venue,status:'draft',created_by:actorId,start_at:args.p_start_at,end_at:args.p_end_at}
     writes++;data=draftId
    }else throw Error('unexpected native RPC '+key)
    return {data,error:null}
   }
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST')return r.fulfill({status:200,json:{value:[]}})
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&method==='POST'){
     assert.equal(r.request().headers()['x-uptilldawn-action-hint'],action)
     const resp=await finalOperationsActionResponse(new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}),{auth:{getUser:async()=>({data:{user:actor},error:null})},rpc},action)
     return r.fulfill({status:resp.status,body:await resp.text(),headers:{'content-type':resp.headers.get('content-type')}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?assignments:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if(key==='events'){
     if(loc.searchParams.has('id')){
      exact++
      assert.equal(loc.searchParams.get('created_by'),'eq.'+actorId)
      assert.equal(loc.searchParams.get('status'),'eq.draft')
      json=scene&&loc.searchParams.get('id')==='eq.'+draftId?[scene]:[]
     }else json=newer
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   page.on('pageerror',e=>console.error('PAGEERROR',e.message))
   await page.goto(origin+path+'?create=1',{waitUntil:'domcontentloaded'})
   await page.locator('[data-qa-control="office-draft-name"]').fill('Old signed draft fixture')
   await page.locator('#administration-event-draft input[type=datetime-local]').nth(0).fill('2030-01-10T10:00')
   await page.locator('#administration-event-draft input[type=datetime-local]').nth(1).fill('2030-01-10T11:00')
   const save=page.locator('[data-qa-control="office-draft-save"]')
   await (mobile?save.tap():save.click())
   await page.waitForURL(origin+path+'?draft='+draftId)
   const editor=page.locator('details[open] input[name=event_id][value="'+draftId+'"]')
   await editor.waitFor({state:'attached'})
   assert.equal(await page.getByText('Old signed draft fixture',{exact:true}).count(),1)
   assert.ok(exact>=1);assert.equal(writes,1)
   await page.reload({waitUntil:'domcontentloaded'});await editor.waitFor({state:'attached'})
   await page.goto(origin+path+'?draft='+foreign,{waitUntil:'domcontentloaded'})
   const warning={nl:'Dit concept is niet beschikbaar.',fr:'Ce brouillon est indisponible.',en:'This draft is unavailable.',de:'Dieser Entwurf ist nicht verfügbar.'}[locale]
   await page.getByText(warning,{exact:false}).waitFor()
   assert.equal(await page.locator('[name=event_id][value="'+foreign+'"]').count(),0)
   assert.equal(writes,1)
   console.log(JSON.stringify({locale,mobile,olderDraftKeptVisible:true,foreignDraftNotEditable:true,writes}))
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
