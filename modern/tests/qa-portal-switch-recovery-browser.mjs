/** Browser checks against the actual routed Worker and a loopback-only fake backend. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {chromium} from 'playwright'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const db=new URL(MAIN_QA_DATABASE), route='/portals/switch/promotion'
const destination='/portals/promotion'
const env={SUPABASE_URL:db.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const actor='71000000-0000-4000-8000-000000000001'
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp})+'.c3ludGhldGlj'
const cookieName='sb-'+db.hostname.split('.')[0]+'-auth-token'
const session='base64-'+encode({access_token:jwt,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id:actor,app_metadata:{},user_metadata:{}}})
const labels={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const previous=globalThis.fetch
let round=0
const calls=[]
globalThis.fetch=async (input,init)=>{
 const req=new Request(input,init)
 const url=new URL(req.url)
 assert.equal(url.origin,db.origin)
 assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
 const name=url.pathname.split('/').at(-1)
 calls.push(name)
 const outage=()=>Response.json({code:'PGRST000',message:'fixture private error'},{status:503})
 if(name==='upt_current_session_context'){
  if(round===1)return outage()
  return Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
 }
 assert.equal(name,'upt_my_portal_assignments')
 if(round===2)return outage()
 return Response.json([{portal:'promotion',role:'promoter',approved:true,revoked_at:null}])
}
const errors=[]
const server=createServer(async(req,res)=>{
 try{
  if(req.url===destination){res.setHeader('Content-Type','text/html');return res.end('<h1>Promotion fixture</h1>')}
  if(req.url!==route){res.writeHead(404);return res.end()}
  round++
  const result=await app.request(MAIN_ORIGIN+route,{
   headers:{Cookie:req.headers.cookie??'','Accept-Language':req.headers['accept-language']??''}
  },env)
  res.statusCode=result.status
  for(const [key,value] of result.headers)if(key!=='set-cookie')res.setHeader(key,value)
  if(result.headers.has('set-cookie'))res.setHeader('Set-Cookie',result.headers.getSetCookie().map(x=>x.replace(/; Secure(?=;|$)/,'').replace(/; Secure,/g,',')))
  res.end(await result.text())
 }catch(error){errors.push(error);res.writeHead(500);res.end()}
})
let browser
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+server.address().port
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,word] of Object.entries(labels))for(const mobile of [false,true]){
  round=0
  calls.length=0
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:800},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:cookieName,value:session,url:origin},{name:'uptilldawn-language',value:locale,url:origin},
    {name:'uptilldawn-last-portal',value:'events',url:origin}])
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const page=await ctx.newPage()
   assert.equal((await page.goto(origin+route)).status(),503)
   for(let retry=0;retry<2;retry++){
    assert.equal(page.url(),origin+route)
    assert.equal(await page.locator('html').getAttribute('lang'),locale)
    assert.equal((await ctx.cookies()).find(c=>c.name==='uptilldawn-last-portal')?.value,'events')
    const link=page.getByRole('link',{name:word,exact:true})
    assert.equal(await link.getAttribute('href'),route)
    if(mobile)await link.tap()
    else{await page.keyboard.press('Tab');assert.equal(await link.evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Enter')}
    await page.waitForLoadState()
   }
   await page.getByRole('heading',{name:'Promotion fixture'}).waitFor()
   assert.equal(page.url(),origin+destination)
   assert.equal((await ctx.cookies()).find(c=>c.name==='uptilldawn-last-portal')?.value,'promotion')
   assert.deepEqual(calls,['upt_current_session_context','upt_current_session_context','upt_my_portal_assignments',
    'upt_current_session_context','upt_my_portal_assignments'])
   assert.deepEqual(errors,[])
   console.log('PASS recovery through the rendered Worker page',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{
 globalThis.fetch=previous
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
