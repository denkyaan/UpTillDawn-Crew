export const mainAuditLocales=['nl','fr','en','de']

export function mainAuditLocalePhase(raw='0',published=false){
 if(!/^[0-3]$/.test(raw)||(!published&&raw!=='0'))throw Error('Invalid read-only Main locale phase')
 return Number(raw)
}

export function mainAuditLocale(roleIndex,viewportIndex,phase){
 if(![roleIndex,viewportIndex,phase].every(Number.isSafeInteger)||roleIndex<0||
  viewportIndex<0||phase<0||phase>=mainAuditLocales.length)throw Error('Invalid Main audit tuple')
 return mainAuditLocales[(roleIndex+viewportIndex+phase)%mainAuditLocales.length]
}
