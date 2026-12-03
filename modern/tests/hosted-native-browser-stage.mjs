const stages=new Set(['CONTEXT','ROUTES','PAGE','NAVIGATION','FORM_HYDRATION','FORM_FILL','FORM_RESPONSE','FORM_POST_COMPLETES','FORM_SUBMIT_VISIBLE','MOBILE_FORM_TAP','DESKTOP_FORM_CLICK',
 'SHELL_HYDRATION','REFRESH','REFRESH_NAVIGATION','REFRESH_DOCUMENT_CLOCK','REFRESH_BROWSER_COMMAND','REFRESH_NEW_DOCUMENT','SIGNED_READ','BROWSER_COOKIE','COOKIE_DECODE','ACTOR','LOGOUT','CONTEXT_CLOSE'])
export async function hostedBrowserStage(stage,operation){
 if(!stages.has(stage))throw Error('HOSTED_NATIVE_BROWSER_UNKNOWN_STAGE')
 try{return await operation()}
 catch(error){
  if(/^HOSTED_NATIVE_BROWSER_[A-Z_]{1,60}$/.test(error?.message??''))throw error
  // Chromium errors can contain credential-bearing bodies or URLs.
  throw Error('HOSTED_NATIVE_BROWSER_'+stage)
 }
}
