import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const shift={id:'fixture-shift',workplaceId:'fixture-bar',userId:'fixture-staff',roleName:'Teamleider bar',shiftKind:'event',
 scheduledStart:'2034-01-02T18:00:00Z',scheduledEnd:'2034-01-02T20:00:00Z',status:'scheduled',responseStatus:'pending',responseReason:'Fixture reason retained',overlapAllowed:false}
const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:
   "import {createRoot} from 'react-dom/client';import {WorkplaceShiftPlanner} from './components/crew/workplace-shift-planner';"+
   "const row="+JSON.stringify(shift)+";const query=new URLSearchParams(location.search);"+
   "window.fixtureWrites=[];document.documentElement.lang=query.get('locale');"+
   "createRoot(document.querySelector('main')).render(<WorkplaceShiftPlanner workplaceId={row.workplaceId} eventId='fixture-event' isAdmin={!query.has('own')} currentUserId={query.has('own')?row.userId:'fixture-admin'} requestNow={query.get('now')||'2034-01-02T17:00:00Z'}"+
   " workplaceName={query.get('workplace')||'Bar'} people={[]} shifts={[{...row,roleName:query.get('role')||row.roleName,responseStatus:query.get('response')||row.responseStatus,confirmedAt:query.has('confirmed')?'2034-01-02T17:10:00Z':undefined,status:query.get('status')||row.status}]} locale={query.get('locale')}"+
   " replacementCandidatesByShift={query.has('candidate')?new Map([[row.id,[{userId:'fixture-cover',fullName:'Fixture cover'}]]]):new Map()} swapCandidatesByShift={new Map()} openRequestShiftIds={query.has('openRequest')?[row.id]:[]}/>);"},
 bundle:true,jsx:'automatic',write:false,
 plugins:[{name:'local-workplace-edit',setup(b){
  b.onResolve({filter:/^@\/lib\/actions\/uptilldawn$/},({path})=>({path,namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path.endsWith('uptilldawn')
   ? 'export async function updateShift(data){window.fixtureWrites.push(Object.fromEntries(data));return {saved:true}};'+
     ['assignAvailableCrewShift','cancelShift','confirmShift','declineShift','reassignShift','cancelShiftChange','claimOpenShift','decideShiftChange',
      'requestShiftReplacement','requestShiftSwap','respondShiftChange','createDriverTransportTask'].map(name=>'export const '+name+'=()=>{throw Error("unexpected fixture change")}').join(';')
   :'export const DriverTransportForm=()=>null'}))
 }}],
})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const labels={nl:'DIENST OPSLAAN',en:'SAVE SHIFT',fr:'ENREGISTRER LE SERVICE',de:'SCHICHT SPEICHERN'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,label] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844},timezoneId:'Europe/Brussels'})
  try{
   await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
   const click=locator=>mobile?locator.tap():locator.click()
   const open=async(extra={})=>{
    await page.goto(base+'/?'+new URLSearchParams({locale,...extra}))
    await click(page.getByText('Dienst bewerken',{exact:true}))
    return page.getByRole('button',{name:label,exact:true})
   }
   const save=await open()
   await page.locator('select[name=shift_kind]').selectOption('setup')
   await click(save)
   await page.waitForFunction(()=>window.fixtureWrites.length===1)
   const written=await page.evaluate(()=>window.fixtureWrites[0])
   assert.deepEqual([written.shift_id,written.role_name,written.shift_kind],[shift.id,shift.roleName,'setup'])
   const role=page.locator('select[name=role_name]')
   await role.selectOption('Toog')
   await click(save)
   await page.waitForFunction(()=>window.fixtureWrites.length===2)
   assert.equal(await page.evaluate(()=>window.fixtureWrites[1].role_name),'Toog')
   await open({role:'Toog'})
   assert.equal(await role.inputValue(),'Toog')
   assert.equal(await role.locator('option[value=Toog]').count(),1)
   await open({workplace:'Merch'})
   assert.equal(await page.locator('input[name=role_name]').inputValue(),shift.roleName)
   console.log('PASS unrelated shift edit preserves stored role and still allows explicit change',locale,mobile?'mobile':'desktop')
   const state=async(now,options={})=>{
    await page.goto(base+'/?'+new URLSearchParams({locale,own:'1',now,...options}))
    await page.getByText('Planning & diensten',{exact:true}).waitFor()
    return {
     confirm:await page.getByRole('button',{name:'SHIFT BEVESTIGEN',exact:true}).count(),
     decline:await page.getByText('Ik kan deze dienst niet uitvoeren',{exact:true}).count(),
     reconfirm:await page.getByRole('button',{name:'ALSNOCH BEVESTIGEN',exact:true}).count(),
     reason:await page.getByText('Fixture reason retained',{exact:true}).count(),
    }
   }
   assert.deepEqual(await state('2034-01-02T17:59:59.999999Z'),{confirm:1,decline:1,reconfirm:0,reason:0})
   assert.deepEqual(await state('2034-01-02T18:00:00Z'),{confirm:1,decline:0,reconfirm:0,reason:0})
   assert.deepEqual(await state('2034-01-02T20:00:00Z'),{confirm:1,decline:0,reconfirm:0,reason:0})
   assert.deepEqual(await state('2034-01-02T20:00:00.000001Z'),{confirm:0,decline:0,reconfirm:0,reason:0})
   assert.deepEqual(await state('2034-01-02T17:00:00Z',{response:'declined'}),{confirm:0,decline:0,reconfirm:1,reason:1})
   assert.deepEqual(await state('2034-01-02T21:00:00Z',{response:'declined'}),{confirm:0,decline:0,reconfirm:0,reason:1})
   assert.deepEqual(await state('2034-01-02T17:00:00Z',{status:'cancelled'}),{confirm:0,decline:0,reconfirm:0,reason:0})
   await state('2034-01-02T21:00:00Z',{response:'accepted',confirmed:'1'})
   assert.equal(await page.getByText('SHIFT BEVESTIGD',{exact:true}).count(),1)
   await state('2034-01-02T17:00:00Z',{candidate:'1'})
   assert.equal(await page.locator('select[name=replacement_user_id]').count(),1)
   await state('2034-01-02T18:00:00Z',{candidate:'1'})
   assert.equal(await page.locator('select[name=replacement_user_id]').count(),0)
   const openCopy={nl:'Er staat al een wijzigingsaanvraag open voor deze dienst.',en:'A change request is already open for this shift.',
    fr:'Une demande de modification est déjà ouverte pour ce service.',de:'Für diesen Dienst liegt bereits eine Änderungsanfrage vor.'}
   await state('2034-01-02T18:00:00Z',{candidate:'1',openRequest:'1'})
   assert.equal(await page.getByText(openCopy[locale],{exact:true}).count(),1)
   assert.equal(await page.locator('select[name=replacement_user_id]').count(),0)
   console.log('PASS exact shift acknowledgement, decline and historical controls',locale,mobile?'mobile':'desktop')
   const driverLabel={nl:'Driver-rit toevoegen',en:'Add driver trip',fr:'Ajouter un trajet chauffeur',de:'Fahrerfahrt hinzufügen'}[locale]
   for(const [parameters,visible] of [
    [{workplace:'DRIVER',response:'accepted'},true], [{workplace:'Driver'},true],
    [{workplace:'Driver support'},false], [{workplace:'Non-driver'},false],
    [{workplace:'Driver',response:'declined'},false], [{workplace:'Driver',status:'cancelled'},false],
   ]){
    await page.goto(base+'/?'+new URLSearchParams({locale,...parameters}))
    await page.getByText('Planning & diensten',{exact:true}).waitFor()
    if(visible)await page.getByText(driverLabel,{exact:true}).waitFor({timeout:3000})
    else assert.equal(await page.locator('form input[name=shift_id]').and(page.locator('form:has(select[name=direction]) input')).count(),0)
   }
   console.log('PASS correct Driver workplace and eligible response',locale,mobile?'mobile':'desktop')

  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
