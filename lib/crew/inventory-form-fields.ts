/** A stock mutation has one value per control, including optional text fields. */
export function inventoryFormValue(form:FormData,name:string):string|null{
 const values=form.getAll(name)
 if(values.length===0)return null
 if(values.length!==1||typeof values[0]!=='string')throw new Error('Invalid inventory form value')
 return values[0]
}

export function inventoryFormText(form:FormData,name:string,max:number):string|undefined{
 return inventoryFormValue(form,name)?.trim().slice(0,max)||undefined
}

export function inventoryFormQuantity(form:FormData):number{
 const quantity=inventoryFormValue(form,'quantity')?.trim()??''
 const count=Number(quantity)
 if(!/^\d+$/.test(quantity)||!Number.isSafeInteger(count)||count<1||count>100000)
  throw new Error('Invalid inventory quantity')
 return count
}
