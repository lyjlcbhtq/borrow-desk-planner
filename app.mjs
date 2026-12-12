import {examples,sampleWindow} from './inventory.mjs';
import {matchesRequest} from './planner.mjs';
import {departments,model} from './model.mjs';
import {openDesk,inventory,create,change,getPlan,recordDeskLoan,releaseDeskLoan} from './store.mjs';

const el=id=>document.getElementById(id);
const node=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const readable=value=>dateFormat.format(new Date(value+'T00:00:00Z'));
const span=(a,b)=>readable(a)+' → '+readable(b);
const planKey='borrow-desk-planner-active';
const choiceNames={audio:'Record sound',camera:'Take still photographs',projection:'Project on a screen',outside:'Something else'};
const stageNames={
  clarify:['Clarification needed','Which outcome do you need?',1],
  proposal:['Available to review','Review the proposed loan',2],
  held:['Hold recorded','Your equipment is on hold',3],
  released:['Hold released','This reservation has ended',3],
  unavailable:['No available window','No match for this loan window',2],
  outside:['Outside the catalog','This desk cannot supply that item',1],
  changed:['Availability changed','Please start a new request',2]
};
let db,plan,desk,formBusy=false,deskAutofill='',channel;
function formInput(){return {request:el('request').value,start:el('start').value,end:el('end').value};}
function fillRequest(input){
  el('request').value=input.request;el('start').value=input.start;el('end').value=input.end;
  el('example').value=examples.find(x=>x.request===input.request && x.start===input.start && x.end===input.end)?.id||'custom';
}
function button(label,callback,primary=false){
  const n=node('button',label,primary?'primary':'');n.type='button';n.addEventListener('click',callback);return n;
}
function remember(id){try{sessionStorage.setItem(planKey,id);}catch{/* The durable hold still lives in IndexedDB. */}}
function remembered(){try{return sessionStorage.getItem(planKey);}catch{return null;}}
function checkDraft(){
  if (!plan) return;
  const changed = !matchesRequest(plan,formInput());
  if (changed !== el('execution').hidden) showPlan();
}
function showPlan(){
  const changed = !matchesRequest(plan,formInput());
  el('execution').hidden = changed;
  if (changed) {
    el('state-label').textContent='Request changed';
    el('outcome').textContent='Check the updated request';
    el('detail').textContent='Choose Start request to check the new details. Existing holds are still listed in Desk calendar.';
    el('revision').textContent='';
    for(let i=1;i<=3;i++)el('stage'+i).removeAttribute('aria-current');
    el('proposal').replaceChildren();
    el('choices').replaceChildren();
    return;
  }
  const s=stageNames[plan.state];
  el('state-label').textContent=plan.conflicts && plan.state==='proposal'?'Conflict recovered':s[0];
  el('outcome').textContent=plan.conflicts && plan.state==='proposal'?'Review the replacement':s[1];
  el('detail').textContent=plan.message;el('revision').textContent='Revision '+plan.revision;
  for(let i=1;i<=3;i++){const stage=el('stage'+i);if(i===s[2])stage.setAttribute('aria-current','step');else stage.removeAttribute('aria-current');}
  const proposal=el('proposal'),actions=el('choices');proposal.replaceChildren();actions.replaceChildren();
  const p=plan.proposal;
  if(p && ['proposal','held','released'].includes(plan.state)){
    const box=node('div','','proposal');box.append(node('strong',p.itemId+' · '+p.name),node('span',p.detail),node('span',span(p.start,p.end)+(p.offset?' · '+p.offset+' day'+(p.offset===1?'':'s')+' later':'')));proposal.append(box);
    const key=plan.id+' '+p.itemId+' '+p.start+' '+p.end;
    if(key!==deskAutofill){el('desk-item').value=p.itemId;el('desk-start').value=p.start;el('desk-end').value=p.end;deskAutofill=key;}
  }
  if(plan.state==='clarify')for(const [key,label] of Object.entries(choiceNames))actions.append(button(label,()=>transition('answer',key)));
  if(plan.state==='proposal')actions.append(button('Confirm library hold',()=>transition('confirm'),true));
  if(plan.state==='held')actions.append(button('Release this hold',()=>transition('release')));
  el('event-count').textContent=plan.events.length+' event'+(plan.events.length===1?'':'s');
  const rows=plan.events.map(e=>{const row=node('li','');row.append(node('span',e.kind.toUpperCase(),'event-kind'),node('span',e.name,'event-name'),node('span',e.detail));return row;});
  el('events').replaceChildren(...rows);
  const scores=plan.decision.scores.slice(0,2).map(r=>departments[r.label]+' '+(r.score*100).toFixed(1)+'%').join(', ');
  el('model-note').textContent='Multinomial naive Bayes fitted locally on '+model.trainingSize+' original English examples and '+model.vocabularySize+' known words. Top scores: '+scores+'. The planner asks when the top score is below 72%, its lead is under 34 percentage points, or it recognizes no words. These scores describe how the local model ranks the four outcomes.';
}
async function refreshCalendar(){
  desk=await inventory(db);
  if(!el('desk-item').options.length)for(const item of desk.items){const opt=node('option',item.id+' · '+item.name);opt.value=item.id;el('desk-item').append(opt);}
  const rows=desk.loans.sort((a,b)=>a.start.localeCompare(b.start)||a.itemId.localeCompare(b.itemId)).map(loan=>{
    const item=desk.items.find(x=>x.id===loan.itemId);
    const kind={catalog:'Opening calendar',hold:'Planner hold',desk:'Desk loan'}[loan.kind];
    const row=node('div','','loan');row.append(node('span',loan.itemId+' · '+item.name+' / '+span(loan.start,loan.end)+' / '+kind));
    if(loan.kind==='hold')row.append(button('Open hold '+loan.itemId,()=>work(async()=>{
      const saved=await getPlan(db,loan.id.slice('hold-'.length));
      if(!saved)throw new Error('This hold no longer exists.');
      plan=saved;remember(plan.id);fillRequest({request:plan.request,...plan.requested});showPlan();
      el('decision-heading').scrollIntoView({block:'center'});
    })));
    if(loan.kind==='desk')row.append(button('Return '+loan.itemId,()=>work(async()=>{await releaseDeskLoan(db,loan.id);el('desk-status').textContent=loan.itemId+' returned from its desk loan.';await refreshCalendar();broadcast();})));
    el('loans').setAttribute('aria-label','Local loan calendar');return row;
  });
  el('loans').replaceChildren(...rows);
}
function broadcast(){channel?.postMessage('inventory changed');}
function updateDisabled(){for(const b of document.querySelectorAll('button'))b.disabled=!db||formBusy;}
async function work(fn){
  if(!db||formBusy)return;
  formBusy=true;updateDisabled();el('alert').textContent='';
  try{await fn();}catch(error){el('alert').textContent=error.message||'The local calendar is unavailable.';}
  finally{formBusy=false;updateDisabled();}
}
function transition(action,choice){return work(async()=>{
  if(!matchesRequest(plan,formInput())){showPlan();return;}
  plan=await change(db,{id:plan.id,revision:plan.revision,action,choice});showPlan();broadcast();await refreshCalendar();
});}
el('request-form').addEventListener('submit',e=>{e.preventDefault();void work(async()=>{
  plan=await create(db,formInput());remember(plan.id);showPlan();el('desk-status').textContent='';await refreshCalendar();
});});
for(const example of examples){const option=node('option',example.title);option.value=example.id;el('example').append(option);}
const custom=node('option','Custom request');custom.value='custom';el('example').append(custom);
el('example').addEventListener('change',()=>{const x=examples.find(e=>e.id===el('example').value);if(x)fillRequest(x);checkDraft();});
for(const id of ['request','start','end'])el(id).addEventListener('input',()=>{el('example').value='custom';checkDraft();});
el('desk-form').addEventListener('submit',e=>{e.preventDefault();void work(async()=>{
  const loan=await recordDeskLoan(db,{itemId:el('desk-item').value,start:el('desk-start').value,end:el('desk-end').value});
  el('desk-status').textContent='Recorded a separate desk loan for '+loan.itemId+'.';await refreshCalendar();broadcast();
});});
document.querySelector('.calendar-link').addEventListener('click',()=>{el('operations').open=true;});
async function init(){
  updateDisabled();fillRequest(examples[0]);el('desk-start').value=sampleWindow.start;el('desk-end').value=sampleWindow.end;
  try{
    db=await openDesk();await refreshCalendar();
    const last=remembered();plan=(last && await getPlan(db,last))||await create(db,formInput());
    remember(plan.id);fillRequest({request:plan.request,...plan.requested});showPlan();updateDisabled();
    if('BroadcastChannel' in globalThis){
      channel=new BroadcastChannel('borrow-desk-planner-calendar');channel.onmessage=async()=>{
        try{await refreshCalendar();const latest=await getPlan(db,plan.id);if(latest?.id===plan.id && latest.revision>plan.revision){plan=latest;showPlan();}}catch(error){el('alert').textContent=error.message;}
      };
    }
  } catch(error) {db=null;updateDisabled();el('alert').textContent='This desk needs browser storage. '+(error.message||'Open a browser that supports IndexedDB.');el('outcome').textContent='Local calendar unavailable';}
}
void init();
