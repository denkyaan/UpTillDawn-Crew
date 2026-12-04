import {actionEntries,filesBelow,parse,routePath,ts} from '../tooling/main-source.mjs'
import {originalMainRoutes} from '../src/api/main-routes.ts'
import worker from '../src/api/worker.ts'

const exported=n=>n.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)
const methods=new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'])
const exclude=new Map([['POST /api/test-auth-session','Source-only QA helper intentionally disabled in the standalone Worker']])
const skill=path=>path==='/'?'home':path.startsWith('/portals/administration')||path.startsWith('/api/administration')?'administration':path.startsWith('/portals/promotion')?'promotion':path.startsWith('/god-mode')||path.startsWith('/api/god/')||path==='/maker-mode'?'maker':/^\/(?:api\/auth|auth|login|signup|forgot-password|verify-email|pending-approval|disabled|unauthorized)(?:\/|$)/.test(path)?'identity':/^\/(?:admin|audit|api\/admin)/.test(path)?'administration-and-governance':/^\/(?:q\/|qr|api\/weeztix)/.test(path)?'qr-and-ticketing':/^\/(?:chat|notifications|api\/push|api\/error-reports|api\/translate-chat)/.test(path)?'communication-and-errors':'crew-and-shared'
const routeKey=(path,method)=>method+' '+path
const honoShape=path=>path.replace(/:[\w]+/g,'[^/]+')
const pageSort=(a,b)=>a.split('/:').length-b.split('/:').length
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const matchPage=(path,routes)=>{
 const clean=new URL(path,'https://audit.invalid').pathname
 return routes.find(pattern=>new RegExp('^'+pattern.split('/').map(s=>s.startsWith(':')?'[^/]+':escape(s)).join('/')+'$').test(clean))
}
const bound=(artifact,binding,scope)=>artifact?.validatedSha===binding?.sha&&artifact?.runId===binding?.run&&artifact?.runAttempt===binding?.attempt&&artifact?.scope===scope
const standaloneMethods=new Set(worker.routes.filter(r=>methods.has(r.method)).map(r=>routeKey(honoShape(r.path),r.method)))

/** Inventory is not evidence that a codepath was reached. Read only isolated
 * per-page and per-action reports from the same commit, run, and attempt. */
export function buildAppWideInventory({binding,actions,screens,transport}={}){
 const files=filesBelow('app')
 const rawPages=files.filter(source=>/\/page\.tsx?$/.test(source))
 const pageTemplates=rawPages.map(source=>routePath(source.replace(/\.ts$/,'.tsx'))).sort(pageSort)
 const sourceActions=actionEntries().map(({id})=>id).sort()
 // Case hits are separated: a login redirect, empty, not-found, or blocked
 // view is evidence for that case, not a fully functioning authorized page.
 const hits={}
 const browserBound=!!binding&&bound(screens,binding,'local-next-vite-browser-with-native-read-adapter')
 if(browserBound)for(const row of screens.rows??[]){
  const actualPath=row.kind==='public-entry'?row.requestedPath:row.path
  if(typeof actualPath!=='string'||!actualPath.startsWith('/'))continue
  const template=matchPage(actualPath,pageTemplates)
  if(template)(hits[template]??=[]).push({role:row.role,language:row.language,device:row.device,case:row.kind,view:row.viewState??null})
 }
 const actionBound=!!binding&&bound(actions,binding,'disposable-loopback-native-handlers-with-signed-users')
 const positive=new Set(actionBound?(actions.operations??[]).filter(x=>x.outcome==='positive'&&x.persistenceVerified===true).map(x=>x.id):[])
 const transportBound=!!binding&&transport?.validatedSha===binding.sha&&transport?.runId===binding.run&&transport?.runAttempt===binding.attempt&&transport?.actionCount===sourceActions.length
 const signedTransport=new Set(transportBound?(transport.actions??[]).filter(x=>x.transport==='pass').map(x=>x.id):[])
 const allMethods=originalMainRoutes.flatMap(({pattern,methods})=>methods.map(method=>{
  const id=routeKey(pattern,method)
  return {method,pattern,domain:skill(pattern),implementation:standaloneMethods.has(id)?'native-handler':exclude.has(id)?'excluded-source-only':'missing',reason:exclude.get(id)??null}
 }))
 // Discover function exports independently of generated allowlist so a newly
 // added handler cannot silently disappear from the audit.
 const declaredMethods=files.filter(path=>/\/route\.tsx?$/.test(path)).flatMap(source=>{
  const pattern=honoShape(routePath(source.replace(/\/route\.tsx?$/,'/page.tsx')))
  const ast=parse(source)
  return ast.statements.flatMap(n=>{
   if(!exported(n))return []
   const names=ts.isFunctionDeclaration(n)?[n.name?.text]:ts.isVariableStatement(n)?n.declarationList.declarations.map(d=>d.name.getText(ast)):ts.isExportDeclaration(n)&&n.exportClause&&ts.isNamedExports(n.exportClause)?n.exportClause.elements.map(e=>e.name.text):[]
   return names.filter(name=>methods.has(name)).map(method=>routeKey(pattern,method))
  })
 })
 const apiIds=new Set(allMethods.map(({method,pattern})=>routeKey(pattern,method)))
 const gapIds=declaredMethods.filter(id=>!apiIds.has(id))
 const undeclaredApiIds=[...apiIds].filter(id=>!declaredMethods.includes(id))
 const actionGaps=sourceActions.filter(id=>!positive.has(id))
 return {
  checkedAt:new Date().toISOString(),scope:'source-inventory-and-exact-isolated-evidence',binding:binding??null,
  counts:{pageTemplates:pageTemplates.length,apiRoutes:originalMainRoutes.length,apiMethods:allMethods.length,nativeApiMethods:allMethods.filter(x=>x.implementation==='native-handler').length,nativeActionIds:sourceActions.length},
  pages:pageTemplates.map(path=>({path,domain:skill(path),observations:hits[path]??[]})),
  pagesWithoutBoundBrowserObservation:pageTemplates.filter(path=>!hits[path]),
  apiMethods:allMethods,apiManifestGaps:gapIds,undeclaredApiIds,
  actions:sourceActions.map(id=>({id,verifiedPersisted:positive.has(id),signedTransportMatrix:signedTransport.has(id)})),actionsWithoutBoundPersistence:actionGaps,
  transportArtifactObserved:transportBound,
  evidenceLimit:'Native registration is structural. Browser cases cover their exact role, language, device and view only. API business results and longer cross-module workflows require dedicated evidence.',
 }
}
