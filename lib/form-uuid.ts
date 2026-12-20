const formUuid=/^(?:[\da-fA-F]{8}-[\da-fA-F]{4}-[1-8][\da-fA-F]{3}-[89abAB][\da-fA-F]{3}-[\da-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/

/** UUID input shared by Next and the standalone Worker without a dependency lookup. */
export function requireFormUuid(value:string|null|undefined):string{
 if(!value||!formUuid.test(value))throw new Error('Invalid UUID')
 return value
}
