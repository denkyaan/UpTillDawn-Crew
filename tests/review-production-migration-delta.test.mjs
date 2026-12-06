import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {reviewProductionMigrationDelta} from '../scripts/review-production-migration-delta.mjs'

const older='20261204000000_old.sql',align='20261204172000_align.sql',addition='20261205084500_new.sql'
const hash=value=>createHash('sha256').update(value).digest('hex')

function fixture(t){
 const cwd=mkdtempSync(join(tmpdir(),'upt-migration-review-'))
 t.after(()=>rmSync(cwd,{recursive:true,force:true}))
 const git=args=>execFileSync('git',['-c','user.name=Local fixture','-c','user.email=fixture@example.invalid',...args],{cwd,stdio:['ignore','pipe','pipe']})
 git(['init','-q'])
 const dir=join(cwd,'supabase/migrations')
 mkdirSync(dir,{recursive:true})
 const file=(name,body)=>writeFileSync(join(dir,name),body)
 const commit=message=>{git(['add','--all']);git(['commit','-qm',message]);return git(['rev-parse','HEAD']).toString().trim()}
 file(older,'select 0;\n')
 const productionBaseline=commit('prior')
 file(align,'select 1;\n')
 const mainBaseline=commit('aligned')
 file(addition,'select 2;\n')
 const candidate=commit('candidate')
 const review={contract:'local-fixture',productionBaseline,mainBaseline,productionAlignment:{[align]:hash('select 1;\n')},candidateAdditions:{[addition]:hash('select 2;\n')}}
 return {candidate,review,git,file,dir,commit}
}

test('produces separate exact release migration inventories without executing SQL',t=>{
 const {candidate,review,git}=fixture(t)
 const result=reviewProductionMigrationDelta({candidate,review,git})
 assert.deepEqual(result.productionAlignment,[{path:'supabase/migrations/'+align,sha256:review.productionAlignment[align]}])
 assert.deepEqual(result.candidateAdditions,[{path:'supabase/migrations/'+addition,sha256:review.candidateAdditions[addition]}])
 assert.equal(result.candidateTree,git(['rev-parse',candidate+'^{tree}']).toString().trim())
 assert.equal(result.releaseAuthorized,false)
 assert.equal(result.liveDatabaseChecked,false)
})

test('stops for an unreviewed addition, a changed prior file, a missing file and a moving ref',t=>{
 const {candidate,review,git,file,commit,dir}=fixture(t)
 assert.throws(()=>reviewProductionMigrationDelta({candidate:'HEAD',review,git}),/Exact reviewed commit/)
 file('20261206000000_unreviewed.sql','select 3;\n')
 assert.throws(()=>reviewProductionMigrationDelta({candidate:commit('extra'),review,git}),/does not match the reviewed files/)
 git(['checkout','-q','--detach',candidate])
 file(older,'select 4;\n')
 assert.throws(()=>reviewProductionMigrationDelta({candidate:commit('changed'),review,git}),/previously committed migration/)
 git(['checkout','-q','--detach',candidate])
 rmSync(join(dir,addition))
 assert.throws(()=>reviewProductionMigrationDelta({candidate:commit('missing'),review,git}),/does not match the reviewed files/)
})

test('rejects matching filenames with unreviewed bytes and a divergent candidate',t=>{
 const {candidate,review,git,file,commit}=fixture(t)
 const mismatch={...review,candidateAdditions:{[addition]:hash('select 9;\n')}}
 assert.throws(()=>reviewProductionMigrationDelta({candidate,review:mismatch,git}),/different committed bytes/)
 git(['checkout','-q','--detach',review.productionBaseline])
 file('20261206000000_other.sql','select 5;\n')
 assert.throws(()=>reviewProductionMigrationDelta({candidate:commit('divergent'),review,git}))
})
