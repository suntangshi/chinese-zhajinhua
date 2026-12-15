export const DENOMINATIONS=[1,2,5,10,20];
export const INITIAL_CHIPS={1:5,2:5,5:5,10:6,20:5};
export const emptyChips=()=>Object.fromEntries(DENOMINATIONS.map(v=>[v,0]));
export const chipValue=chips=>DENOMINATIONS.reduce((sum,v)=>sum+v*(chips?.[v]||0),0);
export function chipsFor(value){const chips=emptyChips();for(const v of [...DENOMINATIONS].reverse()){chips[v]=Math.floor(value/v);value%=v;}return chips;}
export function addChips(to,from){for(const v of DENOMINATIONS)to[v]=(to[v]||0)+(from[v]||0);}
export function exactChips(wallet,amount){if(!Number.isInteger(amount)||amount<0||chipValue(wallet)<amount)return null;const values=[...DENOMINATIONS].reverse();function find(i,left,result){if(left===0)return result;if(i===values.length)return null;const value=values[i];for(let count=Math.min(wallet[value]||0,Math.floor(left/value));count>=0;count--){const match=find(i+1,left-count*value,{...result,[value]:count});if(match)return match;}return null;}return find(0,amount,emptyChips());}
export function removeChips(wallet,chips){for(const v of DENOMINATIONS)if(!Number.isInteger(chips[v]||0)||(chips[v]||0)<0||(chips[v]||0)>(wallet[v]||0))throw Error('筹码面额库存已变化，请重新选择');for(const v of DENOMINATIONS)wallet[v]-=chips[v]||0;}
export function takeChips(wallet,amount){const chosen=exactChips(wallet,amount);if(!chosen)throw Error('没有对应筹码组合，请向朋友兑换，或选择大筹码预付');removeChips(wallet,chosen);return chosen;}
