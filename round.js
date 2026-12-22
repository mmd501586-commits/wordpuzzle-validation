// V7.1: a fixed round shrinks only after an independent test, never after practice.
const ROUND_KEY='wp_trial_v741:wp_round_v71';
let roundState=null,reviewBusy=false,reviewTimer=null,lastGridSize=0,islandMode=false;
let restoring=false,storageFailed=false,saveFailed=false;
const byId=id=>document.getElementById(id);
const wordKey=w=>(typeof w==='string'?w:w.w).toLowerCase();
function generateIslands(words){
  placedWords=words.map((w,i)=>({...w,num:i+1,row:i*100,col:i*100,
    dir:w.w.length<=8&&i%2===1?'down':'across'}));
  renderIslands(placedWords);
}
function renderIslands(words){
  islandMode=true;lastGridSize=0;
  const box=byId('grid');box.replaceChildren();box.classList.add('islands');box.style.gridTemplateColumns='';
  words.forEach((w,index)=>{
    const island=document.createElement('div');island.className=`word-island ${w.dir}`;
    island.style.setProperty('--offset',`${index%3*12}px`);
    const cells=document.createElement('div');cells.className='island-cells';
    cells.style.gridTemplateColumns=`repeat(${w.dir==='across'?w.w.length:1},32px)`;
    for(let i=0;i<w.w.length;i++){
      const r=w.row+(w.dir==='down'?i:0),c=w.col+(w.dir==='across'?i:0);
      const d={inAcross:w.dir==='across',inDown:w.dir==='down'};
      const cell=document.createElement('div');cell.className='cell';
      cell.dataset.r=r;cell.dataset.c=c;cell.dataset.ha=d.inAcross;cell.dataset.hd=d.inDown;
      if(!i)renderStart(cell,w,false);
      const input=document.createElement('input');input.maxLength=1;input.autocomplete='off';input.spellcheck=false;
      input.setAttribute('autocapitalize','off');input.setAttribute('autocorrect','off');
      input.setAttribute('aria-label',`${w.c} 第${i+1}个字母`);
      bindGridInput(input,r,c,d);
      cell.append(input);cells.append(cell);
    }
    island.append(cells);box.append(island);
  });
  inputDirection='across';activeGridWord=null;renderClues();
}
function remainingWords(){return roundState.original.filter(w=>!roundState.passed.includes(wordKey(w)));}
function targetCount(){return Math.ceil(roundState.original.length*.7);}
function canFinish(){return roundState.passed.length>=targetCount();}
function updateRoundProgress(){
  if(!roundState)return;
  const pauseHost=byId(roundState.phase==='review'?'review-pause-tools':roundState.phase==='result'?'result-pause-tools':'game-pause-tools');
  const pauseButton=byId('pause-btn');
  if(pauseButton.parentElement!==pauseHost)pauseHost.append(pauseButton);
  byId('round-progress').textContent=`已通过 ${roundState.passed.length}/${roundState.original.length} · 本轮目标 ${targetCount()} 个`;
  byId('phase-label').textContent=roundState.phase==='review'?'补漏洞 · 练习后再独立检验':roundState.phase==='test'?(roundState.testCount?'独立复测 · 只测本批待通过词':'初测 · 找到需要加强的词'):'本轮结算';
}
function saveSession(){
  if(restoring||!roundState||storageFailed)return;
  if(!storageIsCurrent())return;
  syncLearningClock(false);
  const values={};
  document.querySelectorAll('#grid .cell input').forEach(el=>{values[`${el.parentElement.dataset.r},${el.parentElement.dataset.c}`]=el.value;});
  const focus=document.activeElement?.closest('.cell');
  const snapshot={schema:1,generation:storageGeneration,round:roundState,poolWrong,poolCorrect,view:{
    sessionWords,pages,currentPage,allCorrectList,allWrongList,pageSubmitted,placedWords,
    gridSize:lastGridSize,islandMode,values,inputDirection,activeWord:activeGridWord?{num:activeGridWord.num,dir:activeGridWord.dir}:null,
    focus:focus?`${focus.dataset.r},${focus.dataset.c}`:null,
    reviewQueue,nextRoundQueue,reviewRound,reviewBusy,reviewInput:byId('rv-input').value
  }};
  try{localStorage.setItem(ROUND_KEY,JSON.stringify(snapshot));saveFailed=false;byId('save-status').textContent='已自动保存';}
  catch(e){saveFailed=true;byId('save-status').textContent='保存失败，请先导出记录并保留此页面';}
  document.querySelectorAll('.save-warning').forEach(el=>{el.textContent=saveFailed?'保存失败，请保留此页面并先导出记录。':'';});
}
function hidePanels(){closeTimePrompt();closeWordSound();['result','review','paused','ended'].forEach(id=>byId(id).style.display='none');}
function hideKeyboard(){if(document.activeElement instanceof HTMLElement)document.activeElement.blur();}
function startRound(words,reason='user'){
  clearTimeout(reviewTimer);reviewBusy=false;
  byId('end-title').textContent='这一轮收好了';
  byId('start-next').hidden=false;byId('start-next').textContent='开始新一轮';
  const unique=deduplicate(words.map(w=>({...w})));
  if(!unique.length){showEmpty();return;}
  roundState={id:`${Date.now()}-${Math.random().toString(36).slice(2)}`,original:unique,passed:[],
    phase:'test',testWords:[],reviewBatch:[],testCount:0,elapsed:0,paused:false,startedAt:Date.now()};
  // Freeze the baseline once. Re-tests and reloads must not count a recovered review twice.
  const known=new Set(poolCorrect.map(wordKey));
  roundState.initialMastered=unique.map(wordKey).filter(key=>known.has(key));
  roundState.initialFresh=unique.filter(w=>!known.has(wordKey(w))&&!w.weight&&!w.priorityNext).length;
  recordLearning('round_started',{words:unique.map(wordKey),reason,selection:unique.map(w=>({word:wordKey(w),reason:w.selectionReason||'provided_batch'}))});
  const selected=new Set(unique.map(wordKey));
  poolWrong.forEach(w=>w.sessionsSinceSeen=selected.has(wordKey(w))?0:(w.sessionsSinceSeen||0)+1);
  beginTest(unique);updateDashboard();saveSession();
}
function startNewGame(reason='user'){startRound(selectWords(),typeof reason==='string'?reason:'user');}
function beginTest(words){
  hidePanels();byId('game').style.display='flex';
  roundState.phase='test';roundState.paused=false;roundState.testWords=words.map(w=>({...w}));
  resetTestClock();
  sessionWords=roundState.testWords;pages=[];
  for(let i=0;i<sessionWords.length;i+=4)pages.push(sessionWords.slice(i,i+4));
  allCorrectList=[];allWrongList=[];currentPage=0;
  recordLearning('test_started',{words:words.map(wordKey),passedBefore:[...roundState.passed],testCount:roundState.testCount});
  showCurrentPage();updateRoundProgress();saveSession();
}
function showCurrentPage(){
  pageSubmitted=false;
  generateGrid(pages[currentPage]);renderPageNav();
  byId('btn-submit').textContent='提交';byId('btn-submit').disabled=false;
  byId('btn-skip').style.display=currentPage<pages.length-1?'inline':'none';
  recordLearning('page_shown',{words:pages[currentPage].map(wordKey),page:currentPage+1,pageCount:pages.length,layout:placedWords.map(w=>({word:wordKey(w),row:w.row,col:w.col,direction:w.dir,number:w.num})),inputDirection});
  saveSession();
}
function renderPageNav(){
  byId('page-nav').replaceChildren();
  pages.forEach((words,i)=>{
    const dot=document.createElement('span');dot.className='page-dot';
    if(i===currentPage)dot.classList.add('active');
    else if(i<currentPage)dot.classList.add(words.some(w=>allWrongList.some(x=>x.w===w.w))?'wrong':'done');
    byId('page-nav').append(dot);
  });
}
function recordTest(w,correct,answer='',reason='submitted'){
  const key=wordKey(w);
  const known=poolCorrect.find(x=>wordKey(x)===key);
  const obj=known||poolWrong.find(x=>wordKey(x)===key);
  if(!obj||roundState.passed.includes(key)||(known&&isGraduated(known)))return;
  const now=Date.now();
  const due=!!known&&isDue(known,roundState.startedAt);
  const first=roundState.testCount===0;
  const credit=!!(correct&&due&&first&&known.nextReview>0);
  // Unseen timeout pages remain in the batch. They are not evidence of forgetting.
  if(reason!=='timeout_unshown'){
    if(obj.priorityNext)obj.focusReview=true;
    if(correct){
      roundState.passed.push(key);
      poolWrong=poolWrong.filter(x=>wordKey(x)!==key);
      if(!known)poolCorrect.push(obj);
      if(!known||due)schedulePass(obj,credit,now);
    }else{
      if(known)obj.focusReview=true;
      poolCorrect=poolCorrect.filter(x=>wordKey(x)!==key);
      if(known)poolWrong.push(obj);
      obj.reviewPasses=0;obj.repetitions=0;obj.interval=1;
      obj.easeFactor=Math.max(1.3,(obj.easeFactor||2.5)-0.2);
      obj.weight=(obj.weight||0)+10;obj.lastFailedAt=now;obj.nextReview=now;
    }
  }
  recordLearning('word_result',{word:key,correct,answer,reason,passed:[...roundState.passed],
    remaining:remainingWords().map(wordKey),reviewCredit:credit,reviewPasses:reviewCount(obj),
    graduated:isGraduated(obj),focusReview:isFocus(obj),nextReview:obj.nextReview});
}
function submitPage(fromTimeout=false){
  if(pageSubmitted||roundState.phase!=='test'||roundState.paused||(!fromTimeout&&roundState.countdown?.expired))return;
  pageSubmitted=true;
  recordLearning('page_submitted',{page:currentPage+1,words:pages[currentPage].map(wordKey),reason:fromTimeout?'timeout':'submit'});
  pages[currentPage].forEach(w=>{
    const pw=placedWords.find(p=>p.w===w.w);let right=!!pw,answer='';
    if(pw)for(let i=0;i<pw.w.length;i++){
      const r=pw.row+(pw.dir==='down'?i:0),c=pw.col+(pw.dir==='across'?i:0);
      const input=document.querySelector(`#grid div[data-r='${r}'][data-c='${c}'] input`);
      answer+=input?.value||' ';
      if(!input||input.value.toLowerCase()!==pw.w[i].toLowerCase())right=false;
    }
    recordTest(w,right,answer,!pw?'not_placed':fromTimeout?'timeout':!answer.trim()?'blank':'submitted');(right?allCorrectList:allWrongList).push(w);
    if(pw)flashWord(pw,right?'correct-flash':'wrong-flash');
  });
  document.querySelectorAll('#grid input').forEach(inp=>inp.disabled=true);
  document.querySelectorAll('#grid .start-marker').forEach(marker=>marker.disabled=true);
  byId('btn-skip').style.display='none';
  byId('btn-submit').textContent=currentPage<pages.length-1?'下一页 →':'查看结果 →';
  updateDashboard();renderPageNav();updateRoundProgress();saveSession();
}
function skipPage(){if(roundState.countdown?.expired){syncLearningClock();return;}submitPage();currentPage++;if(currentPage<pages.length)showCurrentPage();else showFinalResults();}
function showRoundMix(){
  const box=byId('round-mix'),{original,initialMastered,initialFresh}=roundState;
  // Existing rounds from older versions have no verified baseline.
  box.hidden=!Array.isArray(initialMastered);
  if(box.hidden)return;
  const now=new Set(poolCorrect.map(wordKey)),before=new Set(initialMastered);
  const gained=original.filter(w=>!before.has(wordKey(w))&&now.has(wordKey(w))).length;
  const lost=initialMastered.filter(key=>!now.has(key)).length;
  const delta=gained-lost,change=delta>0?'净增':delta<0?'净减':'净变';
  const hard=original.length-before.size-initialFresh;
  box.textContent=`新词 ${initialFresh} · 待加强 ${hard} · 已掌握复习 ${before.size}\n已掌握：转入 ${gained} · 退回 ${lost} · ${change} ${Math.abs(delta)}`;
}
function showFinalResults(){
  roundState.phase='result';hideKeyboard();hidePanels();byId('game').style.display='none';
  const remaining=remainingWords();
  recordLearning('test_completed',{words:roundState.testWords.map(wordKey),passed:[...roundState.passed],remaining:remaining.map(wordKey),canFinish:canFinish()});
  byId('result').style.display='flex';
  byId('r-icon').textContent=canFinish()?'🎉':'🌱';
  byId('r-title').textContent=remaining.length?(canFinish()?'本轮完成，继续由你决定':'找到漏洞，一起再试试'):'这轮全部通过！';
  byId('r-correct').textContent=roundState.passed.length;byId('r-wrong').textContent=remaining.length;
  byId('r-time').textContent=fmt(roundState.elapsed);
  byId('r-list').style.display=remaining.length?'block':'none';
  byId('r-list').replaceChildren();
  showRoundMix();
  byId('round-graduated').textContent=`本轮毕业 ${roundState.graduates?.length||0} · 累计毕业 ${progressCounts().graduated} 词`;
  remaining.forEach(w=>byId('r-list').append(renderWrongWordSound(w)));
  const passedSounds=byId('passed-sounds');
  passedSounds.open=false;passedSounds.hidden=!roundState.passed.length;
  passedSounds.querySelector('div').replaceChildren(...roundState.original
    .filter(w=>roundState.passed.includes(wordKey(w))).map(w=>renderWrongWordSound(w,true)));
  byId('r-btn').style.display=remaining.length?'block':'none';
  byId('r-btn').textContent=canFinish()?`再练这 ${remaining.length} 个词`:(roundState.testCount?'继续巩固':'开始复习');
  byId('end-btn').style.display=canFinish()?'block':'none';
  updateRoundProgress();saveSession();
}
function onResultNext(){if(remainingWords().length)startReview(remainingWords());}
function startReview(list){
  clearTimeout(reviewTimer);reviewBusy=false;
  hidePanels();byId('game').style.display='none';byId('review').style.display='flex';
  roundState.phase='review';roundState.reviewBatch=list.map(w=>({w:w.w,c:w.c}));
  reviewQueue=roundState.reviewBatch.map(w=>({...w}));nextRoundQueue=[];reviewRound=1;
  recordLearning('practice_started',{words:roundState.reviewBatch.map(wordKey),passedBefore:[...roundState.passed]});
  recordLearning('practice_pass_started',{pass:reviewRound,words:reviewQueue.map(wordKey)});
  showReviewCard();updateRoundProgress();saveSession();
}
for(const [id,rate] of [['listen-normal',.9],['listen-slow',.65]]){
  const button=byId(id);
  button.addEventListener('mousedown',event=>event.preventDefault());
  button.onclick=()=>{
    if(roundState?.phase!=='review'||roundState.paused||reviewBusy||!reviewQueue.length)return;
    playWordSound(reviewQueue[0].w,rate,byId('listen-status'));
    byId('rv-input').focus({preventScroll:true});
  };
}
function showReviewCard(){
  stopWordSound();
  byId('listen-normal').disabled=byId('listen-slow').disabled=false;
  reviewBusy=false;
  if(!reviewQueue.length){endReviewRound();return;}
  const w=reviewQueue[0];byId('rv-round').textContent=reviewRound;
  byId('rv-badge').textContent=`本批 ${roundState.reviewBatch.length} 词 · 此遍还剩 ${reviewQueue.length} 词`;
  byId('rv-cn').textContent=w.c||'—';byId('rv-input').value='';byId('rv-input').disabled=false;
  byId('rv-fb').textContent='';byId('review-confirm').disabled=false;
  if(!roundState.paused)byId('rv-input').focus();saveSession();
}
function checkReview(){
  if(reviewBusy||roundState.phase!=='review'||roundState.paused||!reviewQueue.length)return;
  stopWordSound();
  byId('listen-normal').disabled=byId('listen-slow').disabled=true;
  reviewBusy=true;const w=reviewQueue.shift();
  const correct=byId('rv-input').value.toLowerCase().trim()===w.w.toLowerCase();
  recordLearning('practice_answer',{word:wordKey(w),answer:byId('rv-input').value,correct,pass:reviewRound,passed:[...roundState.passed]});
  if(!correct&&!nextRoundQueue.some(x=>x.w===w.w))nextRoundQueue.push(w);
  byId('rv-fb').textContent=correct?'✓ 正确！':`✗ 答案: ${w.w}`;
  byId('rv-input').disabled=true;byId('review-confirm').disabled=true;
  saveSession();
  reviewTimer=setTimeout(()=>showReviewCard(),correct?650:1800);
}
function endReviewRound(){
  if(!nextRoundQueue.length||reviewRound>=3){finishReview();return;}
  reviewRound++;reviewQueue=[...nextRoundQueue];nextRoundQueue=[];
  recordLearning('practice_pass_started',{pass:reviewRound,words:reviewQueue.map(wordKey)});showReviewCard();
}
function finishReview(){
  clearTimeout(reviewTimer);reviewBusy=false;
  recordLearning('practice_completed',{words:roundState.reviewBatch.map(wordKey),passes:reviewRound});
  roundState.testCount++;beginTest(roundState.reviewBatch);
}
function pauseRound(){
  syncLearningClock(false);closeTimePrompt();closeWordSound();
  if(!roundState||roundState.phase==='ended')return;
  roundState.paused=true;clearTimeout(reviewTimer);recordLearning('round_paused',{passed:[...roundState.passed]});
  // Feedback has already advanced the queue; never score it a second time.
  if(reviewBusy)showReviewCard();
  roundState.paused=true;
  hideKeyboard();byId('paused').style.display='flex';
  byId('pause-summary').textContent=`已通过 ${roundState.passed.length}/${roundState.original.length}，还有 ${remainingWords().length} 个待加强。`;
  byId('pause-end-btn').style.display=canFinish()?'block':'none';saveSession();
  byId('resume-btn').focus();
}
function resumeRound(){
  roundState.paused=false;resetClockReference();byId('paused').style.display='none';
  recordLearning('round_resumed',{passed:[...roundState.passed]});
  if(roundState.phase==='review')byId('rv-input').focus();saveSession();
}
function showEndProgress(){
  const s=progressCounts();
  byId('end-progress').textContent=`已接触 ${s.seen} / ${s.total} · 已毕业 ${s.graduated} / ${s.total}`;
}
function endRound(){
  if(!roundState||!canFinish())return;
  clearTimeout(reviewTimer);reviewBusy=false;
  remainingWords().forEach(w=>{const obj=poolWrong.find(x=>wordKey(x)===wordKey(w))||poolCorrect.find(x=>wordKey(x)===wordKey(w));if(obj){obj.priorityNext=true;obj.focusReview=true;obj.nextReview=Date.now();}});
  roundState.phase='ended';roundState.paused=false;
  recordLearning('round_ended',{passed:[...roundState.passed],remaining:remainingWords().map(wordKey)});
  hideKeyboard();hidePanels();byId('game').style.display='none';byId('ended').style.display='flex';
  byId('end-summary').textContent=`本轮通过 ${roundState.passed.length} 个词。${remainingWords().length?'剩余 '+remainingWords().length+' 个已安排优先复习。':'下次按到期时间复习。'}`;
  updateDashboard();saveSession();
  if(finishMessage())showEmpty();else showEndProgress();
}
function showEmpty(){
  hidePanels();byId('game').style.display='none';byId('ended').style.display='flex';
  const s=progressCounts(),done=s.total>0&&s.graduated===s.total;
  byId('end-title').textContent=done?'整本词表已完成':'这一轮收好了';
  byId('end-summary').textContent=finishMessage();
  showEndProgress();
  byId('start-next').hidden=done;
  byId('start-next').textContent='检查到期复习';
}
function restoreSession(){
  let snapshot;
  try{const raw=localStorage.getItem(ROUND_KEY);if(!raw)return false;snapshot=JSON.parse(raw);
    if(snapshot.schema!==1||!Array.isArray(snapshot.round?.original)||!Array.isArray(snapshot.round?.passed)||!snapshot.view||!Array.isArray(snapshot.poolWrong)||!Array.isArray(snapshot.poolCorrect))throw Error('invalid snapshot');
  }catch(e){storageFailed=true;byId('save-status').textContent='上次现场无法读取，已保留原数据；请先导出记录。';return false;}
  const generation=currentStorageGeneration();
  if(generation!=='initial'&&snapshot.generation!==generation)return false;
  restoring=true;
  roundState=snapshot.round;resetClockReference();poolWrong=snapshot.poolWrong.map(ensureSm2Fields);poolCorrect=snapshot.poolCorrect.map(ensureSm2Fields);
  FocusRestore.apply(poolCorrect);
  const v=snapshot.view;
  sessionWords=v.sessionWords;pages=v.pages;currentPage=v.currentPage;allCorrectList=v.allCorrectList;allWrongList=v.allWrongList;pageSubmitted=v.pageSubmitted;
  reviewQueue=v.reviewQueue;nextRoundQueue=v.nextRoundQueue;reviewRound=v.reviewRound;
  updateDashboard();
  if(roundState.phase==='ended'){restoring=false;return false;}
  hidePanels();
  if(roundState.phase==='test'){
    byId('game').style.display='flex';placedWords=v.placedWords;
    // V7.7.6 stored a shared number. Resolve both references by the old
    // (number, direction) pair before numbering the saved clue list.
    const savedWord=ref=>placedWords.find(w=>w.num===ref?.num&&w.dir===ref?.dir);
    const selected=savedWord(v.activeWord),resume=savedWord(roundState.countdown?.resumeWord);
    placedWords.forEach((word,i)=>word.num=i+1);
    if(resume)roundState.countdown.resumeWord.num=resume.num;
    if(v.islandMode)renderIslands(placedWords);
    else{const grid=Array.from({length:v.gridSize},()=>Array(v.gridSize).fill(null));placedWords.forEach(w=>placeWord(grid,w));renderBoard(grid,v.gridSize);}
    document.querySelectorAll('#grid input').forEach(el=>{el.value=v.values[`${el.parentElement.dataset.r},${el.parentElement.dataset.c}`]||'';el.disabled=pageSubmitted;});
    document.querySelectorAll('#grid .start-marker').forEach(marker=>marker.disabled=pageSubmitted);
    inputDirection=v.inputDirection;activeGridWord=selected||null;renderPageNav();
    if(selected&&!pageSubmitted)highlightWord(selected.row,selected.col);
    byId('btn-submit').textContent=pageSubmitted?(currentPage<pages.length-1?'下一页 →':'查看结果 →'):'提交';
    byId('btn-skip').style.display=!pageSubmitted&&currentPage<pages.length-1?'inline':'none';
  }else if(roundState.phase==='review'){
    byId('game').style.display='none';byId('review').style.display='flex';showReviewCard();
    if(!v.reviewBusy&&roundState.phase==='review')byId('rv-input').value=v.reviewInput||'';
  }else if(roundState.phase==='result')showFinalResults();
  restoring=false;updateRoundProgress();
  recordLearning('round_restored',{passed:[...roundState.passed],phase:roundState.phase,coverage:roundState.historyCoverage||'partial',savedFocus:v.focus,savedValues:v.values,inputDirection:v.inputDirection,layout:placedWords.map(w=>({word:wordKey(w),row:w.row,col:w.col,direction:w.dir,number:w.num}))});
  if(roundState.paused)pauseRound();else saveSession();return true;
}
function flashWord(w,cls){
  for(let i=0;i<w.w.length;i++){
    const r=w.row+(w.dir==='down'?i:0),c=w.col+(w.dir==='across'?i:0);
    const el=document.querySelector(`#grid div[data-r='${r}'][data-c='${c}']`);
    if(el){el.classList.add(cls);setTimeout(()=>el.classList.remove(cls),1200);}
  }
}
byId('btn-submit').addEventListener('click',()=>{
  if(roundState.countdown?.expired&&!pageSubmitted){syncLearningClock();return;}
  if(!pageSubmitted)submitPage();else{currentPage++;if(currentPage<pages.length)showCurrentPage();else showFinalResults();}
});
byId('btn-skip').addEventListener('click',skipPage);
byId('end-export').addEventListener('click',exportData);
byId('rv-input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();checkReview();}});
document.addEventListener('input',saveSession);
document.addEventListener('keyup',saveSession);
window.addEventListener('pagehide',saveSession);
document.addEventListener('visibilitychange',saveSession);
setInterval(()=>{syncLearningClock();saveSession();},1000);
// Keep overlays inside the visual viewport when a soft keyboard is open.
function fitViewport(){
  const v=window.visualViewport;
  document.documentElement.style.setProperty('--view-height',`${v?v.height:innerHeight}px`);
  document.documentElement.style.setProperty('--view-top',`${v?v.offsetTop:0}px`);
}
window.visualViewport?.addEventListener('resize',fitViewport);window.visualViewport?.addEventListener('scroll',fitViewport);fitViewport();
document.querySelectorAll('.result-card,.review-card').forEach(card=>{const warning=document.createElement('p');warning.className='save-warning';warning.setAttribute('role','alert');card.prepend(warning);});
initializeUnifiedApplication(()=>{
try{loadData();updateDashboard();if(!restoreSession()&&!storageFailed)startNewGame('startup');}
catch(e){storageFailed=true;byId('save-status').textContent='学习记录暂时无法读取，已停止初始化；请保留页面和原数据。';}
if(storageFailed){byId('end-export').hidden=true;byId('game').style.display='none';byId('ended').style.display='flex';byId('end-summary').textContent='存档暂时无法读取。请先在设置中导出记录，原存档未被覆盖。';byId('start-next').disabled=true;}
if(storageFailed)showTransferRecoveryActions();

});
