import test from 'node:test'
import assert from 'node:assert/strict'
import {readGodSourceWorkflowChecks} from '../lib/god-studio-workflow-checks.ts'
const sha='a'.repeat(40)
const run={id:73,name:'CI main',head_sha:sha,status:'completed',conclusion:'success',
 html_url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/73'}
test('the studio only displays confirmed CI for the selected revision',()=>{
 assert.deepEqual(readGodSourceWorkflowChecks([run],sha),[run])
 assert.deepEqual(readGodSourceWorkflowChecks([],sha),[])
 assert.deepEqual(readGodSourceWorkflowChecks([{...run,status:'in_progress',conclusion:null}],sha),[{...run,status:'in_progress',conclusion:null}])
 for(const source of [
  null,[null],[[]],[run,run],[{...run,head_sha:'b'.repeat(40)}],[{...run,id:0}],
  [{...run,name:null}],[{...run,status:null}],[{...run,conclusion:null}],
  [{...run,status:'waiting'}],[{...run,html_url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/74'}],
 ])assert.equal(readGodSourceWorkflowChecks(source,sha),null)
 assert.equal(readGodSourceWorkflowChecks([],''),null)
})
