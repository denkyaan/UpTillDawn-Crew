import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39597',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'incident-location-recovery',
 tracked:['components/crew/incident-form.tsx','lib/optional-incident-location.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {IncidentForm} from './components/crew/incident-form'
 const root=createRoot(document.querySelector('main'))
 const contexts=[{event_id:'one',workplace_id:'first',event_name:'Fixture event',workplace_name:'First station'},
  {event_id:'two',workplace_id:'second',event_name:'Other fixture event',workplace_name:'Second station'}]
 const render=contexts=>root.render(<IncidentForm userId="fixture-staff"
  events={location.hash==='#no-event'?[]:[{id:'one',name:'Fixture event'},{id:'two',name:'Other fixture event'}]}
  contexts={contexts} defaultEventId="one" defaultWorkplaceId="first" locale={document.documentElement.lang}/>)
 render(contexts)
 window.removeFirstWorkplace=()=>render(contexts.slice(1))
 `},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture-queue',setup(b){
  b.onResolve({filter:/^(next\/navigation|@\/lib\/crew-queue)$/},a=>({path:a.path,namespace:'stub'}))
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({loader:'js',contents:a.path==='next/navigation'
   ?'export const useRouter=()=>({refresh(){window.refreshed++}})'
   :`export async function enqueue(user,type,payload){window.queued.push({user,type,payload});if(window.failQueue)throw Error('Fixture queue unavailable')}
     export async function enqueueIncidentPhoto(user,payload,file){window.queued.push({user,type:'media',payload,file:file.name});if(window.failQueue)throw Error('Fixture queue unavailable')}`}))
 }}]})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const copy={
 nl:['Urgent versturen','Melding op dit toestel bewaard','De melding kon niet worden bewaard','Bijlage verwijderen'],
 fr:['Envoyer en urgence','Signalement enregistré sur cet appareil','Le signalement n’a pas pu être enregistré','Retirer la pièce jointe'],
 en:['Send urgent report','Report saved on this device','The report could not be saved','Remove attachment'],
 de:['Dringende Meldung senden','Meldung auf diesem Gerät gespeichert','Die Meldung konnte nicht gespeichert werden','Anhang entfernen'],
}
const staleCopy={
 nl:/Kies een andere werkplek of ga verder zonder werkplek/,
 fr:/Choisissez un autre poste ou continuez sans poste/,
 en:/Choose another workplace or continue without one/,
 de:/Wähle einen anderen Arbeitsplatz oder fahre ohne fort/,
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(4800)
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/incidents')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return r.abort()
   })
   await page.addInitScript(()=>{
    window.queued=[];window.locationMode='stall';window.geoCalls=0;window.refreshed=0
    const standardTimeout=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...rest)=>standardTimeout(fn,ms===2500?50:ms,...rest)
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!window.offlineFixture})
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(ok,fail){
     window.geoCalls++
     if(window.locationMode==='throw')throw Error('Location provider unusable')
     if(window.locationMode==='available')ok({coords:{latitude:50.1,longitude:4.2,accuracy:13}})
     else if(window.locationMode==='denied')fail()
     else window.finishLocation=ok
    }}})
   })
   await evidence?.start(page)
   await page.goto(origin+'/incidents')
   const tap=target=>mobile?target.tap():target.click()
   const button=page.locator('[data-action="incident-submit"]')
   const message=page.locator('textarea[name="message"]')
   const [label,saved,failed,remove]=copy[locale]
   assert.equal(await button.textContent(),label)
   const status=page.locator('[role="status"]')
   const send=async(count)=>{
    await message.fill('  Fixture incident  ')
    await tap(button)
    await expectCount(count)
    await status.filter({hasText:saved}).waitFor()
    assert.equal(await message.inputValue(),'')
   }
   const queued=()=>page.evaluate(()=>window.queued)
   const expectCount=n=>page.waitForFunction(count=>window.queued.length===count,n)
   await message.fill('  Fixture incident  ')
   await button.evaluate(el=>{el.click();el.click()})
   await expectCount(1)
   await status.filter({hasText:saved}).waitFor()
   assert.equal(await message.inputValue(),'')
   await tap(button)
   assert.equal((await queued()).length,1)
   assert.deepEqual((await queued())[0],{user:'fixture-staff',type:'incident',payload:{event_id:'one',workplace_id:'first',message:'Fixture incident',category:'general',urgency:'normal',people_involved:''}})
   await page.evaluate(()=>window.finishLocation?.({coords:{latitude:50.2,longitude:4.3,accuracy:13}}))
   assert.equal((await queued()).length,1)
   assert.equal(await page.evaluate(()=>window.geoCalls),1)
   await page.locator('select[name="event"]').selectOption('two')
   assert.equal(await page.locator('select[name="workplace"]').inputValue(),'')
   await page.evaluate(()=>window.locationMode='throw')
   await send(2)
   assert.equal((await queued())[1].payload.event_id,'two')
   assert.equal('workplace_id' in (await queued())[1].payload,false)
   assert.equal('latitude' in (await queued())[1].payload,false)
   await page.evaluate(()=>window.locationMode='available')
   await send(3)
   assert.equal((await queued())[2].payload.latitude,50.1)
   assert.equal((await queued())[2].payload.accuracy,13)
   await page.evaluate(()=>window.locationMode='denied')
   await send(4)
   assert.equal('latitude' in (await queued())[3].payload,false)
   await page.evaluate(()=>window.offlineFixture=true)
   await page.locator('input[type="file"]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('fixture')})
   await send(5)
   assert.equal((await queued())[4].file,'fixture.png')
   assert.equal(await page.evaluate(()=>window.geoCalls),4)
   assert.equal(await page.locator('input[type="file"]').evaluate(el=>el.files.length),0)
   await page.evaluate(()=>window.failQueue=true)
   await message.fill('  Fixture incident  ')
   await tap(button);await expectCount(6)
   await status.filter({hasText:failed}).waitFor()
   assert.equal(await message.inputValue(),'  Fixture incident  ')
   assert.equal(await page.evaluate(()=>window.refreshed),5)
   const file=page.locator('input[type="file"]')
   await file.setInputFiles({name:'unavailable.png',mimeType:'image/png',buffer:Buffer.from('fixture')})
   const removeButton=page.getByRole('button',{name:remove,exact:true})
   await tap(removeButton)
   assert.equal(await file.evaluate(el=>el.files.length),0)
   assert.equal(await message.inputValue(),'  Fixture incident  ')
   assert.equal(await removeButton.count(),0)
   assert.equal((await queued()).length,6,'Removing a draft attachment must not submit the form')
   await page.evaluate(()=>{
    window.failQueue=false
    window.offlineFixture=false
    Object.defineProperty(navigator,'geolocation',{configurable:true,get(){throw Error('Location permission unavailable')}})
   })
   await send(7)
   assert.equal('latitude' in (await queued())[6].payload,false)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.evaluate(()=>{
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(ok){
     window.setTimeout(()=>ok({}),0)
    }}})
   })
   await send(8)
   assert.equal('latitude' in (await queued())[7].payload,false)
   await page.locator('select[name="event"]').selectOption('one')
   const workplaceOption=page.locator('select[name="workplace"]')
   await workplaceOption.selectOption('first')
   await message.fill('Fictional preserved draft')
   await file.setInputFiles({name:'selected.png',mimeType:'image/png',buffer:Buffer.from('fixture')})
   await page.evaluate(()=>window.removeFirstWorkplace())
   await workplaceOption.locator('option[value="first"]').waitFor({state:'attached'})
   await tap(button)
   await status.filter({hasText:staleCopy[locale]}).waitFor()
   assert.equal((await queued()).length,8)
   assert.equal(await message.inputValue(),'Fictional preserved draft')
   assert.equal(await file.evaluate(el=>el.files[0]?.name),'selected.png')
   await workplaceOption.selectOption('')
   await tap(button)
   await expectCount(9)
   await status.filter({hasText:saved}).waitFor()
   assert.equal('workplace_id' in (await queued())[8].payload,false)
   assert.equal((await queued())[8].file,'selected.png')
   assert.equal((await queued())[8].payload.message,'Fictional preserved draft')
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   await page.goto(origin+'/incidents#no-event')
   await page.reload()
   await button.waitFor()
   assert.equal(await button.isDisabled(),true)
   assert.ok(await page.locator('[role="status"]').textContent())
   assert.equal((await queued()).length,0)
   console.log(JSON.stringify({locale,mobile,locationCases:7,staleWorkplaceRecovered:true,queueFailureRetained:true,localOnly:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
