import {mkdir,readFile,rmdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

// Re-check the shared absolute deadline after every timer wake. Calculating
// the gap from two separate clock reads can yield a short delay, and Node
// timers need not wake exactly on the requested wall-clock boundary.
export async function waitForLegacyNavigation(next,{now=Date.now,pause=delay}={}){
 for(let remaining=next-now();remaining>0;remaining=next-now())await pause(remaining)
}

// The overlapping browser lanes share one permit for the legacy Worker.
// Only primary signed document navigations use the permit; static assets
// and candidate pages are not queued behind it.
export async function pacedLegacyRead(action,{directory=process.env.MAIN_QA_LEGACY_PACE_DIR,minGap=1600,afterRead=250,onFailure=6000,permitTimeout=60000}={}){
 if(!directory)return action()
 const permit=join(directory,'legacy-navigation')
 const ledger=join(directory,'next-legacy-navigation')
 const deadline=Date.now()+permitTimeout
 for(;;){
  try{await mkdir(permit);break}
  catch(error){
   if(error?.code!=='EEXIST')throw error
   if(Date.now()>=deadline)throw Error('LEGACY_MAIN_QA_PACING_TIMEOUT')
   await delay(80)
  }
 }
 try{
  let next=0
  try{
   next=Number(await readFile(ledger,'utf8'))
   if(!Number.isSafeInteger(next)||next<0||next>Date.now()+permitTimeout)throw Error('LEGACY_MAIN_QA_INVALID_PACING_STATE')
  }catch(error){if(error?.code!=='ENOENT')throw error}
  await waitForLegacyNavigation(next)
  const start=Date.now()
  let failed=true
  try{
   const response=await action()
   failed=!response||response.status()>=500
   return response
  }finally{
   await writeFile(ledger,String(Math.max(start+minGap,Date.now()+(failed?onFailure:afterRead))),{mode:0o600})
  }
 }finally{await rmdir(permit)}
}
