import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const load=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
test('God Mode continues to require a signed session and no longer serves a practice register',()=>{
 const page=load('app/god-mode/page.tsx')
 assert.match(page,/if\(valid!==true\)redirect\('\/god-mode\/login'\)[\s\S]*<GodStudio\/>/)
 assert.doesNotMatch(page,/RegisterPractice|register-practice|practice=register|searchParams/)
})
test('the automated practice fixture still exercises the same checkout without real writes',()=>{
 const practice=load('tests/fixtures/register-practice.tsx')
 assert.doesNotMatch(practice,/fetch\(|\.rpc\(|createClient\(|localStorage|sessionStorage|window\.open\(/)
 assert.match(practice,/active&&<button[^>]+panel==='bar'/)
})
