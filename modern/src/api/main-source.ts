import {originalMainRoutes} from './main-routes.ts'
const routes=originalMainRoutes.map(r=>({path:new RegExp('^'+r.pattern+'$'),methods:r.methods as readonly string[]}))
export function originalApiAllowed(path:string,method:string){return routes.some(r=>r.path.test(path)&&r.methods.includes(method))}
