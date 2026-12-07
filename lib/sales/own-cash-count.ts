/** A physical count is entered in euros without grouping. Keep cents integral;
 * never silently round the count, and never treat an omitted value as zero. */
export function ownCashCountAmount(value:string):number|null{
 const match=/^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value.trim())
 if(!match)return null
 return Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'))
}

export function compareOwnCashCount(bookedCents:number,opening:string,counted:string,isolated:boolean){
 if(!isolated||!Number.isSafeInteger(bookedCents)||bookedCents<0)return null
 const openingCents=ownCashCountAmount(opening),countedCents=ownCashCountAmount(counted)
 if(openingCents===null||countedCents===null)return null
 const expectedCents=openingCents+bookedCents
 return Number.isSafeInteger(expectedCents)?{expectedCents,differenceCents:countedCents-expectedCents}:null
}
