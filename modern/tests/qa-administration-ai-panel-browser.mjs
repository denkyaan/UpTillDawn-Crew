import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:39585/'
const plan=browserEvidencePlan({root,fixture:'administration-ai-panel-read-only',bundleUrl:url+'fixture.js',
 tracked:['components/administration/administration-ai-chat.tsx','components/layout/admin-ai-panel.tsx']})
const swaps={'@/components/administration/administration-ai-booking-notes':'export function AdministrationAiBookingNotes(){return null}'}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'read-only-chat-fixture',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path]}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {useState} from 'react'
  import {createRoot} from 'react-dom/client'
  import {AdminAiPanel} from './components/layout/admin-ai-panel'
  import {AdministrationAiChat} from './components/administration/administration-ai-chat'
  function Panel(){
   const [workspace,setWorkspace]=useState('admin')
   return <AdminAiPanel isAdmin workspace={workspace} onWorkspaceChange={setWorkspace} locale={document.documentElement.lang}>
    {workspace==='administration'?<AdministrationAiChat locale={document.documentElement.lang} compact/>:<p>Fixture local Admin AI</p>}
   </AdminAiPanel>
  }
  createRoot(document.querySelector('main')).render(<Panel/>)
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={
 nl:['Administratie AI','Administratieve AI-assistent','Vraag stellen','Gesprek wissen','De AI-assistent is momenteel niet beschikbaar.','Welke administratie vraagt aandacht?'],
 fr:['IA administrative','Assistant IA administratif','Envoyer','Effacer la conversation','L\'assistant IA est indisponible.','Quels dossiers demandent une attention ?'],
 en:['Administration AI','Administration AI assistant','Ask AI','Clear conversation','The AI assistant is unavailable.','Which admin items need attention?'],
 de:['Verwaltungs-KI','Verwaltungs-KI-Assistent','KI fragen','Gespräch löschen','Der KI-Assistent ist nicht verfügbar.','Welche Verwaltungsvorgänge brauchen Aufmerksamkeit?'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[tab,title,ask,clear,error,example]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    const errors=[],unexpected=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url()
     if(href===url+'fixture.js')return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(href===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      const real=window.setTimeout.bind(window);
      window.setTimeout=(fn,ms,...a)=>real(fn,ms===25000?300:ms,...a);
      window.mockRequests=[];
      window.fetch=(path,init)=>new Promise(resolve=>window.mockRequests.push({path,init,resolve}));
     </script><script src="/fixture.js"></script>`})
     if(href===url+'favicon.ico')return r.fulfill({status:204})
     unexpected.push(href);return r.abort()
    })
    await page.goto(url)
    const activate=b=>mobile?b.tap():b.click()
    const admin=page.getByRole('button',{name:'Admin AI',exact:true})
    const office=page.getByRole('button',{name:tab,exact:true})
    assert.equal(await admin.getAttribute('aria-pressed'),'true')
    await activate(office)
    assert.equal(await office.getAttribute('aria-pressed'),'true')
    const draft=page.getByRole('textbox',{name:title,exact:true})
    await activate(page.getByRole('button',{name:example,exact:true}))
    assert.equal(await draft.inputValue(),example)
    await activate(page.getByRole('button',{name:ask,exact:true}))
    await page.getByRole('alert').getByText(error,{exact:true}).waitFor()
    assert.equal(await draft.inputValue(),example)
    const initial=await page.evaluate(()=>window.mockRequests.map(x=>({path:x.path,locale:JSON.parse(x.init.body).locale,aborted:x.init.signal.aborted})))
    assert.deepEqual(initial,[{path:'/api/administration/assistant',locale,aborted:true}])
    await activate(page.getByRole('button',{name:ask,exact:true}))
    await page.waitForFunction(()=>window.mockRequests.length===2)
    await draft.fill('Fixture newer draft')
    await page.evaluate(()=>{
     window.mockRequests[1].resolve(Response.json({answer:'Fixture verified response'}))
     window.mockRequests[0].resolve(Response.json({answer:'Obsolete fixture response'}))
    })
    await page.getByRole('log').getByText('Fixture verified response',{exact:true}).waitFor()
    assert.equal(await page.getByText('Obsolete fixture response',{exact:true}).count(),0)
    assert.equal(await draft.inputValue(),'Fixture newer draft')
    await activate(page.getByRole('button',{name:clear,exact:true}))
    await page.getByRole('log').waitFor({state:'detached'})
    assert.equal(await draft.inputValue(),'')
    await activate(page.getByRole('button',{name:example,exact:true}))
    await activate(page.getByRole('button',{name:ask,exact:true}))
    await page.waitForFunction(()=>window.mockRequests.length===3)
    await activate(admin)
    await page.waitForFunction(()=>window.mockRequests[2].init.signal.aborted)
    await activate(office)
    assert.equal(await draft.inputValue(),'')
    assert.equal(page.url(),url)
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[])
    await evidence?.finish(page)
    console.log('PASS read-only Administration AI timeout, draft, history and local switch',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
