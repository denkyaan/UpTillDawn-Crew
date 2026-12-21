import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const primary={id:'fixture-one',name:'First set',address:'First site'}
const selected={id:'fixture-two',name:'Late set $&',address:"Site $$ and $'"}
const workplace={id:'fixture-stage',event_id:selected.id,name:'Stage $&'}
const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:
   "import {createRoot} from 'react-dom/client';import {BriefingAnalysisFields} from './components/crew/briefing-analysis-fields';"+
   "const events="+JSON.stringify([primary,selected])+";const workplace="+JSON.stringify(workplace)+";"+
   "createRoot(document.querySelector('main')).render(<form><select name='event_id'>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>"+
   "<select name='workplace_id'><option value={workplace.id}>{workplace.name}</option></select>"+
   "<BriefingAnalysisFields eventName={events[0].name} eventContexts={events} workplaceContexts={[workplace]}/></form>);"},
 bundle:true,jsx:'automatic',write:false,
 plugins:[{name:'briefing-template-local',setup(b){
  b.onResolve({filter:/^@\/(?:lib\/(?:locale-preferences|briefing-local-import)|components\/crew\/offline-ocr-prep-button)$/},({path})=>({path,namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path.endsWith('locale-preferences')
   ?"export const activeUiLocale=()=>new URLSearchParams(location.search).get('locale');export const LANGUAGE_APPLIED_EVENT='fixture-language-applied'"
   :path.endsWith('briefing-local-import')?'export const importBriefingLocally=()=>{throw Error("no import expected")}'
    :'export const OfflineOcrPrepButton=()=>null'}))
 }}],
})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const labels={nl:'Gebruik crewbriefing-sjabloon',en:'Use crew briefing template',fr:'Utiliser le modèle de briefing',de:'Crewbriefing-Vorlage verwenden'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,label] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844}})
  try{
   await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
   await page.goto(base+'/?locale='+locale)
   await page.locator('select[name=event_id]').selectOption(selected.id)
   const generate=page.getByRole('button',{name:label,exact:true})
   if(mobile)await generate.tap();else await generate.click()
   assert.equal(await page.locator('input[name=title]').inputValue(),'Crewbriefing – '+selected.name)
   const lines=(await page.locator('textarea[name=body]').inputValue()).split('\n')
   for(const line of ['Evenement: '+selected.name,'Adres: '+selected.address,'Werkpost: '+workplace.name,'Datum: [datum]'])assert.ok(lines.includes(line),line)
   assert.ok(!lines.includes('Evenement: '+primary.name))
   console.log('PASS literal metadata from the selected event and workplace',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
