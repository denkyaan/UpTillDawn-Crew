import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'task-create-form',tracked:['components/crew/task-create-form.tsx'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {TaskCreateForm} from './components/crew/task-create-form'
 window.submissions=[]
 async function createAction(form){
  window.submissions.push({title:form.get('title'),recipients:form.getAll('user_id')})
  return await new Promise((resolve,reject)=>{window.finish=resolve;window.fail=()=>reject(Error('Fixture interrupted request'))})
 }
 createRoot(document.querySelector('main')).render(<TaskCreateForm createAction={createAction}
  locale={document.documentElement.lang} keepValues={window.location.search.includes("edit=1")} className="" submitLabel="Fixture submit" submitClassName="">
  <input name="title" aria-label="Fixture title" required/>
  <select name="user_id" aria-label="Fixture recipients" multiple required>
   <option value="first">first</option><option value="second">second</option>
  </select>
 </TaskCreateForm>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const locales={
 nl:['Taak opgeslagen.','Controleer Taken','Taken opnieuw laden'],
 fr:['Tâche enregistrée.','Vérifiez les tâches','Recharger les tâches'],
 en:['Task saved.','Check Tasks','Reload tasks'],
 de:['Aufgabe gespeichert.','Prüfe die Aufgaben','Aufgaben neu laden'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,copy] of Object.entries(locales))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   const path=origin+'/tasks?event=fixture'+(mobile?'&edit=1':'')
   await page.route('**/*',route=>{
    if(route.request().url()===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(route.request().url()===path&&route.request().method()==='GET')return route.fulfill({contentType:'text/html',body:
     '<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   const form=page.locator('form')
   const title=form.getByLabel('Fixture title')
   const people=form.getByLabel('Fixture recipients')
   const submit=form.getByRole('button',{name:'Fixture submit'})
   const click=button=>mobile?button.tap():button.click()
   await click(submit)
   assert.deepEqual(await page.evaluate(()=>window.submissions),[])
   await title.fill('First fixture task')
   await people.selectOption(['first','second'])
   await click(submit)
   assert.equal(await form.getAttribute('aria-busy'),'true')
   assert.equal(await title.isDisabled(),true)
   await form.evaluate(el=>el.requestSubmit())
   assert.deepEqual(await page.evaluate(()=>window.submissions),[{title:'First fixture task',recipients:['first','second']}])
   await page.evaluate(()=>window.finish({saved:true}))
   await form.getByRole('status').filter({hasText:copy[0]}).waitFor()
   assert.equal(await title.inputValue(),mobile?'First fixture task':'')
   await title.fill('Second fixture task')
   await people.selectOption(['first','second'])
   await click(submit)
   await page.evaluate(reject=>reject?window.fail():window.finish({unconfirmed:true}),mobile)
   await form.getByRole('alert').filter({hasText:copy[1]}).waitFor()
   assert.equal(await title.inputValue(),'Second fixture task')
   assert.equal(await submit.isDisabled(),true)
   await form.evaluate(el=>el.requestSubmit())
   assert.equal(await page.evaluate(()=>window.submissions.length),2)
   assert.equal(page.url(),path)
   await evidence?.finish(page)
   const reload=form.getByRole('button',{name:copy[2]})
   await Promise.all([page.waitForNavigation(),click(reload)])
   assert.equal(page.url(),path)
   await submit.waitFor()
   assert.equal(await submit.isEnabled(),true)
   await page.clock.install()
   await title.fill('Timed out fixture task')
   await people.selectOption(['second'])
   await click(submit)
   assert.equal(await form.getAttribute('aria-busy'),'true')
   await page.clock.fastForward(46_000)
   await form.getByRole('alert').filter({hasText:copy[1]}).waitFor()
   assert.equal(await title.inputValue(),'Timed out fixture task')
   assert.equal(await submit.isDisabled(),true)
   await page.evaluate(()=>window.finish({saved:true}))
   await form.evaluate(el=>el.requestSubmit())
   assert.equal(await form.getByRole('status').count(),0)
   assert.deepEqual(await page.evaluate(()=>window.submissions),[{title:'Timed out fixture task',recipients:['second']}])
   await reload.waitFor()
   assert.equal(page.url(),path)
   assert.deepEqual(errors,[])
   console.log('PASS',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
