import test from 'node:test'
import assert from 'node:assert/strict'
import {createPrivateKey,generateKeyPairSync} from 'node:crypto'
import {mainMakerGitHubRelease,verifyMainMakerGitHubRead} from '../scripts/main-managed-github-release.mjs'

const key=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey
const env={MAIN_MAKER_GITHUB_APP_ID:'1001',MAIN_MAKER_GITHUB_INSTALLATION_ID:'2001',MAIN_MAKER_GITHUB_PRIVATE_KEY:key}
const sha='a'.repeat(40)
test('Main release treats secrets as all-or-none and ignores production inputs',()=>{
 assert.equal(mainMakerGitHubRelease({PRODUCTION_MAKER_GITHUB_PRIVATE_KEY:key}),null)
 for(const name of Object.keys(env))assert.throws(()=>mainMakerGitHubRelease({...env,[name]:''}),/MAKER_GITHUB_CONFIG/)
 assert.equal(mainMakerGitHubRelease(env).appId,'1001')
})
test('accepts a GitHub download without a manual PEM conversion; rejects a different algorithm',()=>{
 const original=String(createPrivateKey(key).export({format:'pem',type:'pkcs1'}))
 const config=mainMakerGitHubRelease({...env,MAIN_MAKER_GITHUB_PRIVATE_KEY:original})
 assert.match(config.privateKey,/^-----BEGIN PRIVATE KEY-----/)
 const wrong=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'pem',type:'pkcs8'})
 assert.throws(()=>mainMakerGitHubRelease({...env,MAIN_MAKER_GITHUB_PRIVATE_KEY:wrong}),/MAKER_GITHUB_CONFIG/)
})
test('pre-publish verification demands the exact scoped repository, commit and read-only token',async()=>{
 const token='installation-token-just-for-this-fixture'
 const given=[]
 const fixture=(ref=sha,extra={})=>async(url,request)=>{
  given.push([url,request])
  if(url.endsWith('/access_tokens'))return Response.json({token,expires_at:new Date(Date.now()+3600_000).toISOString(),
   permissions:{contents:'read',pull_requests:'read',actions:'read',...extra},repositories:[{id:1380916685,full_name:'denkyaan/UpTillDawn-Crew'}]})
  return Response.json({ref:'refs/heads/main',object:{sha:ref}})
 }
 await verifyMainMakerGitHubRead(mainMakerGitHubRelease(env),sha,fixture())
 assert.deepEqual(given.map(([url])=>url),['https://api.github.com/app/installations/2001/access_tokens',
  'https://api.github.com/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main'])
 assert.deepEqual(JSON.parse(given[0][1].body),{repository_ids:[1380916685],permissions:{contents:'read',pull_requests:'read',actions:'read'}})
 assert.equal(given[1][1].headers.Authorization,'Bearer '+token)
 assert.equal(given[1][1].redirect,'error')
 await assert.rejects(verifyMainMakerGitHubRead(mainMakerGitHubRelease(env),sha,fixture('b'.repeat(40))),/MAKER_GITHUB_READ/)
 await assert.rejects(verifyMainMakerGitHubRead(mainMakerGitHubRelease(env),sha,fixture(sha,{contents:'write'})),/MAKER_GITHUB_READ/)
})

test('accepts one complete GitHub key across copy and encoding formats; never reports the submitted content',()=>{
 const original=String(createPrivateKey(key).export({format:'pem',type:'pkcs1'}))
 const der=createPrivateKey(key).export({format:'der',type:'pkcs8'})
 for(const copied of ['\ufeff'+original.replaceAll('\n','\r\n'),original.replaceAll('\n','\\n'),
   original.replaceAll('\n',' '),original.replaceAll('\n','\u200b\n'),Buffer.from(original).toString('base64'),der.toString('base64')]){
  assert.equal(mainMakerGitHubRelease({...env,MAIN_MAKER_GITHUB_PRIVATE_KEY:copied}).privateKey.trim(),key.trim())
 }
 for(const [invalid,code] of [['up-till-dawn.pem','KEY_NOT_PEM'],
  [original.replace(/-----END RSA PRIVATE KEY-----/,''),'KEY_INCOMPLETE'],
  [original+original,'KEY_INCOMPLETE'],
  [original.replace(/\n([a-zA-Z0-9])/, '\n$1!'),'KEY_INCOMPLETE']]){
  assert.throws(()=>mainMakerGitHubRelease({...env,MAIN_MAKER_GITHUB_PRIVATE_KEY:invalid}),
   err=>err.message==='MAIN_WRITABLE_PUBLISH_MAKER_GITHUB_CONFIG_'+code)
 }
})
