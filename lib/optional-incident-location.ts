type IncidentLocation={latitude:number;longitude:number;accuracy:number}
const LOCATION_BUDGET_MS=2500

/** Do not make an urgent report depend on optional browser location. */
export function optionalIncidentLocation():Promise<IncidentLocation|null>{
 return new Promise(resolve=>{
  let timer:ReturnType<typeof setTimeout>|undefined
  const finish=(location:IncidentLocation|null)=>{
   clearTimeout(timer)
   resolve(location)
  }
  try{
   if(typeof navigator==='undefined'||!navigator.onLine)return finish(null)
   const geolocation=navigator.geolocation
   if(!geolocation)return finish(null)
   // The browser's own position timeout does not bound a permission dialog.
   timer=setTimeout(()=>finish(null),LOCATION_BUDGET_MS)
   geolocation.getCurrentPosition(position=>{
    try{
     if(!position?.coords)return finish(null)
     const {latitude,longitude,accuracy}=position.coords
     const valid=Number.isFinite(latitude)&&latitude>=-90&&latitude<=90&&
      Number.isFinite(longitude)&&longitude>=-180&&longitude<=180&&Number.isFinite(accuracy)&&accuracy>=0
     finish(valid?{latitude,longitude,accuracy}:null)
    }catch{finish(null)}
   },()=>finish(null),{timeout:LOCATION_BUDGET_MS,maximumAge:0,enableHighAccuracy:true})
  }catch{finish(null)}
 })
}
