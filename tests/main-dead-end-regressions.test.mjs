import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
const read=path=>readFileSync(path,'utf8')

test('contract prerequisite opens the existing event form and the signed audit actually clicks it',()=>{
 const booking=read('app/(app)/portals/administration/modules/artists/new/page.tsx')
 const events=read('app/(app)/portals/administration/modules/[slug]/page.tsx')
 const audit=read('scripts/e2e-seven-main-bots.mjs')
 assert.match(booking,/events\?create=1#administration-event-draft/)
 assert.match(events,/id="administration-event-draft" open=\{requestedCreate==="1"\}/)
 assert.match(audit,/eventLink\.click[\s\S]*administration-event-draft\[open\] form input/)
})

test('old quoted messages have an operable disclosure, not a scroll to an absent node',()=>{
 const chat=read('components/crew/chat-client.tsx')
 const quote=read('components/crew/chat-reply-preview.tsx')
 assert.match(chat,/onJump=\{displayedMessageIds\.has\(replyTarget.id\)\?\(\)=>scrollToMessage\(replyTarget.id\):undefined/)
 assert.match(quote,/<details data-original-reply-preview[\s\S]*<summary[\s\S]*\{text\}/)
})

test('three orphan modules are gone without deleting their active replacements',()=>{
 for(const old of ['components/admin/health-latency-probe.tsx','components/crew/offline-content-sync.tsx','lib/crew-gps.ts'])
  assert.equal(existsSync(old),false,old)
 for(const active of ['components/admin/platform-workspace.tsx','components/crew/global-offline-content-sync.tsx'])
  assert.equal(existsSync(active),true,active)
})
