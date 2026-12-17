import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {dirname,relative,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {filesBelow,parse,root,routePath,sourceFile,ts} from '../modern/tooling/main-source.mjs'

import {isValidControlInteraction} from './qa-control-browser-probe.mjs'

const roles=['anonymous','head_admin','left_hand','right_hand','responsible','staff','administration','promotion','maker']
const tagKinds={button:'button',Button:'button',a:'link',Link:'link',input:'input',select:'input',textarea:'input',form:'form',summary:'disclosure'}
const lineAt=(ast,index)=>{const a=ast.getLineAndCharacterOfPosition(index);return [a.line+1,a.character+1]}
const rxEscape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const normalize=s=>s.startsWith('/')&&!s.startsWith('//')?new URL(s,'http://127.0.0.1').pathname:null
const bindingKeys=['validatedSha','runId','runAttempt']
const artifactMatches=(a,b,scope)=>b&&bindingKeys.every(k=>typeof b[k]==='string'&&b[k].length>0&&a?.[k]===b[k])&&a.scope===scope
const primitives=new Set(['link','button','input','form','disclosure','keyboard','menu-item','tab','pointer-gesture'])
const semanticRoles={button:'button',link:'link',menuitem:'menu-item',menuitemcheckbox:'menu-item',menuitemradio:'menu-item',tab:'tab',switch:'input',combobox:'input',checkbox:'input',radio:'input'}

function readModule(file){
 const ast=parse(file),imports=new Set(),controls=[]
 function add(spec){
  if(!spec.startsWith('@/')&&!spec.startsWith('.'))return
  const path=spec.startsWith('@/')?spec.slice(2):relative(root,resolve(root,dirname(file),spec))
  const resolved=sourceFile(path)
  if(resolved&&/\.[jt]sx?$/.test(resolved))imports.add(relative(root,resolved))
 }
 function visit(n){
  if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier&&ts.isStringLiteral(n.moduleSpecifier)&&!n.isTypeOnly&&!n.importClause?.isTypeOnly)add(n.moduleSpecifier.text)
  if(ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword&&n.arguments.length===1&&ts.isStringLiteral(n.arguments[0]))add(n.arguments[0].text)
  if(ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n)){
   const tag=n.tagName.getText(ast),props=n.attributes.properties.filter(ts.isJsxAttribute)
   const attrs=new Map(props.map(p=>[p.name.getText(ast),p.initializer]))
   const handlers=[...attrs.keys()].filter(k=>/^on[A-Z]/.test(k))
   const getText=k=>{const p=attrs.get(k);return p&&ts.isStringLiteral(p)?p.text:null}
   const [line,column]=lineAt(ast,n.getStart(ast))
   const kind=semanticRoles[getText('role')]??tagKinds[tag]??(attrs.has('onClick')?'button':null)
   const anchor=getText('data-qa-control')
   const identity=Object.fromEntries(['id','name','type','role','href','data-action','data-qa-control'].flatMap(key=>getText(key)===null?[]:[[key,getText(key)]]))
   const record=k=>controls.push({id:file+':'+line+':'+column+':'+k,file,line,column,kind:k,tag,anchor,identity,handlers,action:attrs.has('action')||attrs.has('formAction'),disabled:attrs.has('disabled'),hasHref:attrs.has('href'),staticHref:getText('href'),behavior:'unverified'})
   if(kind&&!(tag==='input'&&getText('type')==='hidden'))record(kind)
   if(handlers.some(k=>k.startsWith('onKey')))record('keyboard')
   if(handlers.some(k=>/^on(?:PointerDown|TouchStart|ContextMenu|LongPress)$/.test(k)))record('pointer-gesture')
  }
  ts.forEachChild(n,visit)
 }
 visit(ast)
 return {imports:[...imports],controls}
}
export function exactSourceControlId(file,tag,attributes={},kind=tagKinds[tag],requiredHandler=null){
 const matches=readModule(file).controls.filter(control=>control.tag===tag&&control.kind===kind&&(!requiredHandler||control.handlers.includes(requiredHandler))&&
  Object.entries(attributes).every(([key,value])=>control.identity[key]===value))
 if(matches.length!==1)throw Error('CONTROL_SOURCE_ID_NOT_UNIQUE')
 return matches[0].id
}
function regexpRoute(p){
 if(p==='/' )return /^\/$/
 return new RegExp('^'+p.split('/').map(s=>s.startsWith(':')?'[^/]+':rxEscape(s)).join('/')+'$')
}
// Use one builder only for an unchanged source tree. Every evidence ledger
// gets independent observations; no cache is persisted or shared across runs.
export function createControlLedgerBuilder(){
 const scoped=filesBelow('app').concat(filesBelow('components'),filesBelow('modern/src')).filter(p=>/\.[jt]sx$/.test(p)&&!p.includes('/node_modules/'))
 const routeFiles=scoped.filter(p=>p.startsWith('app/')&&p.endsWith('/page.tsx'))
 const sourceRoutes=routeFiles.map(file=>({file,route:routePath(file),candidateIds:new Set()}))
 const modules=new Map()
 const getModule=f=>{if(!modules.has(f))modules.set(f,readModule(f));return modules.get(f)}
 const controls=new Map()
 for(const f of scoped)for(const c of getModule(f).controls)controls.set(c.id,c)
 const appFiles=new Set(filesBelow('app'))
 const visit=(file,ids,seen)=>{
  if(seen.has(file))return
  seen.add(file)
  const m=getModule(file)
  for(const c of m.controls)ids.add(c.id)
  for(const dep of m.imports)if(!dep.startsWith('lib/actions/')&&!dep.startsWith('types/'))visit(dep,ids,seen)
 }
 for(const r of sourceRoutes){
  const treePath=r.file.split('/').slice(0,-1)
  const seen=new Set()
  visit(r.file,r.candidateIds,seen)
  for(let i=1;i<=treePath.length;i++){
   const layout=treePath.slice(0,i).join('/')+'/layout.tsx'
   if(appFiles.has(layout))visit(layout,r.candidateIds,seen)
  }
 }
 return options=>assembleControlLedger(sourceRoutes,controls,options)
}
function assembleControlLedger(sourceRoutes,controls,{binding,screens,interactive,actionMatrix}={}){
 const routes=sourceRoutes.map(source=>({...source,pageObservations:[],executed:[]}))
 const orderedRoutes=[...routes].sort((a,b)=>a.route.split(':').length-b.route.split(':').length)
 const routeFor=p=>{const actual=typeof p==='string'?normalize(p):null;return actual&&orderedRoutes.find(r=>regexpRoute(r.route).test(actual))}
 const screenBound=artifactMatches(screens,binding,'local-next-vite-browser-with-native-read-adapter')
 if(screenBound)for(const row of screens.rows??[]){
  const route=routeFor(row.requestedPath??row.path)
  if(route&&roles.includes(row.role))route.pageObservations.push({role:row.role,device:row.device,language:row.language,case:row.kind,view:row.viewState??null})
 }
 const actionBound=artifactMatches(actionMatrix,binding,'disposable-loopback-native-handlers-with-signed-users')
 const backendCount=actionBound?new Set((actionMatrix.operations??[]).filter(r=>r.outcome==='positive'&&r.persistenceVerified===true).map(r=>r.id)).size:0
 const clickBound=artifactMatches(interactive,binding,'disposable-loopback-browser-user-controls')
 const validEffects=new Set(['navigation','toggle','validation','persisted','authorization-denied','download','input-value'])
 if(clickBound)for(const row of interactive.rows??[]){
  const route=routeFor(row.path)
  if(!route||!roles.includes(row.role)||!['desktop','mobile'].includes(row.device)||!['nl','fr','en','de'].includes(row.language)||!primitives.has(row.kind))continue
  if(row.outcome!=='pass'||row.assertionPassed!==true||!isValidControlInteraction(row.kind,row.interaction)||(row.interaction==='long-press'&&row.device!=='mobile')||!validEffects.has(row.effect))continue
  if(row.instance!==undefined&&!/^[a-z][a-z0-9-]{0,47}$/.test(row.instance))continue
  const control=controls.get(row.controlId)
  if(!control||(!route.candidateIds.has(control.id)&&!control.file.startsWith('modern/src/'))||control.kind!==row.kind)continue
  if(row.effect==='persisted'&&(row.fixtureOwned!==true||row.persistenceVerified!==true||row.cleanupVerified!==true))continue
  route.executed.push({id:control.id,role:row.role,device:row.device,language:row.language,interaction:row.interaction,effect:row.effect,...(row.instance?{instance:row.instance}:{})})
 }
 const evidence=routes.flatMap(r=>r.executed)
 const proved=new Set(evidence.map(e=>e.id))
 const routed=new Set(routes.flatMap(r=>[...r.candidateIds]))
 const byKind=(items)=>Object.fromEntries([...primitives].map(kind=>[kind,items.filter(c=>c.kind===kind).length]))
 return {
  binding:binding??null,scope:'source-controls-and-bound-user-interaction-evidence',
  limits:['Static route candidates traverse normal imports, barrel exports and ancestor layouts; not all render for every role.',
   'A route observation proves rendering/navigation only. Native persistence is backend evidence, not a browser control click.',
   'Conditional/disabled controls, programmatically built or unrecognized components and keyboard behavior inherited from browsers require DOM evidence.',
   'Unknown controls are not successful. Provider/financial/role/destructive side effects require owned synthetic fixtures; real services excluded.'],
  artifactStatus:{screens:!!screenBound,backendActions:!!actionBound,interactive:!!clickBound},
  counts:{routes:routes.length,controls:controls.size,routeMappedControls:routed.size,
   controlsByKind:byKind([...controls.values()]),
   unverifiedByKind:byKind([...controls.values()].filter(c=>!proved.has(c.id))),
   sourceControlsWithVerifiedInteraction:proved.size,sourceControlsWithoutVerifiedInteraction:controls.size-proved.size,
   verifiedRouteRoleControlCases:new Set(routes.flatMap(r=>r.executed.map(e=>[r.route,e.id,e.role,e.device,e.language,e.interaction,e.effect,e.instance??''].join('|')))).size,
   signedBackendActionsWithPersistence:backendCount},
  routes:routes.map(r=>({...r,candidateIds:[...r.candidateIds].sort(),roles:roles.map(role=>{
   const pageCases=r.pageObservations.filter(obs=>obs.role===role).length
   const elapsed=r.executed.filter(x=>x.role===role)
   return {role,pageCases,interactionIds:[...new Set(elapsed.map(x=>x.id))],roleExposure:elapsed.length>0?'proved-in-case':pageCases>0?'observed-page-only':'unverified'}
  })})),
  controls:[...controls.values()].map(({behavior,...control})=>({...control,identity:{...control.identity},handlers:[...control.handlers],behavior:proved.has(control.id)?'verified-in-listed-cases':behavior})),
 }
}
export function buildControlLedger(options){return createControlLedgerBuilder()(options)}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const opts=Object.fromEntries(process.argv.slice(2).map(pair=>{const index=pair.indexOf('=');if(!pair.startsWith('--')||index<3)throw Error('Use --key=value');return [pair.slice(2,index),pair.slice(index+1)]}))
 const artifact=key=>opts[key]&&existsSync(opts[key])?JSON.parse(readFileSync(opts[key],'utf8')):null
 const binding=opts.sha&&opts.run&&opts.attempt?{validatedSha:opts.sha,runId:opts.run,runAttempt:opts.attempt}:null
 const report=buildControlLedger({binding,screens:artifact('screens'),actionMatrix:artifact('actions'),interactive:artifact('interactive')})
 const out=opts.out??'artifacts/qa-control-ledger.json'
 mkdirSync(dirname(out),{recursive:true})
 writeFileSync(out,JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({counts:report.counts,artifacts:report.artifactStatus,report:out}))
}
