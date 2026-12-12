import {readFileSync} from 'node:fs'
import {dirname,relative,resolve} from 'node:path'
import {addSegment,GenMapping,setSourceContent,toEncodedMap} from '@jridgewell/gen-mapping'
import {browserOnlyOfflineTemplates} from '../../scripts/main-coverage-source-inventory.mjs'
import {browserEvidencePlan} from './chromium-source-evidence.mjs'

/** One author-owned script in an exact offline document. HTML markup and
 * browser-generated event wrappers are not JavaScript source mappings. */
export function offlineInlineScriptEvidence({root,path,fixture,documentUrl,outputDirectory=process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR}){
 if(!outputDirectory)return null
 if(!browserOnlyOfflineTemplates.includes(path))throw Error('OFFLINE_INLINE_SOURCE_NOT_ALLOWED')
 const actual=resolve(root,path)
 const html=readFileSync(actual,'utf8')
 const matches=[...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)]
 if(matches.length!==1||!matches[0][1].trim())throw Error('OFFLINE_INLINE_SCRIPT_UNRESOLVED')
 const [tag,script]=matches[0]
 const prefix=html.slice(0,matches[0].index+tag.indexOf('>')+1).split('\n')
 const sourceLine=prefix.length-1,sourceColumn=prefix.at(-1).length
 const plan=browserEvidencePlan({root,fixture,bundleUrl:documentUrl,tracked:[path],outputDirectory})
 const output=plan.buildOptions.outfile,source=relative(dirname(output),actual)
 const map=new GenMapping({file:'offline-inline.js'})
 setSourceContent(map,source,html)
 for(const [line,text] of script.split('\n').entries()){
  const column=text.search(/\S/)
  if(column>=0)addSegment(map,line,column,source,sourceLine+line,(line===0?sourceColumn:0)+column)
 }
 return plan.track([{path:output,text:script},{path:output+'.map',text:JSON.stringify(toEncodedMap(map))}])
}
