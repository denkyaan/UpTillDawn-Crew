import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('draft counterparty can be updated only for drafts and valid UUIDs',()=>{
 assert.match(page,/async function updateDraftCounterparty/)
 assert.match(page,/document\.status!=='draft'/)
 assert.match(page,/\.eq\('status','draft'\)\.select\('id'\)/)
 assert.match(page,/counterpartyId&&!uuid\.test\(counterpartyId\)/)
})
test('invoice direction is validated before counterparty assignment',()=>{
 assert.match(page,/document\.kind==='sales_invoice'/)
 assert.match(page,/document\.kind==='purchase_invoice'/)
 assert.match(page,/action=\{updateDraftCounterparty\}/)
 assert.match(page,/const eligibleParties=\(kind:string\)=>selectableParties\.filter\(p=>kind==='sales_invoice'\?\['customer','both'\]\.includes\(p\.kind\):kind==='purchase_invoice'\?\['supplier','both'\]\.includes\(p\.kind\):true\)/)
 assert.match(page,/eligibleParties\(d\.kind\)\.map/)
 assert.match(page,/d\.counterparty_id&&!eligibleParties\(d\.kind\)\.some\(.*option value=\{d\.counterparty_id\}/)
 assert.match(page,/disabled=\{counterparties===null\} defaultValue=\{d\.counterparty_id/)
})
