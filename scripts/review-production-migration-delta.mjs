import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const dir='supabase/migrations/'
const sha=/^[a-f0-9]{40}$/
const name=/^\d{14}_[a-z0-9_]+\.sql$/
const sha256=/^[a-f0-9]{64}$/

function expect(valid,description){
 if(!valid)throw Error(description)
}

/** A local review of committed byte sequences; no migration is ever executed. */
export function reviewProductionMigrationDelta({git,candidate,review}){
 const {productionBaseline,mainBaseline,productionAlignment,candidateAdditions}=review
 expect([productionBaseline,mainBaseline,candidate].every(value=>typeof value==='string'&&sha.test(value)),'Exact reviewed commit SHAs required')
 for(const [a,b] of [[productionBaseline,mainBaseline],[mainBaseline,candidate]])
  git(['merge-base','--is-ancestor',a,b])
 function verify(from,to,files){
  const entries=Object.entries(files)
  expect(entries.length>0&&entries.every(([file,digest])=>name.test(file)&&sha256.test(digest)),
   'Invalid pinned migration inventory')
  const expected=entries.map(([file])=>dir+file).sort()
  const delta=git(['diff','--name-status','--no-ext-diff','--no-textconv','--no-renames','-z',from,to,'--',dir]).toString().split('\0')
  expect(delta.pop()===''&&delta.length%2===0,'Malformed Git migration delta')
  const actual=[]
  for(let i=0;i<delta.length;i+=2){
   expect(delta[i]==='A','A previously committed migration was changed or removed')
   actual.push(delta[i+1])
  }
  expect(JSON.stringify(actual.sort())===JSON.stringify(expected),'Git migration delta does not match the reviewed files')
  return expected.map(path=>{
   const digest=createHash('sha256').update(git(['show',to+':'+path])).digest('hex')
   expect(digest===files[path.slice(dir.length)],'Reviewed migration has different committed bytes: '+path)
   return {path,sha256:digest}
  })
 }
 const alignment=verify(productionBaseline,mainBaseline,productionAlignment)
 const additions=verify(mainBaseline,candidate,candidateAdditions)
 // The candidate delta was additions-only; recheck every older file on the
 // final candidate as well, keeping the dependency order explicit.
 const all=verify(productionBaseline,candidate,{...productionAlignment,...candidateAdditions})
 expect(all.length===alignment.length+additions.length,'Reviewed migration names must not overlap')
 const candidateTree=git(['rev-parse',candidate+'^{tree}']).toString().trim()
 expect(sha.test(candidateTree),'Exact candidate tree required')
 return {contract:review.contract,scope:'committed-git-files-only',productionBaseline,mainBaseline,candidate,candidateTree,
  productionAlignment:alignment,candidateAdditions:additions,liveDatabaseChecked:false,releaseAuthorized:false}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const review=JSON.parse(readFileSync(new URL('./reviewed-pr580-migrations.json',import.meta.url),'utf8'))
  const git=args=>execFileSync('git',args,{timeout:10000,stdio:['ignore','pipe','pipe'],
   env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'}})
  const result=reviewProductionMigrationDelta({git,review,candidate:process.argv[2]})
  console.log(JSON.stringify(result,null,2))
 }catch(error){console.error('Migration review blocked: '+error.message);process.exitCode=1}
}
