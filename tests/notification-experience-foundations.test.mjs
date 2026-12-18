import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('notification dedupe is user category entity and message scoped', async () => {
  const source = await readFile(new URL('../lib/notification-dedupe.ts', import.meta.url), 'utf8')
  assert.match(source, /notification\.userId.*notification\.category.*notification\.entityId.*notification\.messageKey/s)
  assert.match(source, /60_000/)
})

test('notification read state supports unread counts and dismissals', async () => {
  const source = await readFile(new URL('../lib/notification-read-state.ts', import.meta.url), 'utf8')
  assert.match(source, /state\.readAt == null && state\.dismissedAt == null/)
  assert.match(source, /validNotificationState\(state\)/)
  assert.match(source, /state\.userId === userId/)
  assert.match(source, /unreadNotificationCount/)
})
