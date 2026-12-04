import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const load=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
test('register practice remains behind the existing signed God session in Main only',()=>{
 const page=load('app/god-mode/page.tsx')
 assert.ok(page.indexOf("if(valid!==true)redirect('/god-mode/login')")<page.indexOf('<RegisterPractice'))
 assert.match(page,/if\(environment\.id!=='main'\)redirect\('\/god-mode'\)/)
 assert.match(page,/environment\.id==='main'&&<Link href="\/god-mode\?practice=register"/)
 const practice=load('components/god-mode/register-practice.tsx')
 assert.doesNotMatch(practice,/fetch\(|\.rpc\(|createClient\(|localStorage|sessionStorage|window\.open\(/)
 assert.match(practice,/active&&<button[^>]+panel==='bar'/)
})
