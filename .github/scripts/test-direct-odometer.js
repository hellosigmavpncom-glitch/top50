"use strict";
const assert=require("node:assert/strict");
const {createFieldPlans,createAbsoluteUpdatePlans,appendFieldGraphsDirect,inspectFieldMask,applyUpdates}=require("../../ffmpeg-native/odometer-zmq");
(async()=>{
 const layouts=Array.from({length:30},(_,i)=>({key:"field"+String(i).padStart(2,"0"),x:31+(i%6)*190,y:42+Math.floor(i/6)*125,size:24,color:"#ffffff",width:100,align:"left"}));
 const before=Object.fromEntries(layouts.map(field=>[field.key,"1000"]));
 const after=Object.fromEntries(layouts.map(field=>[field.key,"1001"]));
 const plans=createFieldPlans(layouts,before,"/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",false);
 const absolute=createAbsoluteUpdatePlans(plans);
 assert.equal(absolute.length,30);
 for(let i=0;i<plans.length;i++){
  assert.equal(absolute[i].textX,plans[i].textX+plans[i].cropX,"full-frame x mismatch for "+plans[i].key);
  assert.equal(absolute[i].baselineY,plans[i].baselineY+plans[i].cropY,"full-frame y mismatch for "+plans[i].key);
  assert.equal(absolute[i].activeLayers,plans[i].activeLayers,"active digit layer state must be shared");
 }
 const graph=[];
 appendFieldGraphsDirect(graph,"input",plans);
 const joined=graph.join(";");
 const mask=inspectFieldMask(plans);
 assert.equal((joined.match(/maskedmerge/g)||[]).length,mask.groupCount,"one clipping merge is required for each conflict-safe group");
 assert.ok(mask.groupCount<30,"clipping must not create one mask branch per field");
 assert.equal((joined.match(/drawbox=x=/g)||[]).length,30,"group masks must contain all 30 field rectangles");
 for(const group of mask.groups){for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++)assert.ok(!mask.transitionSpillRiskPairs.some(pair=>pair.includes(group[i])&&pair.includes(group[j])),"conflicting fields must be assigned to different masks");}
 assert.doesNotMatch(joined,/(?:^|[,;])crop=/,"direct graph must not restore per-field crop filters");
 assert.doesNotMatch(joined,/overlay=/,"direct graph must not restore per-field overlay filters");
 assert.equal(mask.fieldCount,30);
 const sent=[];
 const fake={sendBatch:async groups=>{sent.push(...groups);return groups.map(group=>group.map(()=>({accepted:true,response:"OK"})));}};
 const report=await applyUpdates(fake,absolute,before,after,0);
 assert.equal(report.fields.length,30,"all 30 fields must receive rolling updates");
 assert.equal(report.changedDigits,30,"one changed digit per field must be updated");
 assert.equal(sent.length,30,"all 30 field update groups must be sent");
 for(let i=0;i<30;i++){
  const expected=absolute[i].textX+Math.round((24*.58)*3*100)/100;
  const command=sent[i][0];
  const match=command.match(/:x=([0-9.]+):y=/);
  assert.ok(match,"missing x coordinate for "+absolute[i].key);
  assert.ok(Math.abs(Number(match[1])-expected)<1e-6,"ZMQ update must use full-frame x for "+absolute[i].key);
  const yMatch=command.match(/:y='([^']+)':alpha=/);
  assert.ok(yMatch,"missing y coordinate for "+absolute[i].key);
  assert.ok(Math.abs(Number.parseFloat(yMatch[1])-absolute[i].baselineY)<1e-6,"ZMQ update must use full-frame y for "+absolute[i].key);
 }
 console.log(JSON.stringify({ok:true,test:"direct-drawtext-odometer-coordinates-and-clipping",fields:30,changedDigits:report.changedDigits,sharedMaskedMerges:mask.groupCount,maskRectangles:30,perFieldCropFilters:0,perFieldOverlayFilters:0}));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
