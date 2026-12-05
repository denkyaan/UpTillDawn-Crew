const officeWorkspace=Symbol('office-event-tasks')
export const officeEventTasksView='event-management'
export const officeEventTasksPath='/portals/administration/modules/tasks'
const adminEventTasksPath='/admin/management/event-tasks'

type EventTasksFilters={page?:string;event?:string;[officeWorkspace]?:true}

export function asOfficeEventTasks(params:{page?:string;event?:string}):EventTasksFilters{
 return {page:params.page,event:params.event,[officeWorkspace]:true}
}
export function eventTasksUseOfficeContext(params:EventTasksFilters){
 return params[officeWorkspace]===true
}
export function eventTasksHref(office:boolean,page?:number,event?:string){
 const params=new URLSearchParams()
 if(office)params.set('view',officeEventTasksView)
 if(page!==undefined)params.set('page',String(page))
 if(event)params.set('event',event)
 return (office?officeEventTasksPath:adminEventTasksPath)+(params.size?'?'+params:'')
}
