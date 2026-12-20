import {financePaymentTerms} from './finance-draft-links.ts'

const fields=['name','kind','email','street_address','postal_code','city','country_code','iban','bic',
 'vat_number','enterprise_number','peppol_endpoint'] as const
const validKinds=['customer','supplier','both']
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function financeContactId(form:FormData):string|null{
 const [id,...others]=form.getAll('counterparty_id')
 return typeof id==='string'&&others.length===0&&idPattern.test(id)?id:null
}

/** Both finance workspaces accept one text value per contact field. Do not
 * coerce Files to text or silently choose between two submitted values. */
export function financeContactFields(form:FormData){
 const text=new Map<typeof fields[number],string>()
 for(const field of fields){
  const values=form.getAll(field)
  if(values.length===0)continue
  if(values.length!==1||typeof values[0]!=='string')return null
  text.set(field,values[0].trim())
 }
 const get=(field:typeof fields[number])=>text.get(field)??''
 const name=get('name'),kind=get('kind'),email=get('email')
 const street=get('street_address'),postal=get('postal_code'),city=get('city')
 const country=get('country_code').toUpperCase()
 const iban=get('iban').replace(/\s+/g,'').toUpperCase(),bic=get('bic').replace(/\s+/g,'').toUpperCase()
 const terms=financePaymentTerms(form)
 const vat=get('vat_number'),enterprise=get('enterprise_number'),peppol=get('peppol_endpoint')
 if(!name||name.length>200||!validKinds.includes(kind)||email.length>320||
  (email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||
  street.length>300||postal.length>32||city.length>120||
  (country&&!/^[A-Z]{2}$/.test(country))||(iban&&!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban))||
  (bic&&!/^[A-Z0-9]{8}(?:[A-Z0-9]{3})?$/.test(bic))||terms===undefined||
  vat.length>32||enterprise.length>32||peppol.length>200||/[\u0000-\u001f]/.test(peppol))return null
 return {name,kind,email:email||null,street_address:street||null,postal_code:postal||null,
  city:city||null,country_code:country||null,iban:iban||null,bic:bic||null,payment_terms_days:terms,
  vat_number:vat||null,enterprise_number:enterprise||null,peppol_endpoint:peppol||null}
}
