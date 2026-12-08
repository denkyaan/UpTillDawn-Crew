// Older clients omit all three fields: their update must not erase a saved location.
export function administrationDraftLocation(form:FormData){
 const keys=['address','latitude','longitude'] as const
 if(keys.every(key=>!form.has(key)))return null
 const [address,rawLatitude,rawLongitude]=keys.map(key=>{
  const [value,...duplicate]=form.getAll(key)
  if(typeof value!=='string'||duplicate.length)throw Error('Invalid event draft location')
  return value.trim()
 })
 function optionalCoordinate(value:string,limit:number){
  if(!value)return null
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
  const number=Number(value)
  if(!decimal.test(value)||!Number.isFinite(number)||Math.abs(number)>limit)throw Error('Invalid event draft location')
  return number
 }
 const latitude=optionalCoordinate(rawLatitude,90),longitude=optionalCoordinate(rawLongitude,180)
 if(address.length>500||(latitude===null)!==(longitude===null))throw Error('Invalid event draft location')
 return {p_address:address||null,p_latitude:latitude,p_longitude:longitude}
}
