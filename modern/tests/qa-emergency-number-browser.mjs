/** Real emergency panel; a synthetic local fixture never dials a number. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {emergencySaveReviewCopy,emergencySaveUnconfirmedCopy} from '../../lib/events/emergency-save-copy.ts'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const locales=[
 ['nl','Noodnummer niet bevestigd','Onvolledig'],
 ['fr','Numéro d’urgence non confirmé','Incomplet'],
 ['en','Emergency number unconfirmed','Incomplete'],
 ['de','Notrufnummer nicht bestätigt','Unvollständig'],
]
const scenario={
 complete:{emergencyNumber:'+32 2 123 45 67',eventAddress:'Fixture hall'},
 ambiguous:{emergencyNumber:'112 of 101',eventAddress:'Fixture hall'},
 no_address:{emergencyNumber:'+32 2 123 45 67',eventAddress:''},
}
let bundle,browser
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle.contents)
 }
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname!=='/fixture')return res.writeHead(404).end()
 const locale=url.searchParams.get('locale'),mode=url.searchParams.get('scenario')
 assert.ok(locales.some(([lang])=>lang===locale)&&Object.hasOwn(scenario,mode))
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end(`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width"><main data-mode="${mode}"></main><script src="/fixture.js"></script>`)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
try{
 const plan=browserEvidencePlan({root,fixture:'emergency-number-panel',bundleUrl:origin+'/fixture.js',
  tracked:['components/crew/emergency-information-panel.tsx','components/crew/emergency-information-save-form.tsx','lib/emergency-mode.ts']})
 const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
  stdin:{resolveDir:root,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {EmergencyInformationPanel} from './components/crew/emergency-information-panel'
   const mount=document.querySelector('main'),fixture=${JSON.stringify(scenario)}
   createRoot(mount).render(<EmergencyInformationPanel locale={document.documentElement.lang} canEdit info={{
    ...fixture[mount.dataset.mode],eventId:'fixture-event',eventName:'Fixture event',
    firstAidContact:'Fixture first aid',securityContact:'Fixture security',assemblyPoint:'Fixture assembly point',procedure:'Fixture procedure',updatedAt:'2026-07-14T06:00:00Z',
   }}/>)
  `},plugins:[{name:'no-write-fixture',setup(b){
   b.onResolve({filter:/^@\/lib\/actions\/uptilldawn$/},()=>({path:'test-actions',namespace:'fixture'}))
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export async function updateEventEmergencyInformation(form){
    window.fixtureWrites=(window.fixtureWrites||0)+1;
    await new Promise(resolve=>{window.releaseFixtureSave=resolve});
    if(window.fixtureLateSuccess)return;
    if(form.get('emergency_number')!=='112' || form.get('procedure')!=='Draft for the fixture')throw Error('Unexpected draft');
    throw Error('Fixture response unconfirmed',{cause:window.fixtureRejected?'emergency_save_rejected':undefined});
   }`}))
  }}],
 })
 bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,invalid,incomplete] of locales)for(const mobile of [false,true]){
  const page=await browser.newPage({locale,timezoneId:'America/New_York',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const visit=async(mode,verify)=>{
    await evidence?.start(page)
    await page.goto(origin+'/fixture?locale='+locale+'&scenario='+mode)
    await page.locator('section').waitFor()
    await verify()
    await evidence?.finish(page)
   }
   const dial=page.locator('a[href^="tel:"]')
   await visit('ambiguous',async()=>{
    assert.equal(await dial.count(),0)
    await page.getByText(invalid,{exact:true}).waitFor()
    await page.getByText(incomplete,{exact:true}).waitFor()
    await page.getByText('Fixture hall',{exact:true}).waitFor()
    await page.getByRole('paragraph').filter({hasText:'Fixture assembly point'}).waitFor()
    await page.locator('summary').click()
    const field=page.locator('input[name=emergency_number]')
    assert.equal(await field.inputValue(),'112 of 101')
    assert.equal(await field.getAttribute('type'),'tel')
    assert.equal(await field.getAttribute('aria-describedby'),'emergency-phone-fixture-event')
   })
   await visit('complete',async()=>{
    assert.equal(await dial.getAttribute('href'),'tel:+3221234567')
    assert.match(await page.getByText(/08:00/).innerText(),/08:00/)
    await page.locator('summary').click()
    const form=page.locator('[data-emergency-save-form]')
    const phone=form.locator('input[name=emergency_number]')
    const procedure=form.locator('textarea[name=procedure]')
    const button=form.locator('button[type="submit"]')
    const before=page.url()
    const [save,recheck,rejected]=emergencySaveReviewCopy[locale]
    assert.equal(await button.textContent(),save)
    await phone.fill('112 / 101')
    await button.click()
    await form.getByRole('alert').waitFor()
    assert.equal(await page.evaluate(()=>window.fixtureWrites||0),0)
    assert.equal(await phone.evaluate(input=>input===document.activeElement),true)
    await phone.fill('112')
    await procedure.fill('Draft for the fixture')
    await page.evaluate(()=>window.fixtureRejected=true)
    await button.click()
    await page.waitForFunction(()=>typeof window.releaseFixtureSave==='function')
    assert.equal(await button.isDisabled(),true)
    await page.evaluate(()=>{window.releaseFixtureSave();delete window.releaseFixtureSave})
    await form.getByRole('alert').getByText(rejected,{exact:true}).waitFor()
    assert.equal(await button.isDisabled(),false)
    await page.evaluate(()=>window.fixtureRejected=false)
    await button.click()
    await page.waitForFunction(()=>typeof window.releaseFixtureSave==='function')
    await page.evaluate(()=>window.releaseFixtureSave())
    await form.getByRole('alert').getByText(emergencySaveUnconfirmedCopy[locale],{exact:true}).waitFor()
    assert.equal(await phone.inputValue(),'112')
    assert.equal(await procedure.inputValue(),'Draft for the fixture')
    assert.equal(await button.isDisabled(),true,'do not replay a possibly saved emergency update')
    await form.evaluate(element=>element.requestSubmit())
    assert.equal(await page.evaluate(()=>window.fixtureWrites),2)
    assert.equal(page.url(),before)
    const reload=form.getByRole('button',{name:recheck,exact:true})
    await reload.click()
    await page.locator('section').waitFor()
    assert.equal(page.url(),before)
    assert.equal(await page.evaluate(()=>window.fixtureWrites||0),0)

   })
   await visit('complete',async()=>{
    await page.clock.install()
    await page.locator('summary').click()
    const form=page.locator('[data-emergency-save-form]')
    const phone=form.locator('input[name=emergency_number]')
    const procedure=form.locator('textarea[name=procedure]')
    const button=form.locator('button[type="submit"]')
    const before=page.url()
    await phone.fill('112')
    await procedure.fill('Draft for the fixture')
    await page.evaluate(()=>window.fixtureLateSuccess=true)
    await button.click()
    await page.waitForFunction(()=>typeof window.releaseFixtureSave==='function')
    await page.clock.fastForward(16_000)
    const unconfirmed=form.getByRole('alert').getByText(emergencySaveUnconfirmedCopy[locale],{exact:true})
    await unconfirmed.waitFor()
    await page.evaluate(()=>window.releaseFixtureSave())
    await form.evaluate(element=>element.requestSubmit())
    assert.equal(await unconfirmed.isVisible(),true)
    assert.equal(await button.isDisabled(),true)
    assert.equal(await page.evaluate(()=>window.fixtureWrites),1)
    assert.equal(await procedure.inputValue(),'Draft for the fixture')
    assert.equal(page.url(),before)
   })
   await visit('no_address',async()=>{
    await page.getByText(incomplete,{exact:true}).waitFor()
    assert.equal(await dial.getAttribute('href'),'tel:+3221234567','missing address must not hide a confirmed number')
    await page.getByRole('paragraph').filter({hasText:'Fixture assembly point'}).waitFor()
   })
   console.log('PASS emergency number display and editor',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
