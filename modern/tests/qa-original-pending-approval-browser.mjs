import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:39583/pending-approval'
const bundleUrl=new URL('/fixture.js',url).href
const target='app/(auth)/pending-approval/page.tsx'
const evidencePlan=browserEvidencePlan({root,fixture:'original-pending-approval',bundleUrl,tracked:[target]})
const mocks={
 'next/navigation':`export function redirect(path){window.redirectTarget=path;throw new Error('test redirect')}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return document.documentElement.lang}`,
 '@/lib/actions/auth':`export function signOut(){window.logoutCalls++}`,
 '@/lib/supabase/crew-server':`
 export async function createClient(){
  return {
   auth:{async getUser(){
    window.userCalls++
    if(window.scenario==='signed-out')return {data:{user:null},error:{name:'AuthSessionMissingError'}}
    if(window.scenario==='identity-stall'&&window.userCalls===1)return new Promise(()=>{})
    if(window.scenario==='identity-malformed'&&window.userCalls===1)return {}
    return {data:{user:{id:'fixture'}},error:null}
   }},
   rpc(name){
    if(name!=='upt_current_session_context')throw new Error('unexpected RPC '+name)
    window.contextCalls++
    if(window.contextCalls===1&&window.scenario==='context-stall')return new Promise(()=>{})
    if(window.contextCalls===1&&window.scenario==='context-malformed')return {data:{},error:null}
    return Promise.resolve({data:[{id:'fixture',approved:window.scenario==='approved',account_blocked:window.scenario==='blocked',is_owner:false}],error:null})
   }
  }
 }`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...evidencePlan.buildOptions,bundle:true,write:false,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-approval-status',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:mocks[path]}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import PendingApproval from './${target}'
  const root=createRoot(document.querySelector('main'))
  PendingApproval().then(node=>root.render(node)).catch(e=>{window.unhandledApproval=e.message})
 `},
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js'))
const evidence=evidencePlan.track(outputFiles)
const labels={
 nl:['De goedkeuringsstatus kon niet worden gecontroleerd.','Controleer opnieuw','Account wacht op goedkeuring','Uitloggen'],
 fr:['Le statut d’approbation n’a pas pu être vérifié.','Vérifier à nouveau','Compte en attente d’approbation','Se déconnecter'],
 en:['The approval status could not be checked.','Check again','Account awaiting approval','Log out'],
 de:['Der Freigabestatus konnte nicht geprüft werden.','Erneut prüfen','Konto wartet auf Freigabe','Abmelden'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
const redirects={'signed-out':'/login',approved:'/',blocked:'/disabled'}
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[unavailable,retry,pending,logout]])=>{
  for(const mobile of [false,true])for(const scenario of ['identity-stall','identity-malformed','context-stall','context-malformed',...Object.keys(redirects)]){
   if(process.env.UPT_APPROVAL_BEFORE==='1'&&(locale!=='nl'||mobile||scenario!=='context-malformed'))continue
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    const unexpected=[],errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',r=>{
     const href=r.request().url()
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
     if(href===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      window.scenario=${JSON.stringify(scenario)};window.userCalls=0;window.contextCalls=0;window.logoutCalls=0;
      const real=window.setTimeout.bind(window);
      window.setTimeout=(fn,ms,...a)=>real(fn,ms===3400?100:ms,...a);
     </script><script src="/fixture.js"></script>`})
     if(new URL(href).pathname==='/favicon.ico')return r.fulfill({status:204})
     unexpected.push(href);return r.abort()
    })
    await page.goto(url)
    if(process.env.UPT_APPROVAL_BEFORE==='1'){
     await page.waitForFunction(()=>window.unhandledApproval?.includes('find'))
     console.log('Reproduced original pending-approval crash on incomplete session context')
     continue
    }
    if(Object.hasOwn(redirects,scenario)){
     await page.waitForFunction(()=>typeof window.redirectTarget==='string')
     assert.equal(await page.evaluate(()=>window.redirectTarget),redirects[scenario])
     assert.equal(await page.evaluate(()=>window.contextCalls),scenario==='signed-out'?0:1)
     assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[])
     await evidence?.finish(page)
     console.log('PASS original pending approval directs verified status',scenario,locale,mobile?'mobile':'desktop')
     continue
    }
    await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor({timeout:2000})
    assert.equal(await page.evaluate(()=>window.userCalls),1)
    assert.equal(await page.evaluate(()=>window.contextCalls),scenario.startsWith('identity')?0:1)
    await evidence?.finish(page)
    // The local fixture's next read succeeds (a new real route request on click).
    await page.route(url,r=>r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><main></main><script>window.userCalls=1;window.contextCalls=1;window.logoutCalls=0;</script><script src="/fixture.js"></script>`}))
    await evidence?.start(page)
    const retryLink=page.getByRole('link',{name:retry,exact:true})
    if(mobile)await retryLink.tap();else await retryLink.click()
    await page.getByRole('heading',{name:pending,exact:true}).waitFor({timeout:2000})
    assert.equal(await page.getByRole('button',{name:logout,exact:true}).isEnabled(),true)
    assert.equal(page.url(),url)
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[])
    await evidence?.finish(page)
    console.log('PASS original pending approval remains recoverable',scenario,locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
