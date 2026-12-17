import {databaseUrl,publishableKey} from './record-config.mjs';
export const canRecord = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(databaseUrl) &&
  /^(sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9._-]+)$/.test(publishableKey);
export function randomId(){
  const u=crypto.getRandomValues(new Uint8Array(16));
  u[6]=(u[6]&15)|64;u[8]=(u[8]&63)|128;
  const x=Array.from(u,b=>b.toString(16).padStart(2,'0')).join('');
  return [x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join('-');
}
export function makeRecorder({url=databaseUrl,key=publishableKey,enabled=canRecord,
  fetcher=globalThis.fetch?.bind(globalThis),storage=null,onStatus=()=>{}}={}){
  let allowed=false, session=null,queue=[],busy=false,retry=null,epoch=0;
  const storageKey='reversi-records-v1:'+url;
  const persist=()=>{try{if(queue.length)storage?.setItem(storageKey,JSON.stringify(queue));else storage?.removeItem(storageKey);}catch{}};
  const status=message=>onStatus(message);
  function optIn(){
    if(!enabled||allowed)return;
    allowed=true;session=randomId();epoch++;
    try{const saved=JSON.parse(storage?.getItem(storageKey)||'[]');if(Array.isArray(saved))queue=saved.filter(x=>x&&typeof x.game_id==='string'&&Number.isInteger(x.revision));}catch{}
    status(queue.length?'Syncing saved games…':'Sharing on');
    flush();
  }
  function optOut(){
    allowed=false;session=null;epoch++;queue=[];persist();
    if(retry!==null)clearTimeout(retry);retry=null;
    status('Sharing off');
  }
  async function flush(){
    if(!allowed||busy||!queue.length||!fetcher)return;
    busy=true;const version=epoch;
    try{
      while(allowed&&epoch===version&&queue.length){
        const record=queue[0];
        const headers={'Content-Type':'application/json',apikey:key,Prefer:'return=minimal'};
        if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
        const response=await fetcher(url.replace(/\/$/,'')+'/rest/v1/reversi_snapshots',{method:'POST',headers,
          body:JSON.stringify(record),signal:AbortSignal.timeout(10000)});
        // A duplicate (game_id, revision) can happen after a network retry.
        if(!response.ok){
          let problem={};try{problem=await response.json();}catch{}
          if(!(response.status===409&&problem.code==='23505'))throw Error('HTTP '+response.status);
        }
        if(epoch!==version)break;
        if(queue[0]===record)queue.shift();else queue=queue.filter(x=>!(x.game_id===record.game_id&&x.revision===record.revision));
        persist();
      }
      if(allowed&&epoch===version)status('Game data saved');
    }catch{
      if(allowed&&epoch===version){status('Waiting to sync game data');retry=setTimeout(()=>{retry=null;flush();},5000);}
    }finally{
      busy=false;
      if(allowed&&epoch!==version)flush();
    }
  }
  function enqueue(record){
    if(!allowed||!session)return;
    const row={...record,session_id:session};
    // Only keep the newest unsent snapshot of a game. The first queue item
    // may be in flight, so retain it until acknowledgement.
    queue=queue.filter((item,i)=>item.game_id!==row.game_id||(busy&&i===0));
    queue.push(row);
    persist();status('Saving game data…');
    if(retry===null)flush();
  }
  return {optIn,optOut,enqueue,flush,get active(){return allowed;},get session(){return session;}};
}
export function boardText(black,white){
  return Array.from({length:64},(_,i)=>black&(1n<<BigInt(i))?'B':white&(1n<<BigInt(i))?'W':'.').join('');
}
