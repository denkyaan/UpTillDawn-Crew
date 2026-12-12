import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'

const {outputFiles}=await build({
 stdin:{sourcefile:'god-incident-selection-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GodStudio} from './components/god-mode/god-studio'
  createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},
 define:{'process.env.NEXT_PUBLIC_SUPABASE_URL':'"http://127.0.0.1:54321"','process.env.NODE_ENV':'"development"'},
 bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
 plugins:[{name:'isolate-unrelated-maker-panels',setup(builder){
  const paths=/^(next\/dynamic|\.\/(god-mode-editor|god-visual-builder|god-automation-builder|god-data-editor|maker-overview|code-editor))$/
  builder.onResolve({filter:paths},args=>({path:args.path,namespace:'unused-panel'}))
  builder.onLoad({filter:/.*/,namespace:'unused-panel'},args=>({contents:args.path==='next/dynamic'?'export default ()=>()=>null':'export default function Placeholder(){return null}; export {Placeholder as GodModeEditor, Placeholder as GodVisualBuilder, Placeholder as GodAutomationBuilder, Placeholder as GodDataEditor, Placeholder as GodSqlEditor, Placeholder as MakerOverview, Placeholder as MakerLogs};',loader:'js'}))
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const id='40f46f8d-fa4f-4cab-bd35-ddc611a1d942', mainId='085269d9-ea47-4be6-a27b-980501b70d32'
const before=process.env.UPT_MAKER_REPORT_BEFORE==='1',requests=[]
const report=(reportId)=>({id:reportId,route:'/fixture',error_name:'Fictieve fout',error_message:'synthetic only',
 status:'needs_maker',reported_count:1,last_reported_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z'})
const prodUrl='https://crew.uptilldawn.workers.dev/god-mode'
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 const json=(value,code=200)=>{res.statusCode=code;res.setHeader('content-type','application/json');return res.end(JSON.stringify(value))}
 if(url.pathname==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 if(url.pathname.startsWith('/api/'))requests.push([req.method,url.pathname,url.searchParams.get('environment')])
 if(url.pathname==='/api/god/sql')return json({connected:false})
 if(url.pathname==='/api/god/source')return json({head:'a'.repeat(40),files:[],connected:true,credentialStored:true,managedReadStatus:'not-configured'})
 if(url.pathname==='/api/god/error-reports')return json({reports:[]})
 if(url.pathname==='/api/god/logs'){
  const environment=url.searchParams.get('environment')
  return json({environment,logs:{errors:[report(environment==='main'?mainId:id)],recovery:[],audit:[]}})
 }
 if(['/api/god/platform-logs','/api/god/cloudflare-logs'].includes(url.pathname))return json({environment:url.searchParams.get('environment'),logs:[]})
 if(url.pathname.startsWith('/api/'))return json({error:'unexpected fixture route'},404)
 const locale=['nl','en','fr','de'].includes(url.searchParams.get('locale'))?url.searchParams.get('locale'):'nl'
 res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.process={env:{}}</script><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const labels={
 nl:['Productie · live','AI & herstel','Systeemlogs','Onderzoek met AI','Foutrapport openen in Productie'],
 fr:['Production · réel','IA & réparation','Journaux système','Analyser avec IA','Ouvrir le signalement en production'],
 en:['Production · live','AI & recovery','System logs','Diagnose with AI','Open incident in Production'],
 de:['Produktion · Live','KI & Reparatur','Systemprotokolle','Mit KI analysieren','Fehlerbericht in Produktion öffnen'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[production,recovery,logs,diagnose,open]] of Object.entries(labels))for(const mobile of [false,true]){
  if(before&&(locale!=='nl'||mobile))continue
  requests.length=0
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  const blocked=[]
  try{
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(blocked.push(r.request().url()),r.abort()))
   page.setDefaultTimeout(7500)
   const tap=target=>mobile?target.tap():target.click()
   await page.goto(origin+'/?locale='+locale)
   await tap(page.getByRole('button',{name:production,exact:true}))
   await tap(page.getByRole('button',{name:recovery,exact:true}))
   const openLogs=()=>mobile?page.getByRole('combobox',{name:recovery}).selectOption('logs'):tap(page.getByRole('button',{name:logs,exact:true}))
   await openLogs()
   if(before)await tap(page.getByRole('button',{name:diagnose,exact:true}))
   else assert.equal(await page.getByRole('button',{name:diagnose,exact:true}).count(),0)
   const link=before?page.locator('section a[href="'+prodUrl+'"]'):page.getByRole('link',{name:open,exact:true})
   await link.waitFor()
   assert.equal(await link.getAttribute('href'),prodUrl+(before?'':'?error-report='+id))
   if(!before){
    await tap(page.getByRole('button',{name:locale==='de'?'Main · Test':'Main · test',exact:true}))
    await tap(page.getByRole('button',{name:recovery,exact:true}))
    await openLogs()
    await tap(page.getByRole('button',{name:diagnose,exact:true}))
    await page.getByText('Foutrapport gekoppeld: '+mainId.slice(0,8),{exact:true}).waitFor()
    assert.equal(await page.getByRole('link',{name:open,exact:true}).count(),0)
   }
   assert.ok(requests.some(([method,path,env])=>method==='GET'&&path==='/api/god/logs'&&env==='production'))
   assert.ok(requests.every(([method])=>method==='GET'))
   assert.deepEqual(blocked,[])
   if(before)console.log('Reproduced production log diagnosis dropping the exact incident when offering its environment link')
   else console.log('PASS production log diagnosis retains exact incident without starting AI or visiting Production',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
