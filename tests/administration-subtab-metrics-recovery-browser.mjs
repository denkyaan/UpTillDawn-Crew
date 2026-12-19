import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const labels={
 nl:['Status opnieuw ophalen','Niet beschikbaar'],
 fr:['Actualiser l’état','Indisponible'],
 en:['Retry status checks','Unavailable'],
 de:['Status erneut abrufen','Nicht verfügbar']
}
let bundle
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','application/javascript; charset=utf-8');return res.end(bundle)}
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'administration-subtab-metric-recovery',bundleUrl:origin+'/fixture.js',
 tracked:['components/administration/administration-subtab-status.tsx','lib/administration/subtab-metric-reads.ts','lib/administration/ticket-sales-summary.ts']})
let browser
try{
 const {outputFiles}=await build({
  bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
  stdin:{sourcefile:'administration-subtab-browser-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {BrowserRouter} from 'react-router-dom'
   import {AdministrationSubtabStatus} from './components/administration/administration-subtab-status'
   const locale=new URL(location.href).searchParams.get('locale')
   document.documentElement.lang=locale
   createRoot(document.querySelector('main')).render(<BrowserRouter><AdministrationSubtabStatus locale={locale} admin={false}/></BrowserRouter>)
  `},
  alias:{'@':root,'next/link':resolve(root,'modern/src/compat/link.tsx'),'react-router-dom':resolve(root,'modern/node_modules/react-router-dom'),react:resolve(root,'node_modules/react'),'react-dom':resolve(root,'node_modules/react-dom')},
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'mock-signed-subtab-reads',setup(plugin){
   plugin.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'client',namespace:'fixture'}))
   plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
    export const createClient=()=>{
     window.subtabFixture={count:{},recover:false}
     const query=table=>{
      const result={
       select(){return result},in(){return result},order(){return result},limit(){return result},eq(){return result},
       abortSignal(signal){
        if(!signal||signal.aborted)throw Error('missing active scope')
        const fixture=window.subtabFixture
        fixture.count[table]=(fixture.count[table]||0)+1
        if(table==='admin_artist_bookings'&&!fixture.recover)return Promise.reject(Error('temporary status outage'))
        if(table==='upt_ticket_sales_summary'){
         const row={event_id:'123e4567-e89b-42d3-a456-426614174000',source:'fixture',sale_rows:'2',quantity:'3',gross_cents:'1500'}
         return Promise.resolve({data:fixture.recover?[row]:[row,{...row,quantity:'4'}],error:null})
        }
        const count=table==='admin_artist_bookings'?3:table==='sales_transactions'?7:0
        return Promise.resolve({count,data:[],error:null})
       }
      }
      return result
     }
     return {from:query,rpc:query}
    }
   `}))
  }}],...plan.buildOptions,
 })
 bundle=outputFiles.find(f=>f.path.endsWith('fixture.js')).contents
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const cases=Object.keys(labels).flatMap(locale=>[false,true].map(mobile=>[locale,mobile]))
 await Promise.all(cases.map(async([locale,mobile])=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   await evidence?.start(page)
   await page.goto(origin+'/portals/administration?locale='+locale)
   const metric=slug=>page.locator('[data-administration-subtab-status="'+slug+'"]')
   const artists=metric('artists')
   const sales=metric('sales')
   const ticketing=metric('ticketing')
   const button=page.getByRole('button',{name:labels[locale][0],exact:true})
   await button.waitFor()
   assert.match(await artists.innerText(),new RegExp(labels[locale][1]))
   assert.equal(await artists.getByRole('status').innerText(),'—')
   assert.match(await ticketing.innerText(),new RegExp(labels[locale][1]))
   assert.equal(await ticketing.getByRole('status').innerText(),'—')
   assert.equal(await sales.getByRole('status').innerText(),'7')
   assert.equal(await sales.getAttribute('href'),'/portals/administration/sales')
   assert.equal(await page.evaluate(()=>window.subtabFixture.count.promotion_evidence||0),0)
   await page.evaluate(()=>{window.subtabFixture.recover=true})
   await button.click()
   await artists.getByRole('status').getByText('3',{exact:true}).waitFor()
   assert.equal(await ticketing.getByRole('status').innerText(),'3')
   assert.equal(await sales.getByRole('status').innerText(),'7')
   assert.equal(new URL(page.url()).pathname,'/portals/administration')
   assert.equal(await page.evaluate(()=>window.subtabFixture.count.admin_artist_bookings),2)
   await evidence?.finish(page)
   console.log('PASS Administration rejects duplicate ticket groups and recovers without losing confirmed siblings',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
