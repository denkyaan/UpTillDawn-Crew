import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39598',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'god-visual-frame-text',tracked:['components/god-mode/god-visual-builder.tsx'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodVisualBuilder} from './components/god-mode/god-visual-builder'
 window.fixturePrompts=[]
 createRoot(document.querySelector('main')).render(<GodVisualBuilder onOpenSource={()=>{}} onPrepareAi={text=>window.fixturePrompts.push(text)}/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Vul een voorbeeldwaarde in. Bestaande invoer wordt niet overgenomen.','Tekst kan niet worden bewerkt voor dit soort veld.','Dit onderdeel heeft ingesloten knoppen of pictogrammen.'],
 fr:['Saisissez une valeur de test. La saisie existante n’est pas reprise.','Le texte ne peut pas être modifié pour ce type de champ.','Cet élément contient des boutons ou des icônes.'],
 en:['Enter a sample value. Existing input is not copied.','Text cannot be edited for this field type.','This element contains nested controls or icons.'],
 de:['Gib einen Beispielwert ein. Bestehende Eingaben werden nicht übernommen.','Bei diesem Feldtyp kann kein Text bearbeitet werden.','Dieses Element enthält verschachtelte Schaltflächen oder Symbole.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[sample,fixed,nested]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let unexpected=0
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url===origin+'/god-mode')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(url===origin+'/api/god/preview-role'&&r.request().method()==='GET')return r.fulfill({json:{role:'admin'}})
    if(url===origin+'/admin')return r.fulfill({contentType:'text/html',body:`<!doctype html><main>
     <input id="demo" aria-label="Fixture text" value="Original fixture value">
     <textarea id="note">Original fixture note</textarea>
     <input id="fixed" type="password" value="Synthetic fixture secret">
     <button id="long" type="button"><span>KEEP_ICON</span>${' A long fixture label, kept unchanged.'.repeat(6)}</button>
     <script>window.fixtureEvents=[];for(const event of ['change','input','submit'])document.addEventListener(event,()=>window.fixtureEvents.push(event))</script></main>`})
    unexpected++;return r.abort()
   })
   await evidence?.start(page)
   await page.goto(origin+'/god-mode', {waitUntil:'domcontentloaded'})
   const frame=page.frameLocator('iframe'),field=frame.locator('#demo'),note=frame.locator('#note'),fixedField=frame.locator('#fixed'),long=frame.locator('#long')
   const editor=page.locator('aside textarea').first(),apply=page.getByRole('button',{name:'Preview toepassen',exact:true})
   const propose=page.getByRole('button',{name:'AI-codevoorstel maken',exact:true})
   const tap=target=>mobile?target.tap():target.click()
   const select=async target=>{
    await tap(target)
    await target.locator('xpath=self::*[@data-god-selected="true"]').waitFor()
   }
   for(const [target,visible] of [[field,'Visible fixture value'],[note,'Visible fixture note']]){
    await select(target)
    await page.getByText(sample,{exact:true}).waitFor()
    assert.equal(await editor.inputValue(),'','existing form data is not copied into the inspector')
    await editor.fill(visible)
    await tap(apply)
    assert.equal(await target.inputValue(),visible)
    await tap(propose)
    const prompts=await page.evaluate(()=>window.fixturePrompts)
    assert.ok(prompts.at(-1).includes(visible))
    assert.ok(!prompts.at(-1).includes('Original fixture'))
   }
   await editor.fill('')
   await tap(apply)
   assert.equal(await note.inputValue(),'','an explicit clear works without copying the original value first')
   await select(fixedField)
   await page.getByText(fixed,{exact:true}).waitFor()
   assert.equal(await editor.isDisabled(),true)
   assert.equal(await editor.inputValue(),'')
   await page.getByText('Synthetic fixture secret',{exact:false}).waitFor({state:'hidden'})
   await select(long)
   const original=await long.textContent()
   await page.getByLabel('Breedte',{exact:true}).fill('120px')
   await tap(apply)
   assert.equal(await long.evaluate(element=>element.style.width),'120px','styling a nested label must not count as replacing its long text')
   assert.equal(await long.textContent(),original)
   await editor.fill('Must not replace nested contents')
   await tap(apply)
   await page.getByText(nested,{exact:false}).waitFor()
   assert.equal(await long.locator('span').textContent(),'KEEP_ICON')
   assert.equal(await long.textContent(),original)
   assert.deepEqual(await field.evaluate(e=>e.ownerDocument.defaultView.fixtureEvents),[])
   assert.equal(await fixedField.inputValue(),'Synthetic fixture secret')
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS iframe input, private sample isolation, and nesting',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
