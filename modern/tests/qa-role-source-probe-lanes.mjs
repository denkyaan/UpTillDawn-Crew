import {readPairForParity} from './qa-read-pair.mjs'

// These are the four pre-comparison, candidate-only view reads. At most two
// pages are active. Never put legacy Main, login, writes or a parity row here.
export const qaRoleSourceProbePaths=Object.freeze(['/settings','/notifications','/events','/crew'])

export async function visitReadProbeLanes(readFirst,readSecond){
 // Settle both pages at the end of each batch. A failed view retains the
 // whole run's failure and can't race a context close or a new role.
 for(let index=0;index<qaRoleSourceProbePaths.length;index+=2){
  await readPairForParity(
   ()=>readFirst(qaRoleSourceProbePaths[index]),
   ()=>readSecond(qaRoleSourceProbePaths[index+1])
  )
 }
}
