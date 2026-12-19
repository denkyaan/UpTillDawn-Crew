// Exact built Main candidate with synthetic signed roles and loopback RPCs only.
// No credentials, real records, payments or hosted mutations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const origin='http://127.0.0.1:55455'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database))
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161'
const archived='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d',expires=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,user:actor}
const root=(process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))).replace(/\/$/,'')
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55455,'127.0.0.1',r))
const authz=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
const event={id:eventId,name:'Synthetic visible event',status:'draft',start_at:'2034-01-03T19:00:00Z'}
const defaultSettings={vouchersPerStrip:5,allowHalf:false,minimumCents:1000,amounts:[200,500,1000,2000,5000]}
const contactId='ca94981d-afad-4dda-8fe1-5d04339af88f'
const counterparty={id:contactId,name:'Synthetic customer',kind:'customer',vat_number:'Fixture VAT',enterprise_number:'Fixture number',email:null,street_address:null,postal_code:null,city:null,country_code:null}
const expected={
 nl:{strip:'Bijvoorbeeld: vul 5',min:'Bedrag dat iemand minimaal',optional:'Optioneel.'},
 en:{strip:'For example, enter 5',min:'The lowest amount',optional:'Optional.'},
 fr:{strip:'Par exemple, saisissez 5',min:'Montant minimum',optional:'Facultatif.'},
 de:{strip:'Gib z. B. 5',min:'Niedrigster Betrag',optional:'Optional.'},
}
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,words] of Object.entries(expected)) for(const mobile of [false,true]){
  const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try {
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let writes=0,unexpectedReceipt=true,tariff={settings:{...defaultSettings,voucherCents:200},revision:1,locked:false,reason:null}
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key.endsWith('_save')||(!loc.pathname.includes('/rpc/')&&['POST','PATCH','DELETE'].includes(method)))writes++
    if(key==='upt_admin_paper_token_tariff_eco_save'){
     const a=r.request().postDataJSON()
     assert.equal(a.p_revision,tariff.revision);assert.equal(a.p_event,eventId)
     assert.equal(a.p_voucher,300);assert.equal(a.p_half,true)
     assert.equal(a.p_cup_cents,tariff.revision===1?150:null)
     const settings={...defaultSettings,voucherCents:300,allowHalf:true}
     if(a.p_cup_cents!==null)settings.ecoCupCents=a.p_cup_cents
     if(unexpectedReceipt){
      unexpectedReceipt=false
      return r.fulfill({status:200,json:{...tariff,settings:{...settings,minimumCents:1500},revision:tariff.revision+1},headers})
     }
     tariff={...tariff,settings,revision:tariff.revision+1}
     return r.fulfill({status:200,json:tariff,headers})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?authz:key==='event_members'?[{event_id:eventId}]:
     key==='events'?[event]:key==='admin_counterparties'?[counterparty]:
     key==='upt_admin_paper_token_tariff_get'?tariff:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await context.newPage()
   async function help(input,prefix,example){
    await input.waitFor()
    const description=await input.getAttribute('aria-describedby')
    assert.ok(description)
    // Resolve through DOM rather than assuming React's generated ID format.
    const connected=await input.evaluate(field=>{
     const span=document.getElementById(field.getAttribute('aria-describedby'))
     return {text:span?.textContent?.trim(),visible:!!span?.getClientRects().length}
    })
    assert.equal(connected.visible,true);assert.ok(connected.text?.startsWith(prefix),connected.text)
    if(example)assert.ok(connected.text.includes(example))
    return description
   }
   await page.goto(origin+'/portals/administration/sales?tab=tokens&event='+eventId,{waitUntil:'domcontentloaded'})
   const register=page.locator('[data-token-settings]')
   await help(register.locator('input[inputmode=numeric]'),words.strip,'5')
   const price=register.locator('input[required][inputmode=decimal]').first()
   const [priceHint,tileHint]={
    nl:['De prijs van één papieren bonnetje.','Dit bedrag telt op bij het totaal aan de tokenkassa.'],
    en:['The price of one paper voucher.','This amount is added to the total at the token desk.'],
    fr:['Le prix d’un ticket papier.','Ce montant s’ajoute au total à la caisse des jetons.'],
    de:['Der Preis für einen Papierbon.','Dieser Betrag wird an der Token-Kasse zum Gesamtbetrag addiert.'],
   }[locale]
   await help(price,priceHint)
   const amountTiles=await register.locator('fieldset fieldset input').all()
   assert.equal(amountTiles.length,5)
   for(const tile of amountTiles)await help(tile,tileHint)

   await help(register.locator('input[required][inputmode=decimal]').nth(1),words.min,'5')
   const cup=register.locator('[data-eco-cup-preview]'),activate=control=>mobile?control.tap():control.click()
   const [heading,amount,note]={
    nl:['Beker / eco-token instellen','Bedrag per beker (€)','Optioneel.'],
    fr:['Configurer le gobelet / jeton éco','Montant par gobelet (€)','Facultatif.'],
    en:['Set up cup / eco token','Amount per cup (€)','Optional.'],
    de:['Becher / Öko-Token einstellen','Betrag pro Becher (€)','Optional.'],
   }[locale]
   await activate(cup.getByText(heading,{exact:true}))
   const amountField=cup.getByLabel(amount,{exact:true})
   await help(amountField,note)
   await amountField.fill('1,50')
   await cup.locator('[data-eco-cup-inexact]').waitFor()
   const halves=register.getByRole('checkbox')
   await activate(halves)
   await cup.locator('[data-eco-cup-inexact]').waitFor()
   await price.fill('3')
   await cup.locator('[data-eco-cup-per-item]').waitFor()
   const half={nl:'1 halve bon',fr:'1 demi-ticket',en:'1 half voucher',de:'1 halber Bon'}[locale]
   assert.equal(await cup.locator('[data-eco-cup-per-item]').textContent(),half)
   assert.match(await cup.locator('[data-eco-cup-example]').textContent(),/^1 .+ \+ 1 /)
   assert.match(await cup.textContent(),/3 \/ 4/)
   await amountField.fill('')
   assert.equal(await cup.evaluate(details=>details.open),true,'Clearing the optional amount must not close the editor')
   assert.equal(await amountField.evaluate(input=>input===document.activeElement),true,'The cashier amount can be replaced without changing focus')
   await amountField.fill('1,50')
   await cup.locator('[data-eco-cup-per-item]').waitFor()
   await amountField.press('Enter')
   assert.equal(new URL(page.url()).searchParams.get('event'),eventId)
   assert.equal(writes,0,'compatibility preview cannot persist any app state')
   await activate(halves)
   await cup.locator('[data-eco-cup-inexact]').waitFor()
   const save=register.getByRole('button',{name:({
    nl:'Instellingen opslaan',en:'Save settings',fr:'Enregistrer les paramètres',de:'Einstellungen speichern'
   })[locale],exact:true})
   assert.equal(await save.isDisabled(),true)
   await activate(halves)
   await activate(save)
   const [unknown,load,keep]={
    nl:['Opslaan niet bevestigd.','Laad opgeslagen instellingen','Behoud mijn concept'],
    en:['Save not confirmed.','Load saved settings','Keep my draft'],
    fr:['Enregistrement non confirmé.','Charger les paramètres enregistrés','Garder mon brouillon'],
    de:['Speichern nicht bestätigt.','Gespeicherte Einstellungen laden','Meinen Entwurf behalten'],
   }[locale]
   await page.getByText(unknown,{exact:false}).waitFor()
   assert.equal(await save.isDisabled(),true)
   assert.equal(await register.getByRole('status').count(),0)
   assert.equal(await amountField.inputValue(),'1,50')
   assert.equal(writes,1)
   await activate(page.getByRole('button',{name:load,exact:true}))
   await activate(page.getByRole('button',{name:keep,exact:true}))
   assert.equal(writes,1,'Viewing the stored tariff cannot replay the write')
   await activate(save)
   await register.getByRole('status').waitFor()
   assert.equal(writes,2)
   await page.reload({waitUntil:'domcontentloaded'})
   await amountField.waitFor();assert.equal(await amountField.inputValue(),'1.50')
   await amountField.fill('')
   await activate(save)
   await register.getByRole('status').waitFor()
   assert.equal(writes,3)
   await page.reload({waitUntil:'domcontentloaded'})
   await activate(cup.getByText(heading,{exact:true}))
   await amountField.waitFor()
   assert.equal(await amountField.inputValue(),'')
   await page.goto(origin+'/portals/administration/counterparties?edit='+contactId,{waitUntil:'domcontentloaded'})
   const ids=new Set()
   for(const stage of ['create','edit']) for(const type of ['vat','enterprise']){
    const field=page.locator('#counterparty-'+stage+'-'+type)
    ids.add(await help(field,words.optional,type==='vat'?'BE 0xxx.xxx.xxx':'0xxx.xxx.xxx'))
    assert.equal(await field.getAttribute('required'),null)
    if(stage==='edit')assert.equal(await field.inputValue(),type==='vat'?'Fixture VAT':'Fixture number')
   }
   assert.equal(ids.size,4)
   assert.equal(writes,3)
   console.log(JSON.stringify({locale,mobile,describedFields:13,ecoCupCompatibility:true,writes}))
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
