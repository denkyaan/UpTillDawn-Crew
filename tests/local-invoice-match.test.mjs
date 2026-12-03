import test from 'node:test'
import assert from 'node:assert/strict'
import {matchLocalInvoice} from '../lib/administration/local-invoice-match.ts'
const a={id:'123e4567-e89b-42d3-a456-426614174000',reference:'INV-2026/001'}
const b={...a,id:'123e4567-e89b-42d3-a456-426614174001'}
test('only an explicitly labelled complete reference in the current list is suggested',()=>{
 for(const line of ['Factuurnummer: INV-2026/001','invoice no. inv-2026/001','Numéro de facture : INV-2026/001','Rechnungsnummer INV-2026/001']){
  assert.deepEqual(matchLocalInvoice('Datum 03/12/2026\n'+line,[a]),{state:'suggestion',id:a.id,reference:a.reference})
 }
 for(const line of ['Payment reference INV-2026/001','INV-2026/001','Invoice No. INV-2026/0011','Invoice no. <b>INV-2026/001</b>','Invoice no. INV-2026/001 extra']){
  assert.deepEqual(matchLocalInvoice(line,[a]),{state:'not_found'})
 }
})
test('multiple visible invoices or two document references cannot create a single suggestion',()=>{
 assert.deepEqual(matchLocalInvoice('Factuurnummer INV-2026/001',[a,b]),{state:'ambiguous'})
 assert.deepEqual(matchLocalInvoice('Factuurnummer INV-2026/001\nInvoice No. INV-2026/002',[a]),{state:'ambiguous'})
 assert.deepEqual(matchLocalInvoice('Factuurnummer INV-2026/001\nInvoice No. INV-2026/001',[a]),{state:'suggestion',id:a.id,reference:a.reference})
 assert.deepEqual(matchLocalInvoice('Factuurnummer INV-2026/001',[{...a,id:'invalid'}]),{state:'not_found'})
})
