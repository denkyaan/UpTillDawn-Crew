import test from 'node:test'
import assert from 'node:assert/strict'
import robots from '../app/robots.ts'
import sitemap from '../app/sitemap.ts'

test('Next crawl metadata keeps the signed portals and QR flows out of search indexes',()=>{
 const policy=robots()
 assert.equal(policy.rules.length,1)
 const [rule]=policy.rules
 assert.equal(rule.userAgent,'*')
 assert.deepEqual(rule.allow,['/login','/signup','/forgot-password','/verify-email'])
 for(const path of ['/admin','/crew','/events','/personnel','/portals','/maker-mode','/god-mode','/q/','/qr/','/api/'])
  assert.ok(rule.disallow.includes(path),path)
 assert.deepEqual(sitemap().map(item=>new URL(item.url).pathname),['/login','/signup'])
 assert.equal(new URL(policy.sitemap).pathname,'/sitemap.xml')
 for(const url of [policy.sitemap,...sitemap().map(item=>item.url)]){
  assert.equal(new URL(url).origin,policy.host)
  assert.equal(new URL(url).protocol,'https:')
 }
})
