import model from './weights.mjs';
import {positionKey,candidates} from './features.mjs';
export const stats=model.stats;

// Rank only legal moves. On repeated positions, combine counts with the model.
export function rankMoves(p,o,last=-1){
  const choices=candidates(p,o,last);
  if(!choices.length)return [];
  const counts=model.book[positionKey(p,o)]||{};
  const logits=choices.map(({x})=>x.reduce((sum,v,j)=>sum+model.weights[j]*v,0));
  const max=Math.max(...logits);
  const exp=logits.map(v=>Math.exp(v-max));
  const total=exp.reduce((s,v)=>s+v,0);
  const scores=choices.map(({i},j)=>4*exp[j]/total+(counts[i]||0));
  const norm=scores.reduce((s,v)=>s+v,0);
  return choices.map(({i,m},j)=>({i,m,prob:scores[j]/norm})).sort((a,b)=>b.prob-a.prob);
}
