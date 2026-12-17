import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39594',bundleUrl=origin+'/bundle.js'
const evidencePlan=browserEvidencePlan({root,fixture:'localized-shift-change',
 tracked:['components/crew/shift-change-controls.tsx'],bundleUrl})
const actions=['cancelShiftChange','claimOpenShift','decideShiftChange','requestShiftReplacement','requestShiftSwap','respondShiftChange']
const stubs=actions.map(name=>`export async function ${name}(fd){window.sent.push([${JSON.stringify(name)},Object.fromEntries(fd)]);if(window.actionFailure&&fd.get("request_id")==="pending")throw Error("fixture unavailable")}`).join('\n')
const {outputFiles}=await build({...evidencePlan.buildOptions,bundle:true,write:false,absWorkingDir:root,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {ShiftChangeCenter,OwnShiftChangeControls} from './components/crew/shift-change-controls'
 const locale=document.documentElement.lang
 const base={id:'pending',type:'swap',shiftId:'shift',targetShiftId:'other-shift',requesterId:'owner',requesterName:'Fixture owner',
 replacementUserId:'colleague',replacementName:'Fixture colleague',status:'pending',replacementResponse:'pending',reason:'Fixture reason',
 decisionReason:null,sourceScheduledStart:'2026-12-19T20:30:00Z',sourceScheduledEnd:'2026-12-19T23:30:00Z',
 sourceRoleName:'Bar',sourceWorkplaceName:'North Bar',targetScheduledStart:'2026-12-20T01:00:00Z',targetScheduledEnd:null,
 targetRoleName:'Bar',targetWorkplaceName:null,isStale:false}
 const closed=['approved','rejected','cancelled'].map(status=>({...base,status,id:status,decisionReason:'Fixture decision'}))
 const pending=[base,{...base,id:'stale',isStale:true,type:'replacement'},{...base,id:'ready',replacementUserId:'owner',replacementName:'Fixture owner',replacementResponse:'accepted',type:'claim-open-shift'},
 {...base,id:'wrong-claimant',type:'claim-open-shift',replacementResponse:'accepted'}]
 const open=[{shiftId:'claim',eventName:'Festival',workplaceName:'North Bar',roleName:'Bar',shiftKind:'event',
 scheduledStart:base.sourceScheduledStart,scheduledEnd:base.sourceScheduledEnd}]
 const replacement=[{userId:'colleague',fullName:'Fixture colleague'}]
 const swap=[{targetShiftId:'other-shift',userId:'colleague',fullName:'Fixture colleague',workplaceName:'North Bar',
 roleName:'Bar',scheduledStart:base.sourceScheduledStart,scheduledEnd:base.sourceScheduledEnd}]
 window.sent=[]
 createRoot(document.querySelector('main')).render(<>
 <div id="crew"><ShiftChangeCenter locale={locale} userId="colleague" isAdmin={false} requests={[...pending,...closed]} claimableShifts={open}/></div>
 <div id="decliner"><ShiftChangeCenter locale={locale} userId="colleague" isAdmin={false} requests={[{...base,id:"other-pending"}]} claimableShifts={[]}/></div>
 <div id="owner"><ShiftChangeCenter locale={locale} userId="owner" isAdmin={false} requests={[base]} claimableShifts={[]}/></div>
 <div id="admin"><ShiftChangeCenter locale={locale} userId="admin" isAdmin requests={pending} claimableShifts={open}/></div>
 <div id="own"><OwnShiftChangeControls locale={locale} shiftId="shift" replacementCandidates={replacement} swapCandidates={swap} hasOpenRequest={false}/></div>
 <div id="already"><OwnShiftChangeControls locale={locale} shiftId="shift" replacementCandidates={[]} swapCandidates={[]} hasOpenRequest/></div>
 <div id="empty"><ShiftChangeCenter locale={locale} userId="colleague" isAdmin={false} requests={[]} claimableShifts={[]}/><OwnShiftChangeControls locale={locale} shiftId="other" replacementCandidates={[]} swapCandidates={[]} hasOpenRequest={false}/></div>
 </>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'shift-form-transport-stub',setup(plugin){
  plugin.onResolve({filter:/^@\/lib\/actions\/uptilldawn$/},()=>({path:'actions',namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:stubs}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const labels={
 en:['Shift changes','ACCEPT','DECLINE','APPROVE','REJECT','CANCEL REQUEST','CLAIM SHIFT','REQUEST COVER','REQUEST THIS SWAP','Colleague','Reason for cover','Reason for swap','Reason for rejection','Reason for claiming','en-GB'],
 nl:['Shiftwijzigingen','ACCEPTEREN','WEIGEREN','GOEDKEUREN','AFWIJZEN','AANVRAAG ANNULEREN','DIENST CLAIMEN','VERVANGING AANVRAGEN','DEZE RUIL AANVRAGEN','Collega','Reden voor vervanging','Reden voor de ruil','Reden voor afwijzing','Reden om deze dienst te claimen','nl-BE'],
 fr:['Modifications de service','ACCEPTER','REFUSER','APPROUVER','REJETER','ANNULER LA DEMANDE','DEMANDER CE SERVICE','DEMANDER UN REMPLACEMENT','DEMANDER CET ÉCHANGE','Collègue','Motif du remplacement','Motif de l’échange','Motif du rejet','Motif de la demande de service','fr-BE'],
 de:['Dienständerungen','ANNEHMEN','ABLEHNEN','GENEHMIGEN','ZURÜCKWEISEN','ANFRAGE STORNIEREN','DIENST BEANTRAGEN','VERTRETUNG ANFRAGEN','DIESEN TAUSCH ANFRAGEN','Kollege oder Kollegin','Grund für die Vertretung','Grund für den Tausch','Grund für die Zurückweisung','Grund für die Dienstanfrage','de-DE'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,copy] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,timezoneId:mobile?'America/New_York':'UTC',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(4500)
   await page.route('**/*',route=>{
    const url=route.request().url()
    if(url===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url===origin+'/workplaces')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(origin+'/workplaces')
   const [crew,decliner,owner,admin,own,already,empty]=['crew','decliner','owner','admin','own','already','empty'].map(id=>page.locator('#'+id))
   const click=control=>mobile?control.tap():control.click()
   const button=(area,index)=>area.getByRole('button',{name:copy[index],exact:true})
   await crew.getByRole('heading',{name:copy[0],exact:true}).waitFor()
   const date=await page.evaluate(l=>new Intl.DateTimeFormat(l,{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Brussels'}).format(new Date('2026-12-19T20:30:00Z')),copy[14])
   assert.match(date,/21:30:00/)
   assert.ok((await crew.innerText()).includes(date))
   assert.equal(await empty.locator('*').count(),0)
   assert.equal(await already.locator('form').count(),0)
   assert.equal(await button(crew,1).count(),1,'only the nominee on an actionable request can accept')
   assert.equal(await button(crew,3).count(),0)
   assert.equal(await button(admin,1).count(),0)
   assert.equal(await button(admin,6).count(),0)
   const approvals=button(admin,3)
   assert.equal(await approvals.count(),4)
   assert.equal(await approvals.nth(0).isDisabled(),true)
   assert.equal(await approvals.nth(1).isDisabled(),true)
   assert.equal(await approvals.nth(2).isEnabled(),true)
   assert.equal(await approvals.nth(3).isDisabled(),true)
   await click(button(crew,1))
   assert.equal(await button(crew,2).isDisabled(),true,'confirmed accept locks competing response until refresh')
   for(const action of [button(decliner,2),button(owner,5),approvals.nth(2)])await click(action)
   const reject=admin.locator('form').filter({has:button(page,4)}).first()
   await reject.getByLabel(copy[12],{exact:true}).fill('Fixture rejection')
   await page.evaluate(()=>{window.actionFailure=true})
   await click(button(reject,4))
   const warning={nl:'Aanvraag niet bevestigd.',en:'Request unconfirmed.',fr:'Demande non confirmée.',de:'Anfrage nicht bestätigt.'}
   await reject.getByRole('alert').filter({hasText:warning[locale]}).waitFor()
   assert.equal(await reject.getByLabel(copy[12],{exact:true}).inputValue(),'Fixture rejection')
   assert.equal(await button(reject,4).isDisabled(),true)
   assert.equal(page.url(),origin+'/workplaces')
   await page.evaluate(()=>{window.actionFailure=false})
   await click(crew.locator('summary').first())
   assert.ok(await crew.getByLabel(copy[13],{exact:true}).inputValue())
   await click(button(crew,6))
   await click(own.locator('summary'))
   await own.getByLabel(copy[9],{exact:true}).selectOption('colleague')
   await own.getByLabel(copy[10],{exact:true}).fill('Fixture cover')
   await click(button(own,7))
   await own.getByLabel(copy[11],{exact:true}).fill('Fixture swap')
   await click(button(own,8))
   await page.waitForFunction(()=>window.sent.length===8)
   const sent=await page.evaluate(()=>window.sent)
   assert.deepEqual(sent.slice(0,5),[
    ['respondShiftChange',{request_id:'pending',response:'accepted'}],
    ['respondShiftChange',{request_id:'other-pending',response:'declined'}],
    ['cancelShiftChange',{request_id:'pending'}],
    ['decideShiftChange',{request_id:'ready',decision:'approved'}],
    ['decideShiftChange',{request_id:'pending',decision:'rejected',reason:'Fixture rejection'}],
   ])
   assert.equal(sent[5][0],'claimOpenShift')
   assert.equal(sent[5][1].shift_id,'claim')
   assert.ok(sent[5][1].reason)
   assert.deepEqual(sent.slice(6),[
    ['requestShiftReplacement',{shift_id:'shift',replacement_user_id:'colleague',reason:'Fixture cover'}],
    ['requestShiftSwap',{shift_id:'shift',target_shift_id:'other-shift',replacement_user_id:'colleague',reason:'Fixture swap'}],
   ])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,actions:8,roleVisibility:true,localizedDate:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
