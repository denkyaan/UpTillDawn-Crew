import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const helper=fileURLToPath(new URL('../scripts/deploy-production-worker-with-secrets.sh',import.meta.url))
const credentials=['GEOAPIFY_API_KEY','RESEND_API_KEY','SECURITY_ALERT_EMAIL','SECURITY_FROM_EMAIL',
  'SELF_HEALING_GITHUB_TOKEN','TRANSLATION_API_URL','TRANSLATION_API_KEY']

function withRunner(run){
  const dir=mkdtempSync(join(tmpdir(),'upt-secret-workflow-test-'))
  const evidence=join(dir,'request.jsonl')
  writeFileSync(join(dir,'npm'),`#!/usr/bin/env node
const fs=require('node:fs')
const args=process.argv.slice(2)
if(args.length!==7 || args.slice(0,4).join(' ')!=='run deploy:cloudflare -- --secrets-file' ||
 args[5]!=='--var' || !/^UPT_PRODUCTION_OWN_REGISTER_ENABLED:(true|false)$/.test(args[6])) process.exit(98)
const path=args[4]
fs.appendFileSync(process.env.EVIDENCE,JSON.stringify({path, binding:args[6], mode:fs.statSync(path).mode & 0o777,
  values:JSON.parse(fs.readFileSync(path,'utf8')),
  forwarded:${JSON.stringify(credentials)}.filter(name=>name in process.env)})+'\\n')
process.exit(Number(process.env.DEPLOY_STATUS || '0'))
`,{mode:0o700})
  try{
    run((values,status=0)=>{
      const result=spawnSync('bash',['-x',helper],{env:{PATH:dir+':'+process.env.PATH,EVIDENCE:evidence,
        DEPLOY_STATUS:String(status),...values},encoding:'utf8'})
      const requests=existsSync(evidence)?readFileSync(evidence,'utf8').trim().split('\n').map(JSON.parse):[]
      rmSync(evidence,{force:true})
      for(const value of credentials.map(name=>values[name]).filter(Boolean)){
        assert.ok(!result.stdout.includes(value)&&!result.stderr.includes(value),'secret must not appear in output')
      }
      return {result,requests}
    })
  }finally{rmSync(dir,{recursive:true,force:true})}
}

test('one deploy carries exactly the intended bindings and does not forward values in the environment',()=>withRunner(run=>{
  const values={GEOAPIFY_API_KEY:'synthetic-geo',RESEND_API_KEY:'synthetic-mail',
    SECURITY_ALERT_EMAIL:'fixture@example.test',SECURITY_FROM_EMAIL:'Example <from@example.test>',
    SELF_HEALING_GITHUB_TOKEN:'synthetic: "\\$!#\nmultiline',TRANSLATION_API_URL:'https://test.invalid/api?a=b',
    TRANSLATION_API_KEY:'synthetic-translation'}
  const {result,requests}=run(values)
  assert.equal(result.status,0,result.stderr)
  assert.equal(requests.length,1)
  assert.deepEqual(requests[0].values,values)
  assert.deepEqual(requests[0].forwarded,[])
  assert.equal(requests[0].binding,'UPT_PRODUCTION_OWN_REGISTER_ENABLED:false')
  assert.equal(requests[0].mode,0o600)
  assert.equal(existsSync(requests[0].path),false)
}))

test('an absent required value prevents any deploy; an upload failure is propagated and still cleans up',()=>withRunner(run=>{
  const values={GEOAPIFY_API_KEY:'synthetic-geo',RESEND_API_KEY:'synthetic-mail'}
  let {result,requests}=run({GEOAPIFY_API_KEY:values.GEOAPIFY_API_KEY,RESEND_API_KEY:''})
  assert.equal(result.status,1)
  assert.match(result.stderr,/Missing required Production runtime secret: RESEND_API_KEY/)
  assert.deepEqual(requests,[])
  ;({result,requests}=run(values,37))
  assert.equal(result.status,37)
  assert.equal(requests.length,1)
  assert.deepEqual(Object.keys(requests[0].values).sort(),[...Object.keys(values),'SECURITY_ALERT_EMAIL'].sort())
  assert.match(requests[0].values.SECURITY_ALERT_EMAIL,/@/)
  assert.equal(existsSync(requests[0].path),false)
}))

test('ordinary deploy requires both matching build flags before its one runtime binding',()=>withRunner(run=>{
  const values={GEOAPIFY_API_KEY:'synthetic-geo',RESEND_API_KEY:'synthetic-mail'}
  const ordinary={UPT_PRODUCTION_REGISTER_RELEASE_MODE:'ordinary',NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI:'1',
    NEXT_PUBLIC_ORDINARY_DRAWER_CLOSEOUT:'1'}
  for(const flags of [
    {...ordinary,NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI:''},
    {...ordinary,NEXT_PUBLIC_ORDINARY_DRAWER_CLOSEOUT:''},
    {...ordinary,UPT_PRODUCTION_REGISTER_RELEASE_MODE:'unexpected'},
    {...ordinary,UPT_PRODUCTION_REGISTER_RELEASE_MODE:'dormant'},
  ]){
    const rejected=run({...values,...flags})
    assert.notEqual(rejected.result.status,0)
    assert.deepEqual(rejected.requests,[])
  }
  const {result,requests}=run({...values,...ordinary})
  assert.equal(result.status,0,result.stderr)
  assert.equal(requests.length,1)
  assert.equal(requests[0].binding,'UPT_PRODUCTION_OWN_REGISTER_ENABLED:true')
  assert.deepEqual(requests[0].forwarded,[])
  assert.equal(existsSync(requests[0].path),false)
}))
