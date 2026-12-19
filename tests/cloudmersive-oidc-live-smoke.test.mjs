import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {matchesMainDeployClaims,MAIN_OCR_TEST_AUDIENCE,verifyMainDeployOIDC} from "../lib/administration/github-oidc-deploy-identity.ts"
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8")

const NOW=1794240000
const good={
 iss:"https://token.actions.githubusercontent.com",
 aud:"uptilldawn-main-ocr-test-v1",
 repository:"denkyaan/UpTillDawn-Crew",
 workflow_ref:"denkyaan/UpTillDawn-Crew/.github/workflows/deploy-main.yml@refs/heads/main",
 ref:"refs/heads/main",event_name:"workflow_run",
 iat:NOW-20,nbf:NOW-20,exp:NOW+100
}

test("only correctly scoped fresh GitHub Deploy main identity is accepted",()=>{
 assert.equal(MAIN_OCR_TEST_AUDIENCE,good.aud)
 assert.equal(matchesMainDeployClaims(good,NOW),true)
 assert.equal(matchesMainDeployClaims({...good,repository:"someone/other-project"},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,ref:"refs/heads/production"},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,event_name:"pull_request"},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,workflow_ref:"denkyaan/UpTillDawn-Crew/.github/workflows/ci.yml@refs/heads/main"},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,aud:"another-audience"},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,iss:"https://example.com"},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,iat:NOW-900},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,nbf:NOW+180},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,exp:NOW-1},NOW),false)
 assert.equal(matchesMainDeployClaims({...good,exp:NOW+1200},NOW),false)
 assert.equal(matchesMainDeployClaims(null,NOW),false)
})

test("unsigned, altered and malformed OIDC identity tokens fail closed",async()=>{
 assert.equal(await verifyMainDeployOIDC("garbage"),false)
 assert.equal(await verifyMainDeployOIDC("a.b.c"),false)
 assert.equal(await verifyMainDeployOIDC(".".repeat(12001)),false)
 const fakeHead=Buffer.from(JSON.stringify({kid:"not-a-real-key",alg:"none"})).toString("base64url")
 const fakeBody=Buffer.from(JSON.stringify({...good,iat:Math.floor(Date.now()/1000)})).toString("base64url")
 assert.equal(await verifyMainDeployOIDC(fakeHead+"."+fakeBody+".AA"),false)
})

test("main-only diagnostic never exposes provider key or accepts a user document",()=>{
 const route=read("app/api/diagnostics/cloudmersive-ocr/route.ts")
 const flow=read(".github/workflows/deploy-main.yml")
 assert.match(route,/verifyMainDeployOIDC\(bearer\.slice\(7\)\)/)
 assert.match(route,/uptilldawn-main\.uptilldawn\.workers\.dev/)
 assert.match(route,/CLOUDMERSIVE_OCR_API_KEY/)
 assert.match(route,/api\.cloudmersive\.com\/ocr\/image\/toText/)
 assert.match(route,/new FormData\(\)/)
 assert.match(route,/SYNTHETIC_PNG/)
 assert.match(route,/UPTILLDAWN/)
 assert.match(route,/matched/)
 assert.doesNotMatch(route,/request\.formData|request\.json|request\.body|supabase|process\.env\.CLOUDFLARE_API_TOKEN/)
 assert.doesNotMatch(flow,/id-token: write/)
 assert.doesNotMatch(flow,/ACTIONS_ID_TOKEN_REQUEST_URL/)
 assert.doesNotMatch(flow,/ACTIONS_ID_TOKEN_REQUEST_TOKEN/)
 assert.doesNotMatch(flow,/Live Cloudmersive OCR test/)
 assert.doesNotMatch(flow,/api\/diagnostics\/cloudmersive-ocr/)
 assert.doesNotMatch(flow,/CLOUDMERSIVE_OCR_TEST/)
 assert.match(route,/redirect:"manual"/)
 assert.match(route,/providerHttpStatus:response.status/)
 assert.match(route,/allowedMethods/)
 assert.match(route,/redirectHost/)
 assert.doesNotMatch(flow,/echo.*ACTIONS_ID_TOKEN_REQUEST_TOKEN|console\.log\(body\.value\)/)
})

test('the isolated deployment diagnostic accepts a standard valid signature with its configured key set',async t=>{
 const now=Math.floor(Date.now()/1000),kid="fixture-issuer-key"
 const encoder=new TextEncoder()
 const entry=value=>Buffer.from(JSON.stringify(value)).toString("base64url")
 const {privateKey,publicKey}=await crypto.subtle.generateKey({
  name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256",
 },true,["sign","verify"])
 const jwk={...await crypto.subtle.exportKey("jwk",publicKey),kid,alg:"RS256"}
 const encodeClaims=entry({...good,iat:now-5,nbf:now-5,exp:now+60})
 const encodeHeader=entry({kid,alg:"RS256"})
 const signedBytes=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",privateKey,encoder.encode(encodeHeader+"."+encodeClaims))
 const token=encodeHeader+"."+encodeClaims+"."+Buffer.from(signedBytes).toString("base64url")
 let replies=[]
 t.mock.method(globalThis,"fetch",async(url,settings)=>{
  assert.equal(url,"https://token.actions.githubusercontent.com/.well-known/jwks")
  assert.equal(settings.method,"GET")
  assert.equal(settings.cache,"no-store")
  assert.ok(settings.signal instanceof AbortSignal)
  assert.ok(replies.length>0)
  return replies.shift()
 })
 replies=[
  new Response(null,{status:503}),
  new Response("{}",{headers:{"Content-Length":"50000"}}),
  new Response(" ".repeat(48001)),
  new Response("not valid json"),
  Response.json({keys:null}),
  Response.json({keys:[]}),
  Response.json({keys:[jwk]}),
 ]
 for(let i=0;i<6;i++)assert.equal(await verifyMainDeployOIDC(token),false)
 assert.equal(await verifyMainDeployOIDC(token),true)
 assert.deepEqual(replies,[])
})
