import {bit, count, moves, bitList, play, FULL, stableEdge, adjacent, evaluation} from './engine.mjs';

const corners=0x8100000000000081n, edges=0xff818181818181ffn;
const coord=m=>m.toString(2).length-1;
export function positionKey(p,o){return p.toString(16)+'/'+o.toString(16)}
export const names=['corner','edge','X','C','edge2','ring2','ring3','flipped','ownMoves','replies','replyCorners','ownCorners','potential','replyPotential','ownFront','oppFront','stableGain','emptyNeighbors','pass','discDiff','static','replySearch','ownSearch','lateFlips','lateDisc','lateMobility','lateSearch','adjacentLast','distanceLast','oddRegion','lateOdd','innerEdge','row2','col2'];
// A shallow adversarial search describes the tactical quality of each legal choice.
function tactical(p,o,d,alpha=-Infinity,beta=Infinity){
  const pm=moves(p,o), om=moves(o,p);
  if(!pm&&!om)return 100*(count(p)-count(o));
  if(!pm)return -tactical(o,p,d,-beta,-alpha);
  if(d===0)return evaluation(p,o,pm,om,64-count(p|o));
  let best=-Infinity;
  for(const m of bitList(pm)){
    const [a,b]=play(p,o,m);
    best=Math.max(best,-tactical(b,a,d-1,-beta,-alpha));
    alpha=Math.max(alpha,best);
    if(alpha>=beta)break;
  }
  return best;
}
function oddRegion(empty,m){
  let set=m, prev=0n;
  while(set!==prev){
    prev=set;
    set|=empty&((set<<8n)|(set>>8n)|((set&0xfefefefefefefefen)>>1n)|((set&0x7f7f7f7f7f7f7f7fn)<<1n));
  }
  return count(set)%2;
}
export function candidates(p,o,last=-1){
  const mask=moves(p,o),space=FULL^(p|o),n=count(space),late=Math.max(0,(22-n)/22);
  const stable=count(stableEdge(p));
  return bitList(mask).map(m=>{
    const [np,no]=play(p,o,m),empty=space^m,front=adjacent(empty);
    const own=moves(np,no),opp=moves(no,np);
    const a=count(own),b=count(opp),delta=count(np)-count(no),flips=count(o^no);
    const i=coord(m),x=i%8,y=i>>3,dx=Math.min(x,7-x),dy=Math.min(y,7-y);
    const r=Math.min(dx,dy),s=Math.max(dx,dy);
    const dist=last<0?0:Math.max(Math.abs(x-last%8),Math.abs(y-(last>>3)));
    const odd=oddRegion(space,m);
    const one=evaluation(np,no,own,opp,n-1);
    const two=-tactical(no,np,1),three=-tactical(no,np,2);
    return {i,m,x:[Number(!!(m&corners)),Number(!!(m&edges)),+(r===1&&s===1),+(r===0&&s===1),
      +(r===0&&s===2),+(r===1),+(r===2),flips,a,b,count(opp&corners),count(own&corners),
      count(adjacent(no)&empty),count(adjacent(np)&empty),count(np&front),count(no&front),
      count(stableEdge(np))-stable,count(adjacent(m)&empty),+(!opp),delta,one,two,three,
      late*flips,late*delta,late*(a-b),late*three,+(dist===1),dist,odd,late*odd,
      +(r===1&&s===2),+(y===1||y===6),+(x===1||x===6)]};
  });
}
