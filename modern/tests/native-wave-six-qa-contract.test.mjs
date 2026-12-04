import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {execFileSync} from "node:child_process"

const script=new URL("./qa-native-wave-six-signed-http.mjs",import.meta.url)
const source=readFileSync(script,"utf8")
test("sixth-wave QA script compiles, checks all ten public action IDs and only safe signed negative tests",()=>{
 execFileSync(process.execPath,["--check",script.pathname],{stdio:"pipe",timeout:12000})
 assert.ok(source.includes("assert.equal(nativeCatalogAdminActionIds.length,9)"))
 assert.ok(source.includes("assert.equal(nativeCatalogManagerActionIds.length,1)"))
 assert.ok(source.includes("assert.equal(publicDenials,20)"))
 assert.ok(source.includes("assert.equal(signedDbDenials,18)"))
 assert.ok(source.includes('name==="workplace-catalog.ts#createCatalogWorkplace"'))
 assert.ok(source.includes('name==="workplace-catalog.ts#createCatalogItem"'))
 assert.ok(source.includes("if(bot.admin&&("))
})
test("signed checks retain their read-only QA and synthetic-target guards",()=>{
 for(const token of [
  "E2E_MAIN_QA_BASE_URL","E2E_MAIN_MODERN_QA_ORIGIN",
  'VITE_MIGRATION_ALLOW_WRITES!=="false"',
  'UPT_MIGRATION_ALLOW_WRITES:"true"',
  "const missing=randomUUID()","assert.equal(live.status(),503,",
  "assert.equal(forwards,0)"])
  assert.ok(source.includes(token),"Signed QA guard missing: "+token)
})
