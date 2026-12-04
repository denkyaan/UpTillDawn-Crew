import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('runner-native Chromium is private and does not publish or use Cloudflare credentials',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/--host-resolver-rules=MAP \* ~NOTFOUND, EXCLUDE /)
 assert.match(script,/cloudflareEdgeVerified:false,mainCutoverAllowed:false,productionTouched:false/)
 assert.match(script,/delete env\.MAIN_QA_SERVICE_KEY/)
 assert.match(script,/'--dry-run'/)
})

test('runner-native booking proof selects only the owned Administration fixture and never publishes',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/!bookingMode\|\|portal==='administration'/)
 assert.match(script,/if\(bookingMode\)await cleanHostedQaDraft/)
 assert.match(script,/inspectHostedQaDraft\(\{binding:localApp/)
})

test('runner-native booking loads the actual Wrangler emitted entrypoint',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/basename\(bundle\.main\)\.replace/)
 assert.match(script,/fail\(existsSync\(compiled\),'BUNDLE_ENTRY'\)/)
 assert.match(script,/scriptPath:compiled/)
})

test('runner-native offline proof selects a private synthetic Staff pair and never publishes',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/!offlineMode\|\|\(!bookingMode&&portal==='staff'\)/)
 assert.match(script,/receipt\.offlinePeerTag===offlinePeer\.tag[\s\S]*?await cleanHostedOfflineChat[\s\S]*?await cleanHostedStaff\(\{database:MAIN_QA_DATABASE,service:svc,fixture:offlinePeer\}/)
})

test('existing Head QA proof opts in without app publishers or global logout',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 const arm=script.split("phase='signed-head'")[1].split('}else{')[0]
 assert.match(script,/redirect:request\.redirect[\s\S]*?worker\.dispatchFetch\(request\.url,options\)/)
 assert.match(arm,/expectedId=await inspectHeadFixture/)
 assert.match(arm,/logout\?scope=local/)
 assert.doesNotMatch(arm,/provisionHostedStaff|cleanHostedStaff|scope=global/)
})
