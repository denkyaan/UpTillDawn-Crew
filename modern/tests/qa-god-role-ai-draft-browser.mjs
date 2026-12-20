import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39587',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'god-role-ai-draft-recovery',tracked:['components/god-mode/god-mode-editor.tsx'],bundleUrl})
const stubs={
 'next/link':'export default function Link({children,...props}){return <a {...props}>{children}</a>}',
 '@/lib/actions/god-mode':'export function godModeLogout(){throw Error("unexpected server action")}',
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,jsx:'automatic',write:false,bundle:true,
 plugins:[{name:'god-role-client-fixture',setup(b){
  b.onResolve({filter:/^(next\/link|@\/lib\/actions\/god-mode)$/},a=>({path:a.path,namespace:'local-fixture'}))
  b.onLoad({filter:/.*/,namespace:'local-fixture'},a=>({contents:stubs[a.path],loader:'tsx',resolveDir:root}))
 }}],define:{'process.env.NODE_ENV':'"production"'},
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GodModeEditor} from './components/god-mode/god-mode-editor'
  createRoot(document.querySelector('main')).render(<GodModeEditor/>)
 `},
})
const asset=outputFiles.find(it=>!it.path.endsWith('.map')),evidence=plan.track(outputFiles)
const before=process.env.UPT_GOD_ROLE_AI_BEFORE==='1'
const initial={role:'admin',feature_key:'tasks',label:'Fixture tasks',group_key:'operations',visible:true,enabled:true,condition_key:'always',sort_order:10}
const patch={feature_key:'tasks',label:'Suggested tasks label',visible:null,enabled:null,condition_key:null,sort_order:null}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const locale of ['nl','fr','en','de'])await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  let release
  const gate=new Promise(resolve=>{release=resolve})
  try{
   let proposals=0,writes=0,unexpected=0
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method()
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(asset.contents)})
    if(url.href===origin+'/god-mode')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(url.origin===origin&&url.pathname==='/api/god/rules'){
     if(method!=='GET'){writes++;return r.fulfill({status:503,json:{}})}
     assert.equal(url.searchParams.get('role'),'admin')
     return r.fulfill({json:{rules:[initial]}})
    }
    if(url.href===origin+'/api/edit-assistant'&&method==='POST'){
     proposals++
     const body=r.request().postDataJSON()
     assert.equal(body.role,'admin')
     assert.equal(body.rules[0].label,[initial.label,'Manual local draft','Edited after proposal arrived'][proposals-1])
     if(proposals===1)await gate
     return r.fulfill({json:{answer:'Fixture AI proposal',patches:[patch]}}).catch(()=>{})
    }
    unexpected++;return r.abort()
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   await evidence?.start(page)
   await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
   const prompt=page.locator('textarea')
   const editor=page.getByRole('textbox',{name:'Label',exact:true})
   const submit=page.getByRole('button',{name:'VRAAG AI',exact:true})
   const apply=page.getByRole('button',{name:'1 AI-WIJZIGING TOEPASSEN',exact:true})
   const tap=target=>mobile?target.tap():target.click()
   await editor.waitFor()
   await prompt.fill('Fixture role layout review')
   const observed=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/edit-assistant')
   await tap(submit)
   await observed
   await editor.fill('Manual local draft')
   release()
   if(before){
    await tap(apply)
    assert.equal(await editor.inputValue(),patch.label)
    console.log('REPRO: a proposal based on old role rules overwrites a newer edit',locale,mobile)
    return
   }
   await page.getByRole('alert').getByText(/opnieuw aan AI/).waitFor()
   assert.equal(await apply.count(),0)
   assert.equal(await editor.inputValue(),'Manual local draft')
   assert.equal(await prompt.inputValue(),'Fixture role layout review')
   await tap(submit)
   await apply.waitFor()
   assert.equal(await editor.inputValue(),'Manual local draft')
   await editor.fill('Edited after proposal arrived')
   await page.getByRole('alert').getByText(/opnieuw aan AI/).waitFor()
   assert.equal(await apply.count(),0)
   assert.equal(await editor.inputValue(),'Edited after proposal arrived')
   await tap(submit)
   await apply.waitFor()
   await tap(apply)
   assert.equal(await editor.inputValue(),patch.label)
   assert.equal(proposals,3)
   assert.equal(writes,0)
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS outdated role proposal cannot overwrite newer edit and retry is manual',locale,mobile?'mobile':'desktop')
  }finally{release();await ctx.close()}
 }))
 if(!before)evidence?.write()
}finally{await browser.close()}
