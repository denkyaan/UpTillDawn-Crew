import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {makerObservabilityResponse} from '../modern/src/api/native-maker-observability.ts'

const scopeOnly=process.env.UPT_GOD_LOG_SCOPE_ONLY==='1'
const fixtureEnv={SUPABASE_URL:'https://npbjrtiolqperdgljnhi.supabase.co',
 CLOUDFLARE_OBSERVABILITY_CONFIG:JSON.stringify({accountId:'a'.repeat(32),token:'fixture-no-provider-token'})}
const requestsToAdapter=[]
const previousFetch=globalThis.fetch
if(scopeOnly)globalThis.fetch=async (url,options)=>{
 const host=new URL(url)
 assert.equal(host.origin,'https://api.cloudflare.com')
 const input=JSON.parse(options.body),worker=input.parameters.filters[0].value
 assert.equal(worker,'uptilldawn-main')
 requestsToAdapter.push(worker)
 const event=(message,service,script)=>({timestamp:Date.parse('2026-01-02T03:04:05.001Z'),
  $metadata:{service,message},$workers:{scriptName:script}})
 return Response.json({success:true,result:{events:{events:stage==='scope-mixed'?[
  event('Fictieve bevestigde Cloudflare-regel',worker,worker),
  event('Fictieve onduidelijke herkomst',worker,'archived-fixture'),
 ]:[event('Fictieve onduidelijke herkomst',worker,'archived-fixture')]}}})
}
const signedFixture={rpc:async name=>{assert.equal(name,'upt_god_session_valid');return {data:true,error:null}}}


