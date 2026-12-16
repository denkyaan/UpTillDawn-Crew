export const missingGuestlistImportReceipt='De import is niet bevestigd. Controleer de guestlist vóór je het bestand opnieuw importeert.'

// The atomic import counts each row as either new or existing. Supplemented
// entries are a subset of existing entries, not an additional row count.
export function guestlistImportReceipt(value:unknown,expectedRows:number){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const {inserted,duplicates,supplemented}=value as Record<string,unknown>
 if(typeof inserted!=='number'||typeof duplicates!=='number'||typeof supplemented!=='number'||
  ![inserted,duplicates,supplemented].every(count=>Number.isSafeInteger(count)&&count>=0)||
  inserted+duplicates!==expectedRows||supplemented>duplicates)return null
 return {inserted,duplicates,supplemented}
}
