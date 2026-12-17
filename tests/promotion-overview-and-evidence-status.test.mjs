import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {listPage} from '../lib/list-query.ts'
const home=readFileSync("app/(app)/portals/promotion/page.tsx","utf8")
const tasks=readFileSync("app/(app)/portals/promotion/tasks/page.tsx","utf8")
test("promotion overview separates pending from active work using exact counts",()=>{
 assert.match(home,/const notStarted=/)
 assert.match(home,/const inProgress=/)
 assert.match(home,/const open=notStarted\+inProgress/)
 assert.match(home,/upt_my_promotion_assignment_summary/)
 assert.doesNotMatch(home,/countIsPartial/)
 for(const label of ["Nog te starten","À commencer","Not started","Noch nicht begonnen"])assert.ok(home.includes(label))
})
test("promotion task list supports stable paginated access in all four languages",()=>{
 assert.match(tasks,/\.order\("created_at",\{ascending:false\}\)\.order\("id",\{ascending:false\}\)\.range\(offset,offset\+100\)/)
 assert.match(tasks,/data\.slice\(0,100\)/)
 assert.match(tasks,/page>1/)
 assert.match(tasks,/data\?\.length\?\?0\)>100/)
 for(const label of ["Vorige","Précédent","Previous","Zurück","Volgende","Suivant","Next","Weiter"])assert.ok(tasks.includes(label))
})
test("promotion evidence history failures are visible in all supported languages",()=>{
 assert.match(tasks,/observePromotionEvidenceList\(evidence,new Set\(visibleAssignmentIds\)\)/)
 assert.match(tasks,/const evidenceUnavailable=confirmedEvidence===null/)
 assert.match(tasks,/evidenceUnavailable&&<p role="alert"/)
 for(const label of ["Bewijsstatussen konden niet","Les statuts des preuves","Evidence statuses are unavailable","Nachweisstatus nicht verfügbar"])assert.ok(tasks.includes(label))
})

test("promotion pagination accepts numeric pages beyond the first",()=>{
 assert.ok(tasks.includes('listPage(rawPage,9999)'))
 assert.equal(listPage('2',9999),2)
 assert.equal(listPage('51',9999),51)
 assert.doesNotMatch(tasks,/\\\\d\{0,3\}/)
})

test("promotion evidence histories use one indexed lookup per assignment",()=>{
 assert.match(tasks,/new Map<string,typeof evidenceRows>\(\)/)
 assert.match(tasks,/evidenceByAssignment\.set\(entry\.assignment_id,history\)/)
 assert.match(tasks,/evidenceByAssignment\.get\(item\.id\)/)
 assert.doesNotMatch(tasks,/evidenceRows\.(?:find|filter)\(/)
})

test("promotion evidence history is scoped to the current assignment page",()=>{
 assert.match(tasks,/visibleAssignmentIds=\(data\?\?\[\]\)\.slice\(0,100\)\.map\(item=>item\.id\)/)
 assert.match(tasks,/\.in\("assignment_id",visibleAssignmentIds\)/)
 assert.match(tasks,/\.limit\(1000\)/)
 assert.match(tasks,/evidenceRows\.length===1000/)
})

test("promotion pagination never links outside its accepted numeric page range",()=>{
 assert.match(tasks,/page<9999&&\(data\?\.length\?\?0\)>100/)
 assert.match(tasks,/\?page=\$\{page\+1\}/)
})
