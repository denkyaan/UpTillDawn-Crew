// Keep the original Next error theme, which follows the device rather than
// the authenticated application's forced colour theme. Scope styles to this
// component so visiting an invalid route doesn't recolour other screens.
export default function NotFound(){
 return <>
  <meta name="robots" content="noindex"/>
  <title>404: This page could not be found.</title>
  <style>{`
   .upt-original-not-found{color:#000;background-color:#fff}
   .upt-original-not-found>div>h1{border-right:1px solid rgba(0,0,0,.3)}
   @media (prefers-color-scheme:dark){
    .upt-original-not-found{color:#fff;background-color:#000}
    .upt-original-not-found>div>h1{border-right-color:rgba(255,255,255,.3)}
   }
  `}</style>
  <main className="upt-original-not-found" style={{fontFamily:'system-ui,sans-serif',height:'100vh',textAlign:'center',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center'}}>
   <div>
    <h1 style={{display:'inline-block',margin:'0 20px 0 0',padding:'0 23px 0 0',fontSize:24,fontWeight:500,verticalAlign:'top',lineHeight:'49px'}}>404</h1>
    <div style={{display:'inline-block'}}><h2 style={{fontSize:14,fontWeight:400,lineHeight:'49px',margin:0}}>This page could not be found.</h2></div>
   </div>
  </main>
 </>
}
