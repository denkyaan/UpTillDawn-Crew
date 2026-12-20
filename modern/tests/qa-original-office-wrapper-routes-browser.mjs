import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const routes=[
 ...['automations','marketing','payroll','artists','banking','contracts','documents','inventory','invoices','logistics','permits','reports','sponsors','ticketing'].map(key=>({
  route:'/admin/management/'+key,slug:key==='payroll'?'staff':key,admin:true,
  forwards:!['automations','marketing','reports'].includes(key),
 })),
 ...['artists','automations','banking','contacts','contracts','invoices','logistics','marketing','permits','staff'].map(key=>({
  route:'/portals/administration/modules/'+key,slug:key,admin:false,
  forwards:['artists','contracts','invoices','logistics','permits','staff'].includes(key),
 })),
]
const files=routes.map(({route})=>'app/(app)'+route+'/page.tsx')
let bundle
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8')
  return res.end(bundle)
 }
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'original-office-route-wrappers',
 bundleUrl:origin+'/fixture.js',tracked:files})
let browser
try{
 const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
  alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:root,loader:'tsx',contents:[
   'import {createRoot} from "react-dom/client"',
   ...files.map((file,i)=>'import Route'+i+' from "./'+file+'"'),
   'const lookup={'+routes.map(({route},i)=>JSON.stringify(route)+':Route'+i).join(',')+'}',
   'const source=lookup[location.pathname]',
   'const query=new URLSearchParams(location.search)',
   'Promise.resolve(source({searchParams:Promise.resolve(Object.fromEntries(query))})).then(node=>createRoot(document.querySelector("main")).render(node))',
  ].join('\n')},plugins:[{name:'assert-office-module-dispatch',setup(b){
   b.onResolve({filter:/\/\[slug\]\/page$/},()=>({path:'module',namespace:'fixture'}))
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({resolveDir:root,loader:'tsx',contents:`
    export default async function({params,adminTool,searchParams}){
     const slug=(await params).slug
     const query=await searchParams
     return <output data-slug={slug} data-shell={adminTool===true?'admin':'administration'}
      data-event={query?.event||''} data-page={query?.page||''}>{slug}</output>
    }
   `}))
  }}]})
 bundle=outputFiles.find(f=>f.path.endsWith('.js')).contents
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const groups=Array.from({length:3},(_,i)=>routes.filter((_,index)=>index%3===i))
 await Promise.all(groups.map(async group=>{
  const page=await browser.newPage({serviceWorkers:'block'})
  try{
   let external=0,commands=0
   await page.route('**/*',r=>{
    if(new URL(r.request().url()).origin!==origin){external++;return r.abort()}
    if(r.request().method()!=='GET')commands++
    return r.continue()
   })
   for(const {route,slug,admin,forwards} of group){
    const target=origin+route+'?event=fictional-event&page=3'
    await evidence?.start(page)
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const output=page.locator('output')
    await output.waitFor()
    assert.equal(page.url(),target)
    assert.equal(await output.getAttribute('data-shell'),admin?'admin':'administration')
    assert.equal(await output.getAttribute('data-slug'),slug)
    assert.equal(await output.getAttribute('data-event'),forwards?'fictional-event':'')
    assert.equal(await output.getAttribute('data-page'),forwards?'3':'')
    await evidence?.finish(page)
    console.log('PASS original route preserves intended local admin shell and scope',route)
   }
   assert.deepEqual({external,commands},{external:0,commands:0})
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
