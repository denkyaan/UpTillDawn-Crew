import test from 'node:test'
import assert from 'node:assert/strict'
import {qrLoginDestination,qrLoginPreference,qrLoginReturn} from '../lib/qr-login-continuity.ts'

test('QR return preserves only an exact scan and expires independently of the login session',()=>{
 const target='/q/scan-code_01',now=1730000000000
 const preference=qrLoginPreference(target,now)
 assert.equal(qrLoginReturn(preference,now),target)
 assert.equal(qrLoginReturn(preference,now+300001),null)
 assert.equal(qrLoginReturn(preference,now-1),null)
 assert.equal(qrLoginDestination('/qr'),'/qr')
 for(const invalid of ['','/events','/login','/q/','/q/two/parts','/qr?extra=yes','https://fixture.invalid/qr'])
  assert.equal(qrLoginPreference(invalid,now),null)
})
