import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const app=(await build({bundle:true,write:false,jsx:'automatic',stdin:{
 resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {RoleManagementForm,RoleQuickAction} from './app/(app)/portals/roles/role-management-form'
  const locale=new URL(location.href).searchParams.get('locale')
  const id='01234567-89ab-4cde-89ab-012345678902'
  createRoot(document.querySelector('main')).render(<>
   <div id="manage"><RoleManagementForm locale={locale} users={[{id,full_name:'Synthetic crew member'}]}/></div>
   <div id="quick"><RoleQuickAction locale={locale} userId={id} portal="promotion" role="promoter" action="approve"/></div>
  </>)
 `
},plugins:[{name:'role-transport-fixture',setup(b){
 b.onResolve({filter:/^(next\/navigation|@\/lib\/actions\/portal-roles)$/},args=>({path:args.path,namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='next/navigation'?
  'export const useRouter=()=>({refresh(){window.fixtureRefresh=(window.fixtureRefresh||0)+1}})':
  'export const changePortalRole=async form=>{const result=await fetch("/fixture-role",{method:"POST",body:form});return (await result.json()).confirmed?undefined:false}'
 }))
}}]})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(app)}
 res.setHeader('Content-Type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const origin='http://127.0.0.1:'+server.address().port
const expected={
 nl:['Niet bevestigd','Rolwijziging opgeslagen'],fr:['Modification non confirmée','Rôle mis à jour'],
 en:['Change unconfirmed','Role change saved'],de:['Änderung nicht bestätigt','Rollenänderung gespeichert'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[uncertain,saved]] of Object.entries(expected))for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:900}}), seen=[]
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==origin)return route.abort()
   if(url.pathname!=='/fixture-role')return route.continue()
   const data=route.request().postData()
   seen.push(data)
   return route.fulfill({json:{confirmed:seen.length>2}})
  })
  const url=origin+'/portals/roles?locale='+locale
  await page.goto(url)
  const manage=page.locator('#manage'), quick=page.locator('#quick')
  await manage.locator('select[name=portal]').selectOption('administration')
  await manage.getByRole('button').click()
  await manage.getByRole('status').filter({hasText:uncertain}).waitFor()
  assert.equal(await manage.getByRole('button').isDisabled(),true)
  assert.equal(await manage.locator('select[name=portal]').inputValue(),'administration')
  assert.match(seen[0],/administrative_staff/)
  await quick.getByRole('button').click()
  await quick.getByRole('status').filter({hasText:uncertain}).waitFor()
  assert.equal(await quick.getByRole('button').isDisabled(),true)
  assert.match(seen[1],/promoter/)
  assert.equal(seen.length,2)
  assert.equal(await page.evaluate(()=>window.fixtureRefresh),undefined)
  assert.equal(page.url(),url)
  await page.reload()
  await quick.getByRole('button').click()
  await quick.getByRole('status').filter({hasText:saved}).waitFor()
  assert.equal(await page.evaluate(()=>window.fixtureRefresh),1)
  assert.equal(seen.length,3)
  console.log('PASS portal role '+locale+' '+width+' preserves selection; no refresh on uncertainty')
  await page.close()
 }
}finally{await browser.close();server.close()}
