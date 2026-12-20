import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const layout=readFileSync("app/(app)/portals/promotion/layout.tsx","utf8")
const tasks=readFileSync("app/(app)/portals/promotion/tasks/page.tsx","utf8")
const home=readFileSync("app/(app)/portals/promotion/page.tsx","utf8")
test("suspended promotion members can read their suspension notice without bypassing access checks",()=>{
 assert.match(layout,/canOpenPortal\("promotion"/)
 assert.doesNotMatch(layout,/if\(!current\.isOwner&&!current\.realIsAdmin&&\(blockError\|\|blocked\)\)redirect/)
 assert.match(home,/!restrictionUnavailable&&blocked&&<p role="alert"/)
 assert.match(home,/restrictionUnavailable=blockError!==null\|\|typeof blocked!=="boolean"/)
 assert.match(home,/restrictionUnavailable&&<p role="alert">\{recovery.verification\}/)
 assert.match(home,/href="".*\{recovery.retry\}/)
 assert.match(tasks,/isPromotionBlocked&&!restrictionUnavailable&&<p role="alert"/)
 assert.match(tasks,/restrictionUnavailable\|\|promotionBlocked!==false/)
 assert.match(tasks,/restrictionUnavailable&&<p role="alert">\{recovery.verification\}/)
 assert.match(tasks,/href="".*\{recovery.retry\}/)
 assert.equal((tasks.match(/if\(restriction\?\.error!==null\|\|typeof restriction\.data!=="boolean"\)/g)||[]).length,2)
 assert.equal((tasks.match(/if\(restriction\.data\)throw new Error\("Promotion access blocked"\)/g)||[]).length,2)
 assert.match(tasks,/!isPromotionBlocked&&\(item\.status==="NOT STARTED"/)
 assert.match(tasks,/!isPromotionBlocked&&item\.status==="IN PROGRESS"/)
})
test("promotion task history clearly discloses bounded evidence listing",()=>{
 assert.match(tasks,/evidenceRows\.length===1000/)
 for(const phrase of ["1000 recentste bewijsindieningen","1000 derniers dépôts","1000 most recent evidence","1000 neuesten Nachweise"])assert.ok(tasks.includes(phrase))
})
