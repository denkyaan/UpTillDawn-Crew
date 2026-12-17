import assert from 'node:assert/strict'

// Supabase delays the actual RPC until its configured builder is awaited.
export const addressRpc=reply=>name=>({
 retry(enabled){assert.equal(enabled,false);return this},
 abortSignal(signal){
  assert.ok(signal instanceof AbortSignal)
  return reply(name,signal)
 },
})
