/** Readiness requires the exact status string, never a coerced JSON value. */
export function confirmedDocumensoStatus(value:unknown):boolean{
 return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.hasOwn(value,'status')&&(value as {status?:unknown}).status==='ok')
}
