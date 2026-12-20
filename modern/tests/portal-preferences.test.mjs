import test from "node:test"
import assert from "node:assert/strict"

test("mode selector is localized in all four supported app languages",async()=>{
 const {copy,languages}=await import("../src/shared/i18n.ts")
 assert.deepEqual([...languages],["nl","fr","en","de"])
 for(const locale of languages){
  const labels=copy(locale)
  for(const key of ["choosePortal","normalApp","preferenceNote"])
   assert.ok(typeof labels[key]==="string"&&labels[key].length>3)
 }
})

test("original operational pages retain their own live session and RLS checks",async()=>{
 const {readFileSync}=await import('node:fs')
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8')
 assert.match(read('modern/src/screens/original-application.tsx'),/main-source\/app\/\(app\)\/layout.tsx/)
 assert.match(read('app/(app)/layout.tsx'),/getCurrentUser\(\)/)
 assert.match(read('modern/src/compat/auth-actions.ts'),/profile.id!==session.user.id/)
 assert.match(read('modern/src/compat/auth-actions.ts'),/profile.account_blocked\|\|!profile.approved/)
})
