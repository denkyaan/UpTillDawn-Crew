import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'

test('the 15-session release check waits for the real briefing and proves persisted acknowledgement',()=>{
 const script=readFileSync('scripts/15-bot-browser-test.mjs','utf8')
 const lifecycle=script.slice(script.indexOf('async function loginLifecycle'),script.indexOf('// The concurrent smoke phase'))
 assert.match(lifecycle,/await loginBrowserContext\(context,/)
 assert.doesNotMatch(lifecycle,/\bdata\.user|app-tour/)
 assert.match(script,/await briefingArticle\.waitFor\(\{state:'visible',timeout:20000\}\)/)
 assert.match(script,/await persistedBriefing\.waitFor\(\{state:'visible',timeout:20000\}\)/)
 assert.match(script,/from\('briefing_acknowledgements'\)[\s\S]{1,220}\.eq\('user_id',profile\.data\.id\)/)
})

test('the exact public offline assets load without an authenticated session or wildcard JS exemption',()=>{
 const proxy=readFileSync('proxy.ts','utf8')
 const routePattern=proxy.split('\n').map(l=>l.trim()).find(l=>l.startsWith("'/((?!"))
 const matcher=new RegExp(String.raw`^${JSON.parse('"'+routePattern.slice(1,-2)+'"')}$`)
 const middleware=readFileSync('lib/supabase/middleware.ts','utf8')
 const workflow=readFileSync('.github/workflows/ci.yml','utf8')
 for(const asset of ['sw.js','offline-content.js','offline.html','offline-public.html']){
  assert.ok(existsSync('public/'+asset))
  assert.ok(middleware.includes("'/" + asset+"'"))
  assert.equal(matcher.test('/'+asset),false)
 }
 for(const path of ['/admin','/private.js','/workplaces/offline.html','/sw.js-extra','/offline.html-more','/god-mode'])
  assert.equal(matcher.test(path),true,path)
 assert.match(workflow,/for asset in sw.js offline-content.js offline.html offline-public.html/)
 assert.match(workflow,/expected 200 without redirects/)
})
