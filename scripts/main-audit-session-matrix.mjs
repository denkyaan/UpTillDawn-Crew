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


// Only signed read-only Main may overlap two different role accounts.
// Leave other audit modes and ad hoc local invocations serial by default.
export function mainAuditRoleConcurrency(raw='1',published=false){
 if(!/^[12]$/.test(raw)||(!published&&raw!=='1'))throw Error('Invalid read-only Main role concurrency')
 return Number(raw)
}

export function mainAuditSessionKey(role,locale,viewport){
 return [role,locale,viewport.width+'x'+viewport.height].join('/')
}
