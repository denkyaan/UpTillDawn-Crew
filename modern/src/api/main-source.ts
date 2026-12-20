import {originalMainRoutes} from './main-routes.ts'
const routes=originalMainRoutes.map(r=>({path:new RegExp('^'+r.pattern+'$'),methods:r.methods as readonly string[]}))
export function originalApiAllowed(path:string,method:string){return routes.some(r=>r.path.test(path)&&r.methods.includes(method))}

// Every supported route has its own handler today. A leftover registered route
// must still fail closed locally if the implementation is absent in a build.
export function unavailableOriginalApi(path:string,method:string,writesAllowed:boolean):Response{
 if(path==="/api/test-auth-session"||!originalApiAllowed(path,method))
  return Response.json({error:"not_found"},{status:404})
 const readMethod=method==="GET"||method==="HEAD"
 const safeReadPost=path==="/api/migration/view-data"&&method==="POST"
 // OAuth GETs can initiate linkage; read-only Peppol readiness cannot.
 const businessGet=method==="GET"&&
  /^\/api\/administration\/integrations\/(?:oauth\/[^/]+|weeztix)\/(?:start|callback)$/.test(path)
 if(!writesAllowed&&(!readMethod&&!safeReadPost||businessGet))
  return Response.json({error:"migration_writes_disabled"},{status:503})
 return Response.json({error:"native_route_unavailable"},{status:503})
}
