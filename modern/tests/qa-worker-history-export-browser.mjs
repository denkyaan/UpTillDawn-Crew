/** Exercise the actual Worker history panel and local CSV download with synthetic data. */
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39713', bundleUrl=origin+'/history.js'
const plan=browserEvidencePlan({root,fixture:'worker-history-local-export',bundleUrl,tracked:[
 'modern/src/components/history-panel.tsx','modern/src/lib/export-csv.ts',
]})
const {outputFiles}=await build({absWorkingDir:root,outfile:'history.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 nodePaths:[resolve(root,'modern/node_modules')],alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-history',setup(p){
  p.onResolve({filter:/^\.\.\/lib\/(session|extended-reads)$/},a=>({path:a.path,namespace:'synthetic-history'}))
  p.onLoad({filter:/.*/,namespace:'synthetic-history'},({path})=>({loader:'ts',contents:path.endsWith('/session')?
   "export const useSession=()=>({identity:{id:'fixture-crew'}})":
   "const load=async()=>{if(window.mode==='error')throw Error('History unavailable');return window.mode==='empty'?[]:window.rows};export {load as ownTimesheets,load as ownTimeReviews,load as allowedSales,load as allowedInventoryIssues,load as allowedSettlements,load as allowedMovements,load as adminTicketImports,load as adminTicketSales,load as adminContractSignatures,load as adminTimesheets};"}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import HistoryPanel from './modern/src/components/history-panel'
  createRoot(document.querySelector('main')).render(<HistoryPanel kind="sales"/>)
 `}
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const rows=[{id:'one',title:'Fixture Cola',subtitle:'Budget €2',status:'completed',when:'2026-12-21T18:00:00Z'}]
const words={
 nl:['CSV exporteren','CSV kon niet worden geëxporteerd. Probeer opnieuw.','"Onderwerp";"Details";"Status";"Datum"'],
 fr:['Exporter en CSV',"Impossible d’exporter le CSV. Réessayez.",'"Sujet";"Détails";"Statut";"Date"'],
 en:['Export CSV','Could not export the CSV file. Try again.','"Subject";"Details";"Status";"Date"'],
 de:['CSV exportieren','CSV konnte nicht exportiert werden. Versuche es erneut.','"Betreff";"Details";"Status";"Datum"'],
}
const historyLabels={
 nl:['Verkooptransacties','Vernieuwen','Geen gegevens beschikbaar voor je huidige toegang.','Gegevens tijdelijk onbereikbaar. Er zijn geen wijzigingen uitgevoerd.'],
 fr:['Transactions de vente','Actualiser','Aucune donnée disponible pour votre niveau d’accès.','Données temporairement indisponibles. Aucune modification n’a été effectuée.'],
 en:['Sales transactions','Refresh','No data available for your current access.','Data temporarily unavailable. No changes were made.'],
 de:['Verkaufstransaktionen','Aktualisieren','Für deinen aktuellen Zugriff sind keine Daten verfügbar.','Daten vorübergehend nicht verfügbar. Es wurden keine Änderungen vorgenommen.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 const outcomes=await Promise.allSettled(Object.entries(words).map(async([locale,[label,error,headers]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',acceptDownloads:true})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',cause=>errors.push(cause.message))
    await page.route('**/*',route=>{
     const url=route.request().url()
     if(url===bundleUrl)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(url===origin+'/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      localStorage.setItem('uptilldawn-modern-locale','${locale}');window.rows=${JSON.stringify(rows)};window.mode='good';window.blockDownload=true;window.exportAttempts=0;
      const real=URL.createObjectURL;URL.createObjectURL=blob=>{window.exportAttempts++;if(window.blockDownload)throw new Error('Temporary local browser download issue');return real.call(URL,blob)};
      </script><script src="/history.js"></script>`})
     if(url===origin+'/favicon.ico')return route.fulfill({status:204})
     unexpected.push(url);return route.abort()
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture')
    const tap=x=>mobile?x.tap():x.click()
    const download=page.getByRole('button',{name:label,exact:true})
    const [heading,refreshLabel,empty,readError]=historyLabels[locale]
    const refresh=page.getByRole('button',{name:refreshLabel,exact:true})
    await page.getByRole('heading',{name:heading,exact:true}).waitFor({timeout:3000})
    await page.getByText('Fixture Cola',{exact:true}).waitFor()
    if(process.env.UPT_HISTORY_EXPORT_BEFORE==='1'){
     await tap(page.getByRole('button',{name:'CSV exporteren',exact:true}))
     await page.getByText(error,{exact:true}).waitFor({timeout:400})
    }
    await tap(download)
    await page.getByRole('alert').getByText(error,{exact:true}).waitFor()
    assert.equal(await download.isEnabled(),true)
    assert.equal(new URL(page.url()).pathname,'/fixture')
    await page.evaluate(()=>window.blockDownload=false)
    const [file]=await Promise.all([page.waitForEvent('download'),download.evaluate(button=>{button.click();button.click()})])
    assert.equal(file.suggestedFilename(),'verkooptransacties.csv')
    const csv=await readFile(await file.path(),'utf8')
    assert.ok(csv.startsWith('\ufeff'+headers+'\r\n'),locale)
    assert.match(csv,/Fixture Cola.*Budget €2.*completed/)
    assert.equal(await page.evaluate(()=>window.exportAttempts),2,'one failed attempt and one successful attempt despite the double click')
    assert.equal(await page.getByText(error,{exact:true}).count(),0)
    await page.evaluate(()=>window.mode='empty')
    await tap(refresh)
    await page.getByText(empty,{exact:true}).waitFor({timeout:3000})
    assert.equal(await download.isDisabled(),true)
    await page.evaluate(()=>window.mode='error')
    await tap(refresh)
    await page.getByRole('alert').getByText(readError,{exact:true}).waitFor({timeout:3000})
    assert.equal(await download.isDisabled(),true)
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log('PASS actual Worker local sales CSV export/recovery',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason
 evidence?.write()
}finally{await browser.close()}
