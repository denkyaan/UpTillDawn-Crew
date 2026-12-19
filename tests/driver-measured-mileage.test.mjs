import {readFileSync} from "node:fs"
import test from "node:test"
import assert from "node:assert/strict"
import {addDriverFix,measuredDriverKm,startDriverMileage} from "../lib/operations/driver-mileage.ts"

const first = {latitude:50.9,longitude:4.7,accuracy:6,timestamp:1000}
const next = {...first,latitude:50.902,timestamp:11000}
test("a fresh ride tracks distance only for its own identifier",()=>{
 const track=addDriverFix(startDriverMileage("ride-1",first),next)
 assert.equal(measuredDriverKm(track,"ride-1"),0.22)
 assert.equal(measuredDriverKm(track,"ride-2"),undefined)
 assert.equal(measuredDriverKm(null,"ride-1"),undefined)
 assert.equal(measuredDriverKm(startDriverMileage("ride-2",first),"ride-2"),undefined)
})
test("a bad fix, long gap, or discontinuous jump cannot become a recorded trip",()=>{
 for(const bad of [{accuracy:110},{latitude:51},{timestamp:150000}]){
  const firstLeg=addDriverFix(startDriverMileage("ride-1",first),next)
  const broken=addDriverFix(firstLeg,{...next,timestamp:22000,...bad})
  assert.equal(measuredDriverKm(broken,"ride-1"),undefined)
  assert.equal(measuredDriverKm(addDriverFix(broken,{...next,timestamp:23000}),"ride-1"),undefined)
 }
 const track=startDriverMileage("ride-1",first)
 assert.equal(addDriverFix(track,{...next,timestamp:first.timestamp}),track)
})
test("stop path does not borrow estimates or a track from a previous browser mount",()=>{
 const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8")
 const ops=source("app/(app)/operations/operations-client.tsx")
 assert.match(ops,/initial\.id===exactId[\s\S]{0,80}tracking\.current=startDriverMileage\(exactId,initial\.point\)/)
 const stop=ops.slice(ops.indexOf('async function stopDriving()'),ops.indexOf('async function returning()'))
 assert.match(stop,/const \{id\}=activeDriving/)
 assert.match(stop,/current\?\.rideId===id\?measuredDriverKm\(addDriverFix\(current,fix\(pos\)\),id\):undefined/)
 assert.match(stop,/p_driver_session:id,[^\n]+p_actual_km:actual/)
 assert.doesNotMatch(ops,/const fallback=.*expected_km|p_actual_km:.*expected_km/)
 const sql=source("supabase/migrations/20261203222500_driver_measured_mileage.sql")
 assert.match(sql,/actual_km=p_actual_km/)
 assert.match(sql,/sum\(ds\.actual_km\)/)
 assert.match(sql,/user_id=auth\.uid\(\) and ended_at is null for update/)
 assert.match(sql,/lower\(coalesce\(v_direction,''\)\)='pickup' and v_guestlist is not null/)
 assert.doesNotMatch(sql,/coalesce\(p_actual_km|coalesce\(ds\.actual_km/)
 const timesheets=source("app/(app)/timesheets/page.tsx")
 assert.match(timesheets,/summarizeTimesheetDriving\(work,drives,/)
 const totals=source('lib/crew/timesheet-driving-totals.ts')
 assert.match(totals,/row\.ended_at!==null&&km===null/)
 assert.doesNotMatch(timesheets+totals,/expected_km/)
})

test('late GPS samples cannot add detours or replace the latest valid fix',()=>{
 const firstLeg=addDriverFix(startDriverMileage("ride-1",first),next)
 const late={...first,latitude:51,timestamp:5000}
 assert.equal(addDriverFix(firstLeg,late),firstLeg)
 const finalFix={...next,latitude:50.903,timestamp:21000}
 const track=addDriverFix(addDriverFix(firstLeg,late),finalFix)
 assert.deepEqual(track.last,finalFix)
 assert.equal(measuredDriverKm(track,"ride-1"),0.33)
})

test('inaccurate start or an interrupted trip stays unmeasured, even after GPS resumes',()=>{
 const invalid=startDriverMileage("ride-1",{...first,accuracy:101})
 assert.equal(addDriverFix(invalid,next),invalid)
 assert.equal(measuredDriverKm(invalid,"ride-1"),undefined)
 const firstLeg=addDriverFix(startDriverMileage("ride-1",first),next)
 const exactBoundary={...next,latitude:50.903,timestamp:next.timestamp+60_000}
 assert.equal(measuredDriverKm(addDriverFix(firstLeg,exactBoundary),"ride-1"),0.33)
 const missing=addDriverFix(firstLeg,{...exactBoundary,timestamp:exactBoundary.timestamp+1})
 const recovered={...exactBoundary,latitude:50.904,timestamp:exactBoundary.timestamp+1000}
 assert.equal(addDriverFix(missing,recovered),missing)
 assert.equal(measuredDriverKm(missing,"ride-1"),undefined)
})

test('GPS jumps below two kilometres still cannot inflate mileage in a split second',()=>{
 const firstLeg=addDriverFix(startDriverMileage("ride-1",first),next)
 const impossible={...next,latitude:50.910,timestamp:next.timestamp+500}
 const broken=addDriverFix(firstLeg,impossible)
 assert.equal(broken.complete,false)
 assert.equal(measuredDriverKm(broken,"ride-1"),undefined)
 const ordinary={...impossible,timestamp:next.timestamp+40_000}
 assert.ok(measuredDriverKm(addDriverFix(firstLeg,ordinary),"ride-1")>1)
 const jitter={...next,latitude:next.latitude+0.00005,timestamp:next.timestamp+100}
 assert.equal(addDriverFix(firstLeg,jitter).complete,true)
})
