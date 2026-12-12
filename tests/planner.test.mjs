import test from 'node:test';
import assert from 'node:assert/strict';
import {items,initialLoans,sampleWindow,examples} from '../inventory.mjs';
import {fit,model} from '../model.mjs';
import {answerPlan,confirmPlan,conflicts,dates,matchesRequest,releasePlan,startPlan} from '../planner.mjs';
import {evaluate} from '../evaluate.mjs';
const desk=()=>({items:structuredClone(items),loans:structuredClone(initialLoans)});
const input=request=>({request,...sampleWindow});

test('the fitted model learns token counts from supplied training data',()=>{
  assert.equal(fit({left:['blue ribbon blue'],right:['amber cord']}).classify('blue').label,'left');
  assert.equal(fit({left:['amber cord'],right:['blue ribbon blue']}).classify('blue').label,'right');
});
test('balanced or unknown words request clarification; scores sum to one',()=>{
  for(const request of ['zqxvbq',examples[0].request]) {
    const d=model.classify(request);assert.equal(d.ask,true);assert.ok(Math.abs(d.scores.reduce((a,b)=>a+b.score,0)-1)<1e-10);
  }
});
test('date validation catches rollover, inverted, oversized and impossible dates',()=>{
  for(const [a,b] of [['2027-02-29','2027-03-02'],['2027-01-03','2027-01-03'],['2027-01-10','2027-01-01'],['2027-01-01','2027-02-02'],['1999-01-01','2001-01-01'],['bad','2027-01-01']])assert.throws(()=>dates(a,b));
  assert.deepEqual(dates('2028-02-29','2028-03-01'),{start:'2028-02-29',end:'2028-03-01'});
});
test('two half-open windows can touch; overlapping interior dates conflict',()=>{
  const loans=[{itemId:'x',start:'2027-01-10',end:'2027-01-13'}];
  assert.equal(conflicts(loans,'x','2027-01-13','2027-01-15'),false);assert.equal(conflicts(loans,'x','2027-01-11','2027-01-14'),true);assert.equal(conflicts(loans,'other','2027-01-11','2027-01-14'),false);
});
test('a question precedes any stock operation and its explicit answer is binding',()=>{
  const d=desk(),p=startPlan(d,examples[0],'a');assert.equal(p.state,'clarify');assert.deepEqual(p.events.map(x=>x.kind),['model']);
  const q=answerPlan(p,'camera',d);assert.equal(q.proposal.itemId,'CAM-01');assert.equal(p.state,'clarify');assert.throws(()=>answerPlan(p,'invented',d));assert.equal(confirmPlan(p,d).loan,undefined);
});
test('an edited form cannot authorize an earlier proposal, including a shifted window',()=>{
  const request=examples[1];
  const plan=startPlan(desk(),request,'edit');
  assert.equal(matchesRequest(plan,request),true);
  assert.equal(matchesRequest(plan,{...request,request:'  '+request.request+' '}),true);
  for(const edit of [{request:'Another item'},{start:'2027-01-11'},{end:'2027-01-19'},plan.proposal])
    assert.equal(matchesRequest(plan,{...request,...edit}),false);
});

test('a catalog substitution under the same ID requires a new confirmation',()=>{
  const d=desk(),plan=startPlan(d,examples[2],'swap');
  const item=d.items.find(row=>row.id===plan.proposal.itemId);
  item.detail='A replacement kit with a different lens';
  const retry=confirmPlan(plan,d);
  assert.equal(retry.loan,undefined);
  assert.equal(retry.plan.state,'proposal');
  assert.equal(retry.plan.proposal.detail,item.detail);
  assert.equal(confirmPlan(retry.plan,d).loan.itemId,item.id);
});

test('later options preserve duration and require another person action',()=>{
  const d=desk(),p=startPlan(d,examples[1],'late');
  assert.deepEqual([p.state,p.proposal.start,p.proposal.end,p.proposal.offset],['proposal','2027-01-15','2027-01-17',3]);assert.equal(d.loans.length,4);
  const confirmed=confirmPlan(p,d);assert.equal(confirmed.plan.state,'held');assert.equal(confirmed.loan.kind,'hold');
});
test('recheck recovers from a competing loan without silently changing the hold',()=>{
  const d=desk(),p=startPlan(d,input('record voices with a microphone'),'race');
  const before=p.proposal;d.loans.push({itemId:before.itemId,start:before.start,end:before.end});
  const q=confirmPlan(p,d);assert.equal(q.loan,undefined);assert.equal(q.plan.state,'proposal');assert.equal(q.plan.conflicts,1);assert.notEqual(q.plan.proposal.itemId,before.itemId);
  const final=confirmPlan(q.plan,d);assert.equal(final.loan.id,'hold-race');assert.equal(final.plan.state,'held');assert.equal(confirmPlan(final.plan,d).loan,undefined);
  assert.equal(releasePlan(final.plan).state,'released');
});
test('three changes stop recovery; stock that disappears cannot be held',()=>{
  const d=desk();let p=startPlan(d,input('record voices with a microphone'),'cap');for(let i=0;i<3;i++){
    const x=p.proposal;assert.ok(x);d.loans.push({itemId:x.itemId,start:x.start,end:x.end});p=confirmPlan(p,d).plan;
  }
  assert.equal(p.state,'changed');assert.equal(p.conflicts,3);
  const empty=desk(),first=startPlan(empty,examples[2],'lost');empty.items=[];assert.equal(confirmPlan(first,empty).plan.state,'unavailable');
});
test('limited shelf, outside topic and invalid request have explicit outcomes',()=>{
  const d=desk();d.items=[];assert.equal(startPlan(d,examples[2],'empty').state,'unavailable');assert.equal(startPlan(d,examples[3],'outside').state,'outside');
  for(const txt of ['', ' '.repeat(4),'w'.repeat(361)])assert.throws(()=>startPlan(d,input(txt),'bad'));
});
test('one-shot uses the same scores and original request, then stops at a stale candidate',()=>{
  const d=desk(),amb=examples[0];assert.deepEqual(startPlan(d,amb,'p').decision,startPlan(d,amb,'b','one-shot').decision);
  const p=startPlan(d,examples[2],'b','one-shot');const x=p.proposal;d.loans.push({itemId:x.itemId,start:x.start,end:x.end});assert.equal(confirmPlan(p,d).plan.state,'changed');
});
test('paired synthetic scenarios run without writing any overlapping holds',()=>{
  const report=evaluate();assert.equal(report.workflows.planner.total,10);assert.equal(report.workflows.planner.metExpectedOutcome,10);
  assert.equal(report.workflows.planner.overlappingHolds,0);assert.equal(report.workflows['one-shot'].overlappingHolds,0);assert.equal(report.language.total,16);
});
