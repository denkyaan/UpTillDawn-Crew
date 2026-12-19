import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'

const {outputFiles}=await build({
 stdin:{sourcefile:'god-studio-browser-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GodStudio} from './components/god-mode/god-studio'
  createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},
 define:{'process.env.NEXT_PUBLIC_SUPABASE_URL':'"http://127.0.0.1:54321"','process.env.NODE_ENV':'"development"'},
 bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
 plugins:[{name:'mock-unrelated-maker-panels',setup(builder){
  const paths=/^(next\/dynamic|\.\/(god-mode-editor|god-visual-builder|god-automation-builder|god-data-editor|maker-overview|maker-logs|code-editor))$/
  builder.onResolve({filter:paths},args=>({path:args.path,namespace:'unused-panel'}))
  builder.onLoad({filter:/.*/,namespace:'unused-panel'},args=>({contents:args.path==='next/dynamic'?`import {createElement} from 'react'; export default ()=>({value,onChange,readOnly})=>createElement('textarea',{'aria-label':'Fixture source editor',value,readOnly,onChange:e=>onChange(e.target.value)})`:'export default function Placeholder(){return null}; export {Placeholder as GodModeEditor, Placeholder as GodVisualBuilder, Placeholder as GodAutomationBuilder, Placeholder as GodDataEditor, Placeholder as GodSqlEditor, Placeholder as MakerOverview, Placeholder as MakerLogs};',loader:'js',resolveDir:process.cwd()}))
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
let sqlDiagnosticAttempt=0; const sqlCalls=[]
let sqlStatusMode='absent'; const sqlStatusCalls=[]
let stored=false,managedMode="off",statusReads=0,sourceReads=0,disconnects=0
const proposalCalls=[]
let sourceRevision='a'.repeat(40)
const sourceFile='app/layout.tsx'
const pullBase='https://github.com/example/fixture'
const runBase="https://github.com/denkyaan/UpTillDawn-Crew"
const pull=(number,sha)=>({number,title:'Fixture '+number,html_url:pullBase+'/pull/'+number,head:{sha:sha.repeat(40),ref:'fixture-'+number}})
let currentPulls=[], checksMode='ok'
const checkReads=[]
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 if(url.pathname.startsWith('/api/')){
  const json=(value,code=200)=>{res.statusCode=code;res.setHeader('content-type','application/json');return res.end(JSON.stringify(value))}
  if(url.pathname==='/api/god/source'){
   if(url.searchParams.get('action')==='connection-status'){statusReads++;return json({credentialStored:managedMode.startsWith('storage:')?null:stored,managedReadStatus:managedMode==='off'?'not-configured':managedMode==='invalid'?'invalid':'configured'})}
   if(url.searchParams.get('action')==='history')return json({commits:[],pulls:currentPulls})
   if(url.searchParams.get('action')==='checks'){
    assert.equal(req.method,'GET')
    const sha=url.searchParams.get('sha');checkReads.push(sha)
    if(checksMode==='outage')return json({error:'Transient fixture failure'},503)
    return json({runs:checksMode==='empty'?[]:[{id:sha[0].charCodeAt(0),name:checksMode==='incomplete'?null:'Fixture CI '+sha[0],head_sha:checksMode==='mismatch'?'d'.repeat(40):sha,status:'completed',conclusion:'success',html_url:runBase+'/actions/runs/'+sha[0].charCodeAt(0)}]})
   }
   if(url.searchParams.get('purpose')==='proposal'){
    proposalCalls.push('read:'+String(url.searchParams.get('action')||'tree'))
    if(url.searchParams.get('action')==='file'){
     assert.equal(url.searchParams.get('path'),'app/layout.tsx')
     assert.equal(url.searchParams.get('ref'),'a'.repeat(40))
     return json({content:'export const title = "Fixture"'})
    }
    assert.equal(url.searchParams.get('ref'),'a'.repeat(40),'refresh is pinned to the original draft, not a newer Main')
    return json({head:'a'.repeat(40),files:[{path:'app/layout.tsx',size:28}],connected:false,credentialStored:false,managedReadConnected:true})
   }
   if(managedMode==='source:roll-forward'){
    if(url.searchParams.get('action')==='file'){
     const revision=url.searchParams.get('ref')
     assert.ok(['a'.repeat(40),'b'.repeat(40)].includes(revision))
     assert.equal(url.searchParams.get('path'),sourceFile)
     return json({content:'export const previous = "'+revision[0]+'"'})
    }
    sourceReads++
    return json({head:sourceRevision,files:[{path:sourceFile,size:30}],connected:false,
     credentialStored:false,managedReadConnected:true,personalWriteStatus:'none'})
   }
   sourceReads++
   if(managedMode==='on'||managedMode==='storage:on'||managedMode.startsWith('write:')){
    const write=managedMode==='on'?'none':managedMode==='storage:on'?'unavailable':managedMode.slice(6)
    return json({head:'a'.repeat(40),files:[],connected:write==='verified',
     credentialStored:write==='verified'||write==='denied',managedReadConnected:true,personalWriteStatus:write})
   }
   if(managedMode==='unavailable'||managedMode==='storage:down'||managedMode==='invalid')return json({error:'GitHub tijdelijk niet beschikbaar.'},503)
   return json({error:'GitHub API-limiet bereikt.',code:'github_rate_limited',retryAfter:60},429)
  }
  if(url.pathname==='/api/god/text-execution'){
   assert.equal(req.method,'POST')
   let raw='';for await(const data of req)raw+=data
   assert.deepEqual(JSON.parse(raw),{message:'Testvoorstel zonder publicatie'})
   proposalCalls.push('draft')
   return json({base:'a'.repeat(40),title:'Fictief concept',answer:'Niet gepubliceerd',
    changes:[{path:'app/layout.tsx',content:'export const title = "New"'}],selectedFiles:['app/layout.tsx']})
  }
  if(url.pathname==='/api/god/sql'){
   if(!url.searchParams.has('diagnostic')){
    sqlStatusCalls.push([req.method,url.search])
    if(sqlStatusMode==='outage')return json({},503)
    return json({connected:sqlStatusMode!=='absent',environment:sqlStatusMode==='other'?'production':'main'})
   }
   sqlCalls.push([req.method,url.search])
   sqlDiagnosticAttempt++
   if(sqlDiagnosticAttempt===1)return json({},503)
   return json({environment:sqlDiagnosticAttempt===2?'production':'main',diagnostic:{mode:'managed-diagnostics',readOnly:true,ok:true}})
  }
  if(url.pathname==='/api/god/error-reports')return json({reports:[]})
  if(url.pathname==='/api/god/connection'){assert.equal(req.method,'DELETE');disconnects++;stored=false;return json({ok:true})}
  return json({error:'unexpected fixture route'},404)
 }
 const locale=['nl','en','fr','de'].includes(url.searchParams.get('locale'))?url.searchParams.get('locale'):'nl'
 res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><style>@media(max-width:639px){.hidden{display:none}}@media(min-width:640px){.sm\\:hidden{display:none}}</style><main></main><script>window.process={env:{}}</script><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const words={nl:['Geavanceerd','Koppelingen'],en:['Advanced','Connections'],fr:['Avancé','Connexions'],de:['Erweitert','Verbindungen']}
const managedWords={
 nl:['De server leest GitHub','De beheerde verbinding is ingesteld'],
 en:['The server reads GitHub','The managed connection is configured'],
 fr:['Le serveur lit GitHub','La connexion gérée est configurée'],
 de:['Der Server liest GitHub','Die verwaltete Verbindung ist eingerichtet'],
}
const historyOnly=process.env.UPT_GOD_HISTORY_ONLY==='1'
const historyWords={
 nl:['Versies & CI','Status vernieuwen','De versiegeschiedenis kon niet worden gecontroleerd. Kies Status vernieuwen om het opnieuw te proberen.'],
 en:['Versions & CI','Refresh status','Version history could not be verified. Select Refresh status to retry.'],
 fr:['Versions & CI','Actualiser le statut','L’historique des versions n’a pas pu être vérifié. Sélectionnez Actualiser le statut pour réessayer.'],
 de:['Versionen & CI','Status aktualisieren','Der Versionsverlauf konnte nicht geprüft werden. Wähle Status aktualisieren, um es erneut zu versuchen.'],
}
const historyLabels={
 nl:['Versies, tests & publicatie','Geteste versie publiceren','Broncodegeschiedenis'],
 en:['Versions, tests & releases','Publish tested version','Source code history'],
 fr:['Versions, tests et publication','Publier la version testée','Historique du code source'],
 de:['Versionen, Tests und Freigabe','Getestete Version veröffentlichen','Quellcodeverlauf'],
}
const statusWords={
 nl:['GitHub-status opnieuw controleren','De GitHub-instelling op de server is onvolledig','GitHub kon tijdelijk niet worden gelezen.','GitHub beperkt de aanvragen.','Op deze server is geen beheerde GitHub-leestoegang ingesteld.'],
 en:['Check GitHub status again','The server’s GitHub configuration is incomplete','GitHub reads are temporarily unavailable.','GitHub is limiting requests.','Managed GitHub reads are not configured on this server.'],
 fr:['Revérifier le statut GitHub','La configuration GitHub du serveur est incomplète','La lecture de GitHub est temporairement indisponible.','GitHub limite les requêtes.','L’accès géré à GitHub n’est pas configuré sur ce serveur.'],
 de:['GitHub-Status erneut prüfen','Die GitHub-Einrichtung des Servers ist unvollständig','GitHub kann vorübergehend nicht gelesen werden.','GitHub begrenzt die Anfragen.','Auf diesem Server ist kein verwalteter GitHub-Lesezugriff eingerichtet.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[advanced,connections]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  if(mobile)await page.addInitScript(()=>{
   Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
   Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror',error=>console.error('fixture page error:',error.message))
  const tap=target=>mobile?target.tap():target.click()
  if(historyOnly){
   const [release,refresh,failed]=historyWords[locale]
   const origin='http://127.0.0.1:'+server.address().port
   const historyUrl=origin+'/api/god/source?action=history'
   let mode='stalled',reads=0,unexpected=0,releaseRequest=()=>{}
   managedMode='on';stored=false
   await page.clock.install()
   await page.route('**/api/god/**',async route=>{
    const req=route.request()
    if(req.method()!=='GET'||new URL(req.url()).origin!==origin){unexpected++;return route.abort()}
    if(req.url()!==historyUrl)return route.continue()
    reads++
    if(mode==='stalled'){
     await new Promise(resolve=>{releaseRequest=resolve})
     return route.abort().catch(()=>{})
    }
    const pulls=mode==='invalid'?null:[pull(mode==='new' ? 209 : 208,'a')]
    await route.fulfill({json:{commits:[],pulls}})
   })
   try{
    await page.goto(origin+'/?locale='+locale)
    const pending=page.waitForRequest(req=>req.url()===historyUrl)
    await tap(page.getByRole('button',{name:release,exact:true}))
    await pending
    const reload=page.getByRole('button',{name:refresh,exact:true})
    assert.equal(await reload.isDisabled(),true)
    await page.clock.fastForward(12_500)
    await reload.and(page.locator('button:not([disabled])')).waitFor({timeout:3000})
    await page.getByText(failed,{exact:true}).waitFor()
    assert.equal(reads,1,'history read is not automatically repeated')
    releaseRequest()
    mode='ready'
    await tap(reload)
    await page.getByRole('link',{name:'#208 Fixture 208',exact:true}).waitFor()
    const [heading,publish,historyHeading]=historyLabels[locale]
    await page.getByRole('heading',{name:heading,exact:true}).waitFor()
    await page.getByRole('heading',{name:historyHeading,exact:true}).waitFor()
    const publishAction=page.getByRole('button',{name:publish,exact:true})
    await publishAction.waitFor()
    assert.equal(await publishAction.isDisabled(),true,'Managed read-only access does not enable publication')

    mode='invalid'
    await tap(reload)
    await page.getByText(failed,{exact:true}).waitFor()
    assert.equal(await page.getByRole('link',{name:'#208 Fixture 208',exact:true}).count(),1)
    mode='new'
    await tap(reload)
    await page.getByRole('link',{name:'#209 Fixture 209',exact:true}).waitFor()
    assert.equal(await page.getByRole('link',{name:'#208 Fixture 208',exact:true}).count(),0)
    assert.equal(reads,4)
    assert.equal(unexpected,0,'Recovery must never submit a proposal or publish')
    console.log('PASS stalled or invalid God Mode history can be refreshed without publishing',locale,mobile?'mobile':'desktop')
   }finally{releaseRequest();await page.close()}
   continue
  }
  {
   const sqlWords={
    nl:['Geavanceerde SQL-toegang','SQL koppelen','SQL-sleutel verwijderen','SQL-sleutelstatus opnieuw controleren','De wijziging is niet bevestigd. Controleer eerst opnieuw de SQL-sleutelstatus.','SQL-sleutel opgeslagen.','Geen beheersleutel opgeslagen'],
    en:['Advanced SQL access','Connect SQL','Remove SQL token','Check SQL token status again','The change was not confirmed. Check the SQL token status again first.','SQL token saved.','No management token saved'],
    fr:['Accès SQL avancé','Connecter SQL','Supprimer le jeton SQL','Revérifier le statut du jeton SQL','La modification n’est pas confirmée. Vérifiez d’abord le statut du jeton SQL.','Jeton SQL enregistré.','Aucun jeton de gestion enregistré'],
    de:['Erweiterter SQL-Zugriff','SQL verbinden','SQL-Token entfernen','SQL-Tokenstatus erneut prüfen','Die Änderung ist nicht bestätigt. Prüfe zuerst erneut den SQL-Tokenstatus.','SQL-Token gespeichert.','Kein Verwaltungstoken gespeichert'],
   }
   const [section,connectName,disconnectName,refreshName,uncertain,success,unlinked]=sqlWords[locale]
   const origin='http://127.0.0.1:'+server.address().port
   const key='fixture-sql-token-not-real',writes=[]
   let mode='other',unexpected=0
   managedMode='on';stored=false;sqlStatusMode='absent'
   await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){unexpected++;return route.abort()}
    if(url.pathname!=='/api/god/sql'||req.method()==='GET')return route.continue()
    assert.equal(req.method(),'POST')
    const value=req.postDataJSON();writes.push(value.action)
    assert.deepEqual(value,value.action==='connect'?{action:'connect',credential:key}:{action:'disconnect'})
    if(mode==='other')return route.fulfill({json:{ok:true,environment:'production'}})
    if(mode==='lost')return route.abort()
    sqlStatusMode=value.action==='connect'?'saved':'absent'
    return route.fulfill({json:{ok:true,environment:'main'}})
   })
   try{
    await page.goto(origin+'/?locale='+locale)
    await tap(page.getByRole('button',{name:advanced,exact:true}))
    if(mobile)await page.getByRole('combobox',{name:advanced,exact:true}).selectOption('connections')
    else await tap(page.getByRole('button',{name:connections,exact:true}))
    await tap(page.locator('summary').filter({hasText:section}))
    const token=page.locator('details[open] input[type=password]')
    const connect=page.getByRole('button',{name:connectName,exact:true})
    const disconnect=page.getByRole('button',{name:disconnectName,exact:true})
    const refresh=page.getByRole('button',{name:refreshName,exact:true})
    await token.fill(key)
    await tap(connect)
    await page.getByText(uncertain,{exact:true}).waitFor()
    assert.equal(await token.inputValue(),key)
    assert.equal(await connect.isDisabled(),true)
    assert.equal(await page.getByText(success,{exact:true}).count(),0)
    sqlStatusMode='other'
    await tap(refresh)
    await refresh.and(page.locator('button:not([disabled])')).waitFor()
    assert.equal(await connect.isDisabled(),true)
    assert.deepEqual(writes,['connect'])
    sqlStatusMode='absent';mode='exact'
    await tap(refresh)
    await tap(connect)
    await page.getByText(success,{exact:true}).waitFor()
    assert.equal(await token.inputValue(),'')
    mode='lost'
    await tap(disconnect)
    await page.getByText(uncertain,{exact:true}).waitFor()
    assert.equal(await disconnect.isDisabled(),true)
    assert.deepEqual(writes,['connect','connect','disconnect'])
    mode='exact'
    await tap(refresh)
    await disconnect.and(page.locator('button:not([disabled])')).waitFor()
    assert.deepEqual(writes,['connect','connect','disconnect'])
    await tap(disconnect)
    await page.locator('[data-god-sql-token-status]').and(page.getByText(unlinked,{exact:true})).waitFor()
    assert.deepEqual(writes,['connect','connect','disconnect','disconnect'])
    assert.equal(page.url(),origin+'/?locale='+locale)
    assert.equal(unexpected,0)
    console.log('PASS SQL token confirmation and status for the local environment',locale,mobile?'mobile':'desktop')
   }finally{await page.unroute('**/*')}
   if(process.env.UPT_GOD_SQL_WRITE_ONLY==='1'){await page.close();continue}
  }
  {
   const connectionWords={
    nl:['GitHub koppelen','Ontkoppelen','De wijziging is niet bevestigd. Vernieuw eerst de GitHub-status.','Persoonlijke GitHub-sleutel opgeslagen.'],
    en:['Connect GitHub','Disconnect','The change was not confirmed. Refresh the GitHub status first.','Personal GitHub token saved.'],
    fr:['Connecter GitHub','Déconnecter','La modification n’est pas confirmée. Actualisez d’abord le statut GitHub.','Jeton GitHub personnel enregistré.'],
    de:['GitHub verbinden','Trennen','Die Änderung ist nicht bestätigt. Aktualisiere zuerst den GitHub-Status.','Persönlicher GitHub-Token gespeichert.'],
   }
   const [linkName,unlinkName,uncertain,saved]=connectionWords[locale]
   const origin='http://127.0.0.1:'+server.address().port
   const writes=[]
   let mode='malformed',unexpected=0
   const credential='fixture-only-github-key-not-real'
   stored=false;managedMode='on'
   await page.route('**/*',async route=>{
    const req=route.request()
    if(new URL(req.url()).origin!==origin){unexpected++;return route.abort()}
    if(new URL(req.url()).pathname!=='/api/god/connection')return route.continue()
    const method=req.method()
    writes.push(method)
    assert.ok(method==='POST'||method==='DELETE')
    if(method==='POST')assert.deepEqual(req.postDataJSON(),{credential})
    if(mode==='malformed')return route.fulfill({json:{}})
    if(mode==='detached')return route.abort()
    stored=method==='POST'
    managedMode=stored?'write:verified':'on'
    return route.fulfill({json:{ok:true}})
   })
   try{
    await page.goto(origin+'/?locale='+locale)
    await tap(page.getByRole('button',{name:advanced,exact:true}))
    if(mobile)await page.getByRole('combobox',{name:advanced,exact:true}).selectOption('connections')
    else await tap(page.getByRole('button',{name:connections,exact:true}))
    const password=page.locator('input[type=password]').first()
    const connect=page.getByRole('button',{name:linkName,exact:true})
    const disconnect=page.getByRole('button',{name:unlinkName,exact:true})
    const refresh=page.getByRole('button',{name:statusWords[locale][0],exact:true})
    await password.fill(credential)
    await tap(connect)
    await page.getByText(uncertain,{exact:true}).waitFor()
    assert.equal(await password.inputValue(),credential)
    assert.equal(await connect.isDisabled(),true)
    assert.equal(await disconnect.isDisabled(),true)
    assert.equal(await page.getByText(saved,{exact:true}).count(),0)
    assert.deepEqual(writes,['POST'])
    managedMode='storage:on'
    await tap(refresh)
    await refresh.and(page.locator('button:not([disabled])')).waitFor()
    assert.equal(await connect.isDisabled(),true)
    assert.deepEqual(writes,['POST'],'failed refresh never replays write')
    managedMode='on';mode='confirmed'
    await tap(refresh)
    await connect.and(page.locator('button:not([disabled])')).waitFor()
    assert.deepEqual(writes,['POST'],'successful refresh never replays write')
    await tap(connect)
    await page.getByText(saved,{exact:true}).waitFor()
    assert.equal(await password.inputValue(),'')
    mode='detached'
    await tap(disconnect)
    await page.getByText(uncertain,{exact:true}).waitFor()
    assert.equal(await disconnect.isDisabled(),true)
    assert.deepEqual(writes,['POST','POST','DELETE'])
    mode='confirmed'
    await tap(refresh)
    await disconnect.and(page.locator('button:not([disabled])')).waitFor()
    assert.deepEqual(writes,['POST','POST','DELETE'])
    await tap(disconnect)
    await disconnect.and(page.locator('button[disabled]')).waitFor()
    assert.deepEqual(writes,['POST','POST','DELETE','DELETE'])
    assert.equal(page.url(),origin+'/?locale='+locale)
    assert.equal(unexpected,0)
    console.log('PASS GitHub credential confirmation and read-only refresh',locale,mobile?'mobile':'desktop')
   }finally{await page.unroute('**/*')}
   if(process.env.UPT_GOD_CONNECTION_WRITE_ONLY==='1'){await page.close();continue}
  }
  for(const [initial,mode] of [[true,"off"],[false,"off"],[false,"on"],[false,"unavailable"],[false,"storage:on"],[false,"storage:down"],[false,"invalid"]]){
   stored=initial;managedMode=mode
   const before=[statusReads,sourceReads,disconnects]
   await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
   await tap(page.getByRole('button',{name:advanced,exact:true}))
   // Both controls are intentionally rendered; choose the appropriate user entry.
   if(mobile)await page.getByRole('combobox',{name:advanced,exact:true}).selectOption('connections')
   else await tap(page.getByRole('button',{name:connections,exact:true}))
   await page.getByRole('heading',{name:connections,exact:true}).waitFor()
   const unlink=page.getByRole('button',{name:/^(Ontkoppelen|Disconnect|Déconnecter|Trennen)$/,exact:true}).first()
   await unlink.waitFor()
   const [again,invalid,unavailable,limited,absent]=statusWords[locale]
   if(mode==="off"){
    await page.getByText(absent,{exact:true}).waitFor()
    await page.getByText(limited,{exact:false}).waitFor()
   }else if(mode==="invalid"){
    await page.getByText(invalid,{exact:false}).waitFor()
   }else{
    await page.getByText(managedWords[locale][mode==="on"||mode==="storage:on"?0:1],{exact:false}).waitFor()
   }
   if(mode==="unavailable"||mode==="storage:down"||mode==="invalid")await page.getByText(unavailable,{exact:true}).waitFor()
   if(mode==="invalid"){
    managedMode='on'
    await tap(page.getByRole('button',{name:again,exact:true}))
    await page.getByText(managedWords[locale][0],{exact:false}).waitFor()
    assert.equal(await page.getByText(unavailable,{exact:true}).count(),0)
   }
   await page.getByRole('heading',{name:'GitHub',exact:true}).waitFor()
   if(mode.startsWith('storage:')){
    const unknown={nl:'Persoonlijke GitHub-koppeling · status niet bevestigd',en:'Personal GitHub connection · status unconfirmed',
     fr:'Connexion GitHub personnelle · statut non confirmé',de:'Persönliche GitHub-Verbindung · Status nicht bestätigt'}[locale]
    await page.getByText(unknown,{exact:true}).waitFor()
   }
   if(initial){await tap(unlink);await page.waitForFunction(()=>[...document.querySelectorAll('button')].find(x=>['Ontkoppelen','Disconnect','Déconnecter','Trennen'].includes(x.textContent))?.disabled)}
   else assert.equal(await unlink.isDisabled(),true)
   assert.deepEqual([statusReads,sourceReads,disconnects],[before[0]+1+Number(mode==='invalid'),before[1]+1+Number(mode==='invalid'),before[2]+Number(initial)],'no repeated provider load')
  }
  const [dbCheck,dbFailed,dbOK,dbAdvanced,dbToken]={
   nl:['Verbinding controleren','De controle is niet beschikbaar. Probeer opnieuw.','Verbinding bevestigd.','Geavanceerde SQL-toegang','Supabase Management API-token'],
   en:['Check connection','The check is unavailable. Try again.','Connection verified.','Advanced SQL access','Supabase Management API token'],
   fr:['Vérifier la connexion','Contrôle indisponible. Réessayez.','Connexion confirmée.','Accès SQL avancé','Jeton Supabase Management API'],
   de:['Verbindung prüfen','Die Prüfung ist nicht verfügbar. Versuche es erneut.','Verbindung bestätigt.','Erweiterter SQL-Zugriff','Supabase-Management-API-Token'],
  }[locale]
  sqlDiagnosticAttempt=0;sqlCalls.length=0
  const advancedSql=page.getByText(dbAdvanced,{exact:true})
  const sqlToken=page.getByLabel(dbToken,{exact:true})
  assert.equal(await sqlToken.isVisible(),false)
  for(let n=0;n<3;n++){
   await tap(page.getByRole('button',{name:dbCheck,exact:true}))
   await page.getByText(n===2?dbOK:dbFailed,{exact:true}).waitFor()
   if(n<2)assert.equal(await page.getByText(dbOK,{exact:true}).count(),0)
  }
  assert.deepEqual(sqlCalls,Array.from({length:3},()=>['GET','?diagnostic=connection&environment=main']))
  await tap(advancedSql)
  await sqlToken.waitFor()
  await page.getByText(dbOK,{exact:true}).waitFor()
  const [statusUnknown,statusAgain,statusLinked,statusAbsent]={
   nl:['Status van beheersleutel niet bevestigd','SQL-sleutelstatus opnieuw controleren','Beheersleutel opgeslagen','Geen beheersleutel opgeslagen'],
   en:['Management token status unverified','Check SQL token status again','Management token saved','No management token saved'],
   fr:['Statut du jeton de gestion non confirmé','Revérifier le statut du jeton SQL','Jeton de gestion enregistré','Aucun jeton de gestion enregistré'],
   de:['Status des Verwaltungstokens nicht bestätigt','SQL-Tokenstatus erneut prüfen','Verwaltungstoken gespeichert','Kein Verwaltungstoken gespeichert'],
  }[locale]
  const retrySql=page.getByRole('button',{name:statusAgain,exact:true})
  const sqlStatus=page.locator('[data-god-sql-token-status]')
  sqlStatusCalls.length=0;sqlStatusMode='outage'
  async function checkSqlStatus(expected){
   await tap(retrySql)
   await retrySql.and(page.locator('button:not([disabled])')).waitFor()
   assert.equal(await sqlStatus.textContent(),expected)
  }
  await checkSqlStatus(statusUnknown)
  sqlStatusMode='other'
  await checkSqlStatus(statusUnknown)
  sqlStatusMode='saved'
  await checkSqlStatus(statusLinked)
  sqlStatusMode='absent'
  await checkSqlStatus(statusAbsent)
  assert.deepEqual(sqlStatusCalls,Array.from({length:4},()=>['GET','']))
  await page.getByText(dbOK,{exact:true}).waitFor()
  const [recovery,field,execute]={
   nl:['AI & herstel','AI tekstuitvoering opdracht','AI OPDRACHT UITVOEREN'],
   en:['AI & recovery','AI change request','Run AI request'],
   fr:['IA & réparation','Demande de modification pour l’IA','Exécuter la demande IA'],
   de:['KI & Reparatur','KI-Änderungsauftrag','KI-Auftrag ausführen'],
  }[locale]
  for(const [fixtureStored,mode,writeConfirmed] of [[false,'on',false],[true,'unavailable',false],
   [true,'write:denied',false],[true,'write:unavailable',false],[true,'write:verified',true]]){
   stored=fixtureStored;managedMode=mode
   proposalCalls.length=0
   await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
   await tap(page.getByRole('button',{name:recovery,exact:true}))
   await page.getByRole('textbox',{name:field,exact:true}).fill('Testvoorstel zonder publicatie')
   await tap(page.getByRole('button',{name:execute,exact:true}))
   await page.getByText('Fictief concept',{exact:true}).waitFor()
   await page.waitForFunction(()=>document.body.textContent.includes('AI tekstuitvoering is als concept klaargezet'))
   assert.deepEqual(proposalCalls,['draft','read:file','read:tree'])
   await tap(page.getByRole('button',{name:'CONCEPT CONTROLEREN',exact:true}))
   assert.equal(await page.getByRole('button',{name:'Concept opslaan & tests starten',exact:true}).isDisabled(),!writeConfirmed,
    'only separate confirmed personal push access unlocks the existing write action')
  }
  const programming={nl:'Programmering',en:'Programming',fr:'Programmation',de:'Programmierung'}[locale]
  async function tab(group,label,value){
   await tap(page.getByRole('button',{name:group,exact:true}))
   if(mobile)await page.getByRole('combobox',{name:group,exact:true}).selectOption(value)
   else await tap(page.getByRole('button',{name:label,exact:true}))
  }
  managedMode='source:roll-forward';sourceRevision='a'.repeat(40);stored=false
  await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
  await tab('App Studio',programming,'source')
  await page.getByText('Volledige broncode · aaaaaaaa · 0 conceptwijzigingen',{exact:true}).waitFor()
  await page.locator('input[type=file]').setInputFiles({name:'fixture.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify({base:sourceRevision,title:'Origin draft',changes:[{path:sourceFile,content:'export const previous = "local"'}]}))})
  await page.getByText('Volledige broncode · aaaaaaaa · 1 conceptwijzigingen',{exact:true}).waitFor()
  await tab(advanced,connections,'connections')
  sourceRevision='b'.repeat(40)
  const again=page.getByRole('button',{name:statusWords[locale][0],exact:true})
  const request=page.waitForResponse(response=>response.url().endsWith('/api/god/source'))
  await tap(again)
  await request
  await again.and(page.locator('button:not([disabled])')).waitFor()
  await tab('App Studio',programming,'source')
  assert.match(await page.getByText(/^Volledige broncode/).textContent(),/aaaaaaaa · 1 conceptwijzigingen/,
   'an imported draft must retain the SHA of its original file after a connection recheck')
  const downloadPromise=page.waitForEvent('download')
  await tap(page.getByRole('button',{name:'Concept downloaden',exact:true}))
  const download=await downloadPromise
  const stream=await download.createReadStream()
  const buffers=[]
  for await(const chunk of stream)buffers.push(chunk)
  const saved=JSON.parse(Buffer.concat(buffers).toString())
  assert.equal(saved.base,'a'.repeat(40),'download belongs to the source used for the draft, never the refreshed head')
  assert.equal(saved.changes[0].content,'export const previous = "local"')
  // No draft: when the head moves, an already opened file must be read
  // again rather than editing a cached copy from the old SHA.
  sourceRevision='a'.repeat(40)
  await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
  await tab('App Studio',programming,'source')
  await page.getByText('Volledige broncode · aaaaaaaa · 0 conceptwijzigingen',{exact:true}).waitFor()
  const file=page.getByRole('button',{name:sourceFile,exact:true})
  const editor=page.getByRole('textbox',{name:'Fixture source editor',exact:true})
  await tap(file)
  await page.waitForFunction(()=>document.querySelector('[aria-label="Fixture source editor"]')?.value.includes('"a"'))
  await tab(advanced,connections,'connections')
  sourceRevision='b'.repeat(40)
  const refresh=page.waitForResponse(response=>response.url().endsWith('/api/god/source'))
  await tap(again)
  await refresh
  await again.and(page.locator('button:not([disabled])')).waitFor()
  await tab('App Studio',programming,'source')
  await page.getByText('Volledige broncode · bbbbbbbb · 0 conceptwijzigingen',{exact:true}).waitFor()
  assert.equal(await editor.count(),0,'the previous snapshot is no longer editable')
  await tap(file)
  await page.waitForFunction(()=>document.querySelector('[aria-label="Fixture source editor"]')?.value.includes('"b"'))
  await editor.fill('export const previous = "edited directly"')
  await tab(advanced,connections,'connections')
  sourceRevision='a'.repeat(40)
  const secondRefresh=page.waitForResponse(response=>response.url().endsWith('/api/god/source'))
  await tap(again)
  await secondRefresh
  await again.and(page.locator('button:not([disabled])')).waitFor()
  await tab('App Studio',programming,'source')
  assert.match(await page.getByText(/^Volledige broncode/).textContent(),/bbbbbbbb · 1 conceptwijzigingen/)
  assert.equal(await editor.inputValue(),'export const previous = "edited directly"')
  managedMode='on';stored=false;currentPulls=[pull(101,'a'),pull(102,'b')];checkReads.length=0
  checksMode='ok'
  await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
  const [release,check,refreshHistory,unavailable,empty]={
   nl:['Versies & CI','Tests bekijken','Status vernieuwen','Teststatus niet bevestigd. Probeer opnieuw.','Nog geen tests gevonden voor deze versie.'],
   en:['Versions & CI','View tests','Refresh status','Test status could not be confirmed. Try again.','No tests found for this version yet.'],
   fr:['Versions & CI','Voir les tests','Actualiser le statut','Statut des tests non confirmé. Réessayez.','Aucun test trouvé pour cette version.'],
   de:['Versionen & CI','Tests ansehen','Status aktualisieren','Teststatus nicht bestätigt. Versuche es erneut.','Für diese Version wurden noch keine Tests gefunden.'],
  }[locale]
  await tap(page.getByRole('button',{name:release,exact:true}))
  const card=n=>page.locator('article').filter({has:page.getByRole('link',{name:'#'+n+' Fixture '+n,exact:true})})
  const button=n=>card(n).getByRole('button',{name:check,exact:true})
  const runA=page.getByRole('link',{name:/Fixture CI a/})
  await tap(button(101))
  await runA.waitFor()
  assert.equal(await card(101).getByRole('link',{name:/Fixture CI a/}).count(),1,'CI evidence must appear with its own PR')
  checksMode='outage'
  await tap(button(102))
  await card(102).getByText(unavailable,{exact:true}).waitFor()
  assert.equal(await runA.count(),0,'a failed read must not leave the previous result visible')
  checksMode='mismatch'
  await tap(button(102))
  await card(102).getByText(unavailable,{exact:true}).waitFor()
  assert.equal(await page.getByRole('link',{name:/Fixture CI b/}).count(),0,'a run for a different commit cannot be shown')
  checksMode='incomplete'
  await tap(button(102))
  await card(102).getByText(unavailable,{exact:true}).waitFor()
  assert.equal(await card(102).getByRole('link',{name:/Fixture CI b/}).count(),0)
  checksMode='empty'
  await tap(button(102))
  await card(102).getByText(empty,{exact:true}).waitFor()
  checksMode='ok'
  await tap(button(102))
  const runB=card(102).getByRole('link',{name:/Fixture CI b/})
  await runB.waitFor()
  currentPulls=[pull(101,'a'),pull(102,'c')]
  await tap(page.getByRole('button',{name:refreshHistory,exact:true}))
  await card(102).getByText('cccccccc',{exact:true}).waitFor()
  assert.equal(await runB.count(),0,'a refreshed PR head invalidates test evidence from its previous commit')
  await tap(button(102))
  await card(102).getByRole('link',{name:/Fixture CI c/}).waitFor()
  assert.deepEqual(checkReads,['a','b','b','b','b','b','c'].map(sha=>sha.repeat(40)))
  await page.close()
  console.log('PASS God Mode GitHub connection and stable source draft ref',locale,mobile?'mobile':'desktop')
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
