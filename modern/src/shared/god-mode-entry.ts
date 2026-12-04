const godEntryPaths=new Set(['/god-mode','/god-mode/login','/god-mode/setup'])

/** A signed ordinary user keeps their app session and sees a safe denial.
 * Owners continue through the server-validated, separate God Mode session. */
export function godModeEntryRedirect(path:string,identity:{signedIn:boolean;owner:boolean}):'/login'|'/unauthorized'|null{
 if(!godEntryPaths.has(path))return null
 if(!identity.signedIn)return '/login'
 return identity.owner?null:'/unauthorized'
}
