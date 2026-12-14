import {withRequestDeadline} from '../request-deadline'
import {isCatalogPhoto} from './register-catalog'

/** Standard raster decode works with the iPhone photo chooser. Object URLs
 * stay local; recoding removes metadata and limits fixture memory usage. */
export async function registerPhotoPreview(file:File,maxDimension=360,format='image/webp',signal?:AbortSignal):Promise<string>{
 if(!isCatalogPhoto(file))throw Error('Unsupported register photo')
 const objectUrl=URL.createObjectURL(file)
 try{
  const image=new Image()
  image.src=objectUrl
  await withRequestDeadline(5000,()=>image.decode(),signal)
  if(image.naturalWidth<1||image.naturalHeight<1||image.naturalWidth*image.naturalHeight>24_000_000)throw Error('Photo dimensions')
  const scale=Math.min(1,maxDimension/Math.max(image.naturalWidth,image.naturalHeight))
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
  const context=canvas.getContext('2d')
  if(!context)throw Error('Photo preview unavailable')
  context.drawImage(image,0,0,canvas.width,canvas.height)
  return canvas.toDataURL(format,.8)
 }finally{URL.revokeObjectURL(objectUrl)}
}

/** Persist a small metadata-free JPEG, not the original camera file. */
export async function registerPhotoJpeg(file:File):Promise<string>{
 for(const dimension of [360,256,180]){
  const preview=await registerPhotoPreview(file,dimension,'image/jpeg')
  const base64=preview.slice('data:image/jpeg;base64,'.length)
  if(preview.startsWith('data:image/jpeg;base64,')&&atob(base64).length<=65536)return base64
 }
 throw Error('Register photo is too large')
}
