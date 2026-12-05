import {readdirSync, readFileSync} from 'node:fs'
import {join, relative} from 'node:path'
import {pathToFileURL} from 'node:url'

import ts from 'typescript'

const previewPath='/server/preview-props.json'
const previewKeys=['previewModeId','previewModeSigningKey','previewModeEncryptionKey']

function hasEmbeddedPreviewProps(source, file){
 if(!source.includes('function loadManifest'))return false
 const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS)
 let matched=false
 function visit(node){
  if(ts.isFunctionDeclaration(node)&&node.name?.text==='loadManifest'){
   const arg=node.parameters[0]?.name
   if(!arg||!ts.isIdentifier(arg))return
   for(const stmt of node.body?.statements??[]){
    if(!ts.isIfStatement(stmt)||!ts.isCallExpression(stmt.expression))continue
    const call=stmt.expression
    if(!ts.isPropertyAccessExpression(call.expression)||call.expression.name.text!=='endsWith'||
       !ts.isIdentifier(call.expression.expression)||call.expression.expression.text!==arg.text||
       call.arguments.length!==1||!ts.isStringLiteral(call.arguments[0])||call.arguments[0].text!==previewPath)continue
    const branch=ts.isBlock(stmt.thenStatement)&&stmt.thenStatement.statements.length===1
      ?stmt.thenStatement.statements[0]:stmt.thenStatement
    if(!ts.isReturnStatement(branch)||!branch.expression||!ts.isObjectLiteralExpression(branch.expression))continue
    const names=new Set(branch.expression.properties.flatMap(property=>{
     if(!ts.isPropertyAssignment(property)||!property.name||
        !(ts.isIdentifier(property.name)||ts.isStringLiteral(property.name))||
        !ts.isStringLiteral(property.initializer)||!property.initializer.text)return []
     return [property.name.text]
    }))
    if(previewKeys.every(key=>names.has(key)))matched=true
   }
   return
  }
  if(!matched)ts.forEachChild(node,visit)
 }
 visit(ast)
 return matched
}

export function inspectProductionWorker(directory){
 if(!directory)throw Error('Missing production Worker dry-run output directory')
 const files=[]
 function walk(dir){
  for(const entry of readdirSync(dir,{withFileTypes:true})){
   const path=join(dir,entry.name)
   if(entry.isDirectory())walk(path)
   else if(entry.isFile()&&/\.(?:js|mjs|cjs)$/.test(entry.name))files.push(path)
  }
 }
 walk(directory)
 if(!files.length)throw Error('Production Worker dry-run emitted no JavaScript to inspect')
 // The loader and its unknown-file guard may legitimately remain in the
 // output. Verify the supported branch, not mere presence of string names.
 let embeddedPreviewProps=false
 for(const file of files.sort()){
  const source=readFileSync(file,'utf8')
  if(!source.trim())throw Error('Empty production Worker output: '+relative(directory,file))
  if(hasEmbeddedPreviewProps(source,file))embeddedPreviewProps=true
 }
 if(!embeddedPreviewProps)throw Error('Production Worker has no verified embedded preview-props handler')
 return files.length
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const inspected=inspectProductionWorker(process.argv[2])
  console.log('Production Worker dry-run: inspected '+inspected+' JavaScript files')
 }catch(error){console.error(error.message);process.exitCode=1}
}
