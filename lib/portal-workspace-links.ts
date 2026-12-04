const ADMINISTRATION='/portals/administration'
export function isAdministrationWorkspace(pathname:string){
 return pathname===ADMINISTRATION||pathname.startsWith(ADMINISTRATION+'/')
}

/** Fallback chrome and offline status must use the same portal as the page. */
export function portalWorkspaceLinks(pathname:string){
 return isAdministrationWorkspace(pathname)?
  {home:ADMINISTRATION,events:ADMINISTRATION+'/modules/events',chat:ADMINISTRATION+'/chat',sync:ADMINISTRATION+'/sync'}:
  {home:'/',events:'/events',chat:'/chat',sync:'/sync'}
}
