import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {collectGodSourceTargets,serializeGodSourceTargets,sourceIndexPath} from '../scripts/god-source-index.mjs'

test('indexes actual controls and exported functions with stable repository paths and exact source lines',async()=>{
 const root=await mkdtemp(join(tmpdir(),'upt-source-index-'))
 try{
  for(const name of ['app','components','lib'])await mkdir(join(root,name))
  await writeFile(join(root,'components','z.tsx'),'export function Screen(){\nreturn <form onSubmit={submit}>\n<button onClick={save}>Confirm   total</button><input aria-label={\"Search drinks\"} placeholder=\"Search\"/>\n<CustomButton>Not indexed</CustomButton></form>\n}\n')
  await writeFile(join(root,'components','A.tsx'),'export function First(){}\nfunction internal(){}\n')
  await writeFile(join(root,'components','notes.txt'),'<button>Not indexed</button>')
  const controls=await collectGodSourceTargets(root)
  assert.deepEqual(controls.map(({file,line,kind})=>[file,line,kind]),[
   ['components/A.tsx',1,'functie'],['components/z.tsx',1,'functie'],
   ['components/z.tsx',2,'form'],['components/z.tsx',3,'button'],['components/z.tsx',3,'input'],
  ])
  assert.equal(controls[3].label,'Confirm total')
  assert.equal(controls[3].handler,'onClick={save}')
  assert.equal(controls[4].label,'Search drinks · Search')
  assert.deepEqual(JSON.parse(serializeGodSourceTargets(controls)),controls)
  await rm(join(root,'components','A.tsx'))
  const next=await collectGodSourceTargets(root)
  assert.equal(next.some(target=>target.file==='components/A.tsx'),false)
 }finally{
  await rm(root,{recursive:true,force:true})
 }
})

test('the source index fits Maker’s pinned GitHub read limits and retains real feature targets',async()=>{
 const current=await collectGodSourceTargets()
 const encoded=serializeGodSourceTargets(current)
 assert.ok(Buffer.byteLength(encoded)<1_000_000)
 assert.ok(current.length<=10_000)
 const savedText=await readFile(sourceIndexPath,'utf8')
 assert.ok(encoded===savedText,'committed control index must match the actual source byte for byte')
 const saved=JSON.parse(savedText)
 const hasRealDataControl=targets=>targets.some(target=>target.file==='lib/god-data-mutation-receipt.ts'&&target.label==='confirmedGodDataMutation')
 assert.ok(hasRealDataControl(current))
 assert.ok(hasRealDataControl(saved))
})

test('bounded file batches preserve exact nested traversal and the original source line',async()=>{
 const root=await mkdtemp(join(tmpdir(),'upt-source-batched-'))
 try{
  for(const name of ['app','components','lib','app/z'])await mkdir(join(root,name))
  const ids=Array.from({length:54},(_,i)=>'module'+String(i).padStart(2,'0'))
  await Promise.all(ids.toReversed().map((name,i)=>writeFile(
   join(root,'app',i%2===0?'z':'',name+'.ts'),"// synthetic source\nexport function "+name+"(){}\n"
  )))
  const expected=ids.filter((_,i)=>i%2===0).map(name=>'app/'+name+'.ts')
   .concat(ids.filter((_,i)=>i%2===1).map(name=>'app/z/'+name+'.ts'))
  const targets=await collectGodSourceTargets(root)
  assert.deepEqual(targets.map(({file,line})=>[file,line]),expected.map(file=>[file,2]))
 }finally{await rm(root,{recursive:true,force:true})}
})
