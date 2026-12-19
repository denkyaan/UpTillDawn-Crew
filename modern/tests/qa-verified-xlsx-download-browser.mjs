import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {buildXlsx} from '../src/api/worker-xlsx.ts'
import {XLSX_CONTENT_TYPE} from '../../lib/administration/export-download.ts'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39594',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'verified-xlsx-retry',bundleUrl,tracked:[
 'components/administration/verified-csv-download.tsx','components/administration/verified-xlsx-download.tsx',
 'lib/administration/export-download.ts','components/administration/payroll-download.tsx',
 'components/administration/finance-csv-download.tsx',
]})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {PayrollDownload} from './components/administration/payroll-download'
  import {FinanceCsvDownload} from './components/administration/finance-csv-download'
  import {VerifiedXlsxDownload} from './components/administration/verified-xlsx-download'
  import {salesExportFilename} from './lib/sales/sales-export-scope'
  import {useState} from 'react'
  const first='ab123456-f32a-456a-af31-128748fa26f1',second='ab123456-f32a-456a-af31-128748fa26f2'
  const workplace='ab123456-f32a-456a-af31-128748fa26f3'
  function App(){
    const hours=location.pathname==='/exports'
    const [event,setEvent]=useState(first)
    const locale=document.documentElement.lang
    if(location.pathname==='/fixture-payroll')return <PayrollDownload event={first} locale={locale} className="fixture-export">Fixture CSV</PayrollDownload>
    if(location.pathname==='/fixture-finance')return <FinanceCsvDownload locale={locale} className="fixture-export">Fixture CSV</FinanceCsvDownload>
    const href=hours?'/api/uptilldawn/export':'/api/uptilldawn/sales-export?event='+event+'&workplace='+workplace
    const name=hours?'uptilldawn-uren.xlsx':salesExportFilename(event,workplace)
    return <>
      <select aria-label="Fixture event" value={event} onChange={e=>setEvent(e.currentTarget.value)}>
        <option value={first}>First</option><option value={second}>Second</option>
      </select>
      <VerifiedXlsxDownload href={href} filename={name} locale={document.documentElement.lang}
       className="fixture-export" salesExport={!hours}>Fixture export</VerifiedXlsxDownload>
    </>
  }
  createRoot(document.querySelector('main')).render(<App/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const bytes=Buffer.from(buildXlsx([{name:'Fixture',rows:[['Fixture'],[1]]}]))
const messages={
 nl:'Excel-bestand niet beschikbaar. Probeer opnieuw.',
 fr:'Fichier Excel indisponible. Réessayez.',
 en:'Excel file unavailable. Try again.',
 de:'Excel-Datei nicht verfügbar. Versuche es erneut.',
}
const correctionMessages={
 nl:'Controleer de werkuren en de tijdzone van het evenement vóór je opnieuw exporteert.',
 fr:'Vérifiez les heures de travail et le fuseau horaire de l’événement avant de réexporter.',
 en:'Check work hours and the event time zone before exporting again.',
 de:'Prüfe die Arbeitsstunden und die Zeitzone der Veranstaltung vor dem nächsten Export.',
}
const csvCopy={
 nl:['Dit evenement heeft geen goedgekeurde uren om te exporteren.','Dit overzicht bevat te veel records voor één export.','Loonexport tijdelijk niet beschikbaar.'],
 fr:['Aucune heure approuvée à exporter pour cet événement.','Ce rapport contient trop de données pour un seul export.','Export de paie temporairement indisponible.'],
 en:['This event has no approved hours to export.','This report contains too many records for one export.','Payroll export temporarily unavailable.'],
 de:['Für diese Veranstaltung gibt es keine genehmigten Stunden zum Exportieren.','Dieser Bericht enthält zu viele Datensätze für einen einzigen Export.','Lohnexport vorübergehend nicht verfügbar.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,message] of Object.entries(messages))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
  const page=await context.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
   for(const hours of [false,true]){
    const target=origin+(hours?'/exports':'/portals/administration/sales')
    const requests=[],downloads=[]
    let releaseOld
    const holdOld=new Promise(resolve=>{releaseOld=resolve})
    const downloadListener=download=>downloads.push(download.suggestedFilename())
    page.on('download',downloadListener)
    await page.route('**/*',route=>{
     const url=new URL(route.request().url())
     if(url.href===target)return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="'+locale+'"><meta charset="utf-8"><main></main><script src="/bundle.js"></script></html>'})
     if(url.href===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
     if(url.origin!==origin||url.pathname!==(hours?'/api/uptilldawn/export':'/api/uptilldawn/sales-export'))return route.abort()
     const filename=hours?'uptilldawn-uren.xlsx':'uptilldawn-sales-'+url.searchParams.get('event')+'-workplace-'+url.searchParams.get('workplace')+'.xlsx'
     const n=requests.push(url.href)
     if(n===1)return route.fulfill({status:503,body:'Fixture temporarily unavailable'})
     if(hours&&n===3)return route.fulfill({status:409,body:'Fixture time records need correction'})
     const respond=()=>route.fulfill({contentType:XLSX_CONTENT_TYPE,headers:{'content-disposition':'attachment; filename="'+filename+'"'},
      body:n===2?Buffer.from('<html>Unusable export payload</html>'):bytes})
     if(!hours&&n===4)return holdOld.then(respond).catch(()=>{}) // superseded by a new selected event
     return respond()
    })
    await evidence?.start(page)
    await page.goto(target)
    const link=page.getByRole('link',{name:'Fixture export'})
    const selected=await page.getByRole('combobox').inputValue()
    for(let i=0;i<2;i++){
     await link.click()
     await page.getByRole('alert').getByText(message,{exact:true}).waitFor()
     assert.equal(requests.length,i+1)
     assert.equal(page.url(),target)
     assert.equal(await page.getByRole('combobox').inputValue(),selected)
     assert.deepEqual(downloads,[])
    }
    if(hours){
     await link.click()
     await page.getByRole('alert').getByText(correctionMessages[locale],{exact:true}).waitFor({timeout:1500})
     assert.equal(requests.length,3)
     assert.equal(page.url(),target)
     assert.deepEqual(downloads,[])
    }
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()])
    assert.match(download.suggestedFilename(),hours?/^uptilldawn-uren\.xlsx$/:new RegExp('^uptilldawn-sales-'+selected+'-workplace-.*\\.xlsx$'))
    assert.equal(requests.length,hours?4:3)
    assert.equal(new Set(requests).size,1)
    assert.equal(page.url(),target)
    await page.getByRole('alert').waitFor({state:'detached'})
    if(!hours){
     try{
      await Promise.all([page.waitForRequest(request=>request.url()===requests[0]),link.click()])
      await page.getByRole('status').waitFor()
      await page.getByRole('combobox').selectOption({label:'Second'})
      const second=await page.getByRole('combobox').inputValue()
      assert.notEqual(second,selected)
      await page.getByRole('status').waitFor({state:'detached'})
      releaseOld()
      const [next]=await Promise.all([page.waitForEvent('download'),link.click()])
      assert.match(next.suggestedFilename(),new RegExp('^uptilldawn-sales-'+second+'-workplace-'))
      assert.equal(requests.length,5)
      assert.equal(new URL(requests[4]).searchParams.get('event'),second)
      assert.equal(await page.getByRole('combobox').inputValue(),second)
      assert.equal(downloads.length,2,'a late workbook from the old event must not download')
     }finally{releaseOld()}
    }

    await evidence?.finish(page)
    page.off('download',downloadListener)
    await page.unrouteAll({behavior:'wait'})
   }
   for(const kind of ['payroll','finance']){
    const payroll=kind==='payroll'
    const target=origin+'/fixture-'+kind
    const event='ab123456-f32a-456a-af31-128748fa26f1'
    const href=origin+(payroll?'/api/administration/payroll/export?event='+event:'/api/administration/finance/export')
    const filename=payroll?'approved-payroll-'+event+'.csv':'administration-finance.csv'
    const requests=[],downloads=[]
    const listen=download=>downloads.push(download.suggestedFilename())
    page.on('download',listen)
    await page.route('**/*',route=>{
     const url=route.request().url()
     if(url===target)return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="'+locale+'"><meta charset="utf-8"><main></main><script src="/bundle.js"></script></html>'})
     if(url===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
     if(url!==href)return route.abort()
     const attempt=requests.push(url)
     if(payroll&&attempt===1)return route.fulfill({status:422,json:{error:'fixture_unknown'}})
     if(payroll&&attempt===2)return route.fulfill({status:422,json:{error:'no_approved_timesheets'}})
     if(!payroll&&attempt===1)return route.fulfill({status:413})
     return route.fulfill({contentType:'text/csv',headers:{'content-disposition':'attachment; filename="'+filename+'"'},body:'Fixture,1\n'})
    })
    await evidence?.start(page)
    await page.goto(target)
    const link=page.getByRole('link',{name:'Fixture CSV'})
    const messages=payroll?[csvCopy[locale][2],csvCopy[locale][0]]:[csvCopy[locale][1]]
    for(const text of messages){
     await link.click()
     await page.getByRole('alert').getByText(text,{exact:true}).waitFor()
     assert.equal(page.url(),target)
     assert.deepEqual(downloads,[])
    }
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()])
    assert.equal(download.suggestedFilename(),filename)
    assert.deepEqual(requests,Array(messages.length+1).fill(href))
    assert.equal(page.url(),target)
    await page.getByRole('alert').waitFor({state:'detached'})
    await evidence?.finish(page)
    page.off('download',listen)
    await page.unrouteAll({behavior:'wait'})
   }
   assert.deepEqual(errors,[])
   console.log('PASS payroll/finance CSV and workhours/sales XLSX with verified recovery',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close()}
