// Local Workerd smoke for the real OpenNext bundle. No deployment: all
// Workerd egress is intercepted and only fixture RPCs can return results.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'

const root=resolve(import.meta.dirname,'..')
const artifact=resolve(root,'.open-next-local-package')
const worker=resolve(artifact,'worker.js')
const config=JSON.parse(readFileSync(resolve(root,'wrangler.jsonc'),'utf8'))
const {origin,supabaseUrl}=GOD_ENVIRONMENTS.production
const key='sb_publishable_disposable_local_fixture'
const bin=process.env.MINIFLARE_WORKERD_PATH
assert.ok(bin,'set MINIFLARE_WORKERD_PATH to a local workerd binary')
const date=execFileSync(bin,['--version'],{encoding:'utf8'}).match(/\bworkerd (\d{4}-\d{2}-\d{2})\b/)?.[1]
assert.ok(date&&date>=config.compatibility_date,'local workerd predates the bundle')
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const actor=id(1)
const scope={station:'tokens',eventId:id(2),workplaceId:id(3),workSessionId:id(4)}
const ref={...scope,requestId:id(5)}
const tender={...ref,tariffRevision:1,receivedCents:1000,tiles:[{amountCents:500,quantity:2}]}
const receipt={...ref,receiptId:id(6),tariffRevision:1,lines:tender.tiles,originalCents:1000,cashCents:1000,
 issuedVouchers:5,vouchersPerStrip:5,strips:1,looseVouchers:0,redeemedHalfUnits:0}
