import {ts} from './main-source.mjs'

const supported=new Set(['fr','en','de'])
const isCatalog=/(?:^|\/)(?:ui-translation-(?:catalog-[a-z-]+|complete|extensions|runtime)|ui-translations)\.ts(?:\?.*)?$/
const prefix='__uptUiRow'

/** Share only translation row construction in the bundle. Each key still
 * gets its own object, with the original field order and exact text. */
export function compactTranslationRows(source,id){
 if(!isCatalog.test(id)||source.includes(prefix))return null
 const baseCatalog=/(?:^|\/)ui-translations\.ts(?:\?.*)?$/.test(id)
 const width=baseCatalog?2:3
 const ast=ts.createSourceFile('catalog.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
 const groups=new Map()
 function scan(node){
  if(ts.isObjectLiteralExpression(node)&&ts.isPropertyAssignment(node.parent)&&node.parent.initializer===node&&node.properties.length===width){
   const fields=[]
   for(const prop of node.properties){
    if(!ts.isPropertyAssignment(prop)||!(ts.isIdentifier(prop.name)||ts.isStringLiteral(prop.name))||!ts.isStringLiteral(prop.initializer))break
    fields.push([prop.name.text,prop.initializer.text])
   }
   if(fields.length===width&&new Set(fields.map(([key])=>key)).size===width&&fields.every(([key])=>supported.has(key)&&(!baseCatalog||key!=='de'))){
    const key=JSON.stringify(fields)
    const group=groups.get(key)??{fields,ranges:[]}
    group.ranges.push([node.getStart(ast),node.end])
    groups.set(key,group)
   }
  }
  ts.forEachChild(node,scan)
 }
 scan(ast)
 const edits=[],shared=[],singletons=new Map()
 for(const {fields,ranges} of groups.values()){
  if(ranges.length<2){
   const values=fields.map(([,value])=>value)
   const shape=fields.map(([key])=>key).join(',')+';'+values.map(value=>values.indexOf(value)).join(',')
   const bucket=singletons.get(shape)??[]
   bucket.push({fields,range:ranges[0]})
   singletons.set(shape,bucket)
   continue
  }
  const name=prefix+shared.length
  const literal=JSON.stringify(Object.fromEntries(fields))
  const declaration='const '+name+'='+literal+';'
  const replacement='{...'+name+'}'
  if(declaration.length+(replacement.length*ranges.length)>=ranges.reduce((size,[a,b])=>size+b-a,0))continue
  shared.push(declaration)
  for(const [a,b] of ranges)edits.push([a,b,replacement])
 }
 for(const [shape,rows] of singletons){
  const name=prefix+shared.length
  const [keys,pattern]=shape.split(';').map(part=>part.split(','))
  const unique=keys.filter((_,i)=>Number(pattern[i])===i)
  const output=keys.map((key,i)=>Number(pattern[i])===i?key:key+':'+keys[Number(pattern[i])]).join(',')
  const declaration='const '+name+'=('+unique.join(',')+')=>({'+output+'});'
  const replacements=rows.map(({fields,range:[a,b]})=>
   [a,b,name+'('+fields.flatMap(([,value],i)=>Number(pattern[i])===i?[JSON.stringify(value)]:[]).join(',')+')'])
  // Skip small shapes; the minifier removes the annotation and shortens the
  // factory identifier, but the savings must already offset the declaration.
  const sourceSaving=replacements.reduce((n,[a,b,code])=>n+b-a-code.length,0)
  if(rows.length<5||sourceSaving<=declaration.length)continue
  shared.push(declaration)
  for(const [a,b,code] of replacements)edits.push([a,b,'/* @__PURE__ */'+code])
 }
 if(!edits.length)return null
 let code=source
 for(const [a,b,replacement] of edits.sort((x,y)=>y[0]-x[0]))code=code.slice(0,a)+replacement+code.slice(b)
 let preludeEnd=0
 for(const statement of ast.statements){
  if(!ts.isExpressionStatement(statement)||!ts.isStringLiteral(statement.expression))break
  preludeEnd=statement.end
 }
 return code.slice(0,preludeEnd)+'\n'+shared.join('\n')+'\n'+code.slice(preludeEnd)
}
export function compactUiCatalogPlugin(){
 return {name:'compact-ui-catalog',enforce:'pre',transform(source,id){
  const code=compactTranslationRows(source,id)
  return code===null?null:{code,map:null}
 }}
}
