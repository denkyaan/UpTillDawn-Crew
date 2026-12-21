/** Never let a browser choose a replacement for a preferred workplace that disappeared. */
export function profileWorkplaceChoice(
  preferred:string|null|undefined,
  options:readonly {id:string}[],
):{kind:'empty'|'missing'|'none'|'available';value:string}{
  if(!options.length)return {kind:'empty',value:''}
  if(!preferred)return {kind:'none',value:''}
  return options.some(option=>option.id===preferred)?{kind:'available',value:preferred}:{kind:'missing',value:''}
}
