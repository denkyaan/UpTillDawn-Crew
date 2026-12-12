import test from 'node:test'
import assert from 'node:assert/strict'
import {needsRouteReload,trackRoutePreloadFailure} from '../src/shared/route-load-recovery.ts'

test('only the exact error emitted during a route preload requires a fresh document',()=>{
 const failedImport=new TypeError('Fixture module not available')
 const runtimeError=new TypeError(failedImport.message)
 assert.equal(needsRouteReload(failedImport),false)
 trackRoutePreloadFailure(new Event('vite:preloadError'))
 trackRoutePreloadFailure(Object.assign(new Event('vite:preloadError'),{payload:'untyped fixture'}))
 trackRoutePreloadFailure(Object.assign(new Event('vite:preloadError'),{payload:failedImport}))
 assert.equal(needsRouteReload(failedImport),true)
 assert.equal(needsRouteReload(runtimeError),false)
 assert.equal(needsRouteReload(null),false)
})
