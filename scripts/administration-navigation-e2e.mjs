import {loginBrowserContext} from './local-portal-login.mjs'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {administrationNavigationGroups} from '../lib/administration/navigation.ts'

const base=process.env.BOT_TEST_BASE_URL||'http://127.0.0.1:3000'
const url=process.env.BOT_SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,password=process.env.BOT_TEST_PASSWORD
if(!url||!key||!password)throw Error('Missing isolated browser credentials')
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname)||!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Navigation E2E requires isolated local services')
// Browser acceptance must follow the real navigation configuration. Contacts was
// deliberately retired in favor of the single Customers & suppliers workflow.
// An independent hard-coded list silently reintroduced obsolete UI expectations.
const groups=Object.fromEntries(
 administrationNavigationGroups
  .filter(group=>group.key!=='overview')
  .map(group=>[group.key,[...group.slugs]])
)
const canonicalSlugs=Object.values(groups).flat()
assert.equal(new Set(canonicalSlugs).size,canonicalSlugs.length,'Every Administration subtab must have one canonical navigation entry')
assert.ok(canonicalSlugs.includes('counterparties'),'The canonical Customers & suppliers register must remain accessible')
assert.ok(!canonicalSlugs.includes('contacts'),'Retired duplicate Contacts shortcut must remain absent')
const checks=[],failures=[]
await mkdir('test-results/administration-navigation',{recursive:true})
const browser=await chromium.launch({headless:true})
try{
 for(const role of [{name:'Admin',email:'bot-01-admin-nl@bots.uptilldawn.test'},{name:'Administration',email:'bot-04-staff-de@bots.uptilldawn.test'}]){
  for(const viewport of [{width:390,height:844},{width:1280,height:800}]){
   const context=await browser.newContext({viewport,locale:'en'})
   await context.addInitScript(()=>{localStorage.setItem('uptilldawn-admin-selection-v1',JSON.stringify({eventId:'00000000-0000-4000-8000-00000000e2e1',workplaceId:null,userId:null,shiftId:null,focus:null}));sessionStorage.setItem('uptilldawn-return-after-login','/events')})
   const page=await context.newPage(),errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   try{
    await loginBrowserContext(context,{base,portal:'administration',email:role.email,password})
    const response=await page.goto(base+'/portals/administration',{waitUntil:'networkidle'})
    assert.equal(response.status(),200)
    for(const [category,slugs] of Object.entries(groups)){
     const available=slugs.filter(slug=>slug!=='promotion-discipline'||role.name==='Admin')
     const targets=available
     for(const slug of targets){
      await page.locator(`[data-administration-category="${category}"]`).click()
      const link=page.locator(`[data-administration-subtab="${slug}"]`)
      const target=await link.getAttribute('href')
      assert.ok(target?.startsWith('/portals/administration/'),slug+' must remain inside administration')
      assert.equal(await link.count(),1,slug+' must have exactly one navigation link')
      assert.equal(await link.isVisible(),true,slug+' navigation link must be visible')
      assert.equal(await link.isEnabled(),true,slug+' navigation link must be enabled')
      assert.ok(!target.includes('/login/'),slug+' must not redirect to login')
      // Next.js may navigate through its client router without a document request.
      // Assert the final URL and rendered portal state instead of requiring a
      // network response that is absent for legitimate client-side navigation.
      await link.click()
      await page.waitForURL(u=>u.pathname===target,{timeout:30000})
      const directResponse=await context.request.get(base+target,{maxRedirects:0})
      assert.equal(directResponse.status(),200,slug+' direct route returned HTTP '+directResponse.status())
      await page.waitForLoadState('networkidle',{timeout:10000}).catch(()=>{})
      // The subtab drawer intentionally closes after navigation. Reopen the
      // category to inspect the active subtab instead of waiting on a hidden
      // and unmounted link.
      if(slug==='sales'){
       await page.locator('[data-sales-report]').waitFor({state:'visible'})
       assert.equal(new URL(page.url()).pathname,target,'Sales must stay inside Administration')
       if(role.name==='Administration'){
        assert.equal(await page.locator('[data-sales-scope="assigned"]').count(),1,'Administration Sales must show its scoped access')
        assert.equal(await page.locator('[data-tour="price-lists"]').count(),0,'Administration Sales must not show Admin price-list controls')
       }
      }
      assert.equal(await page.locator(`[data-administration-category="${category}"]`).getAttribute('aria-pressed'),'true',slug+' lost its category')
      assert.equal(await page.locator(`[data-administration-category="${category}"]`).getAttribute('aria-expanded'),'false',slug+' drawer did not close after navigation')
      await page.locator(`[data-administration-category="${category}"]`).click()
      assert.equal(await page.locator(`[data-administration-subtab="${slug}"]`).getAttribute('aria-current'),'page',slug+' lost active subtab')
      // Restore the closed-drawer state before testing the next subtab.
      await page.locator(`[data-administration-category="${category}"]`).click()
      assert.equal(await page.locator(`[data-administration-category="${category}"]`).getAttribute('aria-expanded'),'false',slug+' drawer did not close on toggle')
      assert.equal(await page.locator('[data-layout-key]').count(),0,slug+' rendered personnel navigation')
      assert.ok(new URL(page.url()).pathname.startsWith('/portals/administration/'),slug+' left the administration portal')
      assert.ok(!/application error|internal server error|this page could not be found/i.test(await page.locator('body').innerText()))
      checks.push({role:role.name,width:viewport.width,category,slug,path:new URL(page.url()).pathname})
     }
    }
    const header=page.locator('header').first()
    const notificationLink=header.locator('a[href="/portals/administration/modules/notifications"]')
    assert.equal(await notificationLink.count(),1,'administration notifications link missing')
    await notificationLink.click()
    await page.waitForURL('**/portals/administration/modules/notifications')
    assert.equal(await page.locator('[data-layout-key]').count(),0,'notifications rendered personnel navigation')
    // The profile link is visible at desktop width; both dedicated routes must keep the shell.
    if(viewport.width>=1000){
     await header.locator('a[href="/portals/administration/profile"]').click()
     await page.waitForURL('**/portals/administration/profile')
     assert.equal(await page.locator('[data-layout-key]').count(),0,'profile rendered personnel navigation')
    }
    await header.locator('a[href="/portals/administration"]').click()
    await page.waitForURL('**/portals/administration')
    assert.deepEqual(errors,[],role.name+' uncaught browser errors')
    console.log('PASS administration navigation:',role.name,viewport.width)
   }catch(error){
    const pageText=(await page.locator('body').innerText({timeout:3000}).catch(()=>"")).slice(0,700)
    const http=(await context.request.get(page.url(),{maxRedirects:0,timeout:5000}).then(r=>r.status()).catch(()=>'unavailable'))
    failures.push({role:role.name,width:viewport.width,path:page.url(),error:String(error.message||error),http,pageText,uncaught:errors.slice(0,4)})
    await page.screenshot({path:`test-results/administration-navigation/${role.name}-${viewport.width}.png`,fullPage:true}).catch(()=>{})
   }finally{await context.close()}
  }
 }
 const loginContext=await browser.newContext({viewport:{width:390,height:844},locale:'en'})
 try{
  const loginPage=await loginContext.newPage()
  await loginPage.goto(base+'/login/administration',{waitUntil:'networkidle'})
  await loginPage.locator('input[name="email"]').fill('bot-01-admin-nl@bots.uptilldawn.test')
  await loginPage.locator('input[name="password"]').fill(password)
  await loginPage.locator('button[type="submit"]').click()
  await loginPage.waitForURL('**/portals/administration',{timeout:30000})
  assert.equal(new URL(loginPage.url()).pathname,'/portals/administration')
  checks.push({role:'Admin real login',path:'/portals/administration'})
  console.log('PASS administration sign-in through the real login form')
 }catch(error){failures.push({role:'Admin real login',error:String(error.message||error)})}
 finally{await loginContext.close()}
}finally{await browser.close()}
await writeFile('test-results/administration-navigation/result.json',JSON.stringify({checks,failures},null,2))
console.log(JSON.stringify({clicks:checks.length,failures},null,2))
if(failures.length)process.exitCode=1
