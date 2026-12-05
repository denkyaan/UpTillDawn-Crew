// Run against the locally built Main candidate with VITE_SUPABASE_URL set to
// http://127.0.0.1:55321 and a synthetic publishable key. All DB requests are
// intercepted so no credentials, live Supabase, mutation, or provider is used.
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const origin='http://127.0.0.1:55320'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const root=fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55320,'127.0.0.1',r))
let browser
try {
browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
const paths=['rosters','counterparties','finance','modules/ai','modules/artists/new','modules/artists/'+eventId,'modules/artists/'+eventId+'/agreement','modules/invoices/'+eventId]
const titles={nl:'Administratie tijdelijk niet beschikbaar',fr:'Administration temporairement indisponible',en:'Administration temporarily unavailable',de:'Verwaltung vorübergehend nicht verfügbar'}
for(const [locale,title] of Object.entries(titles))for(const mobile of [false,true])for(const path of paths){
 const ctx=await browser.newContext({locale:locale==='en'?'en-GB':locale+'-BE',serviceWorkers:'block',...(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{})})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  let reads=0,passed=0,failed=0,protectedReads=0
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method()
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
   const key=loc.pathname.split('/').at(-1)
   if(/^\/rest\/v1\/(admin_roster_proposals|admin_counterparties|admin_artist_bookings|admin_financial_documents|admin_artist_agreement_versions|rpc\/upt_administration_finance_summary)$/.test(loc.pathname))protectedReads++
   let status=200
   let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:[]
   if(key==='upt_my_portal_assignments'){
    reads++
    if(reads===1){ passed++; json=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}] }
    else{failed++;status=400;json={code:'PGRST000',message:'fixture role read temporarily unavailable'}}
   }
   await r.fulfill({status,json,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}})
  })
  const page=await ctx.newPage(),target=origin+'/portals/administration/'+path
  await page.goto(target,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:title,exact:true}).waitFor({state:'visible',timeout:8500})
  assert.equal(page.url(),target)
  assert.ok(passed===1&&failed===1)
  assert.equal(protectedReads,0,'protected content must not load before the detail-page check')
  assert.equal(await page.locator('main[ data-no-translate ] [role="alert"] a').count(),1)
  console.log('PASS',locale,mobile?'mobile':'desktop',path,reads)
 }finally{await ctx.close()}
}
}finally{await browser?.close();server.close()}
