import {corpus} from './corpus.mjs';

export const departments = {audio:'Sound recording', camera:'Still photography', projection:'Projection', outside:'Outside the catalog'};
const stop = new Set('a an the to at into of in for i we me my our can could would need wanted want with and or by is as have from some on us someone get you please your it an each do are this that let'.split(' '));

export function tokenize(text) {
  return String(text).toLowerCase().match(/[a-z]+/g)?.filter(word=>!stop.has(word)) || [];
}

// Multinomial naive Bayes with equal class priors, add-one smoothing and unigrams.
// Fitting is local. Each score reflects observed class-specific token counts in the original corpus.
export function fit(training) {
  const vocab = new Set(), labels = Object.keys(training), counts = {}, totals = {};
  for (const label of labels) {
    counts[label] = new Map(); totals[label] = 0;
    for (const sentence of training[label]) for (const word of tokenize(sentence)) {
      vocab.add(word);
      counts[label].set(word,(counts[label].get(word)||0)+1);
      totals[label]++;
    }
  }
  const trainingSize = Object.values(training).reduce((sum,rows)=>sum+rows.length,0);
  function classify(request) {
    const words=tokenize(request).filter(w=>vocab.has(w));
    const distribution=labels.map(label=>{
      const logScore=words.reduce((s,w)=>s+Math.log(((counts[label].get(w)||0)+1)/(totals[label]+vocab.size)), -Math.log(labels.length));
      return {label,logScore};
    }).sort((a,b)=>b.logScore-a.logScore || a.label.localeCompare(b.label,'en'));
    const max=distribution[0].logScore;
    const norm=distribution.reduce((s,r)=>s+Math.exp(r.logScore-max),0);
    const scores=distribution.map(r=>({label:r.label,score:Math.exp(r.logScore-max)/norm}));
    const margin=scores[0].score-scores[1].score;
    return {label:scores[0].label,scores,words:[...new Set(words)],ask:words.length===0 || scores[0].score<0.72 || margin<0.34,trainingSize};
  }
  return {classify,trainingSize,vocabularySize:vocab.size};
}

export const model=fit(corpus);
