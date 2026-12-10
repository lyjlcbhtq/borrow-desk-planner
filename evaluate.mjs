import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {items,initialLoans,sampleWindow} from './inventory.mjs';
import {model} from './model.mjs';
import {corpus} from './corpus.mjs';
import {answerPlan,confirmPlan,conflicts,startPlan} from './planner.mjs';

const audio='Can we record voices for a radio documentary?';
const camera='I would like pictures of our ceramics.';
const projection='Can your projector display our slides?';
const ambiguous='I need to capture a performance.';
const outside='Could we borrow a folding table and chairs?';
const blockedAudio=items.filter(x=>x.department==='audio').map(x=>({id:'busy-'+x.id,itemId:x.id,start:'2027-01-10',end:'2027-01-22',kind:'desk'}));
const scenarios=[
  {id:'sound-exact',request:audio,department:'audio',maxOffset:0},
  {id:'still-exact',request:camera,department:'camera',maxOffset:0},
  {id:'screening-later',request:projection,department:'projection',maxOffset:3},
  {id:'performance-as-photos',request:ambiguous,answer:'camera',department:'camera',maxOffset:0},
  {id:'performance-as-audio',request:ambiguous,answer:'audio',department:'audio',maxOffset:0},
  {id:'outside-inventory',request:outside,state:'outside'},
  {id:'sound-desk-race',request:audio,department:'audio',compete:true,maxOffset:0},
  {id:'camera-desk-race',request:camera,department:'camera',compete:true,maxOffset:3},
  {id:'sound-no-window',request:audio,extraLoans:blockedAudio,state:'unavailable'},
  {id:'return-day-turnaround',request:projection,start:'2027-01-15',end:'2027-01-17',department:'projection',maxOffset:0}
];

// Independent authored English paraphrases, excluded from training. Set expectations first, then score.
const voices=[
  ['audio','Use a mic to tape neighborhood voices.'],['audio','We are planning a radio interview with two speakers.'],['audio','Our podcast needs clean narration.'],
  ['camera','Could somebody photograph these ceramics?'],['camera','We need portraits of each actor.'],['camera','I want still pictures of a gallery.'],
  ['projection','Would a projector play the presentation in our hall?'],['projection','A club wants to screen our documentary.'],['projection','Show a slideshow to visitors.'],
  ['outside','Could you lend our club a bicycle pump?'],['outside','We need an electric drill and a ladder.'],['outside','Bring a tent and chairs to the camping trip.'],
  ['audio','We are collecting oral histories.'],['camera','Can you capture the costumes?'],['projection','Can our audience see it?'],['outside','We need something to repair the furniture.']
];

function runCase(scenario,strategy){
  const desk={items:structuredClone(items),loans:structuredClone(initialLoans)};
  if(scenario.extraLoans)desk.loans.push(...structuredClone(scenario.extraLoans));
  const input={...sampleWindow,...scenario};
  let plan=startPlan(desk,input,scenario.id,strategy),confirmed=0,attempted=false,unsafe=false;
  if(plan.state==='clarify'){
    // A scripted borrower supplies the intended category. The planner never sees ground truth unless it asks.
    plan=answerPlan(plan,scenario.answer||scenario.department||'outside',desk);
  }
  while(plan.state==='proposal' && confirmed<4) {
    const p=plan.proposal;
    if(!attempted && scenario.compete){
      attempted=true;
      desk.loans.push({id:'independent-desk-loan',itemId:p.itemId,start:p.start,end:p.end,kind:'desk'});
    }
    confirmed++;
    const result=confirmPlan(plan,desk);plan=result.plan;
    if(result.loan){unsafe=conflicts(desk.loans,result.loan.itemId,result.loan.start,result.loan.end);desk.loans.push(result.loan);}
  }
  const target=scenario.state||'held';
  const pass=plan.state===target && !unsafe && (target!=='held' ||
    items.find(x=>x.id===plan.proposal.itemId)?.department===scenario.department && plan.proposal.offset<=scenario.maxOffset);
  return {id:scenario.id,pass,state:plan.state,department:plan.department,firstModelLabel:plan.decision.label,item:plan.state==='held'?plan.proposal.itemId:null,window:plan.state==='held'?[plan.proposal.start,plan.proposal.end]:null,clarifications:plan.events.filter(e=>e.name==='clarify_intent').length,confirmations:confirmed,conflicts:plan.conflicts,wroteOverlappingHold:unsafe,toolCalls:plan.events.filter(e=>e.kind==='tool').map(e=>e.name)};
}
export function evaluate(){
  const runs={};
  for(const strategy of ['one-shot','planner']) {
    const cases=scenarios.map(s=>runCase(s,strategy));
    runs[strategy]={metExpectedOutcome:cases.filter(x=>x.pass).length,total:cases.length,overlappingHolds:cases.filter(x=>x.wroteOverlappingHold).length,cases};
  }
  const training=Object.values(corpus).flat().map(s=>s.toLowerCase());
  const heldOut=voices.map(([expected,request])=>{
    if(training.includes(request.toLowerCase())) throw new Error('Evaluation phrase appeared in training.');
    const d=model.classify(request);return {request,expected,topLabel:d.label,asked:d.ask,topScore:d.scores[0].score};
  });
  return {corpus:{trainingExamples:model.trainingSize,knownWords:model.vocabularySize},workflows:runs,language:{total:heldOut.length,correctTopLabel:heldOut.filter(x=>x.expected===x.topLabel).length,answeredWithoutQuestion:heldOut.filter(x=>!x.asked).length,correctWithoutQuestion:heldOut.filter(x=>!x.asked && x.expected===x.topLabel).length,heldOut}};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=evaluate();
  if(process.argv.includes('--write')) {
    const dir=new URL('./evidence/',import.meta.url);await mkdir(dir,{recursive:true});await writeFile(new URL('evaluation.json',dir),JSON.stringify(result,null,2)+'\n');
  }
  const summary={};for(const [strategy,run] of Object.entries(result.workflows))summary[strategy]={met:run.metExpectedOutcome,total:run.total,overlaps:run.overlappingHolds,missed:run.cases.filter(x=>!x.pass).map(x=>x.id)};
  const {heldOut,...language}=result.language;console.log(JSON.stringify({corpus:result.corpus,workflows:summary,language},null,2));
}
