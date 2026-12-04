import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('Deploy main checks only its own OCR secret binding by name and never leaks values',()=>{
 const source=read('.github/workflows/deploy-main.yml')
 assert.match(source,/name: Deploy main/)
 assert.match(source,/published-main-smoke\.mjs/)
 assert.doesNotMatch(source,/wrangler secret put|secrets-bulk|workers\/scripts\/uptilldawn-production\/secrets|api\/diagnostics\/cloudmersive-ocr/)
})

test('OCR endpoint publicly fails closed before reaching the external OCR provider',()=>{
 const route=read('app/api/administration/ocr/route.ts')
 const deploy=read('.github/workflows/deploy-main.yml')
 const access=read('lib/administration/access.ts')
 const origin=route.indexOf('if(!sameOrigin(request))')
 const roles=route.indexOf('const access=await administrationAccess()')
 const credentials=route.indexOf('const key=process.env.CLOUDMERSIVE_OCR_API_KEY')
 const provider=route.indexOf('await fetch("https://api.cloudmersive.com"+path')
 assert.ok(origin>=0&&roles>origin&&credentials>roles&&provider>credentials)
 assert.match(access,/upt_can_manage_administration/)
 assert.doesNotMatch(deploy,/CLOUDMERSIVE_OCR_API_KEY\s*:\s*\$\{\{\s*secrets\./)
})
