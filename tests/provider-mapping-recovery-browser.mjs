import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const event='aaaabbbb-cccc-dddd-eeee-000000000001'
const row={id:'aaaabbbb-cccc-dddd-eeee-000000000002',provider:'eventpay',
 external_event_id:'RAVE-OLD',event_id:event,enabled:true}
const compiled=await build({stdin:{sourcefile:'mapping-recovery.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import MappingManager from './components/administration/provider-mapping-manager'
 createRoot(document.querySelector('#root')).render(<MappingManager locale={new URLSearchParams(location.search).get('locale')} events={[{id:'${event}',name:'Fixture event'}]}/>)
`},jsx:'automatic',bundle:true,write:false})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(compiled.outputFiles[0].contents)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const labels={
 nl:['Koppelingen konden niet worden bevestigd.','Koppelingen opnieuw laden','Geen koppelingen','Koppeling toevoegen','Uitschakelen'],
 en:['Mappings could not be confirmed.','Reload mappings','No mappings','Add mapping','Disable'],
 fr:['Impossible de confirmer les associations.','Recharger les associations','Aucune association','Ajouter l’association','Désactiver'],
 de:['Zuordnungen konnten nicht bestätigt werden.','Zuordnungen neu laden','Keine Zuordnungen','Zuordnung hinzufügen','Deaktivieren'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[failed,retry,empty,add,disable]] of Object.entries(labels)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},hasTouch:mobile})
   if(mobile)await page.addInitScript(()=>{
    Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
    Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
   })
   let reads=0,writes=0,isEnabled=true
   try{
    await page.route('**/api/administration/provider-mappings**',async route=>{
     if(route.request().method()!=='GET'){
      assert.equal(route.request().method(),'PATCH')
      assert.deepEqual(route.request().postDataJSON(),{enabled:false})
      writes++;isEnabled=false
      return route.fulfill({status:503})
     }
     reads++
     if(reads===1)return route.fulfill({status:503,json:{error:'mapping_read_failed'}})
     return route.fulfill({json:{mappings:[{...row,enabled:isEnabled}],canActivate:true}})
    })
    await page.goto(origin+'/?locale='+locale)
    const alert=page.getByRole('alert')
    await alert.waitFor()
    assert.equal(await alert.textContent(),failed)
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    assert.equal(await page.getByRole('button',{name:add,exact:true}).isDisabled(),true)
    const again=page.getByRole('button',{name:retry,exact:true})
    if(mobile)await again.tap();else await again.click()
    await page.getByText('eventpay · RAVE-OLD · Fixture event',{exact:true}).waitFor()
    assert.equal(await page.getByRole('button',{name:disable,exact:true}).isEnabled(),true)
    assert.equal(await alert.count(),0)
    assert.equal(reads,2);assert.equal(writes,0)
    const toggle=page.getByRole('button',{name:disable,exact:true})
    if(mobile)await toggle.tap();else await toggle.click()
    await again.waitFor()
    assert.equal(await toggle.count(),0,'unknown mutation result must not leave the stale control')
    if(mobile)await again.tap();else await again.click()
    await page.getByText('eventpay · RAVE-OLD · Fixture event',{exact:true}).waitFor()
    assert.equal(await toggle.count(),0,'only read retry confirms stored disabled state')
    assert.equal(reads,3);assert.equal(writes,1)
   }finally{await page.close()}
  }
 }
 console.log('Provider mapping outage and read-only retry: 4 languages × mobile and desktop.')
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
