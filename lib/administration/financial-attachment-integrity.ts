import {createHash} from 'node:crypto'
import {withRequestDeadline} from '../request-deadline.ts'

const maxBytes=20*1024*1024

/**
 * Read the actual upload bytes once and bind the stored object's bytes to
 * the persisted fingerprint. Hashing the filename, Content-Type, or a 4 KB
 * signature would not provide collision-resistant content deduplication.
 */
export async function financialAttachmentPayload(file:Blob):Promise<{
 bytes:Uint8Array
 sha256:string
}>{
 const size=file.size
 if(!Number.isSafeInteger(size)||size<=0||size>maxBytes)throw new Error('Invalid financial attachment size')
 const bytes=new Uint8Array(await withRequestDeadline(5000,()=>file.arrayBuffer()))
 if(bytes.byteLength!==size){
  throw new Error('Invalid financial attachment size')
 }
 return {bytes,sha256:createHash('sha256').update(bytes).digest('hex')}
}
