import {salesEuroToCents} from '../sales/euro-amount.ts'

const personId=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const invalid=()=>new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')

function field(form:FormData,name:string):string{
 const values=form.getAll(name)
 if(values.length===0)return ''
 if(values.length!==1||typeof values[0]!=='string')throw invalid()
 return values[0].trim()
}

export function payRateForm(form:FormData){
 const person=field(form,'user_id')
 if(!personId.test(person))throw invalid()
 const hourly=salesEuroToCents(field(form,'hourly_rate'))
 const multiplier=field(form,'employer_multiplier')
 const factor=/^([1-5])(?:[.,](\d{1,4}))?$/.exec(multiplier||'1')
 if(!factor)throw invalid()
 const basisPoints=Number(factor[1])*10_000+Number((factor[2]??'').padEnd(4,'0'))
 if(basisPoints>50_000)throw invalid()
 const effective=field(form,'effective_from')
 if(effective.startsWith('0000-')||!/^\d{4}-\d{2}-\d{2}$/.test(effective))throw invalid()
 const timestamp=Date.parse(effective+'T00:00:00.000Z')
 if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==effective)throw invalid()
 const notes=field(form,'notes').slice(0,1000)||null
 return {user_id:person,hourly_rate_cents:hourly,employer_cost_multiplier_bps:basisPoints,
  currency:'EUR' as const,effective_from:effective,notes}
}
