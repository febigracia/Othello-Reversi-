// Distinct six-ply starts from the 31 accepted tournament records.
export const openings=[
  "f5d6c3d3c4f4",
  "f5d6c3d3c6f4",
  "f5d6c6f4e6g6",
  "f5f6e6f4e3c5",
  "f5f6e6f4e3d6",
  "f5f6e6f4e3d7",
  "f5f6e6f4g5d6",
  "f5f6e6f4g5g6",
  "f5f6e6f4g6c5"
];
// Four symmetries keeping the starting colours intact.
const symmetries=[(x,y)=>x+8*y,(x,y)=>63-x-8*y,(x,y)=>y+8*x,(x,y)=>63-y-8*x];
const square=i=>'ABCDEFGH'[i%8]+(1+(i>>3));
export const lines=openings.flatMap(line=>symmetries.map(transform=>
  line.match(/../g).map(s=>transform(s.charCodeAt(0)-97,Number(s[1])-1))));
const replies=new Map();
for(const line of lines){
  let prefix='';
  for(const index of line){
    if(!replies.has(prefix))replies.set(prefix,new Set());
    replies.get(prefix).add(index);
    prefix+=square(index);
  }
}
const recent=new Map();
export function openingMove(history,legal,random=Math.random){
  if(history.length>=6)return -1;
  const prefix=history.map(h=>h.move).join('');
  const options=[...(replies.get(prefix)||[])].filter(i=>legal&(1n<<BigInt(i)));
  if(!options.length)return -1;
  if(options.length===1)return options[0];
  const key='reversi-replies:'+prefix;
  let used=recent.get(key);
  if(!used)try{used=JSON.parse(sessionStorage.getItem(key));}catch{}
  if(!Array.isArray(used))used=[];
  let pool=options.filter(i=>!used.includes(i));
  if(!pool.length){
    pool=options.filter(i=>i!==used.at(-1));
    used=[];
  }
  const selected=pool[Math.floor(random()*pool.length)];
  used.push(selected);
  recent.set(key,used);
  try{sessionStorage.setItem(key,JSON.stringify(used));}catch{}
  return selected;
}
