import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSepaCsv} from '../lib/administration/sepa-csv.mjs'
test('valid CSV',()=>assert.deepEqual(parseSepaCsv('id,name,iban,amount,remittance\na,Test,BE68539007547034,10.50,Invoice'),[{id:'a',name:'Test',iban:'BE68539007547034',amount:'10.50',remittance:'Invoice'}]))
test('quoted comma',()=>assert.equal(parseSepaCsv('id,name,iban,amount,remittance\na,"Doe, Jane",BE68539007547034,10.50,"Hi, there"')[0].name,'Doe, Jane'))
test('unclosed quote rejected',()=>assert.throws(()=>parseSepaCsv('id,name,iban,amount,remittance\na,"Doe,BE68539007547034,10.50,x')))
test('missing columns rejected',()=>assert.throws(()=>parseSepaCsv('id,name,iban,amount,remittance\na,Test,BE68539007547034,10.50')))
test('extra columns rejected',()=>assert.throws(()=>parseSepaCsv('id,name,iban,amount,remittance\na,Test,BE68539007547034,10.50,x,extra')))
test('control characters rejected',()=>assert.throws(()=>parseSepaCsv('id,name,iban,amount,remittance\na,Te\u0000st,BE68539007547034,10.50,x')))
test('formula-like values remain inert data',()=>assert.equal(parseSepaCsv('id,name,iban,amount,remittance\na,"=1+1",BE68539007547034,10.50,x')[0].name,'=1+1'))

const schema='id,name,iban,amount,remittance'
const fixtureIban='BE68539007547034'
test('offline drafts accept the same saved spreadsheet values across UTF-8 and platform line endings',()=>{
 for(const lineBreak of ['\r\n','\r','\n'])for(const finalBreak of ['',lineBreak]){
  const source='\uFEFF ID ,"NAME",IBAN,AMOUNT,REMITTANCE'+lineBreak+
    'item-1,"Équipe ""Lumière"", soirée",'+fixtureIban+',10.50,"Contrat, décembre"'+lineBreak+
    ' item-2 , Crew , '+fixtureIban+' , 0.01 ,""'+finalBreak
  assert.deepEqual(parseSepaCsv(source),[
   {id:'item-1',name:'Équipe "Lumière", soirée',iban:fixtureIban,amount:'10.50',remittance:'Contrat, décembre'},
   {id:'item-2',name:'Crew',iban:fixtureIban,amount:'0.01',remittance:''},
  ])
 }
})

test('offline SEPA drafts report the first invalid line rather than importing a partial worksheet',()=>{
 const valid='first,Crew,'+fixtureIban+',1,'
 for(const [row,expected] of [
  ['second,Crew,'+fixtureIban+',2',/column count at row 3/],
  ['second,Crew,'+fixtureIban+',,second',/Missing required field at row 3/],
  ['second,,'+fixtureIban+',2,second',/Missing required field at row 3/],
  [',Crew,'+fixtureIban+',2,second',/Missing required field at row 3/],
  ['second,Crew,,2,second',/Missing required field at row 3/],
  ['second,"Crew\r\nOther",'+fixtureIban+',2,second',/Control character at row 3/],
  ['second,Cre"w,'+fixtureIban+',2,second',/Invalid CSV quote/],
  ['second,"Crew" Desk,'+fixtureIban+',2,second',/Invalid CSV quote/],
 ])assert.throws(()=>parseSepaCsv([schema,valid,row].join('\n')),expected)
 for(const header of ['id,name,iban,amount','id,name,iban,amount,note','id,name,iban,remittance,amount']){
  assert.throws(()=>parseSepaCsv(header+'\n'+valid),/Expected CSV header/)
 }
})

test('only CSV drafts within the document and transfer count limits can be opened',()=>{
 assert.throws(()=>parseSepaCsv(null),/CSV size invalid/)
 assert.throws(()=>parseSepaCsv('a'.repeat(2_000_001)),/CSV size invalid/)
 assert.throws(()=>parseSepaCsv(schema+'\n'),/Invalid CSV row count/)
 const booking=n=>'item-'+n+',Crew,'+fixtureIban+',1,Invoice '+n
 const thousand=[schema,...Array.from({length:1000},(_,i)=>booking(i))].join('\n')
 const result=parseSepaCsv(thousand)
 assert.equal(result.length,1000)
 assert.equal(result.at(-1).id,'item-999')
 assert.throws(()=>parseSepaCsv(thousand+'\n'+booking(1000)),/Invalid CSV row count/)
})
