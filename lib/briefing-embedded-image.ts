/** A supported Office preview must agree with the bytes of its image type. */
export function briefingEmbeddedImageMime(name:string,bytes:Uint8Array){
 const extension=/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
 if((extension==="jpg"||extension==="jpeg")&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)
  return "image/jpeg"
 if(extension==="png"&&[137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))
  return "image/png"
 if(extension==="webp"&&[82,73,70,70].every((value,index)=>bytes[index]===value)&&
    [87,69,66,80].every((value,index)=>bytes[index+8]===value))
  return "image/webp"
 return null
}
