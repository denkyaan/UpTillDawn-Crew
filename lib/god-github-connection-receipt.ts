export {confirmGodCredentialWrite as confirmGodGithubConnectionWrite} from './god-credential-write.ts'

export const GOD_GITHUB_CONNECTION_UNCONFIRMED='github_connection_unconfirmed'

export function confirmedGodGithubConnectionReply(value:unknown):boolean{
 return !!value&&typeof value==='object'&&'ok' in value&&value.ok===true
}
