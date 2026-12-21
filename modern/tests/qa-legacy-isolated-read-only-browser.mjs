import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {copy} from '../src/shared/i18n.ts'
import {crewWorkspaceCopy} from '../src/shared/crew-workspace-copy.ts'
import {timekeepingCopy} from '../src/shared/timekeeping-copy.ts'
import {adminOverviewText} from '../src/shared/admin-overview-copy.ts'

const root=resolve(import.meta.dirname,'../..')
const tracked=[
 ...['crew','profile','timesheet-workspace','incident-report','operations','administration','responsible'].map(x=>'modern/src/screens/'+x+'.tsx'),
 ...['break-tracker','checkin-review','history-panel','administration-overview','data-ui'].map(x=>'modern/src/components/'+x+'.tsx'),
 'modern/src/lib/session.tsx','modern/src/lib/break-operations.ts',
]
const origin='http://127.0.0.1:39597',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'legacy-read-only-migration-screens',bundleUrl,tracked})
const id='10000000-0000-4000-8000-000000000001',event='10000000-0000-4000-8000-000000000002',shift='10000000-0000-4000-8000-000000000003'
const started='2026-01-03T11:00:00Z'
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 nodePaths:[resolve(root,'modern/node_modules')],alias:{'@':root,react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_MIGRATION_ALLOW_WRITES':'"false"','import.meta.env.VITE_MIGRATION_SCANNING_ENABLED':'"false"'},
 plugins:[{name:'no-network-legacy-staff-read-fixtures',setup(p){
  p.onResolve({filter:/(^|\/)supabase$/},()=>({path:'supabase',namespace:'synthetic'}))
  p.onLoad({filter:/.*/,namespace:'synthetic'},()=>({resolveDir:root,loader:'ts',contents:`
   const id='${id}',event='${event}',shift='${shift}',started='${started}';
   const identity={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fixture profile'};
   const tables={
    shifts:[{id:shift,event_id:event,role_name:'Fixture shift',scheduled_start:started,scheduled_end:started,status:'scheduled'}],
    work_sessions:[{id:shift,event_id:event,shift_id:shift,started_at:started,ended_at:started,status:'completed'}],
    responsible_assignments:[{id:shift,event_id:event,workplace_id:shift,user_id:id}],
    admin_financial_documents:[{id:shift,kind:'invoice',document_number:'Fixture invoice',currency:'EUR',gross_amount:12.50,status:'draft'}],
    workplaces:[{id:shift,event_id:event,name:'Fixture counter',description:'Fixture description',is_active:true,target_staff:2}],
   };
   const rpcs={
    upt_current_session_context:[identity],upt_my_portal_assignments:[],
    upt_own_profile_details:[{id,full_name:'Fixture profile',email:'qa@example.invalid'}],
    upt_current_profile_completion:[{required:false,completed:true}],upt_work_session_time_summary:[],
   };
   function request(key,data){
    const chain=new Proxy({then(resolve,reject){
     window.reads.push(key);
     const err=key===window.blockedTable;
     return Promise.resolve({data:err?null:data,error:err?{code:'FIXTURE_UNAVAILABLE'}:null}).then(resolve,reject);
    }},{get(obj,k){
     if(k in obj)return obj[k];
     if(['insert','upsert','update','delete'].includes(k))throw Error('fixture cannot write');
     return ()=>chain;
    }});
    return chain;
   }
   const db={auth:{
    getSession:async()=>({data:{session:window.anonymous?null:{user:{id}}},error:null}),
    onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
    signOut:async()=>({error:null}),
   },from(table){return request(table,tables[table]||[])},rpc(name){
    if(!Object.hasOwn(rpcs,name))throw Error('unexpected RPC '+name);
    if(name==='upt_work_session_time_summary')return request(name,[{
     work_session_id:shift,gross_seconds:5400,break_seconds:900,break_allowance_seconds:3600,
     regular_break_seconds:900,excess_break_seconds:0,break_balance_seconds:2700,
     net_payable_seconds:window.confirmedTime?5400:4500,active_break:false,
    }]);
    return request(name,rpcs[name]);
   }};
   export function supabase(){return db}
  `}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {MemoryRouter} from 'react-router-dom'
  import {SessionProvider,useSession} from './modern/src/lib/session'
  import Crew from './modern/src/screens/crew'
  import Profile from './modern/src/screens/profile'
  import IncidentReport from './modern/src/screens/incident-report'
  import Operations from './modern/src/screens/operations'
  import Administration from './modern/src/screens/administration'
  import Responsible from './modern/src/screens/responsible'
  const pages={crew:Crew,profile:Profile,incident:IncidentReport,operations:Operations,office:Administration,responsible:Responsible}
  function Helper(){
   const session=useSession()
   const Screen=pages[location.pathname.slice(1)]
   return <><output data-session={session.status}>{session.status}</output>{session.status==='ready'&&<Screen/>}</>
  }
  createRoot(document.querySelector('#mount')).render(<MemoryRouter><SessionProvider><Helper/></SessionProvider></MemoryRouter>);
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const localizedControls={
 nl:['Mijn materiaaluitleen','Verkoop','Verkooptransacties','CSV exporteren','Nieuwe incidenten zijn hier nog geblokkeerd.'],
 fr:['Mes emprunts de matériel','Ventes','Transactions de vente','Exporter en CSV','Il n’est pas encore possible de signaler un incident ici.'],
 en:['My borrowed equipment','Sales','Sales transactions','Export CSV','New incidents cannot yet be reported here.'],
 de:['Meine ausgeliehene Ausrüstung','Verkäufe','Verkaufstransaktionen','CSV exportieren','Neue Vorfälle können hier noch nicht gemeldet werden.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 const outcomes=await Promise.allSettled(['nl','fr','en','de'].map(async locale=>{
  const [borrowed,sales,salesHistory,csv,incidentHold]=localizedControls[locale]
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}">
      <meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
       localStorage.setItem('uptilldawn-modern-locale','${locale}');window.reads=[];window.anonymous=location.search==='?anonymous';
      </script><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    async function check(path,status,checks){
     await evidence?.start(page)
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     await page.locator('[data-session="'+status+'"]').waitFor({timeout:5000}).catch(async error=>{console.error({path,errors,unexpected,body:await page.locator('body').textContent()});throw error})
     await checks()
     assert.equal(page.url(),origin+path)
     assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
     await evidence?.finish(page)
    }
    const heading=name=>page.getByRole('heading',{name,exact:true}).waitFor({timeout:5000})
    const button=name=>{const el=page.getByRole('button',{name,exact:true});return mobile?el.tap():el.click()}
    await check('/profile?anonymous','anonymous',async()=>{
     assert.equal(await page.getByRole('heading').count(),0)
     assert.deepEqual(await page.evaluate(()=>window.reads),[])
    })
    await check('/profile','ready',async()=>{
     await heading('Fixture profile')
     assert.equal(await page.locator('form').count(),0)
     await page.evaluate(()=>window.blockedTable='upt_own_profile_details')
     await button(copy(locale).refresh)
     await page.getByRole('alert').waitFor({timeout:5000})
     assert.equal(await page.getByRole('heading',{name:'Fixture profile'}).count(),0)
     await page.evaluate(()=>window.blockedTable='')
     await button(copy(locale).refresh)
     await heading('Fixture profile')
    })
    await check('/crew','ready',async()=>{
     await page.getByText('Fixture shift',{exact:true}).waitFor({timeout:5000})
     await button(crewWorkspaceCopy(locale).hours);await heading(timekeepingCopy(locale).breakTitle)
     const summary=page.locator('section.card').filter({has:page.getByRole('heading',{name:timekeepingCopy(locale).breakTitle,exact:true})}).last()
     await summary.getByRole('alert').waitFor({timeout:5000})
     assert.equal(await summary.locator('dl').count(),0,'contradictory time must not be presented as confirmed')
     assert.equal(await page.evaluate(()=>window.reads.filter(key=>key==='upt_work_session_time_summary').length),1)
     await page.evaluate(()=>window.confirmedTime=true)
     const refresh=summary.getByRole('button',{name:timekeepingCopy(locale).breakRefresh,exact:true})
     await (mobile?refresh.tap():refresh.click())
     await heading(timekeepingCopy(locale).summary)
     const net=summary.getByText(timekeepingCopy(locale).net,{exact:true})
     assert.equal(await net.locator('xpath=following-sibling::dd[1]').innerText(),locale==='nl'?'1u 30m':'1h 30m')
     assert.equal(await summary.getByRole('alert').count(),0)
     assert.equal(await page.evaluate(()=>window.reads.filter(key=>key==='upt_work_session_time_summary').length),2)
     await button(crewWorkspaceCopy(locale).timesheets);await heading('Mijn uren indienen')
     await button(crewWorkspaceCopy(locale).equipment);await heading(borrowed)
     assert.equal(await page.getByRole('button',{name:'Timesheet indienen',exact:true}).count(),0)
    })
    await check('/operations','ready',async()=>{
     await page.getByText('Fixture counter',{exact:true}).waitFor({timeout:5000})
     await button(sales);await heading(salesHistory)
     assert.equal(await page.getByRole('button',{name:csv,exact:true}).isDisabled(),true)
    })
    await check('/responsible','ready',async()=>{
     await heading('Diensten per werkpost')
     const select=page.getByRole('combobox',{name:'Evenement',exact:true})
     assert.equal(await select.inputValue(),event)
     await page.locator('main, #mount').first().getByRole('heading',{level:3,name:timekeepingCopy(locale).pendingOut,exact:true}).waitFor({timeout:5000})
    })
    await check('/incident','ready',async()=>{
     await page.getByText(incidentHold,{exact:true}).waitFor({timeout:5000})
     assert.equal(await page.locator('form').count(),0)
    })
    await check('/office','ready',async()=>{
     const overview=adminOverviewText(locale)
     await page.getByRole('region',{name:overview.heading}).waitFor({timeout:5000})
     await button('Documenten')
     await page.getByText('Fixture invoice',{exact:true}).waitFor({timeout:5000})
     assert.equal(await page.getByRole('button',{name:csv,exact:true}).isEnabled(),true)
    })
    console.log('PASS isolated legacy migration controls with writes disabled',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason
 evidence?.write()
}finally{await browser.close()}
