/**
 * Browser E2E routing contract. Only known, intentional legacy aliases are
 * accepted; an unexpected role switch or redirect must still fail the test.
 */
const canonicalAliases = new Map([
  ['/portals/administration/overview', '/portals/administration'],
  ['/portals/administration/contacts', '/portals/administration/counterparties'],
  ['/portals/administration/modules/contacts', '/portals/administration/counterparties'],
])

export function expectedPortalDestination(path) {
  return canonicalAliases.get(path) ?? path
}

/** Match the complete browser destination; action links may use a query and fragment. */
export function browserDestination(value) {
  const url = value instanceof URL ? value : new URL(value)
  return url.pathname + url.search + url.hash
}

export const administrationSync='/portals/administration/sync'

export async function clickAdministrationOfflineDetails(tab){
 // Simulate the connection-loss signal in this tab, without blocking requests
 // to the local CI server or adding any queued work. Wait for the listener
 // after hydration; the brief mount-time "syncing" banner is not a fixture.
 const link=tab.locator('[data-sync-state="offline"] a[href="'+administrationSync+'"]')
 await tab.waitForFunction(path=>{
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false})
  window.dispatchEvent(new Event('offline'))
  return Boolean(document.querySelector('[data-sync-state="offline"] a[href="'+path+'"]'))
 },administrationSync,{polling:100,timeout:15000})
 await Promise.all([
  tab.waitForURL(u=>browserDestination(u)===administrationSync,{timeout:20000,waitUntil:'domcontentloaded'}),
  link.click({timeout:15000}),
 ])
 await tab.locator('[data-sync-center]').getByRole('heading',{level:1}).waitFor({state:'visible',timeout:15000})
 if(browserDestination(tab.url())!==administrationSync||await tab.locator('[data-layout-key]').count()){
  throw Error('offline details left the Administration workspace: '+browserDestination(tab.url()))
 }
}
