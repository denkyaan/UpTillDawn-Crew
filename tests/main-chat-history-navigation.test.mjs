import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compareChatHistory,olderChatHistoryFilter} from '../lib/chat-history-order.ts'

const row=(last,at)=>({id:'10000000-0000-4000-8000-'+String(last).padStart(12,'0'),created_at:at})
test('chronological history orders submillisecond timestamps and ties like the database',()=>{
 const first=row(99,'2026-12-11T09:00:00.000100+01:00')
 const mid=row(2,'2026-12-11T08:00:00.000800Z')
 const last=row(3,'2026-12-11T08:00:00.000800Z')
 assert.deepEqual([last,mid,first].sort(compareChatHistory),[first,mid,last])
 assert.equal(olderChatHistoryFilter(last),`created_at.lt.${last.created_at},and(created_at.eq.${last.created_at},id.lt.${last.id})`)
 assert.throws(()=>olderChatHistoryFilter({...last,id:'not-a-message-id'}),/Invalid chat history cursor/)
})
test('focused messages keep the page cursor intact and withdrawn messages give feedback',()=>{
 const source=readFileSync('components/crew/chat-client.tsx','utf8')
 const focus=source.slice(source.indexOf('async function ensureMessageVisible'),source.indexOf('async function runSearch'))
 assert.match(focus,/displayedMessageIds\.has/)
 assert.match(focus,/setStatus\(translateRuntimeUi\('Dit bericht is niet meer beschikbaar\.',uiLocale\)\)/)
 assert.match(focus,/\.eq\('channel_id',effectiveSelected\)/)
 assert.match(focus,/setMessageFocus\(\{scope:translationScope,row,attachments,returnTo\}\)/)
 assert.doesNotMatch(focus,/setCache|mergeMessages/)
 assert.match(source,/olderChatHistoryFilter\(oldest\)\)\.order\('created_at',\{ascending:false\}\)\.order\('id',\{ascending:false\}\)/)
 assert.match(source,/messageFocus\?\.scope===translationScope/)
})
