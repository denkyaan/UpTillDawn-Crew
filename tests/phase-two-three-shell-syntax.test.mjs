import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'

const source=readFileSync(new URL('../.github/workflows/fast-change-validation.yml',import.meta.url),'utf8')
const job=source.split('  phase-two-three-local-acceptance:')[1]?.split('  release-production:')[0]||''
const blocks=[...job.matchAll(/^        run: \|\s*\n((?:^ {10}[^\n]*\n|^\n)+)/gm)]

test('every isolated phase 2/3 multiline shell step parses before database startup', {skip:process.platform==='win32'},()=>{
 assert.ok(blocks.length>=10,'acceptance scripts missing')
 for(const [full,body] of blocks){
  const script=body.split('\n').map(line=>line.startsWith('          ')?line.slice(10):line).join('\n')
  const result=spawnSync('bash',['-n'],{input:script,encoding:'utf8'})
  assert.ifError(result.error)
  assert.equal(result.status,0,'Shell step near '+job.slice(0,job.indexOf(full)).split('\n').filter(line=>line.startsWith('      - name:')).at(-1)+'\n'+result.stderr)
 }
})

test('Workplaces splits only the longest signed smoke and joins both independent locales', {skip:process.platform==='win32'},()=>{
 const start=job.indexOf('      - name: Exercise the actual crew Workplaces route')
 const end=job.indexOf('      - name: Verify the shipped QR camera',start)
 const body=job.slice(start,end)
 const a=body.indexOf('          for locale in nl fr; do')
 const b=body.indexOf('          UPT_DISPOSABLE_STAFF_SIGNED_UI=1 UPT_DISPOSABLE_STAFF_INTERRUPTED_TENDER=1',a)
 assert.ok(a>=0&&b>a,'both shards must join before remaining tests')
 const actual=body.slice(a,b).replace(/^ {10}/gm,'')
 const probe=`set -euo pipefail
 sandbox_dir=/tmp/fake-isolated-only
 node() {
  test "$UPT_DISPOSABLE_STAFF_APP_SMOKE" = 1
  test "$UPT_DISPOSABLE_STAFF_SIGNED_UI" = 1
  test "$UPT_DISPOSABLE_STAFF_REDISCOVERY" = combined
  test "$UPT_DISPOSABLE_STAFF_RESTART" = 1
  test "$UPT_DISPOSABLE_STAFF_BAR_BROWSER$UPT_DISPOSABLE_STAFF_TOKEN_BROWSER$UPT_DISPOSABLE_STAFF_MERCH_BROWSER" = 111
  if [ "$UPT_DISPOSABLE_STAFF_APP_LOCALE" = fr ]; then sleep 0.02; fi
  printf '%s\\n' "$UPT_DISPOSABLE_STAFF_APP_LOCALE"
  test "$UPT_DISPOSABLE_STAFF_APP_LOCALE" != "$FAIL_LOCALE"
 }
 ${actual}
 printf 'both completed\\n'`
 for(const fail of ['', 'nl','fr']){
  const r=spawnSync('bash',['-c',probe],{env:{...process.env,FAIL_LOCALE:fail},encoding:'utf8'})
  assert.ifError(r.error)
  assert.equal(r.status,fail?1:0,r.stderr)
  assert.deepEqual(r.stdout.trim().split('\n').slice(0,2).sort(),['fr','nl'])
  if(fail)assert.doesNotMatch(r.stdout,/both completed/)
  else assert.match(r.stdout,/both completed/)
 }
})

test('seed-dependent SQL suite dispatch and transactional assertion delimiters remain intact',()=>{
 const caseLine=job.split('\n').find(line=>line.includes('tests/sql/owner-leadership-privacy.sql|'))
 assert.ok(caseLine?.trim().endsWith(') continue ;;'),'case pattern must close')
 assert.match(job,/DO \$qa\$ BEGIN/)
 assert.match(job,/END \$qa\$;/)
 assert.doesNotMatch(job,/DO \$ BEGIN|END \$;/)
})

test('only the disposable phase 2/3 stack pins the verified PostgREST fix',()=>{
 const workflow=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 const start=workflow.slice(workflow.indexOf('      - name: Start isolated Supabase stack'),workflow.indexOf('      - name: Replay every migration from zero'))
 assert.match(start,/v16\.3' > supabase\/\.temp\/rest-version[\s\S]*?supabase@2\.117\.0 start/)
 assert.match(start,/docker ps --filter 'name=\^\/supabase_rest_'[\s\S]*?Disposable PostgREST version pin was not applied/)
})
