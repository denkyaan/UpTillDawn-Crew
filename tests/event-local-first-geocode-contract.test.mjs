import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {parseEventCreate} from "../modern/src/shared/event-create-form.ts"

const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8")

test("all event create and update actions leave manual address geocoding offline-first",()=>{
 for(const path of ["lib/actions/uptilldawn.ts"]){
  const actions=source(path)
  const start=actions.indexOf("async function eventLocation(")
  const end=actions.indexOf("\n}",start)
  assert.ok(start>=0&&end>start,path)
  const location=actions.slice(start,end)
  assert.doesNotMatch(location,/geocodeGeoapify\s*\(/,path)
  assert.doesNotMatch(location,/fetch\s*\(/,path)
  assert.match(location,/fd\.get\('venue'\)/,path)
  assert.match(location,/fd\.get\('address'\)/,path)
  assert.match(location,/fd\.get\('latitude'\)/,path)
  assert.match(location,/fd\.get\('longitude'\)/,path)
  assert.match(location,/\(latitude===null\)!==\(longitude===null\)/,path)
  assert.match(location,/return \{venue,address,latitude,longitude\}/,path)
 }
 const parser=source("modern/src/shared/event-create-form.ts")
 assert.doesNotMatch(parser,/geocodeGeoapify\s*\(|fetch\s*\(/)
 const form=new FormData()
 for(const [key,value] of Object.entries({name:'Fixture',venue:'Manual venue',address:'Manual street',
  start_at:'2034-01-03T10:00:00Z',end_at:'2034-01-03T18:00:00Z',latitude:'50.85',longitude:'4.35'}))form.set(key,value)
 const parse=()=>parseEventCreate(form,'synthetic-actor',null,'')
 const {venue,address,latitude,longitude}=parse()
 assert.deepEqual({venue,address,latitude,longitude},{venue:'Manual venue',address:'Manual street',latitude:50.85,longitude:4.35})
 form.delete('longitude')
 assert.throws(parse,{code:'event_edit_invalid'})
 form.delete('latitude')
 assert.equal(parse().latitude,null)
 assert.equal(parse().longitude,null)
 const crew=source("lib/actions/uptilldawn.ts")
 assert.match(crew,/latitude:location\.latitude,longitude:location\.longitude/)
 assert.match(crew,/eventLocation\(fd/)
 assert.match(crew,/if\(useOnlineRoute\)\{/)
 assert.match(crew,/geocodeGeoapify\(event\.address\)/)
})

test("manual event coordinates are visibly required for real GPS radius checks",()=>{
 const fields=source("components/events/geoapify-place-fields.tsx")
 assert.match(fields,/onlineLookup,setOnlineLookup\]=useState\(false\)/)
 assert.match(fields,/GPS-check-in/)
 assert.match(fields,/Verified coordinates are required for GPS check-in/)
 assert.match(fields,/name="latitude"/)
 assert.match(fields,/name="longitude"/)
 assert.match(fields,/required=\{Boolean\(longitude\)\}/)
 assert.match(fields,/required=\{Boolean\(latitude\)\}/)
})

test("local-first event actions preserve authorization, review and optional external imports",()=>{
 const eventActions=source("lib/actions/events.ts")
 const crewActions=source("lib/actions/uptilldawn.ts")
 assert.match(eventActions,/adminClient\(\)/)
 assert.match(crewActions,/adminClient\(\)/)
 assert.match(eventActions,/facebookUrl\?await fetchFacebookEventInfo/)
 assert.match(crewActions,/facebookUrl\?await fetchFacebookEventInfo/)
 // The event must be saved with verified coordinates, not an unverified inferred point.
 assert.match(eventActions,/values=parseEventCreate\(fd,user.id,imported,facebookUrl\)/)
 assert.match(eventActions,/from\('events'\)\.insert\(values\)/)
 assert.match(crewActions,/latitude:location\.latitude,longitude:location\.longitude/)
})
