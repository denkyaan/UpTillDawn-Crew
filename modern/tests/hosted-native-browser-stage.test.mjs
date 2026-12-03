import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {hostedBrowserStage} from './hosted-native-browser-stage.mjs'
test('private browser errors retain the exact stage without emitting URL or tokens',async()=>{
 await assert.rejects(hostedBrowserStage('FORM_HYDRATION',()=>{throw Error('https://example.test/?token=credential')}),{message:'HOSTED_NATIVE_BROWSER_FORM_HYDRATION'})
 await assert.rejects(hostedBrowserStage('REFRESH',()=>{throw Error('HOSTED_NATIVE_BROWSER_COOKIE_DECODE')}),{message:'HOSTED_NATIVE_BROWSER_COOKIE_DECODE'})
 await assert.rejects(hostedBrowserStage('UNRECOGNIZED',()=>assert.fail()),{message:'HOSTED_NATIVE_BROWSER_UNKNOWN_STAGE'})
 assert.equal(await hostedBrowserStage('REFRESH',()=>42),42)
})

test('every stage the actual hosted browser probe calls is recognised before deployment',async()=>{
 const source=readFileSync(new URL('./hosted-native-browser-proof.mjs',import.meta.url),'utf8')
 const used=[...source.matchAll(/\bstep\('([A-Z_]+)'/g)].map(([,name])=>name)
 assert.ok(used.includes('FORM_PRESUBMIT'))
 assert.ok(used.length>=12)
 for(const name of new Set(used))
  assert.equal(await hostedBrowserStage(name,()=>name),name)
})

test('mobile uses genuine touch actionability, desktop keeps an ordinary click',()=>{
 const source=readFileSync(new URL('./hosted-native-browser-proof.mjs',import.meta.url),'utf8')
 assert.match(source,/if\(mobile\)await step\('MOBILE_FORM_TAP',\(\)=>submit\.tap\(\{timeout:8000\}\)\)/)
 assert.match(source,/step\('DESKTOP_FORM_CLICK',\(\)=>submit\.click\(\{timeout:8000\}\)\)/)
 assert.doesNotMatch(source,/force:\s*true|requestSubmit\(/)
})
