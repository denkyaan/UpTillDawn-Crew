import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'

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
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?await builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'promotion-reference-catalogue-routed',
 tracked:['app/(app)/portals/administration/promotion-discipline/page.tsx','lib/complete-row-pages.ts'],
}):null
const catalogueBefore=process.env.UPT_PROMOTION_REFERENCE_BEFORE==='1'
const labels={
 nl:['Opnieuw proberen','Er zijn geen taken om een referentie aan te koppelen.'],
 fr:['Réessayer','Aucune tâche à laquelle associer une référence.'],
 en:['Try again','There are no tasks to attach a reference to.'],
 de:['Erneut versuchen','Es gibt keine Aufgabe, der eine Referenz zugeordnet werden kann.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const profiles=Object.entries(labels).filter(([locale])=>!catalogueBefore||locale==='nl')
  .flatMap(([locale,[retry,noTask]])=>(catalogueBefore?[false]:[false,true]).map(mobile=>({locale,retry,noTask,mobile})))
 const runProfile=async({locale,retry,noTask,mobile})=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let changes=0,mode='ready'
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/')))){changes++}
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='promotion_evidence'&&mode==='hold-evidence')return
    if(key==='tasks'){
     const items=Array.from({length:501},(_,n)=>({id:'c9b9e8c1-398d-41c6-81c4-3c33d9305'+String(n).padStart(3,'0'),title:'Fictional promotion task '+(n+1)}))
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||500)
     if(mode==='hold'&&offset>=500)return
     if(mode==='partial'&&offset>=500)return r.fulfill({status:503,json:{message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0'}})
     assert.equal(loc.searchParams.get('order'),'created_at.desc,id.asc')
     const visible=mode==='empty'?[]:items
     const rows=visible.slice(offset,offset+limit)
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':(rows.length?offset+'-'+(offset+rows.length-1):'*')+'/'+visible.length,'access-control-expose-headers':'Content-Range'}})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event,{...event,id:previousEventId,name:'Fictief vorig evenement'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })


   const tap=target=>mobile?target.tap({timeout:15000}):target.click({timeout:15000})
   for(const path of [adminAdministrationHref('admin-promotion-discipline'),'/portals/administration/promotion-discipline']){
    const url=origin+path+'?reviewPage=2'
    mode='ready'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    const selector=page.locator('select[name="task_id"]')
    const form=selector.locator('xpath=ancestor::form[1]')
    const submit=form.locator('button')
    const file=form.locator('input[type="file"]')
    const old='Fictional promotion task 501'
    const verifyOld=async()=>{
     await selector.getByRole('option',{name:old,exact:true}).waitFor({state:'attached',timeout:15000})
     assert.equal(await selector.locator('option:not([value=""])').count(),501)
     assert.equal(await submit.isEnabled(),true)
     assert.equal(await file.isEnabled(),true)
     await selector.selectOption({label:old})
     assert.match(await selector.inputValue(),/500$/)
    }
    await verifyOld()
    mode='partial'
    await page.reload({waitUntil:'domcontentloaded'})
    await form.getByRole('alert').waitFor({timeout:15000})
    assert.equal(await form.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    assert.equal(await selector.isDisabled(),true)
    assert.equal(await file.isDisabled(),true)
    assert.equal(await submit.isDisabled(),true)
    mode='ready'
    await tap(page.getByRole('link',{name:retry,exact:true}))
    await verifyOld()
    assert.equal(page.url(),url)
    mode='hold'
    await page.reload({waitUntil:'domcontentloaded'})
    await form.getByRole('alert').waitFor({timeout:7500})
    assert.equal(await selector.isDisabled(),true)
    assert.equal(await file.isDisabled(),true)
    assert.equal(await submit.isDisabled(),true)
    mode='ready'
    await tap(page.getByRole('link',{name:retry,exact:true}))
    await verifyOld()
    assert.equal(page.url(),url)
    mode='hold-evidence'
    await page.reload({waitUntil:'domcontentloaded'})
    await page.getByRole('link',{name:retry,exact:true}).waitFor({timeout:7500})
    await verifyOld()
    assert.equal(await form.getByRole('alert').count(),0,'failed evidence must not disable verified reference choices')
    mode='empty'
    await page.reload({waitUntil:'domcontentloaded'})
    await form.getByRole('status').filter({hasText:noTask}).waitFor({timeout:15000})
    assert.equal(await form.getByRole('alert').count(),0)
    assert.equal(await submit.isDisabled(),true)
    assert.equal(changes,0)
    await evidence?.finish(page)
    console.log('PASS older promotion reference and same-portal recovery',path,locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 }
 // Each profile owns its browser context and synthetic REST interception.
 // Keep at most two contexts active; every assertion still runs before evidence is written.
 const width=process.env.UPT_SERIAL_PROMOTION_PROFILES==='1'?1:2
 for(let from=0;from<profiles.length;from+=width)
  await Promise.all(profiles.slice(from,from+width).map(runProfile))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
