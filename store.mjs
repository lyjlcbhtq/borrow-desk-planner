import {items,initialLoans} from './inventory.mjs';
import {answerPlan,confirmPlan,conflicts,dates,releasePlan,startPlan} from './planner.mjs';

const idbRequest=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
const listen=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('The inventory transaction was interrupted.'));tx.onerror=()=>reject(tx.error);});

export function openDesk(name='borrow-desk-planner-v1') {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      const stock=db.createObjectStore('items',{keyPath:'id'});
      const loans=db.createObjectStore('loans',{keyPath:'id'});
      db.createObjectStore('plans',{keyPath:'id'});
      for(const item of items) stock.put(item);
      for(const loan of initialLoans) loans.put(loan);
    };
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();resolve(db);};
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Close other Borrow Desk tabs and reopen this page.'));
  });
}

export async function inventory(db) {
  const tx=db.transaction(['items','loans'],'readonly');
  const [stock,loans]=await Promise.all(['items','loans'].map(s=>idbRequest(tx.objectStore(s).getAll())));
  return {items:stock,loans};
}

export async function getPlan(db,id) {
  return idbRequest(db.transaction('plans').objectStore('plans').get(id));
}

export async function create(db,input) {
  const data=await inventory(db);
  const plan=startPlan(data,input,crypto.randomUUID());
  const tx=db.transaction('plans','readwrite'),complete=listen(tx);
  tx.objectStore('plans').add(plan);
  await complete;
  return plan;
}

// All decision reads, overlap checks and writes for a confirmation share one read-write transaction.
// IndexedDB serializes competing writers, including requests from other tabs of the same origin.
export async function change(db,{id,revision,action,choice}) {
  const tx=db.transaction(['plans','items','loans'],'readwrite'),complete=listen(tx);
  try {
    const plans=tx.objectStore('plans'),loans=tx.objectStore('loans');
    const [prior,stock,calendar]=await Promise.all([idbRequest(plans.get(id)),idbRequest(tx.objectStore('items').getAll()),idbRequest(loans.getAll())]);
    if(!prior) throw new Error('Saved request unavailable. Start a new one.');
    if(prior.revision!==revision) {await complete;return prior;}
    const desk={items:stock,loans:calendar};
    let next=prior;
    if(action==='answer') next=answerPlan(prior,choice,desk);
    else if(action==='confirm') {
      const outcome=confirmPlan(prior,desk);next=outcome.plan;
      if(outcome.loan) loans.add(outcome.loan);
    } else if(action==='release') {
      next=releasePlan(prior);
      if(next!==prior) loans.delete('hold-'+id);
    } else throw new Error('Unknown desk action.');
    if(next!==prior) plans.put(next);
    await complete;return next;
  } catch(error) {
    try {tx.abort();}catch{/* Already completed or aborted. */}
    await complete.catch(()=>{});throw error;
  }
}

export async function recordDeskLoan(db,input) {
  const window=dates(input.start,input.end);
  const tx=db.transaction(['items','loans'],'readwrite'),complete=listen(tx);
  try {
    const loans=tx.objectStore('loans');
    const [item,all]=await Promise.all([idbRequest(tx.objectStore('items').get(input.itemId)),idbRequest(loans.getAll())]);
    if(!item) throw new Error('Select an item from the catalog.');
    if(conflicts(all,item.id,window.start,window.end)) throw new Error('This item is already out for part of this window.');
    const loan={id:'desk-'+crypto.randomUUID(),itemId:item.id,...window,kind:'desk'};
    loans.add(loan);await complete;return loan;
  } catch(error){ try{tx.abort();}catch{/* Already finished. */}await complete.catch(()=>{});throw error; }
}

export async function releaseDeskLoan(db,id) {
  const tx=db.transaction('loans','readwrite'),complete=listen(tx),loans=tx.objectStore('loans');
  const loan=await idbRequest(loans.get(id));
  if(loan?.kind==='desk')loans.delete(id);
  await complete;
}