const exp=Math.floor(Date.now()/1000)+3600
const b64=data=>Buffer.from(JSON.stringify(data)).toString('base64url')
const token=b64({alg:'HS256'})+'.'+b64({sub:actor,role:'authenticated',exp})+'.fixture'
const cookie='sb-'+new URL(supabaseUrl).hostname.split('.')[0]+'-auth-token=base64-'+b64({
 access_token:token,token_type:'bearer',refresh_token:'disposable-fixture',expires_at:exp,expires_in:3600,
 user:{id:actor,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}},
})
const calls=[],violations=[]
const identity=()=>({id:actor,role:'staff',effective_role:'staff',is_owner:false,approved:true,account_blocked:false})
let profile=identity(),recorded=false,checkoutCount=0
async function outbound(request){
 const path=new URL(request.url)
 if(path.origin!==supabaseUrl||path.search||request.method!=='POST'||
   request.headers.get('authorization')!=='Bearer '+token||request.headers.get('apikey')!==key||
   !['/rest/v1/rpc/upt_current_session_context','/rest/v1/rpc/upt_own_register_staff_operational'].includes(path.pathname)){
  violations.push({method:request.method,path:path.pathname})
  return Response.json({message:'unexpected fixture call'},{status:503})
 }
 const body=await request.json()
 calls.push([path.pathname,body])
 if(path.pathname.endsWith('/upt_current_session_context'))return Response.json([profile])
 if(body.p_command==='discover')return Response.json(scope)
 const {p_command,...args}=body
 const expected={p_station:scope.station,p_event:scope.eventId,p_workplace:scope.workplaceId,
  p_session:scope.workSessionId,p_request:ref.requestId}
 if(p_command==='checkout'){
  assert.deepEqual(args,{...expected,p_received:1000,p_tariff:1,p_tiles:tender.tiles})
  checkoutCount+=1;recorded=true
  // The write was accepted by the fixture but its reply is unavailable.
  return Response.json({message:'fixture unavailable'},{status:503})
 }
 if(p_command==='receipt'){
  assert.deepEqual(args,expected)
  return Response.json({receipt:recorded?receipt:null,closure:null})
 }
 return Response.json({message:'unrecognized fixture command'},{status:403})
}
function runtime(bindings={}){
 // Miniflare's HTTP ingress uses a loopback Host. Pass the original URL via
 // an internal service binding so the packaged app receives a Worker
 // Request just like at the edge, with no forwarding header from callers.
 return new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',workers:[
  {name:'fixture-ingress',modules:true,script:`export default {fetch(request,env){
   const headers=new Headers(request.headers);
   const target=headers.get('x-fixture-origin');
   headers.delete('x-fixture-origin');
   headers.set('host',new URL(target).host);
   const url=new URL(request.url);
   return env.APP.fetch(new Request(target+url.pathname+url.search,{method:request.method,headers,body:request.body}));
  }}`,serviceBindings:{APP:config.name}},
  {name:config.name,modulesRoot:artifact,
   modules:[{type:'ESModule',path:worker},...readdirSync(artifact).filter(n=>/^[a-f0-9]+-[a-z]+\.wasm$/.test(n)).map(n=>({type:'CompiledWasm',path:resolve(artifact,n)}))],
   compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
   bindings,serviceBindings:{ASSETS:()=>new Response(null,{status:404})},outboundService:outbound},
 ]}))
}
const dispatch=(f,host,path,options={})=>f.dispatchFetch('https://fixture.invalid/api/crew/register/'+path,{
 redirect:'manual',...options,headers:{'x-fixture-origin':host,'Sec-Fetch-Site':'same-origin',...options.headers},
})
const discover=(f,{host=origin,auth=true,headers={}}={})=>dispatch(f,host,'active-register',{
 headers:{...(auth?{Cookie:cookie}:{}),...headers},
})
const checkout=(f,{as=origin}={})=>dispatch(f,origin,'checkout',{
 method:'POST',headers:{Origin:as,'Content-Type':'application/json',Cookie:cookie},
 body:JSON.stringify(tender),
})
async function verify(bindings,exercise){
 const mf=runtime(bindings)
 try{await exercise(mf)}
 finally{await mf.dispose()}
}
await verify({},async mf=>{
 assert.equal((await discover(mf)).status,404)
 assert.deepEqual(calls,[])
})
await verify({UPT_PRODUCTION_OWN_REGISTER_ENABLED:'true',UPT_STAFF_REGISTER_HTTP_ENABLED:'true'},async mf=>{
 assert.equal((await discover(mf)).status,404)
 assert.deepEqual(calls,[])
})
await verify({UPT_PRODUCTION_OWN_REGISTER_ENABLED:'true'},async mf=>{
 assert.equal((await discover(mf,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403)
 assert.equal((await discover(mf,{auth:false})).status,401)
 assert.equal((await discover(mf,{host:GOD_ENVIRONMENTS.main.origin})).status,404)
 assert.equal((await checkout(mf,{as:GOD_ENVIRONMENTS.main.origin})).status,403)
 assert.deepEqual(calls,[])
 for(const changed of [{role:'admin',effective_role:'staff'},{is_owner:true},{approved:false},{account_blocked:true}]){
  profile={...identity(),...changed}
  assert.equal((await discover(mf)).status,401)
 }
 assert.equal(calls.length,4)
 assert.ok(calls.every(([name])=>name.endsWith('/upt_current_session_context')))
 profile=identity()
 const signed=await discover(mf)
 assert.equal(signed.status,200)
 assert.equal(signed.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await signed.json(),scope)
 assert.deepEqual(calls.at(-1),['/rest/v1/rpc/upt_own_register_staff_operational',{p_command:'discover'}])
 const unavailable=await checkout(mf)
 assert.equal(unavailable.status,503)
 assert.equal(checkoutCount,1)
 const recovered=await dispatch(mf,origin,'receipt?'+new URLSearchParams(ref),{headers:{Cookie:cookie}})
 assert.equal(recovered.status,200)
 assert.deepEqual(await recovered.json(),{status:'found',receipt})
 assert.equal(checkoutCount,1,'an uncertain confirmation must be recovered by lookup, not by resubmission')
})
assert.deepEqual(violations,[])
console.log(JSON.stringify({proof:'local-packaged-opennext-signed-register',entrySha256:createHash('sha256').update(readFileSync(worker)).digest('hex'),
 exactOrigin:true,defaultClosed:true,unauthorizedDenied:true,simultaneousPilotDenied:true,operationalDiscovery:true,checkoutRecoveryWithoutReplay:true,externalRequestsSent:0}))
