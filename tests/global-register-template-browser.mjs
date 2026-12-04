import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const stock=[{id:'cola',name:'Bar · Cola'},{id:'water',name:'Bar · Water'},{id:'shirt',name:'Merch · Shirt'}]
const stations={bar:{revision:null,tiles:[],photos:{}},merch:{revision:null,tiles:[],photos:{}}}
const writes=[]
const fixture={name:'register-templates-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-rpc',namespace:'register'}))
 b.onLoad({filter:/.*/,namespace:'register'},()=>({contents:`export const createClient=()=>({rpc:async(name,body)=>
  (await fetch('/rpc/'+name,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})).json()})`}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'default-register-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GlobalRegisterTemplate} from './components/administration/global-register-template'
 createRoot(document.querySelector('main')).render(<GlobalRegisterTemplate locale="nl"/>)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js',plugins:[fixture]})
const assets=new Map(outputFiles.map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',file.contents]))
const server=createServer(async(req,res)=>{
 if(assets.has(req.url)){
  res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');res.end(assets.get(req.url));return
 }
 if(req.url.startsWith('/rpc/')){
  const name=req.url.slice(5)
  let body=''
  for await(const chunk of req)body+=chunk
  const p=JSON.parse(body),station=stations[p.p_station]
  const reply=(data,error=null)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({data,error}))}
  if(!station||p.p_event!==undefined)return reply(null,{code:'invalid-scope'})
  if(name==='upt_own_register_template_snapshot')return reply({revision:station.revision,stock,canArchive:false,stockLimited:false,
   tiles:station.tiles.map(t=>({...t,hasPhoto:Boolean(station.photos[t.catalogItemId])}))})
  if(name==='upt_own_register_template_photos')return reply(Object.fromEntries(p.p_items.filter(id=>station.photos[id]).map(id=>[id,station.photos[id]])))
  if(name==='upt_own_register_template_edit'){
   if(p.p_revision!==station.revision)return reply(null,{code:'40001'})
   const change=p.p_change
   writes.push([p.p_station,p.p_action])
   if(p.p_action==='save'){
    const {id,photo,...tile}=change
    const index=station.tiles.findIndex(t=>t.catalogItemId===id)
    if(index<0)station.tiles.push(tile);else station.tiles[index]=tile
    if(photo)station.photos[tile.catalogItemId]=photo
   }else if(p.p_action==='reorder'){
    station.tiles=change.ids.map(id=>station.tiles.find(t=>t.catalogItemId===id))
   }else if(p.p_action==='remove'){
    station.tiles=station.tiles.filter(t=>t.catalogItemId!==change.id)
    delete station.photos[change.id]
   }
   station.revision=String(writes.length)
   return reply(null)
  }
  return reply(null,{code:'unexpected'})
 }
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url=`http://127.0.0.1:${server.address().port}`
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const desktop=await browser.newPage({viewport:{width:1280,height:850}})
 await desktop.goto(url)
 const grid=desktop.locator('[data-admin-register-grid]')
 await grid.waitFor()
 async function add(id,label,price,photo=false){
  await grid.getByRole('button',{name:'Tegel toevoegen',exact:true}).click()
  await desktop.getByLabel('Naam',{exact:true}).fill(label)
  await desktop.getByLabel('Voorraadartikel',{exact:true}).selectOption(id)
  await desktop.getByLabel(price.includes(',')?'Prijs (€)':'Prijs (bonnetjes)',{exact:true}).fill(price)
  if(photo){
   await desktop.getByLabel('Tegelkleur').fill('#cc3355')
   const png=await desktop.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32
    const g=canvas.getContext('2d');g.fillStyle='red';g.fillRect(0,0,32,32)
    return canvas.toDataURL('image/png').split(',')[1]
   })
   await desktop.getByLabel('Foto uploaden').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  }
  await desktop.getByRole('button',{name:'Opslaan',exact:true}).click()
  await grid.getByRole('button',{name:label,exact:true}).waitFor()
 }
 await add('cola','Cola met foto','2',true)
 const cola=grid.getByRole('button',{name:'Cola met foto',exact:true})
 assert.equal(await cola.evaluate(b=>b.style.getPropertyValue('--product-accent')),'#cc3355')
 await cola.locator('img').waitFor()
 assert.equal(await cola.locator('img').evaluate(i=>i.complete&&i.naturalWidth===32),true)
 await cola.click()
 assert.equal(await desktop.getByRole('button',{name:'Uit de kassa halen'}).count(),0)
 await desktop.getByRole('button',{name:'Annuleren',exact:true}).click()
 await add('water','Water','1')
 await desktop.getByRole('button',{name:'Merch',exact:true}).click()
 await add('shirt','Shirt','14,95')
 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1})
 await mobile.goto(url)
 const mobileGrid=mobile.locator('[data-admin-register-grid]')
 const first=mobileGrid.getByRole('button',{name:'Cola met foto',exact:true})
 await first.waitFor()
 const box=await first.boundingBox()
 const touch=await mobile.context().newCDPSession(mobile)
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)}]})
 await mobile.getByText('Kies waar deze tegel moet komen.').waitFor()
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await mobileGrid.getByRole('button',{name:'Water',exact:true}).tap()
 await mobile.getByText('Tegels gerangschikt',{exact:true}).waitFor()
 await mobile.reload()
 await first.waitFor()
 assert.deepEqual(await mobileGrid.locator('button[data-selected]').evaluateAll(nodes=>nodes.map(b=>b.getAttribute('aria-label'))),['Water','Cola met foto'])
 assert.equal(await mobile.getByRole('button',{name:'Afrekenen'}).count(),0)
 assert.deepEqual(writes,[['bar','save'],['bar','save'],['merch','save'],['bar','reorder']])
 console.log('Default register browser: no event needed, real desktop JPEG/colour/edit and both stations, mobile long-press reorder and reload. Fixture only.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
