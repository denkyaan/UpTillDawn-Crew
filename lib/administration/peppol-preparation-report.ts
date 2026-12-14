import type {PeppolIssue} from './peppol.ts'

const issueCodes=new Set(['required','invalid','mismatch','unsupported','approval','rounding','mixed_outside'])
export function readPeppolPreparationReport(value:unknown):{ready:boolean;issues:PeppolIssue[]}{
 if(!value||typeof value!=='object'||!('ready' in value)||typeof value.ready!=='boolean'||
    !('issues' in value)||!Array.isArray(value.issues)||value.ready&&value.issues.length!==0||
    value.issues.some(issue=>!issue||typeof issue.path!=='string'||!issueCodes.has(issue.code)))throw Error('Unavailable')
 return {ready:value.ready,issues:value.issues}
}

