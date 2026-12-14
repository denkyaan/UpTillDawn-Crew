import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39597', bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'god-page-session-and-upload-recovery',
 tracked:['app/god-mode/page.tsx','components/god-mode/upload-security-audit.tsx'],bundleUrl})
const fixtures={
 'next/headers':`export async function cookies(){return {get:()=>window.fixtureValid===null?null:{value:'local-fixture-only'}}}`,
 'next/navigation':`export function redirect(path){window.fixtureRedirect=path;throw new Error('fixture redirect')}`,
 '@/lib/actions/god-mode':`export function godModeLogout(){} export function returnToNormalAppFromGodMode(){}`,
 '@/lib/supabase/crew-server':`export async function createClient(){return {rpc:(name,args)=>{
  window.fixtureReads.push(name)
  if(args.p_token!=='local-fixture-only')throw Error('wrong fixture session')
  if(name==='upt_god_session_valid')return window.fixtureValid==='stall'?new Promise(()=>{}):
   Promise.resolve(window.fixtureValid==='error'?{data:null,error:true}:{data:window.fixtureValid,error:null})
  if(name!=='upt_god_upload_security_audit'||args.p_limit!==200)throw Error('unexpected fixture read')
  const response=()=>window.fixtureAudit==="stall"?new Promise(()=>{}):Promise.resolve({data:[{
   id:'one',bucket_id:'fixture',storage_path:'fixture/example.pdf',created_at:'2026-01-01T10:00:00Z',
   status:'clean',file_size_bytes:1024,
  }],error:null})
  const request=response()
  if(window.fixtureNative)request.abortSignal=signal=>{signal.addEventListener('abort',()=>{window.fixtureAborted=true},{once:true});return request}
  return request
 }}}`,
 '@/components/god-mode/god-studio':`export function GodStudio(){return <p>FIXTURE_STUDIO_READY</p>}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return document.documentElement.lang}`,
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,minify:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import GodModePage from './app/god-mode/page'
 GodModePage().then(element=>createRoot(document.querySelector('#fixture')).render(element))
  .catch(error=>{window.fixtureError=error.message})
 `},define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://npbjrtiolqperdgljnhi.supabase.co"'},
 plugins:[{name:'read-only-god-page-fixture',setup(b){
  b.onResolve({filter:/^(next\/|@\/)/},args=>Object.hasOwn(fixtures,args.path)?{path:args.path,namespace:'god-page-fixture'}:null)
  b.onLoad({filter:/.*/,namespace:'god-page-fixture'},args=>({loader:'tsx',resolveDir:root,contents:fixtures[args.path]}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const before=process.env.UPT_GOD_AUDIT_BEFORE==='1'
const sessionBefore=process.env.UPT_GOD_SESSION_BEFORE==='1'
const sessionCopy={
 nl:'De God Mode-sessie kon niet worden gecontroleerd.',
 fr:'Impossible de vérifier la session God Mode.',
 en:'The God Mode session could not be verified.',
 de:'Die God-Mode-Sitzung konnte nicht geprüft werden.',
}

const copy={
 nl:['Uploadbeveiliging kon niet worden opgehaald. De scanstatus is onbekend.','Opnieuw proberen'],
 fr:['Les données de sécurité sont indisponibles. Les analyses ne sont pas vérifiées.','Réessayer'],
 en:['Upload security data could not be loaded. Scan status is unknown.','Try again'],
 de:['Upload-Sicherheitsdaten sind nicht verfügbar. Der Scanstatus ist unbekannt.','Erneut versuchen'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[unavailable,retry]] of Object.entries(copy))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   let audit='stall', valid=sessionBefore?'stall':true,unexpected=0
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/god-mode'||url===origin+'/god-mode?tab=overview')return r.fulfill({contentType:'text/html',body:
     '<!doctype html><html lang="'+locale+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture"></div><script>window.fixtureReads=[];window.fixtureNative='+JSON.stringify(!mobile)+';window.fixtureValid='+JSON.stringify(valid)+';window.fixtureAudit='+JSON.stringify(audit)+'</script><script src="/bundle.js"></script></html>'})
    unexpected++;return r.abort()
   })
   const path=origin+'/god-mode?tab=overview'
   await evidence?.start(page)
   await page.goto(path,{waitUntil:'domcontentloaded'})
   if(sessionBefore){
    await page.waitForFunction(()=>window.fixtureReads.includes('upt_god_session_valid'))
    await assert.rejects(page.getByRole('alert').waitFor({timeout:3950}),{name:'TimeoutError'})
    assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['upt_god_session_valid'])
    assert.equal(await page.getByRole('heading',{name:'App Studio',exact:true}).count(),0)
    console.log('Reproduced: stalled God Mode session has no retry and exposes no protected view',locale,mobile?'mobile':'desktop')
    continue
   }
   await page.waitForFunction(()=>window.fixtureReads.includes('upt_god_upload_security_audit'))
   const studio=page.getByRole('heading',{name:'App Studio',exact:true})
   if(before){
    await assert.rejects(studio.waitFor({timeout:4200}),{name:'TimeoutError'})
    console.log('REPRO optional audit prevents signed studio from opening',locale,mobile?'mobile':'desktop')
   }else{
    await studio.waitFor({timeout:5000})
    assert.equal(await page.evaluate(()=>window.fixtureAborted===true),!mobile)
    const details=page.locator('details')
    assert.match(await details.locator('summary').innerText(),/\(\?\)$/)
    await (mobile?details.locator('summary').tap():details.locator('summary').click())
    await details.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
    audit='complete'
    const again=details.getByRole('link',{name:retry,exact:true})
    await (mobile?again.tap():again.click())
    await page.waitForFunction(()=>window.fixtureAudit==="complete")
    await studio.waitFor()
    assert.equal(page.url(),path)
    await (mobile?details.locator('summary').tap():details.locator('summary').click())
    await details.getByText('example.pdf',{exact:true}).first().waitFor()
    assert.equal(await details.getByRole('alert').count(),0)
    valid=false
    await page.goto(path,{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.fixtureRedirect==='/god-mode/login')
    assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['upt_god_session_valid'])
    assert.equal(await studio.count(),0)
    for(const result of ['stall','error']){
     valid=result
     await page.goto(path,{waitUntil:'domcontentloaded'})
     await page.getByRole('alert').getByText(sessionCopy[locale],{exact:true}).waitFor()
     assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['upt_god_session_valid'])
     assert.equal(await studio.count(),0)
     assert.equal(await page.evaluate(()=>Boolean(window.fixtureRedirect)),false)
     valid=true
     const retrySession=page.getByRole('link',{name:retry,exact:true})
     await (mobile?retrySession.tap():retrySession.click())
     await studio.waitFor()
     assert.equal(page.url(),path)
     assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['upt_god_session_valid','upt_god_upload_security_audit'])
    }
    console.log('PASS God Mode fails closed until session verification and retries on the same route',locale,mobile?'mobile':'desktop')
   }
   assert.equal(unexpected,0)
   await evidence?.finish(page)
  }finally{await context.close()}
 }
 if(!before&&!sessionBefore)evidence?.write()
}finally{await browser.close()}
