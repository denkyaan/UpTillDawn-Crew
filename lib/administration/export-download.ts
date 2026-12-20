export const XLSX_CONTENT_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Treat a successful HTTP response as a download only when the file is confirmed. */
export async function confirmedExportBlob(response:Response,filename:string,format:'csv'|'xlsx'):Promise<Blob|null>{
 const type=format==='xlsx'?XLSX_CONTENT_TYPE:'text/csv'
 if(response.status!==200||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==type||
    response.headers.get('content-disposition')!=='attachment; filename="'+filename+'"')return null
 const file=await response.blob()
 if(!file.size)return null
 if(format==='xlsx'){
  const header=new Uint8Array(await file.slice(0,4).arrayBuffer())
  if(file.size<22||header.length!==4||header[0]!==80||header[1]!==75||header[2]!==3||header[3]!==4)return null
 }
 return file
}
