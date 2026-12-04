const officeDashboard=Symbol('office-dashboard')
export type DashboardSearch={[officeDashboard]?:true}
export const officeDashboardSearch:DashboardSearch={[officeDashboard]:true}
export const usesOfficeDashboard=(params:DashboardSearch)=>params[officeDashboard]===true

const officeRoutes:Readonly<Record<string,string>>={
 '/admin#actiecentrum':'#actiecentrum',
 '/events':'/portals/administration/modules/events',
 '/events#event-aanmaken':'/portals/administration/modules/events?view=management#event-aanmaken',
 '/operations':'/portals/administration/modules/operations',
 '/personnel':'/portals/administration/personnel?view=approvals',
 '/crew':'/portals/administration/personnel',
 '/incidents':'/portals/administration/modules/incidents',
 '/workplaces':'/portals/administration/modules/workplaces',
 '/briefings':'/portals/administration/modules/briefings',
 '/inventory':'/portals/administration/modules/inventory',
 '/tasks':'/portals/administration/modules/tasks?view=event-management',
 '/sync':'/portals/administration/sync',
}

/** Admin action names are shared; Office may only route to known Office tools. */
export function adminDashboardHref(office:boolean,href:string):string|undefined{
 return office?(Object.hasOwn(officeRoutes,href)?officeRoutes[href]:undefined):href
}
