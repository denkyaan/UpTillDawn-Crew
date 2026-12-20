import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeOriginalViewData} from '../src/api/native-original-view-data.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const previousEventId='79aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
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
const labels={
 nl:['Opnieuw proberen','Geen evenementen beschikbaar voor deze koppeling.'],
 fr:['Réessayer','Aucun événement disponible pour cette connexion.'],
 en:['Try again','No events are available for this connection.'],
 de:['Erneut versuchen','Keine Veranstaltungen für diese Verbindung verfügbar.'],
}
const entries=Array.from({length:501},(_,n)=>({id:'c42d7bb5-b058-41fd-97c3-777fea459'+String(n).padStart(3,'0'),name:'Fictional ticket event '+(n+1)}))
const testEnv={UPT_INTEGRATION_ENCRYPTION_KEY:btoa('a'.repeat(32)),UPT_WEEZTIX_OAUTH_CLIENT_ID:'fixture-client',UPT_WEEZTIX_OAUTH_CLIENT_SECRET:'fixture-secret'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[retry,empty]] of Object.entries(labels))await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let changes=0,providerRequests=0,mode='ready'
   const stalledPages=[]
   const db={rpc:async name=>{
    if(name==='upt_can_manage_integrations')return {data:true,error:null}
    if(name==='upt_integration_credentials')return {data:[],error:null}
    throw Error('Unexpected local action '+name)
   },from:table=>{
    assert.equal(table,'events')
    return {select:(columns,options)=>{
     assert.equal(columns,'id,name')
     assert.deepEqual(options,{count:'exact'})
     return {order:(field,options)=>{
      assert.deepEqual([field,options],['start_at',{ascending:false,nullsFirst:false}])
      return {order:field=>{
       assert.equal(field,'id')
       return {range:(from,to)=>({
        retry(enabled){assert.equal(enabled,false);return this},
        async abortSignal(signal){
         assert.equal(signal.aborted,false)
         if(mode==='stalled'&&from>=500){
          stalledPages.push(['started',from,to])
          await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
          stalledPages.push(['aborted',from,to])
          signal.throwIfAborted()
         }
         if(mode==='partial'&&from>=500)return {error:{message:'PRIVATE diagnostic'},data:null,count:null}
         const visible=mode==='empty'?[]:entries
         return {data:visible.slice(from,to+1),count:visible.length,error:null}
        },
       })}
      }}
     }}
    }}
   }}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
     const req=new Request(loc.href,{method,headers:{Origin:origin,'Content-Type':'application/json'},body:r.request().postData()})
     const reply=await nativeOriginalViewData(db,profile,req,'',testEnv)
     return r.fulfill({status:reply.status,json:await reply.json()})
    }
    if(loc.pathname==='/api/administration/integrations/weeztix/start'){providerRequests++;return r.fulfill({status:404})}
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/')))){changes++}
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event,{...event,id:previousEventId,name:'Fictief vorig evenement'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })




   for(const path of ['/admin/management/ticketing','/portals/administration/modules/ticketing']){
    mode='ready'
    const target=origin+path+'?fixture=tickets'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const card=page.locator('[data-integration-workspace="weeztix"]')
    const selector=card.locator('select[name="eventId"]')
    const verifyOld=async()=>{
     await selector.getByRole('option',{name:entries[500].name,exact:true}).waitFor({state:'attached',timeout:15000})
     assert.equal(await selector.locator('option:not([value=""])').count(),501)
     await selector.selectOption(entries[500].id)
     assert.equal(await selector.inputValue(),entries[500].id)
    }
    await verifyOld()
    const checkPartialRecovery=async failure=>{
     mode=failure
     await page.reload({waitUntil:'domcontentloaded'})
     await card.getByRole('alert').waitFor({timeout:15000})
     assert.equal(await card.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     assert.equal(await selector.count(),0)
     mode='ready'
     const link=card.getByRole('link',{name:retry,exact:true})
     await (mobile?link.tap({timeout:15000}):link.click({timeout:15000}))
     await verifyOld()
     assert.equal(page.url(),target)
    }
    await checkPartialRecovery('partial')
    if(locale==='nl'){
     const previous=stalledPages.length
     await checkPartialRecovery('stalled')
     assert.deepEqual(stalledPages.slice(previous),[['started',500,999],['aborted',500,999]])
    }
    mode='empty'
    await page.reload({waitUntil:'domcontentloaded'})
    await card.getByRole('status').filter({hasText:empty}).waitFor({timeout:15000})
    assert.equal(await card.getByRole('alert').count(),0)
    assert.equal(await selector.count(),0)
    assert.equal(changes+providerRequests,0,'The local event options check never requests a provider connection or submits a write')
    console.log('PASS older Weeztix event and same-portal recovery',path,locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 }))
}finally{await browser?.close();await new Promise(r=>server.close(r))}
