import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {summarizeBrowserSourceCoverage} from '../../scripts/main-browser-source-coverage.mjs'

const root=mkdtempSync(join(tmpdir(),'upt-zero-real-')),origin='http://127.0.0.1:39596'
const dist=join(root,'dist'),chunks=join(dist,'assets'),outputDirectory=join(root,'receipts')
const source='return 42;\n',sourcePath='app/idle.ts',unobserved='app/not-loaded.ts'
// Only the dormant function body is mapped; executing its enclosing script
// cannot turn the function's unexecuted body into coverage.
const generated='function dormant(){\nreturn 42;\n}\nwindow.ready=true;\n'
let browser
try{
 mkdirSync(join(root,'app'));mkdirSync(chunks,{recursive:true})
 for(const path of [sourcePath,unobserved])writeFileSync(join(root,path),source)
 for(const [name,path] of [['dormant',sourcePath],['lazy',unobserved]]){
  writeFileSync(join(chunks,name+'.js'),generated)
  writeFileSync(join(chunks,name+'.js.map'),JSON.stringify({
   version:3,sources:['../../'+path],sourcesContent:[source],names:[],mappings:';AAAA',
  }))
 }
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
 git('init','-q');git('add','app');git('-c','user.name=Coverage Test','-c','user.email=coverage@example.invalid','commit','-qm','Fixture')
 const commit=git('rev-parse','HEAD')
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const page=await browser.newPage()
 await page.route('**/*',route=>{
  const url=route.request().url()
  if(url===origin+'/')return route.fulfill({contentType:'text/html',body:'<script src="/assets/dormant.js"></script>'})
  if(url===origin+'/assets/dormant.js')return route.fulfill({contentType:'text/javascript',body:generated})
  return route.abort()
 })
 const base={root,dist,origin,outputDirectory,allowMappedZero:true}
 const captured=builtBrowserChunkEvidence({...base,fixture:'observed-dormant',tracked:[sourcePath]})
 const lazy=builtBrowserChunkEvidence({...base,fixture:'not-observed-lazy',tracked:[unobserved]})
 await captured.start(page);await page.goto(origin+'/');await page.waitForFunction(()=>window.ready)
 await captured.finish(page);captured.write()
 await lazy.start(page);await page.reload();await page.waitForFunction(()=>window.ready)
 await assert.rejects(lazy.finish(page),/WRONG_BUNDLE/)
 const receipt=JSON.parse(readFileSync(join(outputDirectory,'observed-dormant.json'),'utf8'))
 const report=summarizeBrowserSourceCoverage({commit,files:[sourcePath,unobserved],readSource:()=>source,receipts:[receipt]})
 assert.deepEqual(report.pathsMappedWithoutExecution,[sourcePath])
 assert.deepEqual(report.pathsWithoutBrowserMappings,[unobserved])
 console.log('PASS Chromium records unexecuted mapped source and keeps missing lazy chunks unobserved')
}finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
