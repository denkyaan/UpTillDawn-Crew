import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,verify} from 'node:crypto'
import {managedGodGitHubConfig,managedGodGitHubInstallation} from '../lib/god-github-installation.ts'
const pair=generateKeyPairSync('rsa',{modulusLength:2048})
const env={MAKER_GITHUB_APP_ID:'123',MAKER_GITHUB_INSTALLATION_ID:'456',
 MAKER_GITHUB_PRIVATE_KEY:pair.privateKey.export({type:'pkcs8',format:'pem'})}
const read=()=>managedGodGitHubConfig(env)
const scopes={contents:'read',pull_requests:'read',actions:'read'}

test('one setup signs exact installation requests and reuses a short token across sessions',async()=>{
 let time=Date.UTC(2026,0,1),calls=0
 const get=managedGodGitHubInstallation(read(),async(url,options)=>{
  calls++
  assert.equal(url,'https://api.github.com/app/installations/456/access_tokens')
  assert.equal(options.redirect,'error')
  assert.deepEqual(JSON.parse(options.body),{repository_ids:[1380916685],permissions:scopes})
  const [a,b,c]=options.headers.Authorization.replace(/^Bearer /,'').split('.')
  assert.equal(verify('RSA-SHA256',Buffer.from(a+'.'+b),pair.publicKey,Buffer.from(c,'base64url')),true)
  assert.deepEqual(JSON.parse(Buffer.from(b,'base64url').toString()),{iat:time/1000-60,exp:time/1000+480,iss:'123'})
  return Response.json({token:'synthetic-installation-token-'+calls,expires_at:new Date(time+3600000).toISOString(),
   permissions:{...scopes,metadata:'read'},repositories:[{id:1380916685,full_name:'denkyaan/UpTillDawn-Crew'}]})
 },()=>time)
 assert.deepEqual(await Promise.all([get(),get(),get()]),Array(3).fill('synthetic-installation-token-1'))
 time+=3400000
 assert.equal(await get(),'synthetic-installation-token-1')
 time+=120000
 assert.equal(await get(),'synthetic-installation-token-2')
 assert.equal(calls,2)
})
test('unconfigured installation stays absent and incomplete or wrong scope fails closed',async()=>{
 assert.equal(managedGodGitHubConfig({}),null)
 assert.throws(()=>managedGodGitHubConfig({MAKER_GITHUB_INSTALLATION_ID:'456'}),/onvolledig/)
 const time=Date.UTC(2026,0,1)
 for(const overrides of [
  {repositories:[{full_name:'denkyaan/other'}]},
  {repositories:[{id:1380916685,full_name:'denkyaan/UpTillDawn-Crew'},{full_name:'denkyaan/other'}]},
  {permissions:{...scopes,contents:'write'}},
  {permissions:{...scopes,administration:'read'}},
  {repositories:[{id:1380916686,full_name:'denkyaan/UpTillDawn-Crew'}]},
  {expires_at:new Date(time+4500000).toISOString()},
 ]){
  const get=managedGodGitHubInstallation(read(),async()=>Response.json({
   token:'synthetic-installation-token',expires_at:new Date(time+3600000).toISOString(),
   permissions:scopes,repositories:[{id:1380916685,full_name:'denkyaan/UpTillDawn-Crew'}],...overrides,
  }),()=>time)
  await assert.rejects(get(),/tijdelijk niet beschikbaar/)
 }
})

test('installation throttling blocks repeated outbound requests and exposes only bounded retry state',async()=>{
 let calls=0
 const config={...read(),installationId:'457'}
 const get=managedGodGitHubInstallation(config,async()=>{
  calls++
  return Response.json({message:'Sensitive upstream details'}, {status:403,headers:{'retry-after':'60'}})
 })
 for(let i=0;i<2;i++) await assert.rejects(get(),error=>error.status===429&&error.rateLimited&&
  error.retryAt>Date.now()&&!error.message.includes('Sensitive'))
 assert.equal(calls,1)
})
