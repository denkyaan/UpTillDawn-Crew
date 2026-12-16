/** Only the existing QR entry pages can be carried through portal choice. */
export const QR_LOGIN_RETURN='uptilldawn-qr-return'
export function qrLoginDestination(value:unknown){
 return typeof value==='string'&&(value==='/qr'||/^\/q\/[A-Za-z0-9_-]{1,120}$/.test(value))?value:null
}
export function qrLoginPreference(path:unknown,now=Date.now()){
 const target=qrLoginDestination(path)
 return target?String(now)+':'+target:null
}
export function qrLoginReturn(value:unknown,now=Date.now()){
 if(typeof value!=='string')return null
 const delimiter=value.indexOf(':')
 if(delimiter===-1)return null
 const saved=Number(value.slice(0,delimiter))
 if(!Number.isSafeInteger(saved)||saved>now||now-saved>5*60*1000)return null
 return qrLoginDestination(value.slice(delimiter+1))
}
