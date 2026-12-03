import {WorkflowEntrypoint} from 'cloudflare:workers'
import {launch} from '@cloudflare/playwright'
import {createServerClient,parseCookieHeader} from '@supabase/ssr'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {inspectHostedStaffBrowser} from './hosted-native-browser-proof.mjs'
export default {fetch:()=>new Response(null,{status:404})}
// Same proven control-plane class name, only this browser-specific script
// entrypoint is uploaded when the isolated Chromium marker is selected.
export class PrivateStaffAuthentication extends WorkflowEntrypoint {
 async run(_event,step){
  return step.do('private-chromium-smoke',{retries:{limit:0,delay:'1 second'},timeout:'110 seconds'},async()=>{
   let browser,stage='LAUNCH'
   try{
    const {STAFF_RUN:run,STAFF_ATTEMPT:attempt,STAFF_ID:id,QA_PASSWORD:password,QA_PUBLIC_KEY:pub}=this.env
    const readIssuedToken=async cookie=>{
     const reader=createServerClient(MAIN_QA_DATABASE,pub,{
      global:{fetch:async()=>{throw Error('HOSTED_NATIVE_BROWSER_UNEXPECTED_REFRESH')}},
      cookies:{getAll:()=>parseCookieHeader(cookie),setAll:()=>{}}
     })
     const {data,error}=await reader.auth.getSession()
     if(error)throw Error('HOSTED_NATIVE_BROWSER_COOKIE_DECODE')
     return data?.session?.access_token
    }
    browser=await launch(this.env.QA_BROWSER,{guardrails:{
     // Disallow public Main even if the request interceptor fails.
     allowedDomains:[new URL(MAIN_QA_DATABASE).hostname]
    }})
    const outcomes={}
    // Each device has its own new Chromium context. Run serially so that
    // signing out our exact fixture in one cannot affect another device.
    for(const device of ['DESKTOP','MOBILE']){
     stage=device
     try{
      await inspectHostedStaffBrowser({browser,privateApp:this.env.STANDALONE,run,attempt,id,password,readIssuedToken,mobile:device==='MOBILE'})
      outcomes[device]='PASS'
     }catch(error){
      const tag=String(error?.message??'')
      outcomes[device]=/^HOSTED_NATIVE_BROWSER_[A-Z_]{1,60}$/.test(tag)?tag:'HOSTED_NATIVE_BROWSER_'+device
     }
    }
    const failure=[outcomes.DESKTOP,outcomes.MOBILE].find(value=>value!=='PASS')
    if(failure)return JSON.stringify({failure,devices:outcomes})
    return JSON.stringify({desktopPrivateChromium:true,mobilePrivateChromium:true,standaloneFormBoth:true,signedRefreshBoth:true})
   }catch(error){
    const tag=String(error?.message??'')
    return JSON.stringify({failure:/^HOSTED_NATIVE_BROWSER_[A-Z_]{1,60}$/.test(tag)?tag:'HOSTED_NATIVE_BROWSER_'+stage})
   }finally{if(browser)await browser.close()}
  })
 }
}
