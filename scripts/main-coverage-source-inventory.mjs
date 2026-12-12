export const coverageSourceRoots=['app','components','lib','modern/src']
export const standaloneAppScripts=['public/sw.js','public/offline-content.js']
export const browserOnlyOfflineTemplates=['public/offline.html','public/offline-public.html']
export const coverageExtensions='{ts,tsx,js,mjs,jsx}'

// Count the canonical app sources, not generated or copied Worker assets.
export function isMainOwnedSource(path){
 if(standaloneAppScripts.includes(path))return true
 return coverageSourceRoots.some(root=>path.startsWith(root+'/'))&&
  /\.(?:ts|tsx|js|mjs|jsx)$/.test(path)&&!path.endsWith('.d.ts')&&!/\.generated\.(?:ts|tsx|js|mjs|jsx)$/.test(path)
}

export function isBrowserOwnedSource(path){
 return isMainOwnedSource(path)||browserOnlyOfflineTemplates.includes(path)
}
