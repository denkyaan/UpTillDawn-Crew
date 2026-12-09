import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')
test('all four invoice status badges identify the same visible page rows, never global totals',()=>{
 const area=page.slice(page.indexOf('Zichtbaar totaal'),page.indexOf('Zichtbare verkoopfacturen'))
 assert.match(area,/Vervallen openstaande facturen op deze pagina/)
 assert.match(area,/Factures impayées échues sur cette page/)
 assert.match(area,/Overdue unpaid invoices on this page/)
 assert.match(area,/Überfällige unbezahlte Rechnungen auf dieser Seite/)
 assert.match(area,/Facturen zonder vervaldatum op deze pagina/)
 assert.match(area,/Factures sans échéance sur cette page/)
 assert.match(area,/Invoices without a due date on this page/)
 assert.match(area,/Rechnungen ohne Fälligkeitsdatum auf dieser Seite/)
 assert.match(area,/slice\(0,invoicePageSize\)\.filter\(doc=>isOverdueInvoice/)
})