const {outputFiles}=await build({
 stdin:{contents:`
  import {createRoot} from 'react-dom/client'
  import {MakerLogs} from './components/god-mode/maker-logs'
  createRoot(document.querySelector('main')).render(<MakerLogs environment="main" onDiagnose={()=>{}}/>)
 `,loader:'tsx',sourcefile:'maker-observability-browser.tsx',resolveDir:process.cwd()},
 bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
 define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'resolve-original-app-alias',setup(builder){
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles[0].contents
let stage='timeout',requests=[]
const stored={errors:[],recovery:[],audit:[]}
const sample=(message)=>({timestamp:'2026-01-02T03:04:05Z',source:'Fictieve bron',message})
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/fixture.js'){res.setHeader('content-type','application/javascript');return res.end(bundle)}
 if(url.pathname.startsWith('/api/')){
  requests.push([req.method,url.pathname,url.searchParams.get('environment')])
  const send=body=>{res.setHeader('content-type','application/json');return res.end(JSON.stringify(body))}
  if(url.pathname==='/api/god/logs'){
   if(stage==='timeout')return
   return send({environment:'main',logs:stored})
  }
  if(url.pathname==='/api/god/platform-logs')
   return send({environment:'main',logs:stage==='empty'?[]:[
    {...sample('Bevestigde fictieve Supabase-regel'),timestamp:'2026-01-02T03:04:05.000001Z'},
    {...sample('Latere fictieve Supabase-regel'),timestamp:'2026-01-02T03:04:05.000002Z'},
   ]})
  if(scopeOnly&&url.pathname==='/api/god/cloudflare-logs'){
   const response=await makerObservabilityResponse(signedFixture,new Request(url),'uptilldawn-god-session=fixture',fixtureEnv,url.pathname)
   res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(await response.text())
  }
  if(url.pathname==='/api/god/cloudflare-logs')
   return send(stage==='timeout'?{environment:'main',logs:{error:'Fictieve ongeldige JSON'}}:
    stage==='different'?{environment:'production',logs:[sample('Verkeerde omgeving mag nooit zichtbaar zijn')]}:
     stage==='contradictory'?{environment:'main',logs:[],error:'Unconfirmed fixture'}:
    stage==='impossible'?{environment:'main',logs:[{...sample('Invalid calendar log'),timestamp:'2026-02-29T10:00:00Z'}]}:
     {environment:'main',logs:[]})
  res.writeHead(404);return res.end()
 }
 const locale=['nl','fr','en','de'].includes(url.searchParams.get('locale'))?url.searchParams.get('locale'):'nl'
 res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const words={
 nl:['Vernieuwen','Cloudflare-runtime-logs niet beschikbaar','Geen registraties gevonden voor dit filter.'],
 fr:['Actualiser','Journaux d’exécution Cloudflare indisponibles','Aucun résultat pour ce filtre.'],
 en:['Refresh','Cloudflare runtime logs unavailable','No entries match this filter.'],
 de:['Aktualisieren','Cloudflare-Laufzeitprotokolle nicht verfügbar','Keine passenden Einträge.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[refresh,cloudUnavailable,empty]] of Object.entries(words))for(const mobile of [false,true]){
  stage=scopeOnly?'scope-mixed':'timeout';requests=[]
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  try{
   page.setDefaultTimeout(5000)
   await page.addInitScript((legacy)=>{
    const realTimeout=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...rest)=>realTimeout(fn,ms===25_000?400:ms,...rest)
    if(legacy){
     Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
     Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
    }
   },mobile)
   await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
   const action=page.getByRole('button',{name:refresh,exact:true})
   const button=label=>page.getByRole('button',{name:new RegExp('^'+label)})
   const tap=target=>mobile?target.tap():target.click()
   if(scopeOnly){
    await tap(button('Cloudflare Worker|^Worker Cloudflare'))
    await page.getByText('Fictieve bevestigde Cloudflare-regel',{exact:true}).waitFor()
    assert.equal(await page.getByText('Fictieve onduidelijke herkomst',{exact:true}).count(),0)
    stage='scope-conflict'
    await tap(action)
    await page.getByText(cloudUnavailable,{exact:false}).waitFor()
    assert.equal(await page.getByText('Fictieve onduidelijke herkomst',{exact:true}).count(),0)
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    assert.deepEqual(requests.map(([method,path])=>[method,path]).sort(),[
     ['GET','/api/god/logs'],['GET','/api/god/platform-logs'],...Array(2).fill(['GET','/api/god/cloudflare-logs']),
    ].sort())
    console.log('PASS Maker log source must be confirmed before showing runtime entries',locale,mobile?'mobile':'desktop')
    continue
   }
   await page.getByText('Bevestigde fictieve Supabase-regel',{exact:true}).waitFor()
   const order=await page.locator('article').allTextContents()
   assert.match(order[0],/Latere fictieve Supabase-regel/)
   assert.match(order[1],/Bevestigde fictieve Supabase-regel/)
   await page.getByRole('alert').waitFor()
   await page.getByText(cloudUnavailable,{exact:false}).waitFor()
   await tap(button('Cloudflare Worker|^Worker Cloudflare'))
   assert.equal(await page.getByText(empty,{exact:true}).count(),0)
   assert.equal(await page.getByText('Bevestigde fictieve Supabase-regel',{exact:true}).count(),0)
   assert.deepEqual(requests.map(([method])=>method),['GET','GET','GET'])
   stage='different'
   await tap(action)
   await action.and(page.locator('button:not([disabled])')).waitFor()
   await page.getByText(cloudUnavailable,{exact:false}).waitFor()
   assert.equal(await page.getByText('Verkeerde omgeving mag nooit zichtbaar zijn',{exact:true}).count(),0)
   assert.equal(await page.getByText(empty,{exact:true}).count(),0)
   stage='contradictory'
   await tap(action)
   await action.and(page.locator('button:not([disabled])')).waitFor()
   await page.getByText(cloudUnavailable,{exact:false}).waitFor()
   assert.equal(await page.getByText(empty,{exact:true}).count(),0)
   stage='impossible'
   await tap(action)
   await action.and(page.locator('button:not([disabled])')).waitFor()
   await page.getByText(cloudUnavailable,{exact:false}).waitFor({timeout:2000})
   assert.equal(await page.getByText('Invalid calendar log',{exact:true}).count(),0)
   stage='empty'
   await tap(action)
   await page.getByText(empty,{exact:true}).waitFor()
   assert.equal(await page.getByText(cloudUnavailable,{exact:false}).count(),0)
   assert.deepEqual(requests.map(([,path])=>path).sort(),[
    '/api/god/logs','/api/god/platform-logs',...Array(5).fill('/api/god/cloudflare-logs'),
   ].sort(),'refreshing Cloudflare must not reissue reads against the other two sources')
   assert.ok(requests.every(([method,path,environment])=>method==='GET'&&environment==='main'&&
    ['/api/god/logs','/api/god/platform-logs','/api/god/cloudflare-logs'].includes(path)))
   console.log('PASS Maker logs: timeout, independent sources, wrong environment, confirmed empty and retry',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{globalThis.fetch=previousFetch;await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
