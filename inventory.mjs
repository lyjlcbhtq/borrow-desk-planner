export const sampleWindow={start:'2027-01-12',end:'2027-01-14'};
export const items = [
  {id:'AUD-01',name:'Reed field recorder',department:'audio',detail:'Handheld stereo recorder with windscreen'},
  {id:'AUD-02',name:'Ash interview pair',department:'audio',detail:'Two wired microphones with a compact recorder'},
  {id:'AUD-03',name:'Elm desk microphone',department:'audio',detail:'USB microphone with tabletop stand'},
  {id:'CAM-01',name:'Fern compact camera',department:'camera',detail:'Compact still camera with a fixed zoom lens'},
  {id:'CAM-02',name:'Iris camera kit',department:'camera',detail:'Mirrorless still camera with a standard lens'},
  {id:'PRO-01',name:'Beacon portable projector',department:'projection',detail:'Small HDMI projector with mains adapter'},
  {id:'PRO-02',name:'Lumen hall projector',department:'projection',detail:'Bright HDMI projector with carrying case'}
];
export const initialLoans = [
  {id:'seed-audio-1',itemId:'AUD-03',start:'2027-01-11',end:'2027-01-15',kind:'catalog'},
  {id:'seed-camera-1',itemId:'CAM-02',start:'2027-01-11',end:'2027-01-14',kind:'catalog'},
  {id:'seed-projection-1',itemId:'PRO-01',start:'2027-01-11',end:'2027-01-15',kind:'catalog'},
  {id:'seed-projection-2',itemId:'PRO-02',start:'2027-01-10',end:'2027-01-16',kind:'catalog'}
];
export const examples=[
  {id:'ambiguous',title:'A performance',request:'I need to capture a performance.',...sampleWindow},
  {id:'projection',title:'A film screening',request:'We need a projector to show a film on a wall.',...sampleWindow},
  {id:'camera',title:'Gallery photos',request:'Take photographs of the new art exhibit.',...sampleWindow},
  {id:'outside',title:'Folding chairs',request:'Can I borrow folding chairs for a meeting?',...sampleWindow}
];
