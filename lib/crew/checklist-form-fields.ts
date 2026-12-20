/** Checklist controls are single-value inputs; unchecked boxes are absent. */
export function checklistFormText(form:FormData,name:string):string|null{
 const values=form.getAll(name)
 if(values.length===0)return null
 if(values.length!==1||typeof values[0]!=='string')throw invalidChecklistForm()
 return values[0]
}
function invalidChecklistForm(){return new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')}
export function checklistFormCheckbox(form:FormData,name:string):boolean{
 const value=checklistFormText(form,name)
 if(value===null)return false
 if(value!=='on')throw invalidChecklistForm()
 return true
}
