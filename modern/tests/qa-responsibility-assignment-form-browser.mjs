import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'responsibility-assignment-form',tracked:['components/crew/task-create-form.tsx'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {ConfirmedWriteForm} from './components/crew/task-create-form'
 import {responsibleAssignmentFormCopy} from './lib/crew/responsible-assignment-result'
 window.submissions=[]
 async function createAction(form){
  window.submissions.push({workplace:form.get('workplace_id'),person:form.get('user_id')})
  return await new Promise((resolve,reject)=>{window.finish=resolve;window.fail=()=>reject(Error('Fixture interrupted request'))})
 }
 createRoot(document.querySelector('main')).render(<ConfirmedWriteForm createAction={createAction}
  messages={responsibleAssignmentFormCopy(document.documentElement.lang)} submitLabel="Fixture submit" submitClassName="">
  <input type="hidden" name="workplace_id" value="fixture-workplace"/>
  <select name="user_id" aria-label="Fixture person" required>
   <option value="">Select</option><option value="first">first</option>
  </select>
 </ConfirmedWriteForm>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const locales={
 nl:['al verantwoordelijk','Verantwoordelijke aangepast.','Controleer Werkplekken','Werkplekken opnieuw laden'],
 fr:['déjà responsable','Responsable modifié.','Vérifiez les postes','Recharger les postes'],
 en:['already responsible','Responsibility updated.','Check Workplaces','Reload workplaces'],
 de:['bereits für einen anderen','Verantwortlichkeit aktualisiert.','Prüfe die Arbeitsplätze','Arbeitsplätze neu laden'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,copy] of Object.entries(locales))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   const path=origin+'/workplaces?event=fixture'
   await page.route('**/*',route=>{
    if(route.request().url()===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(route.request().url()===path&&route.request().method()==='GET')return route.fulfill({contentType:'text/html',body:
     '<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   const form=page.locator('form')
   const person=form.getByLabel('Fixture person')
   const submit=form.getByRole('button',{name:'Fixture submit'})
   const click=button=>mobile?button.tap():button.click()
   await person.selectOption('first')
   await click(submit)
   assert.equal(await person.isDisabled(),true)
   await page.evaluate(()=>window.finish({code:'responsible_assignment_conflict'}))
   await form.getByRole('alert').filter({hasText:copy[0]}).waitFor()
   assert.equal(await person.inputValue(),'first')
   assert.equal(await submit.isEnabled(),true)
   await click(submit)
   await page.evaluate(()=>window.finish({saved:true}))
   await form.getByRole('status').filter({hasText:copy[1]}).waitFor()
   assert.equal(await person.inputValue(),'')
   await person.selectOption('first')
   await click(submit)
   await page.evaluate(()=>window.finish({code:'responsible_assignment_unknown'}))
   await form.getByRole('alert').filter({hasText:copy[2]}).waitFor()
   await form.evaluate(el=>el.requestSubmit())
   assert.equal(await page.evaluate(()=>window.submissions.length),3)
   assert.equal(await person.inputValue(),'first')
   assert.equal(await submit.isDisabled(),true)
   assert.deepEqual(errors,[])
   assert.equal(page.url(),path)
   await evidence?.finish(page)
   const reload=form.getByRole('button',{name:copy[3]})
   await Promise.all([page.waitForNavigation(),click(reload)])
   assert.equal(page.url(),path)
   console.log('PASS',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
