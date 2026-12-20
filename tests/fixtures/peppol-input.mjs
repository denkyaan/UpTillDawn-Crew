// Fictional companies for isolated structural validation. No provider dispatch.
export function peppolInput(){return {
 document:{id:'00000000-0000-4000-8000-00000000f001',kind:'sales_invoice',status:'approved',document_number:'TEST-2026-001',issue_date:'2026-10-30',due_date:'2026-11-13',currency:'EUR',net_amount:'20.00',tax_amount:'4.20',gross_amount:'24.20',buyer_reference:'TEST-BUYER-REF'},
 seller:{name:'Example seller & events',street_address:'Example street 1',postal_code:'1000',city:'Brussels',country_code:'BE',enterprise_number:'0000000196',vat_number:'BE0000000196',tax_registration:'',peppol_endpoint:'0208:0000000196',iban:'BE68539007547034'},
 buyer:{name:'Example buyer',street_address:'Example street 2',postal_code:'9000',city:'Ghent',country_code:'BE',enterprise_number:'0000000295',vat_number:'BE0000000295',peppol_endpoint:'0208:0000000295'},
 lines:[{id:'line-1',description:'Event service',quantity:'2.000',unit_price:'10.0000',vat_rate:'21.00',unit_code:'HUR',vat_category:'S'}],counterparty_id:'customer-1',profileApproved:true,
}}
export function peppolSamples(){
 const samples={'invoice-standard':peppolInput()}
 for(const category of ['Z','E','AE','K','G','O']){
  const input=peppolInput();input.lines[0].vat_category=category;input.lines[0].vat_rate='0';input.document.tax_amount='0.00';input.document.gross_amount='20.00'
  if(category==='E')input.lines[0].vat_exemption_reason='Example exemption for validation'
  if(category==='K'){
   input.document.delivery_date='2026-10-29';input.document.delivery_country='NL'
   Object.assign(input.buyer,{country_code:'NL',city:'Amsterdam',postal_code:'1000AA',enterprise_number:'12345678',vat_number:'NL999999999B01',peppol_endpoint:'9944:NL999999999B01'})
  }
  samples['invoice-'+category]=input
 }
 const credit=peppolInput();credit.document.kind='credit_note';credit.original={kind:'sales_invoice',status:'issued',document_number:'TEST-2026-ORIGINAL',issue_date:'2026-10-01',currency:'EUR',counterparty_id:'customer-1'};samples['credit-standard']=credit
 const noDue=structuredClone(credit);noDue.document.due_date=null;samples['credit-no-due-date']=noDue
 const prepaid=peppolInput();prepaid.payments=['10.00'];samples['invoice-prepaid']=prepaid
 const paid=peppolInput();paid.document.status='paid';paid.payments=['24.20'];samples['invoice-paid']=paid
 const buyerWithoutRegistration=peppolInput()
 Object.assign(buyerWithoutRegistration.buyer,{name:"Fictional customer's crew",country_code:'NL',peppol_endpoint:'0106:01234567',enterprise_number:'',vat_number:''})
 Object.assign(buyerWithoutRegistration.seller,{vat_number:'',iban:undefined,tax_registration:'LOCAL-TEST-TAX'})
 Object.assign(buyerWithoutRegistration.document,{notes:"Synthetic buyer's desk",buyer_reference:undefined,order_reference:'LOCAL-ORDER'})
 samples['invoice-optional-registrations']=buyerWithoutRegistration
 const creditedCustomer=structuredClone(credit)
 creditedCustomer.buyer.iban=credit.seller.iban
 creditedCustomer.seller.iban=undefined
 creditedCustomer.payments=['4.20']
 samples['credit-prepaid-to-recipient']=creditedCustomer
 const mixed=peppolInput();mixed.lines.push({...mixed.lines[0],id:'line-2',quantity:'1',vat_rate:'6'});Object.assign(mixed.document,{net_amount:'30.00',tax_amount:'4.80',gross_amount:'34.80'});samples['invoice-mixed-rates']=mixed
 const rounded=peppolInput();rounded.lines=[{...rounded.lines[0],quantity:'2.001',unit_price:'0.3333'}];Object.assign(rounded.document,{net_amount:'0.67',tax_amount:'0.14',gross_amount:'0.81'});samples['invoice-fractional']=rounded
 const grouped=peppolInput();grouped.lines=[{...grouped.lines[0],quantity:'1',unit_price:'0.03'},{...grouped.lines[0],id:'line-2',quantity:'1',unit_price:'0.03'}];Object.assign(grouped.document,{net_amount:'0.06',tax_amount:'0.01',gross_amount:'0.07'});samples['invoice-group-rounding']=grouped
 return samples
}

// Both runtimes must expose the same exact, actionable invoice field issues.
export const peppolActionableIssues=[
  ['document.kind','unsupported',x=>{x.document.kind='purchase_invoice'}],
  ['document.document_number','required',x=>{x.document.document_number='   '}],
  ['document.issue_date','invalid',x=>{x.document.issue_date='2026-02-29'}],
  ['document.due_date','invalid',x=>{x.document.due_date='2026-10-29'}],
  ['document.buyer_reference','required',x=>{delete x.document.buyer_reference}],
  ['document.notes','invalid',x=>{x.document.notes='x'.repeat(2001)}],
  ['document.delivery_date','invalid',x=>{x.document.delivery_date='2026-01-32';x.document.delivery_country='BE'}],
  ['document.delivery_country','invalid',x=>{x.document.delivery_date='2026-10-30';x.document.delivery_country='ZZ'}],
  ['document.delivery_date','required',x=>{x.document.delivery_country='BE'}],
  ['seller.country_code','unsupported',x=>{x.seller.country_code='NL'}],
  ['seller.iban','invalid',x=>{x.seller.iban='invalid'}],
  ['seller.iban','invalid',x=>{x.seller.iban='BE69539007547034'}],
  ['seller.enterprise_number','required',x=>{x.seller.enterprise_number=''}],
  ['seller.vat_number','mismatch',x=>{x.seller.vat_number='BE0000000295'}],
  ['seller.vat_number','invalid',x=>{x.seller.vat_number='123'}],
  ['lines','required',x=>{x.lines=[]}],
  ['lines.1.description','required',x=>{x.lines[0].description=''}],
  ['lines.1.amount','invalid',x=>{x.lines[0].quantity='0'}],
  ['lines.1.amount','invalid',x=>{x.lines[0].vat_rate='100.01'}],
  ['lines.1.vat_category','invalid',x=>{x.lines[0].vat_category='Q'}],
  ['lines.1.vat_category','invalid',x=>{x.lines[0].vat_rate='0'}],
  ['lines.1.vat_exemption_reason','required',x=>{x.lines[0].vat_category='E';x.lines[0].vat_rate='0'}],
  ['lines.1.vat_exemption_reason','invalid',x=>{x.lines[0].vat_exemption_reason='Not applicable to standard rate'}],
  ['lines.1.unit_code','invalid',x=>{x.lines[0].unit_code='BAD'}],
  ['document.totals','invalid',x=>{x.lines[0].unit_price='0';Object.assign(x.document,{net_amount:'0',tax_amount:'0',gross_amount:'0'})}],
 ]
