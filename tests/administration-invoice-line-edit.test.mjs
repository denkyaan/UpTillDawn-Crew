import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('invoice line editing is restricted to drafts and validates all amounts',()=>{
 const action=page.slice(page.indexOf('async function updateInvoiceLine('),page.indexOf('async function removeInvoiceLine('))
 assert.match(action,/readFinanceStatus\(documentId,signal=>requestQueryOnce\([\s\S]*?\.eq\('id',documentId\)[\s\S]*?,signal\)\)\s+if\(draft!=='draft'\)/)
 assert.match(action,/parseInvoiceLineForm\(formData\)/)
 assert.match(action,/\|\|!line\)redirect/)
 assert.match(action,/\.eq\('id',lineId\)\.eq\('document_id',documentId\)/)
 assert.match(action,/\.update\(line\)/)
})
test('invoice line editing is available with four-language UI',()=>{
 assert.match(page,/action=\{updateInvoiceLine\}/)
 assert.match(page,/step="0.0001"[^>]+defaultValue=\{line.unit_price\}/)
 assert.match(page,/nl:'Regel aanpassen',fr:'Modifier la ligne',en:'Edit line',de:'Position bearbeiten'/)
})
