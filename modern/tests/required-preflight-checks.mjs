import assert from 'node:assert/strict'

// The committed preflight declares the exact names. Verify the database
// emitted each required check exactly once, not just a hard-coded count.
export function requiredPreflightChecks(sql,result){
 const expected=[...sql.matchAll(/^\s*SELECT '([a-z0-9_]+)', true,/gmi)].map(m=>m[1]).sort()
 assert.ok(expected.length>0&&new Set(expected).size===expected.length,'PREFLIGHT_REQUIRED_DECLARATIONS')
 const rows=result.split('\n').flatMap(line=>{
  const m=line.match(/^([a-z0-9_]+)\|([tf])\|([tf])\|([^|\r\n]+)$/)
  return m?[{name:m[1],required:m[2]==='t',passed:m[3]==='t',verdict:m[4]}]:[]
 })
 assert.equal(new Set(rows.map(x=>x.name)).size,rows.length,'PREFLIGHT_DUPLICATE_RESULTS')
 const required=rows.filter(x=>x.required)
 assert.deepEqual(required.map(x=>x.name).sort(),expected,'PREFLIGHT_REQUIRED_NAMES')
 const failures=required.filter(x=>!x.passed)
 assert.equal(failures.length,0,'PREFLIGHT_REQUIRED_FAILED '+failures.map(x=>x.name).join(','))
 return {rows,required}
}
