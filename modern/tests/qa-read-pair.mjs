// One already-authorized scenario across its two origins. Never start the
// next scenario while either side is still loading or recovering.
export async function readPairForParity(readOriginal,readCandidate){
 const [original,candidate]=await Promise.allSettled([
  Promise.resolve().then(readOriginal),Promise.resolve().then(readCandidate)
 ])
 if(original.status==='rejected')throw original.reason
 if(candidate.status==='rejected')throw candidate.reason
 return [original.value,candidate.value]
}
