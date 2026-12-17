import {canRecord,makeRecorder,randomId,boardText} from './recorder.mjs';
import {openingMove} from './openings.mjs';
import {stats} from './predict.mjs';
import {bit,count,moves,play,initial,bitList} from './engine.mjs';
const $=id=>document.getElementById(id);
const board=$('board'), history=$('history'), historyBody=$('history-body');
const defaults={variety:true,opponent:'hybrid',mode:'ai',color:'black',depth:8,exact:14,legal:true,last:true,coords:true,sound:false};
let settings={...defaults};
try {
  const stored=JSON.parse(localStorage.getItem('reversi-preferences-v1')||'null');
  if(stored){
    if(['engine','hybrid','model'].includes(stored.opponent))settings.opponent=stored.opponent;
    if(['ai','human','computer'].includes(stored.mode))settings.mode=stored.mode;
    if(['black','white','random'].includes(stored.color))settings.color=stored.color;
    if(Number.isInteger(stored.depth)&&stored.depth>=1&&stored.depth<=20)settings.depth=stored.depth;
    if(Number.isInteger(stored.exact)&&stored.exact>=0&&stored.exact<=24)settings.exact=stored.exact;
    for(const k of ['legal','last','coords','sound','variety'])if(typeof stored[k]==='boolean')settings[k]=stored[k];
  }
}catch{}
function save(){try{localStorage.setItem('reversi-preferences-v1',JSON.stringify(settings));}catch{}}
let state, humanColor=1, timeline=[], thinking=false, paused=false,worker=null, generation=0, timer=null, note='';
let audioContext=null;
const sharingDialog=$('sharing-dialog');
let storage;try{storage=localStorage;}catch{}
const recorder=makeRecorder({storage,onStatus:message=>{$('sharing-status').textContent=message;}});
let gameId=null,revision=0,turnStarted=0,gameMode=settings.mode,gameHuman=null;
function record(status=state.over?'completed':'playing'){
  if(!recorder.active||!gameId||!state)return;
  const b=count(state.black),w=count(state.white);
  recorder.enqueue({game_id:gameId,revision:++revision,game_mode:gameMode,human_color:gameHuman,
    status,black_score:b,white_score:w,winner:status==='completed'?(b===w?'draw':b>w?'black':'white'):null,
    moves:state.history.map(({color,...h})=>({...h,color:color===1?'black':'white'}))});
}
function describeMove(turn,move,before,after,legal,source){
  return {color:turn,move,player_type:isAI(turn)?'computer':'human',
    board_before:before,board_after:after,legal_moves:bitList(legal).map(m=>coordinate(m.toString(2).length-1)),
    elapsed_ms:move==='Pass'?0:Math.min(86400000,Math.max(0,Math.round(performance.now()-turnStarted))),
    opponent:settings.mode==='human'?null:settings.opponent,
    midgame:settings.mode==='human'||settings.opponent==='model'?null:settings.depth,
    exact:settings.mode==='human'||settings.opponent==='model'?null:settings.exact,
    variety:settings.mode==='human'?null:settings.variety,source};
}
$('opponent').value=settings.opponent;
$('about-summary').textContent='A conditional logistic model trained on '+stats.decisions+' decisions from '+stats.accepted+' games by Keisuke Fukuchi. It compares legal moves using mobility, corners, disc flips and short tactical searches.';
$('validation').textContent='Tested on '+stats.testGames+' separate games from 2024 after training on '+stats.trainGames+' earlier games. The first prediction matched '+stats.correct+' of '+stats.testDecisions+' decisions ('+(stats.top1*100).toFixed(1)+'%). Forced moves were excluded. This small test measures move agreement, not win rate.';
$('opponent').onchange=()=>{
  settings.opponent=$('opponent').value;save();cancelSearch();note='';render();schedule();
};
$('about-model').onclick=()=>{cancelSearch();render();$('about').showModal();};
$('close-about').onclick=()=>$('about').close();
$('about').addEventListener('close',()=>{render();schedule();});
const cells=[];
const coordinate=i=>String.fromCharCode(65+i%8)+(Math.floor(i/8)+1);
for(let i=0;i<64;i++){
  const el=document.createElement('button');
  el.type='button';el.className='cell';el.dataset.square=coordinate(i);
  el.addEventListener('click',()=>humanMove(i));
  board.appendChild(el);cells.push(el);
}
for(const y of [25,75])for(const x of [25,75]){
  const dot=document.createElement('span');dot.className='star';dot.style.left=x+'%';dot.style.top=y+'%';dot.setAttribute('aria-hidden','true');board.append(dot);
}
function addCoords(el,items){el.replaceChildren(...items.map(x=>{const s=document.createElement('span');s.textContent=x;return s;}));}
addCoords(document.querySelector('.coord-horizontal'),[...'ABCDEFGH']);
addCoords(document.querySelector('.coord-vertical'),[...'12345678']);
for(let i=1;i<=20;i++)$('midgame').add(new Option(i+(i===1?' move':' moves'),i));
for(let i=0;i<=24;i++)$('exact').add(new Option(i===0?'Off':String(i),i));
$('midgame').value=settings.depth;$('exact').value=settings.exact;
function isAI(turn){return settings.mode==='computer'||(settings.mode==='ai'&&turn!==humanColor);}
function cancelSearch(){
  generation++;
  if(worker){worker.terminate();worker=null;}
  if(timer!==null){clearTimeout(timer);timer=null;}
  thinking=false;
}
function newGame(){
  if(state&&!state.over&&state.history.length&&gameId)record('abandoned');
  cancelSearch();state={...initial(),last:-1,history:[],over:false};
  humanColor=settings.color==='white'?-1:settings.color==='random'?(Math.random()<.5?1:-1):1;
  gameId=recorder.active?randomId():null;revision=0;gameMode=settings.mode;
  gameHuman=settings.mode==='ai'?(humanColor===1?'black':'white'):null;
  turnStarted=performance.now();
  timeline=[];paused=false;note='';render();schedule();
}
function snapshot(){return {...state,history:state.history.slice()};}
function nextPlayer(){
  const p=state.turn===1?state.black:state.white,o=state.turn===1?state.white:state.black;
  if(moves(p,o))return;
  if(!moves(o,p)){state.over=true;return;}
  const position=boardText(state.black,state.white);
  state.history.push(describeMove(state.turn,'Pass',position,position,0n,'pass'));
  note=(state.turn===1?'Black':'White')+' passes.';
  state.turn=-state.turn;
}
function apply(i,source=isAI(state.turn)?'engine':'human'){
  if(state.over)return;
  const turn=state.turn,p=turn===1?state.black:state.white,o=turn===1?state.white:state.black,m=bit(i);
  if(!(moves(p,o)&m))return;
  timeline.push(snapshot());
  const before=boardText(state.black,state.white),legal=moves(p,o);
  const [np,no]=play(p,o,m);
  if(turn===1){state.black=np;state.white=no;}
  else{state.white=np;state.black=no;}
  state.last=i;state.history.push(describeMove(turn,coordinate(i),before,boardText(state.black,state.white),legal,source));state.turn=-turn;
  nextPlayer();record();turnStarted=performance.now();sound();render();schedule();
}
function humanMove(i){
  if(thinking||state.over||isAI(state.turn))return;
  note='';apply(i);
}
function sound(){
  if(!settings.sound)return;
  try{
    audioContext??=new(window.AudioContext||window.webkitAudioContext)();
    if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});
    const osc=audioContext.createOscillator(),gain=audioContext.createGain(),t=audioContext.currentTime;
    osc.type='sine';osc.frequency.setValueAtTime(240,t);osc.frequency.exponentialRampToValueAtTime(130,t+.045);
    gain.gain.setValueAtTime(.06,t);gain.gain.exponentialRampToValueAtTime(.001,t+.055);
    osc.connect(gain);gain.connect(audioContext.destination);osc.start(t);osc.stop(t+.06);
  }catch{}
}
function schedule(){
  if(state.over||paused||!isAI(state.turn)||thinking||$('settings-dialog').open||$('confirm-dialog').open||$('about').open||sharingDialog.open)return;
  const id=++generation;
  thinking=true;render();
  timer=setTimeout(()=>{
    timer=null;if(id!==generation)return;
    const p=state.turn===1?state.black:state.white,o=state.turn===1?state.white:state.black;
    const legal=moves(p,o),empty=64-count(p|o),exact=empty<=settings.exact;
    // Match the actual moves, including the human’s choices.
    const startMove=settings.variety?openingMove(state.history,legal):-1;
    if(startMove>=0){
      thinking=false;note='Opening variation';apply(startMove,'opening');return;
    }
    const timeMs=exact?(empty<=12?12000:empty<=16?20000:30000):(settings.depth<=4?1200:settings.depth<=8?5000:settings.depth<=12?9000:15000);
    const fallback=()=>{
      const m=bitList(legal)[0];
      finish({id,move:m,error:'The engine could not complete its search.'});
    };
    const finish=result=>{
      if(id!==generation||result.id!==id)return;
      if(worker){worker.terminate();worker=null;}
      thinking=false;note='';
      if(result.error)note='Search unavailable; a legal move was used.';
      else if(result.timedOut)note='Search limit reached; best completed move used.';
      let selected=result.move;
      if(typeof selected!=='bigint'||!(selected&legal))selected=bitList(legal)[0];
      if(!selected){nextPlayer();record();turnStarted=performance.now();render();schedule();return;}
      let i=0;while(bit(i)!==selected&&i<63)i++;
      apply(i,result.error?'fallback':settings.opponent==='model'?'model':result.exact?'exact':result.timedOut?'search_timeout':'search');
    };
    try{
      worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
      worker.onmessage=e=>finish(e.data);worker.onerror=fallback;
      worker.postMessage({id,p,o,variety:settings.variety,opponent:settings.opponent,last:state.last,depth:settings.depth,exact:settings.exact,timeMs});
    }catch{fallback();}
  },settings.mode==='computer'?180:120);
}
function undo(){
  if(!timeline.length)return;
  cancelSearch();note='';
  state=timeline.pop();
  if(settings.mode==='ai'){
    while(timeline.length&&state.turn!==humanColor)state=timeline.pop();
  }
  if(settings.mode==='computer')paused=true;
  record();turnStarted=performance.now();render();schedule();
}
const summary=m=>m+(m===1?' legal move':' legal moves');
function render(){
  const bMoves=moves(state.black,state.white),wMoves=moves(state.white,state.black),valid=state.turn===1?bMoves:wMoves;
  const userTurn=!thinking&&!state.over&&!isAI(state.turn);
  for(let i=0;i<64;i++){
    const m=bit(i),cell=cells[i],black=!!(state.black&m),white=!!(state.white&m),legal=!!(valid&m);
    const status=black?'black disc':white?'white disc':legal?'legal move':'empty';
    cell.className='cell'+(userTurn&&legal?' valid':'');
    cell.disabled=!userTurn||!legal;
    cell.setAttribute('aria-label',coordinate(i)+', '+status);
    cell.replaceChildren();
    if(black||white){const disc=document.createElement('span');disc.className='disc '+(black?'black':'white');disc.setAttribute('aria-hidden','true');cell.append(disc);}
    else if(legal&&settings.legal&&!state.over){const marker=document.createElement('span');marker.className='legal-mark';cell.append(marker);}
    if(settings.last&&state.last===i){const marker=document.createElement('span');marker.className='last-mark';cell.append(marker);}
  }
  $('board-frame').classList.toggle('no-coords',!settings.coords);
  $('black-count').textContent=summary(count(bMoves));$('white-count').textContent=summary(count(wMoves));
  $('black-total').textContent=count(state.black);$('white-total').textContent=count(state.white);
  const local=settings.mode==='human';
  $('opponent-panel').hidden=local;
  $('lookahead').hidden=local||settings.opponent==='model';
  $('model-summary').textContent=({
    hybrid:'Move prediction with strategic search.',
    model:'Uses the model’s move rankings.',
    engine:'Uses strategic search.'
  })[settings.opponent];
  // Use the stored move color instead of inferring it from the move number.
  // Each row contains one Black move and one White move, including passes.
  historyBody.replaceChildren();
  if(!state.history.length){
    const row=document.createElement('tr');
    const emptyCell=document.createElement('td');
    emptyCell.colSpan=2;emptyCell.className='empty-history';
    emptyCell.textContent='No moves yet';row.append(emptyCell);historyBody.append(row);
  }else{
    let row=null;
    state.history.forEach((entry,i)=>{
      if(!row||entry.color===1){
        row=document.createElement('tr');
        row.append(document.createElement('td'),document.createElement('td'));
        historyBody.append(row);
      }
      const cell=row.cells[entry.color===1?0:1];
      const item=document.createElement('span');item.className='history-item';
      const number=document.createElement('span');number.className='move-number';number.textContent=(i+1)+'.';
      const move=document.createElement('span');move.textContent=entry.move;
      item.setAttribute('aria-label',(entry.color===1?'Black':'White')+' move '+(i+1)+': '+entry.move);
      item.append(number,move);cell.append(item);
    });
  }
  history.scrollTop=history.scrollHeight;
  const turn=$('turn');turn.replaceChildren();
  if(state.over){
    const b=count(state.black),w=count(state.white);
    const text=document.createElement('strong');text.textContent=b===w?'Draw':(b>w?'Black':'White')+' wins';turn.append(text);
  }else{
    const icon=document.createElement('span');icon.className='mini-disc '+(state.turn===1?'black':'white');
    const text=document.createElement('span');text.textContent=(state.turn===1?'Black':'White')+' to move';
    if(thinking)text.textContent=(state.turn===1?'Black':'White')+' thinking…';
    if(paused)text.textContent+=' · Paused';
    turn.append(icon,text);
  }
  $('board-status').textContent=state.over?'Game over':note;
  $('undo').disabled=!timeline.length;
  $('pause').hidden=settings.mode!=='computer'||state.over;
  $('pause').textContent=paused?'Resume':'Pause';
}
$('undo').onclick=undo;
$('pause').onclick=()=>{if(paused){paused=false;render();schedule();}else{paused=true;cancelSearch();render();}};
function changeLookahead(){
  settings.depth=Number($('midgame').value);settings.exact=Number($('exact').value);save();
  if(thinking){cancelSearch();render();schedule();}
}
$('midgame').onchange=changeLookahead;$('exact').onchange=changeLookahead;
const dialog=$('settings-dialog'),confirmDialog=$('confirm-dialog');
function updateSettings(){
  $('vary-row').hidden=$('mode').value==='human';
  $('color-row').hidden=$('mode').value!=='ai';
  const fresh=$('mode').value!==settings.mode||($('mode').value==='ai'&&$('color').value!==settings.color);
  $('apply-settings').textContent=fresh?'Apply & New Game':'Apply';
  $('settings-note').hidden=!fresh;
}
$('settings').onclick=()=>{
  cancelSearch();render();
  $('mode').value=settings.mode;$('color').value=settings.color;
  for(const k of ['legal','last','coords','sound','variety'])$(k).checked=settings[k];
  updateSettings();dialog.showModal();
};
$('mode').onchange=updateSettings;$('color').onchange=updateSettings;
$('close-settings').onclick=$('cancel-settings').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{render();schedule();});
$('settings-form').addEventListener('submit',e=>{
  e.preventDefault();
  const oldMode=settings.mode,oldColor=settings.color;
  settings.mode=$('mode').value;settings.color=$('color').value;
  for(const k of ['legal','last','coords','sound','variety'])settings[k]=$(k).checked;
  save();dialog.close();
  if(oldMode!==settings.mode||(settings.mode==='ai'&&oldColor!==settings.color))newGame();else{render();schedule();}
});
$('new-game').onclick=()=>{
  if(!state.history.length||state.over){newGame();return;}
  cancelSearch();render();confirmDialog.showModal();
};
$('cancel-new').onclick=()=>confirmDialog.close();
$('confirm-new').onclick=()=>{confirmDialog.close();newGame();};
confirmDialog.addEventListener('close',()=>{render();schedule();});
$('sharing-toggle').onclick=()=>{cancelSearch();render();sharingDialog.showModal();};
$('share-yes').onclick=()=>{
  if(!recorder.active){
    recorder.optIn();
    // Start a fresh tracked match to ensure no earlier private moves are sent.
    gameId=null;sharingDialog.close();newGame();
  }else sharingDialog.close();
};
$('share-no').onclick=()=>{
  recorder.optOut();gameId=null;sharingDialog.close();
};
sharingDialog.addEventListener('cancel',e=>{e.preventDefault();$('share-no').click();});
sharingDialog.addEventListener('close',()=>{if(state){turnStarted=performance.now();render();schedule();}});
window.addEventListener('online',()=>recorder.flush());
$('sharing-panel').hidden=!canRecord;
if(canRecord){sharingDialog.showModal();newGame();}else newGame();
