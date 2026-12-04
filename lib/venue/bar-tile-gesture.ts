export type BarTilePress={id:number;time:number;x:number;y:number;moved:boolean}

export function moveBarTilePress(press:BarTilePress|null,id:number,x:number,y:number):BarTilePress|null{
 return press?.id===id&&!press.moved&&Math.hypot(x-press.x,y-press.y)>10?{...press,moved:true}:press
}

export function releaseBarTilePress(press:BarTilePress|null,id:number,time:number,inside:boolean){
 if(!press||press.id!==id)return 'unrelated'
 if(press.moved||!inside)return 'cancel'
 return time-press.time>=425?'remove':'tap'
}

export function barTileQuantity(current:number,available:number,delta:number){
 return delta<0?Math.max(0,current-1):Math.max(current,Math.min(available,current+1))
}
