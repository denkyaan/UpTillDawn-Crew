export const ADMINISTRATION_PERSONNEL_PATH='/portals/administration/personnel'

export function isAdministrationPersonnelAction(origin:FormDataEntryValue|null):boolean{
 return origin==='administration'
}

export function personnelActionReturn(
 origin:FormDataEntryValue|null,feedback:'approved'|'roles_saved',user?:string
):string{
 const office=isAdministrationPersonnelAction(origin)
 const query=new URLSearchParams(office?{view:'approvals',feedback}:{feedback})
 if(user){
  query.set('user',user)
  if(feedback==='approved')query.set('focus','approval')
 }
 return (office?ADMINISTRATION_PERSONNEL_PATH:'/personnel')+'?'+query
}
