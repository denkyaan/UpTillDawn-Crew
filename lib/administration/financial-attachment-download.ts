const signedPath="/storage/v1/object/sign/admin-financial-attachments/"

export function financialAttachmentSignedLink(value:unknown,projectUrl?:string):URL|null{
 if(typeof value!=="string")return null
 try{
  const link=new URL(value)
  if(link.protocol!=="https:"||link.username||link.password||link.hash||
     (projectUrl!==undefined&&link.origin!==new URL(projectUrl).origin)||
     !link.pathname.startsWith(signedPath)||link.pathname===signedPath||!link.searchParams.get("token"))return null
  return link
 }catch{return null}
}
