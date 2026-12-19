import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {NextRequest} from 'next/server.js'

const base=new URL('../app/api/administration/integrations/oauth/[provider]/',import.meta.url)
const start=new URL('start/route.ts',base).href, callback=new URL('callback/route.ts',base).href
const fixtureName='globalThis.__providerOAuthReturnFixture'
const imports={
 '@/lib/administration/integration-management-access':'export const integrationManagementAccess=(...a)=>'+fixtureName+'.access(...a)',
 '@/lib/administration/integration-store':'export const saveIntegrationCredentials=(...a)=>'+fixtureName+'.save(...a)',
}
const hooks=registerHooks({resolve(id,ctx,next){
 if(id==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 if(decodeURI(ctx.parentURL??"")===start||decodeURI(ctx.parentURL??"")===callback){
  if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
  if(id==='next/server')return next('next/server.js',ctx)
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const [{GET:begin},{GET:finish}]=await Promise.all([import(start),import(callback)]).finally(()=>hooks.deregister())

const actor='10000000-0000-4000-8000-000000000001', origin='https://provider-fixture.invalid', host='provider-fixture.invalid'
const state='a'.repeat(64), key=btoa('a'.repeat(32))
function fixture(t,{provider='sumup',admin=true,settings={},accessStatus=200,failSave=false}={}){
 const calls=[]
 const db={}
 const path='/api/administration/integrations/oauth/'+provider
 const env={UPT_INTEGRATION_ENCRYPTION_KEY:key,UPT_PROVIDER_OAUTH_ORIGIN:origin,
  UPT_SUMUP_OAUTH_CLIENT_ID:'fixture-sumup',UPT_SUMUP_OAUTH_CLIENT_SECRET:'fixture-sumup-secret',
  UPT_BILLIT_OAUTH_CLIENT_ID:'fixture-billit',UPT_BILLIT_OAUTH_CLIENT_SECRET:'fixture-billit-secret',
  UPT_BILLIT_OAUTH_ENV:'sandbox',...settings}
 for(const [name,value] of Object.entries(env)){
  const previous=process.env[name]
  if(value===undefined)delete process.env[name];else process.env[name]=value
  t.after(()=>{if(previous===undefined)delete process.env[name];else process.env[name]=previous})
 }
 globalThis.__providerOAuthReturnFixture={
  access:async()=>accessStatus===200?{ok:true,user:{id:actor,approved:true,realIsAdmin:admin,isAdmin:admin,role:admin?'admin':'administration'},db}:{ok:false,status:accessStatus},
  save:async(client,name,fields)=>{assert.equal(client,db);assert.equal(name,provider);calls.push(['save',fields]);if(failSave)throw Error('fixture unavailable')},
 }
 t.after(()=>delete globalThis.__providerOAuthReturnFixture)
 t.mock.method(globalThis,'fetch',async(address,options)=>{
  calls.push(['token',address,options.method])
  return Response.json({access_token:'fixture-access-value',refresh_token:'fixture-refresh-value',expires_in:3600,token_type:'Bearer'})
 })
 const params=Promise.resolve({provider})
 return {
  calls,
  start:query=>begin(new NextRequest(origin+path+'/start'+(query??''),{headers:{host}}),{params}),
  callback:(query='state='+state+'&code=fixture-code',stored=state+':'+actor+(admin?':admin':''))=>finish(new NextRequest(origin+path+'/callback?'+query,{headers:{host,Cookie:'upt_provider_oauth_'+provider+'_state='+stored}}),{params})
 }
}
function outcome(res,provider,expected,admin){
 assert.equal(res.status,303)
 const url=new URL(res.headers.get('location'))
 assert.equal(url.origin,origin)
 assert.ok(url.pathname.startsWith(admin?'/admin/':'/portals/administration/'),url.pathname)
 assert.equal(url.searchParams.get(provider+'_oauth'),expected)
 assert.match(res.headers.get('set-cookie'),/Max-Age=0/)
 assert.equal(res.headers.get('cache-control'),'no-store')
}
test('original signed callbacks retain their portal and skip provider calls when setup becomes unavailable',async t=>{
 for(const provider of ['sumup','peppol'])for(const admin of [false,true])for(const field of ['UPT_PROVIDER_OAUTH_ORIGIN','UPT_INTEGRATION_ENCRYPTION_KEY'])
  await t.test(provider+' '+admin+' '+field,async sub=>{
   const f=fixture(sub,{provider,admin,settings:{[field]:undefined}})
   outcome(await f.callback(),provider,'failed',admin)
   assert.deepEqual(f.calls,[])
  })
})
test('original links use local access and do not claim a provider credential save on storage failure',async t=>{
 for(const provider of ['sumup','peppol'])for(const failSave of [false,true])await t.test(provider+' '+failSave,async sub=>{
  const f=fixture(sub,{provider,failSave})
  const start=await f.start('?workspace=admin')
  assert.equal(start.status,303)
  assert.match(start.headers.get('set-cookie'),/HttpOnly/)
  assert.equal(new URL(start.headers.get('location')).searchParams.get('redirect_uri'),origin+'/api/administration/integrations/oauth/'+provider+'/callback')
  outcome(await f.callback(),provider,failSave?'failed':'authorized',true)
  outcome(await f.callback('state='+state+'&error=access_denied'),provider,'denied',true)
  assert.deepEqual(f.calls.map(x=>x[0]),['token','save'])
 })
})
test('original connection start and return stop when local access is unconfirmed',async t=>{
 const f=fixture(t,{accessStatus:503})
 for(const r of [await f.start(),await f.callback()]){
  assert.equal(r.status,503)
  assert.equal(r.headers.get('location'),null)
 }
 assert.deepEqual(f.calls,[])
})
