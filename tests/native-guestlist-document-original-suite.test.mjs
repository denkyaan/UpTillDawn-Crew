import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeGuestlistImport} from '../modern/src/api/native-original-guestlist.ts'

const event='d5000000-0000-4000-8000-000000000001'
const signed='d5000000-0000-4000-8000-000000000002'
const origin='https://crew.fixture.invalid'
const text='Backstage guestlist: Fictieve DJ and Fictieve gast.'
const pdf='%PDF-1.4\n%%EOF'
const artist={name:' Fictieve DJ ',type:'artist',spots:2,notes:' Soundcheck 6pm ',drinks:' Water ',hospitality_notes:' Green room '}
const guest={name:' Fictieve gast ',type:'guest',notes:null,drinks:'',hospitality_notes:null}
function request({name='crew.pdf',content=pdf,type='application/pdf'}={}){
 const form=new FormData()
 form.set('event_id',event)
 form.set('file',new File([content],name,{type}))
 return new Request(origin+'/api/guestlist/import',{method:'POST',headers:{Origin:origin},body:form})
}
function database(receipt={inserted:1,duplicates:1,supplemented:1}){
 const reads=[],writes=[]
 return {reads,writes,db:{
  async rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin'){
    reads.push([name,args])
    return {data:true,error:null}
   }
   assert.equal(name,'upt_guestlist_import')
   writes.push(args)
   return {data:receipt,error:null}
  },
 }}
}
function localDocument({converted={format:'text',data:text},model={entries:[artist,guest]}}={}){
 const calls=[]
 return {calls,ai:{
  async toMarkdown(document,options){
   calls.push('convert')
   assert.equal(document.name,'crew.pdf')
   assert.equal(document.blob.type,'application/pdf')
   assert.equal(await document.blob.text(),pdf)
   assert.deepEqual(options,{conversionOptions:{output:{format:'text'},pdf:{metadata:false}}})
   if(converted instanceof Error)throw converted
   return converted
  },
  async run(_model,input){
   calls.push('read')
   assert.equal(input.messages.at(-1).content,text)
   if(model instanceof Error)throw model
   return model
  },
 }}
}
async function result(f,input,local){
 const response=await nativeGuestlistImport(f.db,signed,input,local?.ai)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 return [response.status,await response.json()]
}

test('Original suite guest-list document import only books normalized artist and guest data after one confirmed receipt',async()=>{
 for(const model of [{entries:[artist,guest]},{response:JSON.stringify({entries:[artist,guest]})}]){
  const f=database()
  const converter=localDocument({model})
  assert.deepEqual(await result(f,request(),converter),[200,{inserted:1,duplicates:1,supplemented:1}])
  assert.deepEqual(f.reads,[['upt_is_approved',undefined],['upt_is_admin',{uid:signed}]])
  assert.deepEqual(converter.calls,['convert','read'])
  assert.deepEqual(f.writes,[{p_event:event,p_source_document:'crew.pdf',p_entries:[
   {name:'Fictieve DJ',type:'artist',spots:'2',notes:'Soundcheck 6pm',drinks:'Water',hospitality_notes:'Green room'},
   {name:'Fictieve gast',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''},
  ]}])
 }
})

test('Original suite document import distinguishes unavailable extraction from missing guest-list content without writing a partial list',async()=>{
 const expectedUnavailable={error:'AI-documentimport is tijdelijk niet beschikbaar.'}
 const f=database()
 assert.deepEqual(await result(f,request()),[503,expectedUnavailable])
 const unconfigured={ai:{run:()=>assert.fail('without converter input extraction is impossible')}}
 assert.deepEqual(await result(f,request(),unconfigured),[503,expectedUnavailable])
 for(const [settings,expected,calls] of [
  [{converted:new Error('Synthetic conversion unavailable')},[503,expectedUnavailable],['convert']],
  [{converted:{format:'text',data:'  '}},[400,{error:'Document kon niet naar tekst worden omgezet.'}],['convert']],
  [{model:new Error('Synthetic extraction unavailable')},[503,expectedUnavailable],['convert','read']],
  ...[
   {response:'draft not returned'},null,{entries:[]},{entries:[artist,[]]},
   {entries:[artist,{...guest,spots:1.5}]},{entries:[artist,{...guest,notes:42}]},
   {entries:[artist,{...guest,drinks:'W'.repeat(3001)}]},{entries:[{...artist,table:'wrong column'}]},
  ].map(model=>[{model},[400,{error:'AI kon geen geldige guestlist uit dit document halen.'}],['convert','read']]),
 ]){
  const local=localDocument(settings)
  assert.deepEqual(await result(f,request(),local),expected)
  assert.deepEqual(local.calls,calls)
 }
 assert.deepEqual(f.writes,[])
})

test('Original suite CSV import remains available without the optional extractor; unsupported or empty local selections are not booked',async()=>{
 const f=database({inserted:1,duplicates:0,supplemented:0})
 const good={name:'crew.csv',content:'Naam;Type;Plaatsen\nFictieve gast;gast;2\n',type:'text/csv'}
 assert.deepEqual(await result(f,request({...good,content:'Naam;Type;Plaatsen\n'})),[
  400,{error:'Geen bruikbare guestlistregels gevonden.'},
 ])
 const invalid=await result(f,request({name:'crew.rtf',content:'Unrelated document',type:'application/rtf'}))
 assert.equal(invalid[0],400)
 assert.match(invalid[1].error,/Gebruik PDF/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(await result(f,request(good)),[200,{inserted:1,duplicates:0,supplemented:0}])
 assert.equal(f.writes.length,1)
 assert.equal(f.writes[0].p_entries[0].spots,'2')
})
