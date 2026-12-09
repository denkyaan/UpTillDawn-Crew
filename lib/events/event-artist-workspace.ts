const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function eventArtistId(value:unknown){
 return typeof value==="string"&&uuidPattern.test(value)?value.toLowerCase():null
}
export const eventArtistContextField="admin_artist_event"
export const adminArtistRegisterField="admin_artist_register"
export const adminArtistRegisterPath="/admin/management/artists"
export const adminContractRegisterPath="/admin/management/contracts"
export function wantsAdminArtistRegister(form:FormData){
 return form.get(adminArtistRegisterField)==="admin"
}
type ArtistView={view:"list"|"new"}|{view:"booking"|"agreement"|"notes"|"contacts";bookingId:string}|{view:"signing";bookingId:string;versionId:string}

export function eventArtistWorkspacePath(eventId:string,selection:ArtistView){
 const event=eventArtistId(eventId)
 if(!event)throw new Error("Invalid artist workspace event")
 const query=new URLSearchParams({artists:selection.view})
 if("bookingId" in selection){
  const booking=eventArtistId(selection.bookingId)
  if(!booking)throw new Error("Invalid artist workspace booking")
  query.set("booking",booking)
 }
 if("versionId" in selection){
  const version=eventArtistId(selection.versionId)
  if(!version)throw new Error("Invalid artist workspace version")
  query.set("version",version)
 }
 return `/events/${event}/command?${query}`
}

/** null means the normal event dossier; false means an invalid explicit artist route. */
export function eventArtistWorkspaceSelection(query:{artists?:unknown;booking?:unknown;version?:unknown}|undefined):ArtistView|null|false{
 if(!query||query.artists===undefined)return null
 const {artists,booking,version}=query
 if((artists==="list"||artists==="new")&&booking===undefined&&version===undefined)return {view:artists}
 const bookingId=eventArtistId(booking)
 if(!bookingId)return false
 if((artists==="booking"||artists==="agreement"||artists==="notes"||artists==="contacts")&&version===undefined)return {view:artists,bookingId}
 const versionId=eventArtistId(version)
 if(artists==="signing"&&versionId)return {view:"signing",bookingId,versionId}
 return false
}

/** The form field is a return scope, never an authorization grant. */
export function eventArtistFormEvent(form:FormData):string|null{
 const values=form.getAll(eventArtistContextField)
 if(!values.length)return null
 const event=values.length===1?eventArtistId(values[0]):null
 if(!event)throw new Error("Invalid artist workspace")
 return event
}

export function eventArtistContactFormScope(form:FormData){
 const eventId=eventArtistFormEvent(form), values=form.getAll("admin_artist_booking")
 if(!eventId&&!values.length)return null
 const bookingId=values.length===1?eventArtistId(values[0]):null
 if(!eventId||!bookingId)throw new Error("Invalid artist contacts workspace")
 return {eventId,bookingId}
}
