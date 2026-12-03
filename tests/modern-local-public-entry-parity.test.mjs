import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {publicEntryCases,samePublicEntryDestination} from '../modern/tests/qa-local-public-entry-parity.mjs'
const local='http://127.0.0.1:3000'
test('anonymous public parity has sixteen exact display-only fixtures and no external target',()=>{
 assert.equal(publicEntryCases.length,16)
 assert.equal(new Set(publicEntryCases.map(r=>r.id)).size,16)
 for(const flow of publicEntryCases){
  assert.equal(new URL(flow.path,local).origin,local)
  assert.equal(new URL(flow.destination,local).origin,local)
  const code=new URL(flow.path,local).searchParams.get('token_hash')
  if(code)assert.equal(code,'local-display-only')
 }
 assert.equal(publicEntryCases.find(r=>r.id==='pending-anonymous').destination,'/login')
 const sourceMiddleware=readFileSync('lib/supabase/middleware.ts','utf8')
 assert.match(sourceMiddleware,/if \(!hasSessionCookie\) \{/)
 assert.match(sourceMiddleware,/login\.pathname = '\/login'\s+login\.search = ''/)
 const anonymousProtected=['maker-anonymous','god-login-alias','god-setup-alias','qr-anonymous','qr-link-anonymous']
 for(const id of anonymousProtected)assert.equal(publicEntryCases.find(r=>r.id===id).destination,'/login')
})
test('real redirect parity requires exact original path and all query values on the same origin',()=>{
 assert.ok(samePublicEntryDestination(local+'/login?next=%2Fqr',local,'/login?next=/qr'))
 assert.ok(!samePublicEntryDestination(local+'/login',local,'/login?next=/qr'))
 assert.ok(!samePublicEntryDestination(local+'/login?next=/qr&next=/admin',local,'/login?next=/qr'))
 assert.ok(!samePublicEntryDestination(local+'/login?next=/qr#incorrect',local,'/login?next=/qr'))
 assert.ok(!samePublicEntryDestination('http://127.0.0.1:4176/login?next=/qr',local,'/login?next=/qr'))
})
test('opt-in public coverage accounts for every device and language and only navigates',()=>{
 const workflow=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 const script=readFileSync('modern/tests/qa-local-release-browser.mjs','utf8')
 assert.match(workflow,/UPT_LOCAL_EXTEND_PUBLIC_ENTRY_ROUTES:.*'migration\/phase-2-3-public-entry-coverage'/)
 assert.match(script,/for\(const flow of publicEntryCases\)for\(const language of locales\)for\(const device of devices\)/)
 assert.match(script,/paired\(\{cookies:\[\]\},language,device/)
 const region=script.slice(script.indexOf('async function compareAnonymousEntry'),script.indexOf('const started=performance.now()\nlet poolResult=null'))
 assert.match(region,/page\.goto\(origin\+flow\.path/)
 assert.doesNotMatch(region,/\.submit\(|\.click\(|\.post\(/)
})

test('candidate keeps the original early anonymous redirect and root-only reset layout',()=>{
 const candidate=readFileSync('modern/src/screens/original-application.tsx','utf8')
 const auth=readFileSync('modern/src/screens/original-auth.tsx','utf8')
 assert.match(candidate,/if\(auth.loading\)return <Loading\/>[\s\S]*?if\(!auth.user&&[\s\S]*?matchPath\('\/q\/:code',location.pathname\)\)\)return <Navigate to="\/login" replace\/>/)
 assert.match(auth,/pathname==="\/auth\/reset-password"\?screen:<AuthLayout>\{screen\}<\/AuthLayout>/)
})
