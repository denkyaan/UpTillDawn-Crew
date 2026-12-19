import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {shouldRedirectIncident} from '../modern/src/original/incident-access-decision.ts'

test('candidate incident checks original signed filters before suspended Main layout, without weakening RLS',()=>{
 const source=readFileSync('app/(app)/incidents/page.tsx','utf8')
 const guard=readFileSync('modern/src/original/incident-access-redirect.tsx','utf8')
 const screen=readFileSync('modern/src/screens/original-application.tsx','utf8')
 assert.match(source,/if\(!isAdmin&&!activeShifts\.length&&!currentContext\)redirect\('\/events'\)/)
 assert.match(source,/if\(!isAdmin\)redirect\('\/events'\)/)
 for(const query of [
  "db.from('events').select('id').lte('start_at',now).gte('end_at',now).neq('status','archived')",
  "db.from('shifts').select('event_id').eq('user_id',userId)",
  ".neq('status','cancelled').neq('response_status','declined')",
  ".lte('scheduled_start',now).gte('scheduled_end',now)",
  "db.rpc('upt_current_work_context')"
 ])assert.ok(guard.includes(query),'Original signed incident data source omitted: '+query)
 assert.match(guard,/shouldRedirectIncident\(\.\.\.reads\)/)
 assert.match(guard,/setTimeout\(\(\)=>\{controller.abort\(\);setRedirect\(false\)\},4200\)/)
 assert.match(source,/contextRead\(signal=>eventQuery\.abortSignal\(signal\)\)/)
 assert.ok(guard.includes('<Navigate to="/events" replace/>'))
 assert.ok(screen.includes("if(location.pathname==='/incidents'&&auth.user&&auth.profile)"))
 assert.ok(screen.includes("isAdmin={auth.roleMode==='admin'}"))
 assert.ok(screen.indexOf("if(location.pathname==='/incidents'&&auth.user&&auth.profile)")<
  screen.lastIndexOf('return original'),'Must redirect at the outer authenticated router boundary')
 assert.ok(screen.includes('<OriginalRequest key={identityKey}'), 'Keep the authoritative Main layout and authorization')
 assert.ok(!guard.includes('localStorage'))
 assert.ok(!guard.includes('service_role'))
})

test('only authoritative empty, valid shift and paired context rows can decide the early incident redirect',()=>{
 const ok=data=>({data,error:null}), active=ok([{id:'live'}]), empty=ok([])
 assert.equal(shouldRedirectIncident(empty,empty,empty),true)
 assert.equal(shouldRedirectIncident(active,empty,empty),true)
 assert.equal(shouldRedirectIncident(active,ok([{event_id:'archived'}]),empty),true)
 assert.equal(shouldRedirectIncident(empty,ok([{event_id:'former'}]),ok([{event_id:'former',workplace_id:'bar'}])),true)
 assert.equal(shouldRedirectIncident(active,ok([{event_id:'live'}]),empty),false)
 assert.equal(shouldRedirectIncident(active,empty,ok([{event_id:'live',workplace_id:'bar'}])),false)
 for(const unconfirmed of [ok(null),ok([null]),ok({id:'live'}),ok([{id:' '}]),{data:[],error:'temporarily unavailable'}]){
  assert.equal(shouldRedirectIncident(unconfirmed,empty,empty),false)
  assert.equal(shouldRedirectIncident(active,unconfirmed,empty),false)
  assert.equal(shouldRedirectIncident(active,empty,unconfirmed),false)
 }
 assert.equal(shouldRedirectIncident(empty,empty,ok([{event_id:'live'}])),false)
})
