import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {pages,routePath} from "../modern/tooling/main-source.mjs"
const read=path=>readFileSync(path,"utf8")
const deep=read("modern/tests/deep-route-parity-qa.mjs")

test("all 21 original baseline route paths remain in expanded 44-case deep QA",()=>{
 const paths=[
  "/admin/management","/admin/time-records",
  "/portals/administration/modules/invoices","/portals/administration/modules/banking",
  "/portals/administration/modules/ticketing",
  "/portals/administration/rosters","/portals/administration/modules/contracts",
  "/portals/administration/personnel","/portals/administration/modules/inventory",
  "/portals/administration/finance","/portals/administration/modules/artists",
  "/portals/administration/timesheets",
  "/workplaces","/shifts","/briefings","/tasks","/timesheets","/notifications",
  "/portals/promotion/tasks","/portals/promotion/chats","/portals/promotion/notifications"
 ]
 const allPaths=new Set(pages.map(routePath))
 assert.equal(paths.length,21)
 for(const path of paths){
  assert.ok(allPaths.has(path),"Original Main route missing: "+path)
  assert.ok(deep.includes("'"+path+"'"),"Uncovered deep comparison: "+path)
 }
 assert.ok(deep.includes("EXPECTED!==44"),"44 actual role-route cases required")
 for(const role of ["head_admin","left_hand","right_hand","administration","responsible","staff","promotion"])
  assert.ok(deep.includes("role:'"+role+"'"),"Role missing from deep browser QA: "+role)
})
test("deep acceptance runs against live Main and modern Worker, no business form submissions",()=>{
 assert.ok(deep.includes("pacedLegacyRead(()=>page.goto(original+path"))
 assert.ok(deep.includes("await navigateOriginalWithRecovery(a,path)"))
 assert.ok(deep.includes("if(attempt===2)return response"))
 assert.ok(deep.includes("await b.goto(modern+path"))
 assert.ok(deep.includes("await login.waitForURL(url=>!url.pathname.startsWith('/login')"))
 const click=deep.indexOf("await login.locator('form button[type=\"submit\"]').click()")
 const redirect=deep.indexOf("await login.waitForURL(url=>!url.pathname.startsWith('/login')")
 const hydration=deep.indexOf("await ready(login)")
 assert.ok(click>=0&&click<redirect&&redirect<hydration,"Native auth redirect must complete before evaluating the logged-in shell")
 assert.ok(deep.includes("await matching(a,b,name)"))
 assert.ok(deep.includes("if(signins!==7||validated!==EXPECTED)"))
 assert.ok(deep.includes("DEEP_PARITY_RENDER_ERROR"))
 assert.ok(deep.includes("DEEP_PARITY_MISMATCH"))
 assert.ok(deep.includes("fullFunctionalParityVerified:false"))
 assert.ok(deep.includes("mainCutoverAllowed:false"))
 assert.ok(!deep.includes("waitForLoadState('networkidle'"))
 assert.ok(!deep.includes("waitUntil:'networkidle'"))
 assert.ok(!deep.includes("uptilldawn-chat-read"))
 assert.ok(!deep.includes("upt-source-refresh"))
 assert.ok(!deep.includes("form.submit()"))
 assert.ok(!deep.includes("VITE_MIGRATION_ALLOW_WRITES='true'"))
})
