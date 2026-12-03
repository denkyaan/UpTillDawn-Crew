import {createHash} from 'node:crypto'

export const sha256Bytes=bytes=>createHash('sha256').update(bytes).digest('hex')

export function parseMainStandaloneAssetEvidence(entries,expectedHash){
 if(!Array.isArray(entries)||entries.length<2||entries.length>20000||
    !/^[a-f0-9]{64}$/.test(expectedHash??''))return null
 const files=new Map()
 for(const entry of entries){
  if(!Array.isArray(entry)||entry.length!==2) return null
  const [name,sha]=entry
  if(typeof name!=='string'||name.length===0||name.length>512||
     /[\\%?#\x00-\x1f\x7f]/.test(name)||name.split('/').some(s=>!s||s==='.'||s==='..')||
     !/^[a-f0-9]{64}$/.test(sha??'')||files.has(name))return null
  files.set(name,sha)
 }
 if(!files.has('index.html')||sha256Bytes(JSON.stringify(entries))!==expectedHash)return null
 return files
}
