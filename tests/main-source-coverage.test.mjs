import assert from 'node:assert/strict'
import test from 'node:test'
import {hasCompleteSourceLines,summarizeSourceLines} from '../scripts/main-source-coverage.mjs'

const rootPath='/fixture/main'
const read=(files,inputs)=>summarizeSourceLines({rootPath,files,inputs})
const lcov=(path,lines)=>'SF:'+path+'\n'+lines.map(([line,hits])=>'DA:'+line+','+hits).join('\n')+'\nend_of_record\n'

test('merges real source lines without double counting across repository and Worker roots',()=>{
 const r=read(['lib/shared.ts','modern/src/a.ts','app/uninstrumented.tsx','types/raw.d.ts','ignore.ts'],[
  {name:'original',cwd:rootPath,lcov:lcov('lib/shared.ts',[[2,1],[9,0]])},
  {name:'worker',cwd:rootPath+'/modern',lcov:lcov('../lib/shared.ts',[[2,2],[9,3],[15,0]])+lcov('src/a.ts',[[3,0]])+
   lcov('../../outside.ts',[[1,8]])},
 ])
 assert.deepEqual(r.summary,{trackedFiles:3,filesWithLineRecords:2,filesWithoutLineRecords:1,filesWithNoExecutedLine:1,filesWithExecutedLines:1,
  lines:{covered:2,reported:4,percentage:50}})
 assert.equal(r.files.find(x=>x.path==='app/uninstrumented.tsx').lines.percentage,null)
 assert.deepEqual(r.files.find(x=>x.path==='lib/shared.ts').uncovered,[15])
 assert.equal(r.files.find(x=>x.path==='modern/src/a.ts').status,'not-executed')
})

test('an empty report is unknown, not zero lines missed or full coverage',()=>{
 const r=read(['app/empty.tsx'],[{name:'worker',cwd:rootPath,lcov:''}])
 assert.equal(r.summary.lines.percentage,null)
 assert.equal(r.summary.filesWithoutLineRecords,1)
})

test('rejects corrupt source-line records instead of rounding toward success',()=>{
 assert.throws(()=>read(['app/page.tsx'],[{name:'original',cwd:rootPath,lcov:'SF:app/page.tsx\nDA:one,2\nend_of_record\n'}]),/Invalid LCOV/)
})


test('the strict check does not round a missed line up to completeness',()=>{
 const summary={trackedFiles:2,filesWithoutLineRecords:0,lines:{covered:20000,reported:20001,percentage:100}}
 const report={summary,inputs:[{sourceFilesWithLineRecords:1},{sourceFilesWithLineRecords:1}]}
 const results=[{exitCode:0,tests:3},{exitCode:0,tests:2}]
 assert.equal(hasCompleteSourceLines(report,results),false)
 assert.equal(hasCompleteSourceLines({...report,summary:{...summary,lines:{...summary.lines,covered:20001}}},results),true)
 assert.equal(hasCompleteSourceLines({...report,summary:{...summary,lines:{...summary.lines,covered:20001}}},[results[0],{exitCode:0,tests:0}]),false)
})
