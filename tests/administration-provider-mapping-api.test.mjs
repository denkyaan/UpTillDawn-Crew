import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
test('mapping API checks permissions and origin before mutations',()=>{
 const post=read('../app/api/administration/provider-mappings/route.ts')
 const patch=read('../app/api/administration/provider-mappings/[id]/route.ts')
 for(const source of [post,patch]){assert.match(source,/administrationAccess\(/);assert.match(source,/sameOrigin\(request\)/);assert.match(source,/no-store/)}
})
test('new mappings are disabled and identity cannot be edited',()=>{
 const post=read('../app/api/administration/provider-mappings/route.ts')
 const patch=read('../app/api/administration/provider-mappings/[id]/route.ts')
 assert.match(post,/enabled:false/)
 assert.match(patch,/Object\.keys\(input\)\.length!==1/)
 assert.match(patch,/typeof input\.enabled!=="boolean"/)
})

test('activation requires administration access and request payloads have real byte limits',()=>{
 const post=read('../app/api/administration/provider-mappings/route.ts')
 const patch=read('../app/api/administration/provider-mappings/[id]/route.ts')
 assert.match(patch,/administrationAccess\(/)
 assert.match(post,/readStrictJson\(request,8192\)/)
 assert.match(patch,/readStrictJson\(request,4096\)/)
 const stream=read('../lib/strict-json-body.ts')
 assert.match(stream,/request\.body\?\.getReader\(\)/)
 assert.match(stream,/total\+=part\.value\.byteLength/)
 assert.match(stream,/total>maxBytes[\s\S]*?reader\.cancel\(\)/)
 assert.match(post,/\.from\("events"\)/)
 assert.match(post,/event_not_found/)
})

test('mapping activation updates only enabled column; database trigger owns updated_at',()=>{
 const patch=read('../app/api/administration/provider-mappings/[id]/route.ts')
 assert.match(patch,/const enabled=input\.enabled/)
 assert.match(patch,/\.update\(\{enabled\}\)/)
 assert.doesNotMatch(patch,/updated_at:new Date/)
 const migration=read('../supabase/migrations/20261103123000_provider_mapping_administration_permissions.sql')
 assert.match(migration,/new\.updated_at:=now\(\)/)
})
