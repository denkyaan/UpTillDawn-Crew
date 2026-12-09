import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readPriceListFiles} from '../lib/sales/price-list-files.ts'

const event='11111111-1111-4111-8111-111111111111'
const bar='22222222-2222-4222-8222-222222222222'
const other='33333333-3333-4333-8333-333333333333'
function doc(n){
 return {id:`44444444-4444-4444-8444-${String(n).padStart(12,'0')}`,event_id:event,workplace_id:bar,kind:'technical',
  is_active:true,title:'Prijslijst · Drank',file_name:`price-${n}.txt`,storage_path:`fixture/document/${n}.txt`}
}
function fixture(data,count=data?.length??null,error=null){
 const queries=[],batches=[]
 const query={then:f=>f({data,count,error})}
 for(const name of ['select','eq','like','in','order','limit','abortSignal']){
  query[name]=(...args)=>{queries.push([name,...args]);return query}
 }
 const db={
  from(table){assert.equal(table,'event_documents');return query},
  storage:{from(bucket){assert.equal(bucket,'work-media');return {async createSignedUrls(paths,seconds){
   batches.push(paths);assert.equal(seconds,300)
   return {error:null,data:[...paths.map(path=>({path,signedUrl:'https://fixture.invalid/'+path,error:null})),
    {path:'from-another-workplace',signedUrl:'https://fixture.invalid/foreign',error:null}]}
  }}}},
 }
 return {db,queries,batches}
}

test('price lists keep exact signed scope, batch files and distinguish partial results from confirmed empty',async()=>{
 const rows=Array.from({length:81},(_,i)=>doc(i+1))
 const f=fixture(rows,82)
 const view=await readPriceListFiles(f.db,event,[bar,bar])
 assert.equal(view.complete,false)
 assert.equal(view.files.length,81)
 assert.deepEqual(f.batches.map(batch=>batch.length),[80,1])
 assert.equal(view.files[0].url,'https://fixture.invalid/'+rows[0].storage_path)
 assert.ok(view.files.every(file=>!('path' in file)))
 assert.deepEqual(f.queries.filter(([name])=>name==='eq'||name==='in'),[
  ['eq','event_id',event],['eq','kind','technical'],['eq','is_active',true],['in','workplace_id',[bar]],
 ])
 assert.deepEqual(await readPriceListFiles(fixture([]).db,event,[bar]),{complete:true,files:[]})
})

test('incomplete or foreign data is not signed or displayed as an empty successful list',async()=>{
 for(const r of [
  fixture([],null,{code:'timeout'}),fixture(null),fixture([doc(1),doc(1)]),
  fixture([{...doc(1),event_id:other}]),fixture([{...doc(1),workplace_id:other}]),
  fixture([{...doc(1),storage_path:null}]),fixture([{...doc(1),title:'Different document'}]),
 ]){
  assert.deepEqual(await readPriceListFiles(r.db,event,[bar]),{complete:false,files:[]})
  assert.deepEqual(r.batches,[])
 }
 const invalid=fixture([])
 assert.deepEqual(await readPriceListFiles(invalid.db,event,[]),{complete:false,files:[]})
 assert.deepEqual(invalid.queries,[])
})
