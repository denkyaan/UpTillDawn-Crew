import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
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
const before=process.env.UPT_PROMOTION_RESTRICTIONS_BEFORE==='1'
const evidence=!before&&process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'promotion-restriction-recovery-routed',
 tracked:['app/(app)/portals/administration/promotion-discipline/page.tsx'],
}):null
const labels={
 nl:['Opnieuw proberen','Geen sancties geregistreerd.','Blokkering opheffen'],
 fr:['Réessayer','Aucune sanction enregistrée.','Lever le blocage'],
 en:['Try again','No restrictions recorded.','Lift restriction'],
 de:['Erneut versuchen','Keine Sanktionen erfasst.','Sperre aufheben'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[retry,empty,lift]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let mode='held',writes=0,reads=0,queueReads=0
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&(!loc.pathname.startsWith('/rest/v1/rpc/')||key==='upt_admin_unblock_promotion'))))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'content-range'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_admin_promotion_discipline_list'){
     reads++
     if(mode==='held')return
     return r.fulfill({headers,json:[{user_id:eventId,strikes:3,suspension_count:1,blocked_until:null,permanently_blocked:true}]})
    }
    if(key==='promotion_evidence'){
     queueReads++
     return r.fulfill({headers:{...headers,'content-range':'0-0/51'},json:[{id:eventId,assignment_id:eventId,submitted_by:actorId,submitted_at:'2034-01-02T18:35:00Z',verification_status:'pending',verification_details:{reference_check:'Fictional page-two evidence'},storage_path:null}]})
    }
    const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'*/0'}})
   })
   for(const path of [adminAdministrationHref('admin-promotion-discipline'),'/portals/administration/promotion-discipline']){
    const page=await context.newPage()
    try{
     mode='held';reads=0;queueReads=0
     await page.addInitScript(()=>{const native=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>native(fn,ms===4700?550:ms,...a)})
     await evidence?.start(page)
     const url=origin+path+'?reviewPage=2'
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const loaded=page.getByText('Fictional page-two evidence',{exact:true})
     const retryLink=page.locator('a').filter({hasText:retry}).filter({visible:true})
     if(before){
      await assert.rejects(loaded.waitFor({timeout:2600}),{name:'TimeoutError'})
      assert.ok(reads>0)
      assert.equal(queueReads,0)
      console.log('Reproduced held sanctions read blocking pending evidence',path,locale,mobile)
      continue
     }
     await loaded.waitFor({timeout:12000})
     await retryLink.waitFor()
     assert.equal(await retryLink.count(),1,'one retry action even when several independent reads are unavailable')
     assert.equal(await retryLink.getAttribute('href'),path+'?reviewPage=2')
     assert.equal(await page.getByText(empty,{exact:true}).count(),0)
     assert.equal(await page.getByRole('button',{name:lift,exact:true}).count(),0)
     mode='ready'
     await retryLink[mobile?'tap':'click']()
     await page.getByRole('button',{name:lift,exact:true}).waitFor()
     await loaded.waitFor()
     assert.equal(page.url(),url)
     assert.equal(writes,0)
     await evidence?.finish(page)
     console.log('PASS pending evidence stays usable and restriction retry recovers read-only',path,locale,mobile)
    }finally{await page.close()}
   }
  }finally{await context.close()}
 }
 await evidence?.write()
}finally{await browser?.close();server.close()}
