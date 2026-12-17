export const FULL = 0xffffffffffffffffn;
const A = 0x0101010101010101n, H = 0x8080808080808080n;
const NOT_A = FULL ^ A, NOT_H = FULL ^ H;
const CORNERS = 0x8100000000000081n;
const EDGES = 0xff818181818181ffn;
const X = 0x0042000000004200n;
const C = 0x4281000000008142n;
const BITS = Array.from({length:64}, (_,i)=>1n<<BigInt(i));
export const bit = i => BITS[i];
export function count(b) {
  b -= (b >> 1n) & 0x5555555555555555n;
  b = (b & 0x3333333333333333n) + ((b>>2n)&0x3333333333333333n);
  b = (b+(b>>4n))&0x0f0f0f0f0f0f0f0fn;
  return Number(((b*0x0101010101010101n)&FULL)>>56n);
}
const shifts=[
  b=>(b&NOT_H)<<1n, b=>(b&NOT_A)>>1n,
  b=>(b<<8n)&FULL, b=>b>>8n,
  b=>((b&NOT_H)<<9n)&FULL, b=>(b&NOT_A)>>9n,
  b=>((b&NOT_A)<<7n)&FULL, b=>(b&NOT_H)>>7n
];
export function moves(p,o) {
  const empty=FULL^(p|o);
  let result=0n;
  for(const s of shifts){
    let v=s(p)&o;
    v|=s(v)&o;v|=s(v)&o;v|=s(v)&o;v|=s(v)&o;v|=s(v)&o;
    result|=s(v);
  }
  return result&empty;
}
export function flip(p,o,m){
  let out=0n;
  for(const s of shifts){
    let run=0n,b=s(m)&o;
    while(b){run|=b;const next=s(b);if(next&p){out|=run;break;}b=next&o;}
  }
  return out;
}
export function play(p,o,m){const f=flip(p,o,m);return [p|m|f,o^f];}
export const bitList = mask => {const list=[];while(mask){const m=mask&-mask;list.push(m);mask^=m;}return list;};
export const adjacent=b=>{let r=0n;for(const s of shifts)r|=s(b);return r;};
export function initial(){
  return {black:bit(28)|bit(35),white:bit(27)|bit(36),turn:1};
}
const CORNER_NEAR=[ [0,[1,8],9], [7,[6,15],14], [56,[48,57],49], [63,[55,62],54] ];
const EDGE_RUNS=[[0,1,8],[7,-1,8],[56,1,-8],[63,-1,-8]];
export function stableEdge(p) {
  let stable=0n;
  for(const [c,a,b] of EDGE_RUNS){
    if(!(p&bit(c)))continue;
    stable|=bit(c);
    for(const step of [a,b]) for(let i=1;i<8;i++){const v=bit(c+i*step);if(!(p&v))break;stable|=v;}
  }
  return stable;
}
export function evaluation(p,o,pm,om,emptyCount){
  const empty=FULL^(p|o);
  const frontier=adjacent(empty);
  const mobility=count(pm)-count(om);
  const potential=count(adjacent(o)&empty)-count(adjacent(p)&empty);
  const corners=count(p&CORNERS)-count(o&CORNERS);
  let near=0;
  for(const [ci,cs,xi] of CORNER_NEAR){
    if((p|o)&bit(ci))continue;
    near-=((p&bit(xi))?1:(o&bit(xi))?-1:0)*65;
    for(const i of cs)near-=((p&bit(i))?1:(o&bit(i))?-1:0)*24;
  }
  const stable=count(stableEdge(p))-count(stableEdge(o));
  const front=count(p&frontier)-count(o&frontier);
  const edge=count(p&EDGES)-count(o&EDGES);
  const disc=count(p)-count(o);
  const late=Math.max(0,20-emptyCount);
  return corners*190 + stable*42 + mobility*(emptyCount>16?23:13) +
    potential*7 - front*(emptyCount>14?10:4)+near+edge*4+disc*(late>0?late*2: -2);
}
const terminal=(p,o)=>{
  const diff=count(p)-count(o);
  return diff===0?0:Math.sign(diff)*30000+diff*100;
};
const TIMEOUT=Symbol('timeout'), INF=1000000;
export function weightedChoice(pool,weight,random=Math.random){
  if(pool.length<=1)return pool[0];
  const weights=pool.map(weight);
  let point=random()*weights.reduce((a,b)=>a+b,0);
  for(let i=0;i<pool.length;i++)if((point-=weights[i])<0)return pool[i];
  return pool.at(-1);
}
export function searchPosition(p,o,{depth=8,exact=14,timeMs=7000,preferences=null,variety=false,random=Math.random,progress=()=>{}}={}){
  const start=performance.now(), deadline=start+timeMs;
  const empties=64-count(p|o), solve=empties<=exact;
  // Each completed iteration is a valid fallback if the full requested search exceeds its budget.
  const target=Math.min(empties,solve?empties:Math.max(1,depth));
  const legal=moves(p,o);
  if(!legal)return {move:0n,depth:0,exact:!moves(o,p),timedOut:false,nodes:0};
  const table=new Map();
  let nodes=0, best=bitList(legal)[0], bestScore=0, completed=0, timedOut=false;
  function check(){if((++nodes&511)===0&&performance.now()>deadline)throw TIMEOUT;}
  function ordered(p,o,mask,tt,deep){
    const arr=[];
    for(const m of bitList(mask)){
      const [np,no]=play(p,o,m);
      let rank=0;
      if(m&tt)rank+=100000;
      if(m&CORNERS)rank+=900;
      if(m&X)rank-=170;
      if(m&C)rank-=75;
      if(m&EDGES)rank+=30;
      if(deep)rank-=count(moves(no,np))*22;
      arr.push({m,np,no,rank});
    }
    if(arr.length>1)arr.sort((a,b)=>b.rank-a.rank);
    return arr;
  }
  function negamax(p,o,d,alpha,beta,emptyCount){
    check();
    const pm=moves(p,o);
    if(!pm){
      const om=moves(o,p);
      if(!om)return terminal(p,o);
      return -negamax(o,p,d,-beta,-alpha,emptyCount);
    }
    if(d===0)return evaluation(p,o,pm,moves(o,p),emptyCount);
    const key=(p<<64n)|o, old=table.get(key);
    const a0=alpha,b0=beta;
    if(old&&old.d>=d){
      if(old.flag===0)return old.score;
      if(old.flag===1)alpha=Math.max(alpha,old.score);
      else beta=Math.min(beta,old.score);
      if(alpha>=beta)return old.score;
    }
    let value=-INF,bm=0n;
    for(const {m,np,no} of ordered(p,o,pm,old?.move||0n,d>=3)){
      const score=-negamax(no,np,d-1,-beta,-alpha,emptyCount-1);
      if(score>value){value=score;bm=m;}
      alpha=Math.max(alpha,score);
      if(alpha>=beta)break;
    }
    if(table.size>230000)table.clear();
    if(!old||old.d<=d)table.set(key,{d,score:value,flag:value<=a0?2:value>=b0?1:0,move:bm});
    return value;
  }
  let finalists=[];
  for(let d=1;d<=target;d++){
    try{
      let score=-INF,mv=best;
      const margin=variety&&!solve&&d<empties?24:0, candidates=[];
      for(const {m,np,no} of ordered(p,o,legal,best,true)){
        // The style prior is only used at the root of non-exact searches.
        // Shift the search window by the same bonus to preserve alpha-beta bounds.
        const bonus=d<empties&&!solve&&preferences ? 90*(preferences.get(m)||0) : 0;
        // Widen the root window so near-best scores are fully evaluated.
        const v=-negamax(no,np,d-1,-INF,bonus-score+margin,empties-1)+bonus;
        if(margin)candidates.push({m,v});
        if(v>score){score=v;mv=m;}
      }
      // Exclude cutoffs at the window boundary.
      finalists=candidates.filter(c=>score-c.v<margin);
      best=mv;bestScore=score;completed=d;
      progress({depth:d,nodes});
      if(performance.now()>=deadline&&d<target){timedOut=true;break;}
    }catch(e){if(e!==TIMEOUT)throw e;timedOut=true;break;}
  }
  if(finalists.length>1){
    const choice=weightedChoice(finalists,c=>Math.exp((c.v-bestScore)/14),random);
    best=choice.m;bestScore=choice.v;
  }
  return {move:best,score:bestScore,depth:completed,exact:completed===empties,timedOut,nodes};
}
