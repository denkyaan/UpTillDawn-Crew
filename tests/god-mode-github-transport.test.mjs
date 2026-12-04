import test from 'node:test'
import assert from 'node:assert/strict'
import {canReadPublicRepository,godBoundedJson,githubFailed,publicGodRepositoryReader,validGodGitHubPath} from '../lib/god-github-read.ts'
import {translateCompleteUi} from '../lib/ui-translation-complete.ts'

test('both God Mode runtimes accept only the literal Main pinned compare exception',()=>{
 const sha='a'.repeat(40)
 assert.equal(validGodGitHubPath('/compare/main...'+sha),true)
 assert.equal(validGodGitHubPath('/compare/main...'+sha+'\n'),false)
 assert.equal(validGodGitHubPath('/compare/production...'+sha),false)
 assert.equal(validGodGitHubPath('/compare/main...main'),false)
 assert.equal(validGodGitHubPath('/compare/main...'+sha+'?extra=1'),false)
})
test('public repo fallback is scoped to a request and bypasses only unusable credentials',async()=>{
 for(const status of [401,403]){
  const calls=[]
  const reader=publicGodRepositoryReader('fake-key',async(path,key)=>{
   calls.push([path,key])
   if(key)githubFailed(new Response(null,{status}))
   return path
  },canReadPublicRepository)
  assert.equal(await reader.read('/public-first'),'/public-first')
  assert.equal(await reader.read('/public-next'),'/public-next')
  assert.equal(reader.degraded,true)
  assert.deepEqual(calls,[['/public-first','fake-key'],['/public-first',undefined],['/public-next',undefined]])
 }
})
test('public repo fallback never converts limits or upstream outages into missing write access',async()=>{
 for(const [status,headers,expected] of [
  [403,{'X-RateLimit-Remaining':'0'},429],[403,{'Retry-After':'60'},429],
  [429,{},429],[503,{'Retry-After':'60'},503],
 ]){
  let requests=0
  const reader=publicGodRepositoryReader('fake-key',async()=>{
   requests++
   githubFailed(new Response('provider detail kept private',{status,headers}))
  },canReadPublicRepository)
  await assert.rejects(reader.read('/public'),error=>error.status===expected&&!error.message.includes('provider detail'))
  assert.equal(requests,1)
  assert.equal(reader.degraded,false)
 }
})

test('bounded provider responses reject oversized or malformed payloads with localized safe errors', async()=>{
 assert.deepEqual(await godBoundedJson(Response.json({ok:true})),{ok:true})
 await assert.rejects(godBoundedJson(new Response('123456'),4),{status:413})
 await assert.rejects(godBoundedJson(new Response('not json'),50),{status:502})
 for(const text of ['GitHub gaf geen bruikbaar antwoord.','GitHub-resultaat is te groot.',
  'De GitHub-API-limiet is bereikt. Probeer straks opnieuw.', 'De GitHub-sleutel is ongeldig of verlopen.']){
  assert.equal(translateCompleteUi(text,'nl'),text)
  assert.equal(new Set(['nl','fr','en','de'].map(locale=>translateCompleteUi(text,locale))).size,4)
 }
})
