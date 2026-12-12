import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source=readFileSync('components/crew/chat-client.tsx','utf8')
const send=source.slice(source.indexOf('async function sendMessage()'),source.indexOf('async function startPrivateChat'))

test('shared chat locks submission synchronously before enqueuing a message',()=>{
 assert.match(send,/if\(sendInFlight\.current\|\|busy\|\|!effectiveSelected/)
 assert.match(send,/sendInFlight\.current=true[\s\S]*?await enqueue/)
})
test('channel switching cannot discard a different compose draft while send is pending',()=>{
 assert.match(source,/function chooseChannel\(id:string\)\{\s*if\(sendInFlight\.current\)return\s*saveDraft/)
 assert.match(source,/onChoose=\{chooseChannel\} disabled=\{busy&&sendInFlight\.current\}/)
})
test('shared chat releases the send lock after all outcomes',()=>{
 assert.match(send,/catch\([a-z]+\)\{[\s\S]*?finally\{sendInFlight\.current=false;setBusy\(false\)\}/)
})
test('shared chat distinguishes missing read receipts from a successful empty read',()=>{
 assert.match(source,/if\(error\|\|!Array\.isArray\(data\)\)throw/)
 assert.match(source,/currentReaders\.phase==='error'/)
 assert.match(source,/showReaders\(currentReaders\.messageId\)/)
})
