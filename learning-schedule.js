// Review credits are earned on the first independent submission of a due word.
const REVIEW_DAYS=[1,2,5,7];
const DAY_MS=86400000;
function reviewCount(w){
  if(Number.isInteger(w.reviewPasses))return w.reviewPasses;
  // Old SM-2 counted the first learning pass. Preserve existing dates and never
  // infer graduation solely from an old repetition counter.
  return Math.max(0,Math.min(3,Math.floor(w.repetitions||0)-1));
}
const isGraduated=w=>reviewCount(w)===REVIEW_DAYS.length;
const isFocus=w=>w.focusReview===true||w.priorityNext===true;
const isDue=(w,now)=>!isGraduated(w)&&(!w.nextReview||w.nextReview<=now);
function schedulePass(w,credit,now){
  const count=reviewCount(w)+(credit?1:0);
  w.reviewPasses=count;w.repetitions=count+1;
  w.interval=REVIEW_DAYS[count]||0;
  w.nextReview=w.interval?now+w.interval*DAY_MS:0;
  if(isGraduated(w)){
    w.graduatedAt=now;
    roundState.graduates??=[];
    roundState.graduates.push(wordKey(w));
  }
  w.lastPassedAt=now;w.priorityNext=false;
}
function selectWords(){
  const now=Date.now(),size=10,selected=[],used=new Set();
  function add(list,limit,reason){
    for(const w of list){
      if(limit<=0||selected.length>=size)break;
      const key=wordKey(w);
      if(used.has(key))continue;
      selected.push({...w,selectionReason:reason});used.add(key);limit--;
    }
  }
  const due=poolCorrect.filter(w=>isDue(w,now)).sort((a,b)=>a.nextReview-b.nextReview);
  const hard=poolWrong.filter(w=>w.weight>0&&!w.priorityNext)
    .sort((a,b)=>(b.sessionsSinceSeen||0)-(a.sessionsSinceSeen||0)||b.weight-a.weight);
  const fresh=poolWrong.filter(w=>!w.weight&&!w.priorityNext);
  for(let i=fresh.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [fresh[i],fresh[j]]=[fresh[j],fresh[i]];
  }
  add([...poolWrong,...due].filter(w=>w.priorityNext),size,'unfinished_priority');
  if(fresh.length){
    const quota=selected.length<=1?5:4;
    add(fresh,quota,'fresh');
    add(hard.filter(w=>w.sessionsSinceSeen>=3),2,'neglected_hard');
    add(due,size,'due_quota');
    add(hard,size,'hard');
    add(fresh,size,'fresh');
  }else{
    // Reserve up to two slots for ordinary due reviews while clearing hard words.
    const regular=due.filter(w=>!isFocus(w));
    const limit=size-Math.min(2,regular.length);
    add(hard,limit-selected.length,'hard');
    add(due.filter(isFocus),limit-selected.length,'focus_due');
    add(regular,size,'due_quota');
  }
  return selected;
}

function progressCounts(){
  const fresh=poolWrong.filter(w=>!w.weight).length;
  const graduated=poolCorrect.filter(isGraduated).length;
  const focus=poolCorrect.filter(w=>!isGraduated(w)&&isFocus(w)).length;
  const total=poolWrong.length+poolCorrect.length;
  return {total,fresh,seen:total-fresh,hard:poolWrong.length-fresh,graduated,focus,
    regular:poolCorrect.length-focus-graduated,mastered:poolCorrect.length};
}
function updateDashboard(){
  const s=progressCounts();
  const pct=n=>s.total?Math.round(1000*n/s.total)/10:0;
  for(const [id,value] of Object.entries({'s-new':s.fresh,'s-hard':s.hard,'s-master':s.mastered,
    's-regular':s.regular,'s-focus':s.focus,'s-graduated':s.graduated})){
    byId(id).textContent=value;
  }
  byId('progress-pill').textContent='覆盖 '+pct(s.seen)+'%';
  byId('prog-fill').style.width=pct(s.seen)+'%';
  byId('prog-text').textContent=`已接触 ${s.seen} / ${s.total}`;
  byId('graduated-fill').style.width=pct(s.graduated)+'%';
  byId('graduated-text').textContent=`毕业 ${s.graduated} / ${s.total}`;
  saveData();
}
function finishMessage(){
  const s=progressCounts();
  if(s.total&&s.graduated===s.total)return `全部毕业！${s.total} 个词都完成了 4 次间隔复习。学习记录仍保存在本机。`;
  if(poolWrong.length||poolCorrect.some(w=>isDue(w,Date.now())))return '';
  const next=Math.min(...poolCorrect.filter(w=>!isGraduated(w)).map(w=>w.nextReview));
  if(!Number.isFinite(next))return '当前没有待学或到期词。';
  const date=new Date(next);
  const pad=n=>String(n).padStart(2,'0');
  return `当前没有到期词。下次复习：${date.getMonth()+1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}。已毕业 ${s.graduated} / ${s.total}。`;
}
