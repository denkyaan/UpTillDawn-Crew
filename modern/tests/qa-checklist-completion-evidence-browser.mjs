import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'checklist-completion-evidence',tracked:['components/crew/task-create-form.tsx'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {ConfirmedWriteForm} from './components/crew/task-create-form'
 import {checklistCompletionMessages} from './lib/crew/checklist-completion-result'
 window.submissions=[]
 async function createAction(form){
  window.submissions.push({item:form.get('item_id'),photo:form.get('photo')?.name})
  return await new Promise((resolve,reject)=>{window.finish=resolve;window.fail=()=>reject(Error('Fixture interrupted request'))})
 }
 createRoot(document.querySelector('main')).render(<ConfirmedWriteForm createAction={createAction}
  messages={checklistCompletionMessages(document.documentElement.lang)} submitLabel="Fixture submit" submitClassName="">
  <input type="hidden" name="item_id" value="fixture-checklist-item"/>
  <input type="file" name="photo" required aria-label="Fixture evidence photo"/>
 </ConfirmedWriteForm>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const locales={
 nl:['Checklistpunt voltooid.','Controleer het checklistpunt','Checklist opnieuw laden'],
 fr:['Point de checklist terminé.','Vérifiez le point','Recharger la checklist'],
 en:['Checklist item completed.','Check the checklist item','Reload checklist'],
 de:['Checklistenpunkt abgeschlossen.','Prüfe den Checklistenpunkt','Checkliste neu laden'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,copy] of Object.entries(locales))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   const path=origin+'/tasks?checklist=fixture'
   await page.route('**/*',route=>{
    if(route.request().url()===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(route.request().url()===path&&route.request().method()==='GET')return route.fulfill({contentType:'text/html',body:
     '<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   const form=page.locator('form')
   const photo=form.getByLabel('Fixture evidence photo')
   const submit=form.getByRole('button',{name:'Fixture submit'})
   const click=button=>mobile?button.tap():button.click()
   const chooseShot=()=>photo.setInputFiles({name:'evidence.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])})
   await click(submit)
   assert.equal(await page.evaluate(()=>window.submissions.length),0)
   await chooseShot()
   await click(submit)
   await page.evaluate(()=>window.finish({saved:true}))
   await form.getByRole('status').filter({hasText:copy[0]}).waitFor()
   assert.equal(await photo.inputValue(),'')
   await chooseShot()
   await click(submit)
   assert.equal(await photo.isDisabled(),true)
   await page.evaluate(()=>window.finish({code:'checklist_completion_unknown'}))
   await form.getByRole('alert').filter({hasText:copy[1]}).waitFor()
   assert.equal(await photo.evaluate(el=>el.files[0]?.name),'evidence.png')
   assert.equal(await submit.isDisabled(),true)
   await form.evaluate(el=>el.requestSubmit())
   assert.deepEqual(await page.evaluate(()=>window.submissions),[
    {item:'fixture-checklist-item',photo:'evidence.png'},
    {item:'fixture-checklist-item',photo:'evidence.png'},
   ])
   assert.deepEqual(errors,[])
   assert.equal(page.url(),path)
   await evidence?.finish(page)
   const reload=form.getByRole('button',{name:copy[2]})
   await Promise.all([page.waitForNavigation(),click(reload)])
   assert.equal(page.url(),path)
   console.log('PASS',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
