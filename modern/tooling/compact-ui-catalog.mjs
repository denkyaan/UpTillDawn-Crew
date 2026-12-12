import {ts} from './main-source.mjs'

const supported=new Set(['fr','en','de'])
const isCatalog=/(?:^|\/)ui-translation-(?:catalog-[a-z-]+|complete|extensions)\.ts(?:\?.*)?$/
const prefix='__uptUiRow'

/** Intern duplicate static rows at build time. Keep a separate row object
 * for each original key, with the original field order and exact text. */
export function compactTranslationRows(source,id){
 if(!isCatalog.test(id)||source.includes(prefix))return null
 const ast=ts.createSourceFile('catalog.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
 const groups=new Map()
 function scan(node){
  if(ts.isObjectLiteralExpression(node)&&ts.isPropertyAssignment(node.parent)&&node.parent.initializer===node&&node.properties.length===3){
   const fields=[]
   for(const prop of node.properties){
    if(!ts.isPropertyAssignment(prop)||!(ts.isIdentifier(prop.name)||ts.isStringLiteral(prop.name))||!ts.isStringLiteral(prop.initializer))break
    fields.push([prop.name.text,prop.initializer.text])
   }
   if(fields.length===3&&new Set(fields.map(([key])=>key)).size===3&&fields.every(([key])=>supported.has(key))){
    const key=JSON.stringify(fields)
    const group=groups.get(key)??{fields,ranges:[]}
    group.ranges.push([node.getStart(ast),node.end])
    groups.set(key,group)
   }
  }
  ts.forEachChild(node,scan)
 }
 scan(ast)
 const edits=[],shared=[]
 for(const {fields,ranges} of groups.values()){
  if(ranges.length<2)continue
  const name=prefix+shared.length
  const literal=JSON.stringify(Object.fromEntries(fields))
  const declaration='const '+name+'='+literal+';'
  const replacement='{...'+name+'}'
  if(declaration.length+(replacement.length*ranges.length)>=ranges.reduce((size,[a,b])=>size+b-a,0))continue
  shared.push(declaration)
  for(const [a,b] of ranges)edits.push([a,b,replacement])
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
