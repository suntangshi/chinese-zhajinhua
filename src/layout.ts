export type TableSide='bottom'|'top'|'left'|'right';
export type SeatLayout={x:number,y:number,side:TableSide};
// Ascending seats travel counterclockwise. Every client is anchored on a long edge.
export function seatLayout(count:number,index:number):SeatLayout{
 const bottom=(x=50):SeatLayout=>({x,y:100,side:'bottom'}),top=(x=50):SeatLayout=>({x,y:0,side:'top'});
 const right:SeatLayout={x:100,y:50,side:'right'},left:SeatLayout={x:0,y:50,side:'left'};
 const layouts:Record<number,SeatLayout[]>={2:[bottom(),top()],3:[bottom(),top(72),top(33)],4:[bottom(),right,top(),left],5:[bottom(),right,top(70),top(32),left],6:[bottom(31),bottom(68),right,top(68),top(31),left]};
 return (layouts[count]||layouts[2])[index]||bottom();
}
// A compact counterclockwise horseshoe; reserve separate rows for pot and self.
export function portraitLayout(count:number,index:number):SeatLayout{
 const rows=Math.max(1,Math.ceil((count-1)/2)),height=rows*84+284;
 if(index===0)return{x:50,y:100,side:'bottom'};
 const positions:Record<number,[number,number][]>={
  2:[[50,0]],3:[[75,0],[25,0]],4:[[75,1],[50,0],[25,1]],
  5:[[75,1],[75,0],[25,0],[25,1]],6:[[75,2],[75,1],[50,0],[25,1],[25,2]],
 };
 const [x,row]=(positions[count]||positions[2])[index-1]||[50,0];
 return{x,y:(10+row*84)/height*100,side:'top'};
}
