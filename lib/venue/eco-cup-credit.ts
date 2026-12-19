type CupProduct={id:string;kind:'drink'|'food'|'cup';requiresCup?:boolean}
type CupCartLine={productId:string;quantity:number}
const valid=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max

/** Run again on every basket edit and before booking. Never count the cup
 * itself, food, or a drink specifically configured not to need a cup. */
export function reconcileBarCups(products:readonly CupProduct[],lines:readonly CupCartLine[],requestedCups:number){
 if(!valid(requestedCups,0,1000)||lines.length>100)return null
 const catalog=new Map(products.map(product=>[product.id,product]))
 if(catalog.size!==products.length||new Set(lines.map(line=>line.productId)).size!==lines.length)return null
 let drinksRequiringCup=0
 for(const line of lines){
  const entry=catalog.get(line.productId)
  if(!entry||!valid(line.quantity,1,1000))return null
  if(entry.kind==='drink'&&entry.requiresCup!==false)drinksRequiringCup+=line.quantity
 }
 if(drinksRequiringCup>1000)return null
 const chargedCups=Math.min(requestedCups,drinksRequiringCup)
 return {drinksRequiringCup,chargedCups,removedCups:requestedCups-chargedCups}
}

/** One cup price must be expressible in the paper denominations enabled at
 * the bar. Compare doubled integer cents so odd voucher prices stay exact. */
export function ecoCupVoucherUnits(cupCents:number,voucherCents:number,allowHalf:boolean):number|null{
 if(!valid(cupCents,1,100_000)||!valid(voucherCents,1,500_000)||typeof allowHalf!=='boolean')return null
 const twice=2*cupCents
 if(twice%voucherCents!==0)return null
 const units=twice/voucherCents
 return units>=1&&(allowHalf||units%2===0)?units:null
}

/** Separate denomination proof from physical cup/tender proof. Only the
 * configured cup charge may be offset: beer and food never become cheaper. */
export function previewEcoCupCredit(input:{
 cupCents:number;voucherCents:number;allowHalf:boolean;eligibleDrinks:number;marked:number;
}){
 const {cupCents,voucherCents,allowHalf,eligibleDrinks,marked}=input
 if(!valid(eligibleDrinks,0,1000)||!valid(marked,0,1000))return null
 const unitHalfUnits=ecoCupVoucherUnits(cupCents,voucherCents,allowHalf)
 if(unitHalfUnits===null)return null
 const applied=Math.min(eligibleDrinks,marked)
 return {applied,removed:marked-applied,creditCents:applied*cupCents,
  creditHalfUnits:applied*unitHalfUnits,remainingCupHalfUnits:(eligibleDrinks-applied)*unitHalfUnits}
}
