import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {pages,routePath} from "../tooling/main-source.mjs"

test("the /events route resolves to the original page and loads the separate crew flow",()=>{
 const active=pages.filter(page=>routePath(page)==="/events")
 assert.deepEqual(active,["app/(app)/events/page.tsx"])
 const route=readFileSync(new URL("../../"+active[0],import.meta.url),"utf8")
 assert.match(route,/user.role==='staff'/)
 assert.match(route,/import\('\.\/manager-page'\)/)
})
