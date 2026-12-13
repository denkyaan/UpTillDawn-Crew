import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const auth=readFileSync('lib/actions/auth.ts','utf8')
const chat=readFileSync('app/(app)/chat/page.tsx','utf8')
const dashboard=readFileSync('components/administration/administration-overview-dashboard.tsx','utf8')
const browser=readFileSync('scripts/e2e-seven-main-bots.mjs','utf8')

test('Supabase 5xx and 429 failures are not reported as wrong credentials or role denial',()=>{
 assert.match(auth,/status === 429 \|\| authCode\.includes\('rate_limit'\)/)
 assert.match(auth,/code: 'auth_rate_limited'/)
 assert.match(auth,/status >= 500/)
 assert.match(auth,/code: 'auth_temporarily_unavailable'/)
 assert.ok(auth.indexOf("code: 'auth_temporarily_unavailable'") < auth.indexOf("code: 'invalid_credentials_or_role'"))
 assert.match(auth,/await notifySecurity\('failure'/)
})
test('QA retriable Auth failures remain narrowly bounded, with hard role-denial failures',()=>{
 assert.match(browser,/for\(let attempt=1;attempt<=2&&!signedIn;attempt\+\+\)/)
 assert.match(browser,/temporaryAuthFailure=\['unexpected_action_failure','auth_temporarily_unavailable','auth_rate_limited'\]\.includes\(code\)/)
 assert.match(browser,/if\(!temporaryAuthFailure\|\|attempt===2\)/)
 assert.match(browser,/assert\.ok\(signedIn/)
 assert.match(browser,/Supabase SSR authentication cookie/)
})
test('Chat terminates read-only Supabase queries, including the optional Promotion directory on the same deadline',()=>{
 assert.match(chat,/withRequestDeadline\(8_500,signal=>readChatPage\(props,signal\)\)/)
 assert.match(chat,/if\(error\?\.name==='TimeoutError'\)return chatRecovery\(\)/)
 assert.match(chat,/await getCurrentUser\(\)\s+if\(chatSignal\.aborted\)return null/)
 assert.equal((chat.match(/\.abortSignal\(chatSignal\)/g)||[]).length,7)
 assert.match(chat,/boundedQueries\(\[/)
 assert.match(chat,/signedDirectoryPhotoUrls/)
 assert.match(chat,/const readable=\(channels\|\|\[\]\)/)
})
test('Administration remains usable and truthful when status reads hang',()=>{
 assert.match(dashboard,/const stop=browserTimeoutSignal\(16_000\)/)
 assert.match(dashboard,/Promise\.race\(\[loadOverviewData\(db,currentUserId,[^\n]+\)\.catch\(\(\)=>null\),hardStop\]\)/)
 assert.match(dashboard,/else \{setSnapshot\(null\);setLoadFailed\(true\)\}/)
 assert.match(dashboard,/data-administration-overview-loading="true"/)
 assert.match(dashboard,/loadFailed\?t\.error/)
 assert.match(dashboard,/data-administration-priority=\{item\.id\}/)
})
