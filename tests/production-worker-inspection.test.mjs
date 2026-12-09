import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspectProductionWorker} from '../scripts/inspect-production-worker.mjs'

test('production Worker inspection requires a real embedded preview-props loader branch',()=>{
 const dir=mkdtempSync(join(tmpdir(),'upt-worker-inspect-'))
 try{
  const nested=join(dir,'js')
  mkdirSync(nested)
  writeFileSync(join(dir,'worker.js.map'),'preview-props.json')
  assert.throws(()=>inspectProductionWorker(dir),/no JavaScript/)
  const entry=join(dir,'worker.js')
  writeFileSync(entry,'')
  assert.throws(()=>inspectProductionWorker(dir),/Empty production Worker/)
  writeFileSync(entry,'export default {}')
  const bundle=join(nested,'render.mjs')
  const fake='previewModeId:"fixture",previewModeSigningKey:"fixture",previewModeEncryptionKey:"fixture"'
  const broken='function loadManifest(path){ throw new Error("Unexpected loadManifest(" + path); }'
  writeFileSync(bundle,broken+'\n// if (path.endsWith("/server/preview-props.json")) return {'+fake+'};')
  assert.throws(()=>inspectProductionWorker(dir),/no verified embedded preview-props handler/)
  writeFileSync(bundle,'function loadManifest(path){ if(path.endsWith("/server/preview-props.json")) return {previewModeId:"fixture"}; }')
  assert.throws(()=>inspectProductionWorker(dir),/no verified embedded preview-props handler/)
  writeFileSync(bundle,'function loadManifest(path){ if(path.endsWith("/server/preview-props.json")) return {'+fake+'}; throw new Error("Unexpected loadManifest(" + path); }')
  assert.equal(inspectProductionWorker(dir),2)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
test('production builds and inspects the actual Wrangler output once before changes',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml',import.meta.url),'utf8')
 assert.equal([...workflow.matchAll(/npx wrangler deploy --dry-run\s+--outdir/g)].length,1)
 const inspect=workflow.indexOf('node scripts/inspect-production-worker.mjs "$bundle_dir"')
 assert.ok(inspect>workflow.indexOf('npx wrangler deploy --dry-run --outdir "$bundle_dir"'))
 assert.ok(inspect<workflow.indexOf('bash scripts/deploy-production-worker-with-secrets.sh'))
 assert.ok(inspect<workflow.indexOf('npx wrangler deploy --config wrangler.alias.jsonc'))
})
