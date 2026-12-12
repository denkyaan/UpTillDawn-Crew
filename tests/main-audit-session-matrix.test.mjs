import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {mainAuditLocale,mainAuditLocalePhase,mainAuditLocales} from '../scripts/main-audit-session-matrix.mjs'

test('default Main audit keeps the fast 14-session selection unchanged',()=>{
 assert.deepEqual(mainAuditLocales,['nl','fr','en','de'])
 assert.equal(mainAuditLocalePhase(undefined,true),0)
 for(let role=0;role<7;role++)for(let viewport=0;viewport<2;viewport++)
  assert.equal(mainAuditLocale(role,viewport,0),mainAuditLocales[(role+viewport)%4])
})

test('four explicit read-only tranches can measure all 56 tuples exactly once',()=>{
 const seen=new Set()
 for(let phase=0;phase<4;phase++)for(let role=0;role<7;role++)for(let viewport=0;viewport<2;viewport++)
  seen.add([role,viewport,mainAuditLocale(role,viewport,phase)].join('/'))
 assert.equal(seen.size,56)
 assert.equal(mainAuditLocale(2,0,2),'nl') // right-hand admin, mobile
 assert.equal(mainAuditLocalePhase('2',true),2)
 for(const raw of ['','01','4','-1','1;','1\n'])assert.throws(()=>mainAuditLocalePhase(raw,true),/Invalid/)
 assert.throws(()=>mainAuditLocalePhase('1',false),/Invalid/)
})

test('new locale selection is manual owner read-only and the automatic audit stays phase zero',()=>{
 const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const script=readFileSync('scripts/e2e-seven-main-bots.mjs','utf8')
 assert.match(workflow,/options: \['0','1','2','3'\]/)
 assert.match(workflow,/github.actor == 'denkyaan' \&\&\s+inputs.audit_existing_main == true/)
 assert.match(workflow,/E2E_MAIN_QA_LOCALE_PHASE: \$\{\{ github.event_name == 'workflow_dispatch' \&\& inputs.audit_locale_phase \|\| needs.validate-trigger.outputs.audit_locale_phase \|\| '0' \}\}/)
 assert.match(workflow,/MAIN_MANUAL_READONLY_AUDIT_SHA_AT_END/)
 const readonly=workflow.slice(workflow.indexOf("echo 'published_standalone_audit_only=true'"),workflow.indexOf("echo 'Run the read-only audit"))
 assert.match(readonly,/main-locale-phase-2[\s\S]*audit_locale_phase=2/)
 assert.doesNotMatch(readonly,/standalone_eligible=true/)
 assert.match(script,/published&&localePhase===0&&process.env.E2E_MAIN_QA_ADDRESS_LOOKUP/)
 assert.match(script,/localePhase,\s+roleLocaleViewportSlots:/)
 assert.match(script,/does not itself attest to a Worker version/)
})
