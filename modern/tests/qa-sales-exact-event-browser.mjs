// Exact built Main candidate with synthetic signed roles and loopback RPCs only.
// No credentials, real records, payments or hosted mutations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {buildXlsx} from '../src/api/worker-xlsx.ts'
import {XLSX_CONTENT_TYPE} from '../../lib/administration/export-download.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database))
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161'
const archived='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d',expires=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,user:actor}

const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const authz=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
const recent={id:eventId,name:'Recent event',status:'draft',start_at:'2034-01-03T19:00:00Z'}
const older={id:'d4e22682-f91f-4d6e-85ea-677123ef9160',name:'Older fixture event',status:'closed',start_at:'2025-01-03T19:00:00Z'}
const rows=[recent,...Array.from({length:999},(_,i)=>({id:'c4e22682-f91f-4d6e-85ea-'+String(i+1).padStart(12,'0'),
 name:'Fixture event '+(i+1),status:'closed',start_at:new Date(Date.parse(recent.start_at)-(i+1)*86400000).toISOString()}))]
const unassigned='d4e22682-f91f-4d6e-85ea-677123ef9162'
const missingWords={
 nl:['Het gekozen evenement is niet beschikbaar. Kies zelf een ander evenement.','Evenementen konden tijdelijk niet worden geladen.'],
 en:['The selected event is unavailable. Choose another event.','Events could not be loaded.'],
 fr:['L’événement sélectionné est indisponible. Choisissez un autre événement.','Impossible de charger les événements.'],
 de:['Die gewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung.','Veranstaltungen konnten nicht geladen werden.'],
}
const drinks='84359cfb-67c5-4579-8994-efc8b7b589c8'
const names=missingWords
const downloadNotice={nl:'Excel-bestand niet beschikbaar. Probeer opnieuw.',en:'Excel file unavailable. Try again.',
 fr:'Fichier Excel indisponible. Réessayez.',de:'Excel-Datei nicht verfügbar. Versuche es erneut.'}
