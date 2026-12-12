import {departments, model} from './model.mjs';

export const searchDays = 3;
const dayMs = 86400000;
const compareId = (a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function shiftDate(value, n) {
  return new Date(Date.parse(value+'T00:00:00Z') + n*dayMs).toISOString().slice(0,10);
}

export function dates(start, end) {
  for (const value of [start,end]) {
    if (typeof value !== 'string' || !/^(20\d\d)-\d\d-\d\d$/.test(value) ||
        !Number.isFinite(Date.parse(value+'T00:00:00Z')) || shiftDate(value,0)!==value) {
      throw new Error('Choose valid pickup and return dates between 2000 and 2099.');
    }
  }
  if (start >= end) throw new Error('Return must be later than pickup.');
  if ((Date.parse(end)-Date.parse(start))/dayMs > 31) throw new Error('A loan can span up to 31 days.');
  return {start,end};
}

export const conflicts = (loans,itemId,start,end) =>
  loans.some(loan=>loan.itemId===itemId && loan.start < end && start < loan.end);

function event(plan,kind,name,detail) {
  plan.events.push({seq:plan.events.length+1,kind,name,detail});
}

function propose(plan, desk) {
  if (plan.department==='outside') {
    plan.state='outside';
    plan.message='This desk lends sound, photography and projection equipment.';
    return;
  }
  const candidates=desk.items.filter(item=>item.department===plan.department).sort(compareId);
  event(plan,'tool','find_items',candidates.length+' item(s) in '+departments[plan.department]+'.');
  const requested=plan.requested;
  const available=window=>candidates.filter(item=>!conflicts(desk.loans,item.id,window.start,window.end));
  const exact=available(requested);
  event(plan,'tool','check_window',exact.length+' of '+candidates.length+' free from '+requested.start+' to '+requested.end+'.');
  let item=exact[0], chosen=requested, offset=0;
  if (!item && candidates.length && plan.strategy==='planner') {
    for (let days=1;days<=searchDays;days++) {
      const alternative={start:shiftDate(requested.start,days),end:shiftDate(requested.end,days)};
      if(alternative.end>'2099-12-31')break;
      const match=available(alternative)[0];
      if (match) {item=match;chosen=alternative;offset=days;break;}
    }
    event(plan,'tool','find_later_window',item?'Found a window '+offset+' day(s) later.':'No window within '+searchDays+' later pickup days.');
  }
  if (!item) {
    plan.state='unavailable';plan.proposal=null;
    plan.message=plan.strategy==='planner'?'No matching equipment is free for that duration within the search window.':'No item is available for the requested dates.';
    return;
  }
  plan.proposal={itemId:item.id,name:item.name,detail:item.detail,...chosen,offset};
  plan.state='proposal';
  plan.message=offset?'The requested dates are full. Review the later pickup and return before making a hold.':'An item is available. Review the proposal before making a hold.';
}

export function startPlan(desk, input, id, strategy='planner') {
  const request=typeof input.request==='string'?input.request.trim():'';
  if (!request || request.length>360) throw new Error('Describe what you need in 1–360 characters.');
  if (!['planner','one-shot'].includes(strategy)) throw new Error('Unknown planning strategy.');
  const requested=dates(input.start,input.end);
  const decision=model.classify(request);
  const plan={id,revision:1,strategy,request,requested,decision,department:null,state:'',proposal:null,message:'',events:[],conflicts:0};
  event(plan,'model','classify_intent',decision.scores.slice(0,2).map(x=>departments[x.label]+' '+(100*x.score).toFixed(1)+'%').join(' · '));
  if (strategy==='planner' && decision.ask) {
    plan.state='clarify';
    plan.message='What do you want to make or show? Your answer selects the inventory to search.';
    return plan;
  }
  plan.department=decision.label;
  propose(plan,desk);
  return plan;
}

export function matchesRequest(plan, input) {
  return typeof input.request === 'string' && input.request.trim() === plan.request &&
    input.start === plan.requested.start && input.end === plan.requested.end;
}

export function answerPlan(previous, choice, desk) {
  if (previous.state!=='clarify') return previous;
  if (!Object.hasOwn(departments,choice)) throw new Error('Choose one of the listed outcomes.');
  const plan=structuredClone(previous);
  plan.revision++;
  plan.department=choice;
  event(plan,'person','clarify_intent','The borrower selected '+departments[choice]+'.');
  propose(plan,desk);
  return plan;
}

export function confirmPlan(previous,desk) {
  if (previous.state!=='proposal') return {plan:previous};
  const plan=structuredClone(previous);
  const p=plan.proposal;
  plan.revision++;
  const item=desk.items.find(i=>i.id===p.itemId && i.department===plan.department);
  if (!item || item.name !== p.name || item.detail !== p.detail ||
      conflicts(desk.loans,p.itemId,p.start,p.end)) {
    plan.proposal=null;plan.conflicts++;
    event(plan,'tool','recheck_and_hold',p.itemId+' changed before the hold could be written.');
    if (plan.strategy==='one-shot' || plan.conflicts>=3) {
      plan.state='changed';plan.message='The proposed item changed. Start a new search.';
    } else {
      propose(plan,desk);
      if (plan.state==='proposal') plan.message=p.itemId+' changed before confirmation. Review the new item or dates.';
    }
    return {plan};
  }
  const loan={id:'hold-'+plan.id,itemId:p.itemId,start:p.start,end:p.end,kind:'hold'};
  event(plan,'tool','recheck_and_hold','Placed one hold on '+p.itemId+' after checking its dates again.');
  plan.state='held'; plan.message='The hold is saved in this browser’s library calendar.';
  return {plan,loan};
}

export function releasePlan(previous) {
  if(previous.state!=='held') return previous;
  const plan=structuredClone(previous);plan.revision++;plan.state='released';
  plan.message='This hold was released. Start a new request to check current availability.';
  event(plan,'tool','release_hold','Released '+plan.proposal.itemId+' from this request.');
  return plan;
}
