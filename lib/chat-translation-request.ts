import {readStrictJson} from './strict-json-body.ts'

// One UTF-16 code unit can take six bytes in escaped JSON; the DTO's two
// fields also need a small fixed allowance. This is separate from the
// existing schema limit on the decoded message, not a larger message limit.
const maxTranslationJsonBytes=4000*6+128
export function readChatTranslationJson(request:Request){
 return readStrictJson(request,maxTranslationJsonBytes,{signal:request.signal,timeoutMs:3500})
}
