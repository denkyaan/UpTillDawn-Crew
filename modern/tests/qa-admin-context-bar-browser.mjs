import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39595',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'admin-context-bar',tracked:['components/admin/admin-context-bar.tsx','lib/admin-selection-context.tsx'],bundleUrl})
const [one,two,station,person]=[1,2,3,4].map(n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'))
const {outputFiles}=await build({outfile:'bundle.js',...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {AdminSelectionProvider,useAdminSelection} from './lib/admin-selection-context'
 import {AdminContextBar} from './components/admin/admin-context-bar'
 function Page(){const {setSelection}=useAdminSelection()
  return <><AdminContextBar locale={document.documentElement.lang}/>
  <button onClick={()=>setSelection({eventId:'${two}'})}>Change fixture event</button></>
 }
 createRoot(document.querySelector('main')).render(<AdminSelectionProvider><Page/></AdminSelectionProvider>)
 `},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-context-directory',setup(p){
  p.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'directory',namespace:'fixture'}))
  p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
   window.calls=[]
   const from=table=>({select:()=>({eq:(_key,id)=>{
    let finish,fail,signal
    const reply=new Promise((resolve,reject)=>{finish=resolve;fail=reject})
    window.calls.push({table,id,aborted:()=>signal?.aborted===true,finish,fail})
    const q={maybeSingle:()=>q,retry:()=>q,abortSignal:value=>{signal=value;return q},then:(a,b)=>reply.then(a,b)}
    return q
   }})})
   export const createClient=()=>({from,rpc:()=>from('people')})
  `}))
 }}]
})
const bundle=outputFiles.find(f=>f.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const labels={nl:'Context wissen',fr:'Effacer le contexte',en:'Clear context',de:'Kontext löschen'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,clearLabel] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1100,height:850},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const page=await context.newPage()
   page.setDefaultTimeout(2500)
   const errors=[],unexpected=[]
   page.on('pageerror',error=>errors.push(error.message))
   const path=origin+'/?event='+one+'&workplace='+station+'&user='+person
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript',body:Buffer.from(bundle)})
    if(url===path)return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    unexpected.push(url);return r.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   await page.waitForFunction(()=>window.calls?.length===3)
   const finish=async(id,value)=>await page.evaluate(([id,value])=>window.calls.find(c=>c.id===id).finish(value),[id,value])
   await finish(one,{data:{name:'First fixture event'},error:null})
   await page.getByText('First fixture event').waitFor()
   await page.evaluate(id=>window.calls.find(c=>c.id===id).fail(Error('Fixture directory unavailable')),person)
   const change=page.getByRole('button',{name:'Change fixture event'})
   await (mobile?change.tap():change.click())
   assert.equal(await page.getByText('First fixture event').count(),0)
   await page.waitForFunction(id=>window.calls.some(c=>c.id===id),two)
   assert.equal(await page.evaluate(id=>window.calls.find(c=>c.id===id).aborted(),station),true)
   await finish(station,{data:{name:'Obsolete fixture workplace'},error:null})
   await finish(two,{data:{name:'Next fixture event'},error:null})
   await page.getByText('Next fixture event').waitFor()
   assert.equal(await page.getByText('Obsolete fixture workplace').count(),0)
   const clear=page.getByRole('button',{name:clearLabel,exact:true})
   await (mobile?clear.tap():clear.click())
   assert.equal(await page.getByText('Next fixture event').count(),0)
   assert.equal(page.url(),path)
   assert.deepEqual(errors,[])
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log('PASS independent event label and late scoped context',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close()}
