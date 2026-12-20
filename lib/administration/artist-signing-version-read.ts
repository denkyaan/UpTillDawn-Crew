type ConfirmedArtistSigningVersion={
 id:string
 booking_id:string
 version_number:number
 approved_at:string|null
}

/** Distinguish a confirmed lack of approval from an incomplete version read. */
export function confirmedArtistSigningVersion(receipt:{data:unknown;error:unknown},bookingId:string,versionId:string):ConfirmedArtistSigningVersion|null{
 const data=receipt?.data
 if(receipt?.error!==null||!data||typeof data!=='object'||Array.isArray(data))return null
 const row=data as Partial<ConfirmedArtistSigningVersion>
 if(row.id!==versionId||row.booking_id!==bookingId||typeof row.version_number!=='number'||
  !Number.isSafeInteger(row.version_number)||row.version_number<1)return null
 if(row.approved_at!==null){
  if(typeof row.approved_at!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(row.approved_at)||
   !Number.isFinite(Date.parse(row.approved_at)))return null
  const day=row.approved_at.slice(0,10)
  if(new Date(day+'T00:00:00.000Z').toISOString().slice(0,10)!==day)return null
 }
 return {id:row.id,booking_id:row.booking_id,version_number:row.version_number,approved_at:row.approved_at}
}
