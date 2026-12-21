import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const stubs={
 'next/navigation':'export function useRouter(){return {refresh(){window.fixtureRefresh++}}}',
 'sonner':'export const toast={success(){}}',
 '@/components/crew/address-autocomplete':'import {createElement} from "react";export function AddressAutocomplete(props){return createElement("input",props)}',
 '@/lib/supabase/crew-client':`export function createClient(){
  return {rpc(name,args){const q={retry(){return q},abortSignal(){
   if(name==="upt_current_profile_completion")return Promise.resolve({data:[{required:false,completed:true}],error:null})
   window.fixtureWrites.push([name,args]);return Promise.resolve({data:null,error:null})
  }};return q}}
 }`,
}
const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ProfileForm} from './components/crew/profile-form'
  const {searchParams}=new URL(location.href)
  window.fixtureWrites=[];window.fixtureRefresh=0
  createRoot(document.querySelector('main')).render(<ProfileForm locale={searchParams.get('locale')} id="fixture-actor"
   initial={{full_name:"Fixture Name",home_address:"Fixture street",phone_number:"000-000-000",date_of_birth:"2000-01-03",
    national_register_number:"fixture",iban:"fixture",profile_photo_url:"fixture-existing-photo.png"}}
   preferredWorkplaceId={searchParams.get('preference')||"archived-post"}
   workplaceOptions={searchParams.has('empty')?[]:[{id:"fixture-first",name:"First post"},{id:"fixture-second",name:"Second post"}]}
   isAdminProfile={searchParams.has('admin')}/>)
 `},
 bundle:true,write:false,jsx:'automatic',
 plugins:[{name:'profile-workplace-fixture',setup(b){
  b.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'profile-fixture'}:undefined)
  b.onLoad({filter:/.*/,namespace:'profile-fixture'},({path})=>({contents:stubs[path],resolveDir:process.cwd(),loader:'js'}))
 }}],
})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const labels={
 nl:['Kies een werkplek','Vorige werkplek niet meer beschikbaar','Geen werkplekken beschikbaar','Opnieuw proberen'],
 en:['Choose a workplace','Previous workplace is no longer available','No workplaces available','Try again'],
 fr:['Choisissez un poste','Votre ancien poste n’est plus disponible','Aucun poste disponible','Réessayer'],
 de:['Arbeitsplatz auswählen','Dein bisheriger Arbeitsplatz ist nicht mehr verfügbar','Keine Arbeitsplätze verfügbar','Erneut versuchen'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[placeholder,changed,noOptions,retry]] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844}})
  try{
   await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
   const visit=async extras=>{await page.goto(base+'/?locale='+locale+extras);await page.locator('[data-own-profile-form]').waitFor()}
   const workplace=page.locator('select[name="preferred_workplace"]')
   const save=page.getByRole('button',{name:'PROFIEL OPSLAAN',exact:true})
   const name=page.locator('input[name=name]')
   const writes=()=>page.evaluate(()=>window.fixtureWrites)
   const click=locator=>mobile?locator.tap():locator.click()
   await visit('')
   assert.equal(await workplace.inputValue(),'','archived preference must not silently pick the first active workplace')
   assert.equal(await workplace.locator('option[value=""]').textContent(),placeholder)
   assert.ok((await page.locator('[data-profile-workplace-choice="missing"]').textContent()).includes(changed))
   await name.fill('Fixture updated name')
   await click(save)
   assert.deepEqual(await writes(),[],'an unrelated edit cannot replace the old preference')
   assert.equal(await name.inputValue(),'Fixture updated name')
   await workplace.selectOption('fixture-second')
   assert.equal(await page.locator('[data-profile-workplace-choice]').count(),0,'the warning clears once a replacement is selected')
   await click(save)
   await page.waitForFunction(()=>window.fixtureRefresh===1)
   const saved=await writes()
   assert.deepEqual(saved.map(([rpc])=>rpc),['upt_update_own_profile','upt_set_own_workplace_preference'])
   assert.deepEqual(saved[1][1],{p_workplace:'fixture-second'})
   assert.equal(saved[0][1].p_full_name,'Fixture updated name')

   await visit('&preference=fixture-second')
   assert.equal(await workplace.inputValue(),'fixture-second')
   assert.equal(await page.locator('[data-profile-workplace-choice]').count(),0)
   await visit('&empty=1')
   assert.equal(await save.isDisabled(),true)
   const alert=page.locator('[data-profile-workplace-choice="empty"]')
   assert.ok((await alert.textContent()).includes(noOptions))
   assert.equal(await alert.getByRole('link',{name:retry,exact:true}).getAttribute('href'),'')
   assert.deepEqual(await writes(),[])

   await visit('&empty=1&admin=1')
   assert.equal(await workplace.count(),0)
   assert.equal(await page.locator('[data-profile-workplace-choice]').count(),0)
   assert.equal(await save.isEnabled(),true)
   console.log('PASS profile does not select a replacement workplace without consent',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
