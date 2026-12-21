/** Real Chromium for the shared Worker CSV action. All rows and browser failures are local fixtures. */
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39714', bundleUrl=origin+'/export.js'
const plan=browserEvidencePlan({root,fixture:'worker-shared-local-csv-export',bundleUrl,tracked:[
 'modern/src/components/local-csv-export.tsx','modern/src/lib/export-csv.ts',
]})
const rows={
 shifts:[['Door crew','18:00','23:00','accepted']],
 documents:[['2026-002','invoice','2026-12-01',null,'EUR',12.15,'draft',null]],
 inventory:[['Cola','Softs',12,15,2,1]],
}
const {outputFiles}=await build({
 absWorkingDir:root,outfile:'export.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 nodePaths:[resolve(root,'modern/node_modules')],alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 define:{'process.env.NODE_ENV':'"production"'},
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {useState} from 'react'
  import {createRoot} from 'react-dom/client'
  import {LocalCsvExport} from './modern/src/components/local-csv-export'
  const source=${JSON.stringify(rows)}
  function Fixture(){
    const [kind,select]=useState('inventory')
    const [available,setAvailable]=useState(true)
    return <>
      <label htmlFor="source">Fixture type</label>
      <select id="source" value={kind} onChange={event=>select(event.target.value)}>
        <option>inventory</option><option>shifts</option><option>documents</option>
      </select>
      <button onClick={()=>setAvailable(value=>!value)}>Toggle confirmed rows</button>
      <LocalCsvExport key={kind} kind={kind} rows={available?source[kind]:null}/>
    </>
  }
  createRoot(document.querySelector('main')).render(<Fixture/>)
 `}
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={
 nl:['CSV exporteren','De CSV kon niet worden geëxporteerd. Probeer opnieuw.','Naam','Functie','Nummer'],
 fr:['Exporter en CSV',"Impossible d’exporter le fichier CSV. Réessayez.",'Nom','Fonction','Numéro'],
 en:['Export CSV','Could not export the CSV. Try again.','Name','Role','Number'],
 de:['CSV exportieren','Die CSV-Datei konnte nicht exportiert werden. Versuche es erneut.','Name','Funktion','Nummer'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async([locale,[label,error,...firstColumns]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',acceptDownloads:true})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',cause=>errors.push(cause.message))
    await page.route('**/*',route=>{
     const url=route.request().url()
     if(url===bundleUrl)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(url===origin+'/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      localStorage.setItem('uptilldawn-modern-locale','${locale}');window.blockDownload=true;
      const real=URL.createObjectURL;URL.createObjectURL=blob=>{if(window.blockDownload)throw new Error('Temporary local browser download issue');return real.call(URL,blob)};
      </script><script src="/export.js"></script>`})
     if(url===origin+'/favicon.ico')return route.fulfill({status:204})
     unexpected.push(url);return route.abort()
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture')
    const tap=x=>mobile?x.tap():x.click()
    const download=page.getByRole('button',{name:label,exact:true})
    const toggle=page.getByRole('button',{name:'Toggle confirmed rows'})
    for(const [i,[kind,filename]] of [['inventory','werkplek-inventaris.csv'],['shifts','mijn-diensten.csv'],['documents','administratie-documenten.csv']].entries()){
     await page.getByLabel('Fixture type').selectOption(kind)
     await tap(toggle);assert.equal(await download.isDisabled(),true)
     await tap(toggle);assert.equal(await download.isEnabled(),true)
     await page.evaluate(()=>window.blockDownload=true)
     await tap(download)
     await page.getByRole('alert').getByText(error,{exact:true}).waitFor({timeout:3000})
     assert.equal(await download.isEnabled(),true)
     await page.evaluate(()=>window.blockDownload=false)
     const result=page.waitForEvent('download')
     await tap(download)
     const file=await result
     assert.equal(file.suggestedFilename(),filename)
     const csv=await readFile(await file.path(),'utf8')
     assert.ok(csv.startsWith('\ufeff"'+firstColumns[i]+'";'),locale+': '+kind)
     const expected=rows[kind][0].map(value=>'"'+(value??'')+'"').join(';')
     assert.equal(csv.split('\r\n')[1],expected)
     assert.equal(await page.getByRole('alert').count(),0)
    }
    assert.equal(new URL(page.url()).pathname,'/fixture')
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log('PASS actual Worker inventory, shift and document CSV export/recovery',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
