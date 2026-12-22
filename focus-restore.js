// A one-time compatibility fix for an approved legacy history. Only a single
// digest is shipped. The random end-event ID and the words stay on this device.
const FocusRestore=(()=>{
  const seal='95278ecbcebcc135a733e0b7ea39dc424ee4a60630d6c9ed66122c7828c13ddc';
  const cacheKey='wp_trial_v741:history:focus_restore';
  const key=w=>w.trim().toLowerCase();
  let approved=null;
  async function matches(anchor,words){
    if(!anchor||!Array.isArray(words)||!words.length)return false;
    const payload=new TextEncoder().encode([anchor,...words].join('\n'));
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',payload));
    return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')===seal;
  }

  // Read in sequence order. Stop at the verified end of the original history,
  // even if this browser has since completed more rounds.
  async function find(db,generation){
    const pending=new Map(),flagged=new Set(),passed=new Set();
    let after=0;
    for(;;){
      const rows=await new Promise((resolve,reject)=>{
        const tx=db.transaction('events','readonly');
        const req=tx.objectStore('events').getAll(IDBKeyRange.lowerBound(after,true),512);
        tx.oncomplete=()=>resolve(req.result);
        tx.onabort=()=>reject(tx.error);
      });
      for(const e of rows){
        if(e.generation!==generation||!['V7.7','V7.7.1','V7.7.2'].includes(e.version))continue;
        const {type,roundId,data}=e;
        if(type==='round_started'){
          const due=new Set();
          for(const item of data.selection||[]){
            if(item.reason==='due_quota'||item.reason==='due_fill')due.add(key(item.word));
          }
          pending.set(roundId,due);
        }else if(type==='word_result'&&e.batchId===roundId+':test:0'&&data.correct===false&&
          data.reason!=='timeout_unshown'&&pending.get(roundId)?.has(key(data.word))){
          flagged.add(key(data.word));
        }else if(type==='round_ended'){
          pending.delete(roundId);
          for(const w of data.passed||[])passed.add(key(w));
          for(const w of data.remaining||[]){flagged.add(key(w));passed.delete(key(w));}
          const words=[...flagged].filter(w=>passed.has(w)).sort();
          if(await matches(e.id,words))return {generation,anchor:e.id,words};
        }
      }
      // The approved legacy prefix precedes records made by the new scheduler.
      if(rows.length<512||rows.some(e=>e.generation===generation&&
        ['V7.7.4','V7.7.5','V7.7.6','V7.7.7'].includes(e.version)))return null;
      after=rows[rows.length-1].seq;
    }
  }
  async function prepare(openDB){
    approved=null;
    try{
      const generation=currentStorageGeneration();
      // A transfer starts a different history generation and already carries
      // its own flags. Do not defer restoring that newly imported pool.
      if(generation.startsWith('transfer-'))return;
      const existing=localStorage.getItem('wp_trial_v741:wp_correct');
      if(!existing||existing==='[]'||!globalThis.crypto?.subtle)return;
      let receipt;
      try{receipt=JSON.parse(localStorage.getItem(cacheKey));}catch{}
      if(receipt?.generation!==generation||!await matches(receipt.anchor,receipt.words)){
        receipt=await find(await openDB(),generation);
        if(!receipt||generation!==currentStorageGeneration())return;
        // This cache is optional. Failure to cache only costs a later rescan.
        try{localStorage.setItem(cacheKey,JSON.stringify(receipt));}catch{}
      }
      if(generation===currentStorageGeneration())approved={generation,words:new Set(receipt.words)};
    }catch{
      // Missing or temporarily unreadable history cannot justify a change.
      // Normal study and history recovery remain available. Retry on next open.
    }
  }
  function apply(pool){
    if(!approved||approved.generation!==storageGeneration)return;
    for(const item of pool){
      if(approved.words.has(wordKey(item))&&!isGraduated(item)&&!isFocus(item))item.focusReview=true;
    }
  }
  function clear(){approved=null;localStorage.removeItem(cacheKey);}
  return {prepare,apply,clear};
})();
