import {searchPosition,weightedChoice} from './engine.mjs';
import {rankMoves} from './predict.mjs';
self.onmessage=({data})=>{
  const {p,o,last,depth,exact,timeMs,id,opponent,variety}=data;
  try{
    const ranking=opponent==='engine'?[]:rankMoves(p,o,last);
    if(opponent==='model'){
      const pool=variety?ranking.filter(c=>c.prob>=ranking[0].prob*0.5):ranking.slice(0,1);
      self.postMessage({id,move:weightedChoice(pool,c=>c.prob)?.m||0n});
      return;
    }
    const preferences=new Map(ranking.map(c=>[c.m,c.prob]));
    const result=searchPosition(p,o,{depth,exact,timeMs,preferences,variety});
    self.postMessage({id,...result});
  }catch(error){self.postMessage({id,error:String(error)});}
};
