import {test} from 'node:test'
import assert from 'node:assert/strict'
import {csvCell,encodeCsv,downloadCsv} from '../src/lib/export-csv.ts'

test('CSV preserves accents, embedded quotes, newlines and numeric types',()=>{
 const csv=encodeCsv(['Naam','Saldo','Actief','Notitie'],[['Zoë; "N."\r\nGent',-10,true,null],['Élodie',0,false,undefined]])
 assert.equal(csv,'"Naam";"Saldo";"Actief";"Notitie"\r\n"Zoë; ""N.""\r\nGent";"-10";"true";""\r\n"Élodie";"0";"false";""\r\n')
 assert.equal(csvCell('  +12'),'"\'  +12"')
 assert.equal(csvCell('-12'),'"\'-12"')
})

test('incomplete or oversized reports never initiate a download',()=>{
 assert.throws(()=>encodeCsv([],[]),/invalid_csv_headers/)
 assert.throws(()=>encodeCsv(Array(81).fill('X'),[]),/invalid_csv_headers/)
 assert.throws(()=>encodeCsv(['X'],Array(10_001).fill(['x'])),/csv_row_limit/)
 assert.throws(()=>encodeCsv(['X','Y'],[['x']]),/csv_column_mismatch/)
 assert.throws(()=>downloadCsv('../report.csv',['X'],[]),/invalid_csv_filename/)
 assert.equal(encodeCsv(['X'],[]),'"X"\r\n')
})

for(const blocked of [false,true])test('CSV clears its temporary link and object URL after '+(blocked?'a blocked':'a successful')+' click',async t=>{
 const clicks=[], nodes=new Set(), urls=[], timers=[]
 let data
 const anchor={style:{},click(){clicks.push([this.href,this.download,this.style.display]);if(blocked)throw Error('download blocked')},remove(){nodes.delete(this)}}
 t.mock.method(URL,'createObjectURL',blob=>{data=blob;return 'blob:csv-test'})
 t.mock.method(URL,'revokeObjectURL',url=>urls.push(url))
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timers.push([fn,ms])})
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(tag){assert.equal(tag,'a');return anchor},body:{append(el){nodes.add(el)}}}})
 t.after(()=>delete globalThis.document)
 const run=()=>downloadCsv('finance.csv',['Naam'],[['één']])
 if(blocked)assert.throws(run,/download blocked/)
 else run()
 assert.deepEqual(clicks,[['blob:csv-test','finance.csv','none']])
 assert.equal(timers.length,1)
 assert.equal(timers[0][1],1000)
 timers[0][0]()
 assert.deepEqual(urls,['blob:csv-test'])
 assert.equal(nodes.size,0)
 assert.equal(data.type,'text/csv;charset=utf-8')
 assert.deepEqual(Array.from(new Uint8Array(await data.arrayBuffer()).slice(0,3)),[239,187,191])
 assert.equal(await data.text(),'"Naam"\r\n"één"\r\n')
})
