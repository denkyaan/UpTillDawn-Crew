export type WorkflowWorkspace="administration"|"admin"

export function canOpenAdminWorkflow(user:{isAdmin?:boolean;realIsAdmin?:boolean;isOwner?:boolean;approved?:boolean;account_blocked?:boolean|null}){
 return user.isAdmin===true&&user.account_blocked!==true&&
  (user.isOwner===true||user.realIsAdmin===true&&user.approved===true)
}
