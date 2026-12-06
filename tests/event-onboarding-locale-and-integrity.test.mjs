import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chooseOnboardingEvent} from '../lib/events/onboarding-event.ts'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('event preparation keeps six mandatory operational confirmations without reintroducing a guided tour',()=>{
 const page=read('app/(app)/onboarding/page.tsx')
 const action=read('lib/actions/onboarding.ts')
 for(const name of ['briefing','safety','map','workplace','responsible','inventory'])
  assert.ok(page.includes("'"+name+"'"),name)
 assert.match(page,/completeEventOnboardingStep/)
 assert.match(page,/upt_event_onboarding_status/)
 assert.match(action,/upt_is_approved/)
 assert.match(action,/upt_complete_event_onboarding_step/)
 assert.doesNotMatch(page,/PortalGuidedTour|WorkplaceTourButton|tour=1|TourActiveEventDemo/)
})

test('preparation data failures are not treated as empty events or successful readiness',()=>{
 const page=read('app/(app)/onboarding/page.tsx')
 assert.match(page,/if\(memberError\|\|shiftError\)return shell\(t\.error\)/)
 assert.match(page,/if\(eventError\)return shell\(t\.error\)/)
 assert.match(page,/statusUnavailable/)
 assert.match(page,/role="alert"/)
 assert.match(page,/selected\.onboarding_required&&!statusUnavailable/)
 assert.match(page,/disabled=\{completed\.size!==stepKeys\.length\}/)
 assert.match(page,/aria-current=\{event\.id===selected\?\.id\?'page':undefined\}/)
})

test('event preparation is available in all four required locales with consistent dates',()=>{
 const page=read('app/(app)/onboarding/page.tsx')
 for(const key of ['nl:','fr:','en:','de:']) assert.ok(page.includes(key),key)
 assert.match(page,/requestUiLocale\(/)
 assert.match(page,/Europe\/Brussels/)
 assert.match(page,/t\[key\]/)
 assert.match(page,/t\.optional/)
})

test('onboarding defaults to a running assignment and then the next assignment, never implicitly to history',()=>{
 const now=Date.parse('2026-12-05T12:00:00Z')
 const event=(id,start,end,status='published')=>({id,start_at:'2026-12-05T'+start+':00Z',end_at:'2026-12-05T'+end+':00Z',status})
 const ended=event('past','08:00','12:00'),active=event('ongoing','11:30','13:00')
 const imminent=event('next','12:30','14:00'),later=event('later','14:00','16:00'),cancelled=event('cancelled','10:00','16:00','cancelled')
 assert.equal(chooseOnboardingEvent([later,ended,cancelled,imminent,active],undefined,now),active)
 assert.equal(chooseOnboardingEvent([later,ended,cancelled,imminent],'not-assigned',now),imminent)
 assert.equal(chooseOnboardingEvent([imminent,ended],'past',now),ended)
 assert.equal(chooseOnboardingEvent([ended,cancelled],undefined,now),undefined)
})
