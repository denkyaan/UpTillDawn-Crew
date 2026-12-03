import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hostedBrowserStage} from './hosted-native-browser-stage.mjs'
test('private browser errors retain the exact stage without emitting URL or tokens',async()=>{
 await assert.rejects(hostedBrowserStage('FORM_HYDRATION',()=>{throw Error('https://example.test/?token=credential')}),{message:'HOSTED_NATIVE_BROWSER_FORM_HYDRATION'})
 await assert.rejects(hostedBrowserStage('REFRESH',()=>{throw Error('HOSTED_NATIVE_BROWSER_COOKIE_DECODE')}),{message:'HOSTED_NATIVE_BROWSER_COOKIE_DECODE'})
 await assert.rejects(hostedBrowserStage('UNRECOGNIZED',()=>assert.fail()),{message:'HOSTED_NATIVE_BROWSER_UNKNOWN_STAGE'})
 assert.equal(await hostedBrowserStage('REFRESH',()=>42),42)
})