const workbook=Buffer.from(buildXlsx([{name:'Fixture',rows:[['Fixture'],[1]]}]))
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'sales-exact-event-routed',
 tracked:['components/sales/sales-report.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const only=process.env.UPT_SALES_EXACT_EVENT_LOCALE
 if(only)assert.ok(Object.hasOwn(names,only))
 for(const [locale,[missing,loadError]] of Object.entries(names)){
  if(only&&only!==locale)continue
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const requests=[],writes=[],exports=[]
    let mode='ready',admin=true
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
      'access-control-expose-headers':'Content-Range, Retry-After','retry-after':'0'}
    await ctx.route('**/*',async r=>{
     const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
     if(url.origin===origin&&method==='GET'&&url.pathname==='/api/uptilldawn/sales-export'){
      const count=exports.push(url.href)
      assert.equal(url.searchParams.get('event'),older.id)
      assert.equal(url.searchParams.has('workplace'),false)
      if(count===1)return r.fulfill({status:503,body:'Fixture temporarily unavailable'})
      return r.fulfill({contentType:XLSX_CONTENT_TYPE,headers:{'content-disposition':'attachment; filename="uptilldawn-sales-'+older.id+'.xlsx"'},body:workbook})
     }
     if(url.origin===origin&&method==='GET'&&!url.pathname.startsWith('/api'))return r.continue()
     if(url.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(!['GET','HEAD'].includes(method)&&!(method==='POST'&&url.pathname.startsWith('/rest/v1/rpc/upt_')&&!url.pathname.match(/create|save|archive|update|delete/)))writes.push([method,key])
     const target=url.searchParams.get('id')
     requests.push({key,target,event:url.searchParams.get('event_id'),actor:url.searchParams.get('user_id'),archive:url.searchParams.get('status')})
     if(mode==='down'&&key==='events'&&target==='eq.'+older.id)return r.fulfill({status:503,json:{message:'fixture unavailable'},headers})
     const memberTarget=url.searchParams.get('event_id')
     const assigned=memberTarget===null?[{event_id:eventId}]:memberTarget==='eq.'+older.id?[{event_id:older.id}]:[]
     const eventOptions=target==='eq.'+older.id&&mode!=='archived'?[older]:
      target!==null?[]:admin?rows:[recent]
     const userProfile=admin?profile:{...profile,role:'staff',effective_role:'staff'}
     let data=key==='upt_current_session_context'?[userProfile]:url.pathname==='/auth/v1/user'?actor:
      key==='upt_is_admin'?admin:['upt_is_approved','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?authz:key==='event_members'?assigned:key==='shifts'?[]:
      key==='events'?eventOptions:key==='workplaces'?[{id:drinks,name:'Drank',is_active:true}]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(data))data=data[0]??null
     return r.fulfill({status:200,json:data,headers:{...headers,...(['event_documents','sales_transactions'].includes(key)?{'content-range':'*/0'}:{})}})
    })
    for(const portal of ['/sales','/portals/administration/sales']){
     admin=portal==='/sales'
     const page=await ctx.newPage();page.setDefaultTimeout(7500)
     await evidence?.start(page)
     const base=origin+portal+'?event='+older.id
     const selector=page.locator('select[name=event]')
     const go=target=>page.goto(target,{waitUntil:'domcontentloaded'})
     const protectedReads=rows=>rows.filter(r=>['sales_transactions','event_documents','workplaces'].includes(r.key))
     mode='ready'
     let start=requests.length
     await go(base)
     await page.getByRole('heading',{name:older.name,exact:true}).waitFor()
     assert.equal(await selector.inputValue(),older.id)
     assert.equal(page.url(),base)
     const ready=requests.slice(start)
     const lookup=ready.find(r=>r.key==='events'&&r.target==='eq.'+older.id&&r.archive==='neq.archived')
     assert.ok(lookup)
     assert.equal(lookup.archive,'neq.archived')
     if(!admin){
      const authorization=ready.find(r=>r.key==='event_members'&&r.actor==='eq.'+id&&r.event==='eq.'+older.id)
      assert.ok(authorization&&ready.indexOf(authorization)<ready.indexOf(lookup),'verify exact current assignment before looking up an older office event')
     }
     assert.ok(protectedReads(ready).length>0)
     assert.ok(protectedReads(ready).every(r=>r.event==='eq.'+older.id),'no substitution')
     if(admin){
      const exportLink=page.locator('[data-sales-export]')
      await exportLink.click()
      await page.getByRole('alert').getByText(downloadNotice[locale],{exact:true}).waitFor()
      assert.equal(page.url(),base)
      assert.equal(await selector.inputValue(),older.id)
      const [download]=await Promise.all([page.waitForEvent('download'),exportLink.click()])
      assert.equal(download.suggestedFilename(),'uptilldawn-sales-'+older.id+'.xlsx')
      assert.equal(exports.length,2)
      assert.equal(exports[0],exports[1])
      assert.equal(page.url(),base)
     }

     mode='archived'
     start=requests.length
     await go(base)
     await page.getByText(missing,{exact:true}).waitFor()
     assert.equal(await selector.inputValue(),'')
     assert.deepEqual(protectedReads(requests.slice(start)),[])
     mode='down'
     start=requests.length
     await go(base)
     await page.getByRole('alert').filter({hasText:loadError}).waitFor()
     assert.equal(await selector.inputValue(),'')
     assert.deepEqual(protectedReads(requests.slice(start)),[])
     mode='ready'
     start=requests.length
     await go(origin+portal+'?event='+unassigned)
     await page.getByText(missing,{exact:true}).waitFor()
     assert.deepEqual(protectedReads(requests.slice(start)),[])
     if(!admin)assert.ok(!requests.slice(start).some(r=>r.key==='events'&&r.target==='eq.'+unassigned&&r.archive==='neq.archived'),'unassigned office event is never queried directly')
     assert.deepEqual(writes,[])
     await evidence?.finish(page)
     console.log('PASS older exact event and authorization confirmed without changing Sales scope',locale,mobile?'mobile':'desktop',portal)
     await page.close()
    }
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
