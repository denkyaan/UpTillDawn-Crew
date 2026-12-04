import test from 'node:test'
import assert from 'node:assert/strict'
import {reserveDisposableSupabasePorts} from '../scripts/reserve-disposable-supabase-ports.mjs'

test('reserves the disposable stack ports without losing existing runner reservations',()=>{
 assert.equal(reserveDisposableSupabasePorts(''), '54321-54324,54327')
 assert.equal(reserveDisposableSupabasePorts('80,54320-54322,443,54326-54330'),
  '80,443,54320-54324,54326-54330')
 assert.equal(reserveDisposableSupabasePorts('54321-54324,54327'),'54321-54324,54327')
 assert.throws(()=>reserveDisposableSupabasePorts('54327-2'))
 assert.throws(()=>reserveDisposableSupabasePorts('1-99999'))
})
