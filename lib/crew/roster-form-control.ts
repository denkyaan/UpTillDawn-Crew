// These forms submit one text value per control. Ambiguous values must be
// corrected before a shift or response can be written.
export function rosterControl(fd:FormData,name:string):string|null{
 const values=fd.getAll(name),value=values[0]
 if(!values.length)return null
 if(values.length!==1||typeof value!=='string')throw Error('Controleer de ingevulde roostervelden en probeer opnieuw.')
 return value
}

/** PostgreSQL character count, not the browser's UTF-16 code-unit count. */
export function rosterReasonLength(reason:string){
 return Array.from(reason.trim()).length
}
