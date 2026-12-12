export const packedRegisterStations=Object.freeze(['tokens','bar','merch'])

export function validPackedRegisterEvidence(report,{sha,run,attempt}){
 return Boolean(report?.scope==='packed-main-workerd-disposable-cashier'&&
  report.validatedSha===sha&&report.runId===run&&report.runAttempt===attempt&&
  /^[a-f0-9]{64}$/.test(report.packagedWorkerSha256??'')&&
  /^[a-f0-9]{64}$/.test(report.releaseProfileSha256??'')&&
  Array.isArray(report.stations)&&report.stations.length===packedRegisterStations.length&&
  packedRegisterStations.every((station,i)=>report.stations[i]===station)&&
  ['disabledSwitchesVerified','wrongOriginAndAnonymousDenied','lostResponseNoReplayVerified','fixturePermissionsRestored']
   .every(check=>report[check]===true)&&report.externalRequestsSent===0&&report.versionUploaded===false)
}
