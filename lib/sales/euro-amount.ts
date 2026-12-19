/** A manually entered amount is explicit and exact to euro cents.
 * A missing field must never become a valid zero-valued sale or cash balance. */
export function salesEuroToCents(value:unknown,maxCents=10_000_000):number{
 if(typeof value==='string'){
  const text=value.trim()
  const match=/^(?:(\d+)(?:[.,](\d{0,2}))?|[.,](\d{1,2}))$/.exec(text)
  if(match){
   const euros=Number(match[1]??'0')
   const cents=euros*100+Number((match[2]??match[3]??'').padEnd(2,'0'))
   if(Number.isSafeInteger(cents)&&cents<=maxCents)return cents
  }
 }
 throw new Error('Geef een geldig bedrag.')
}
