import {createRequire} from 'node:module'
import {readdir,readFile,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=dirname(dirname(fileURLToPath(import.meta.url)))
const ts=createRequire(join(root,process.argv.includes('--modern')?'modern/package.json':'package.json'))('typescript')
export const sourceIndexPath=join(root,'lib/god-source-index.json')

export async function collectGodSourceTargets(directory=root){
 const targets=[],files=[]
 async function walk(dir){
  const entries=await readdir(join(directory,dir),{withFileTypes:true})
  entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
  for(const item of entries){
   // Always use repository-relative POSIX paths, including on Windows.
   const file=dir+'/'+item.name
   if(item.isDirectory())await walk(file)
   else if(item.isFile()&&/\.(ts|tsx)$/.test(file))files.push(file)
  }
 }
 for(const dir of ['app','components','lib'])await walk(dir)
 // Batch file reads, then parse in exact traversal order. Do not retain all
 // source files or enqueue an unbounded number of open descriptors.
 for(let start=0;start<files.length;start+=24){
  const batch=files.slice(start,start+24)
  const texts=await Promise.all(batch.map(file=>readFile(join(directory,file),'utf8')))
  for(const [index,file] of batch.entries()){
   const text=texts[index].replaceAll('\r\n','\n')
   // The visitor only walks down and passes the source explicitly to text/position helpers.
   const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,false,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS)
   const lineOf=node=>source.getLineAndCharacterOfPosition(node.getStart(source)).line+1
   function visit(node){
    if(ts.isJsxElement(node)||ts.isJsxSelfClosingElement(node)){
     const opening=ts.isJsxElement(node)?node.openingElement:node
     const kind=opening.tagName.getText(source)
     if(/^(button|Button|a|Link|form|input|select|textarea|h[1-6])$/.test(kind)){
      const attrs=opening.attributes.properties
      const handler=attrs.filter(a=>ts.isJsxAttribute(a)&&/^(onClick|onSubmit|action|href)$/.test(a.name.getText(source))).map(a=>a.getText(source)).join(' ').slice(0,220)
      const visible=ts.isJsxElement(node)?node.children.map(c=>c.getText(source)).join(' '):''
      const names=['aria-label','placeholder','title','name'].flatMap(name=>{
       const attr=attrs.find(a=>ts.isJsxAttribute(a)&&a.name.getText(source)===name)
       const value=attr?.initializer
       if(!value)return []
       if(ts.isStringLiteral(value))return [value.text]
       const expression=ts.isJsxExpression(value)?value.expression:undefined
       return expression&&(ts.isStringLiteral(expression)||ts.isNoSubstitutionTemplateLiteral(expression))?[expression.text]:[]
      })
      const label=[...new Set([visible.replace(/<[^>]*>/g,' '),...names].map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean))].join(' · ').slice(0,180)
      targets.push({file,line:lineOf(node),kind,label,handler})
     }
    }
    if(ts.isFunctionDeclaration(node)&&node.name&&node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)){
     const name=node.name.getText(source)
     targets.push({file,line:lineOf(node),kind:'functie',label:name,handler:name})
    }
    ts.forEachChild(node,visit)
   }
   visit(source)
  }
 }
 return targets
}

export function serializeGodSourceTargets(targets){
 // Keep each target on a single line for readable diffs and bounded GitHub reads.
 return '[\n'+targets.map(target=>JSON.stringify(target)).join(',\n')+'\n]\n'
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const targets=await collectGodSourceTargets()
 const content=serializeGodSourceTargets(targets)
 if(await readFile(sourceIndexPath,'utf8').catch(error=>{
  if(error.code==='ENOENT')return null
  throw error
 })!==content)await writeFile(sourceIndexPath,content)
 console.log(`${targets.length} onderdelen geïndexeerd`)
}
