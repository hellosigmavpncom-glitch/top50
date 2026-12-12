"use strict";
const DURATION_SECONDS=0.38;
// The 10 FPS FFmpeg filter loop services serialized ZMQ requests at roughly one frame per command.
const INITIAL_COMMAND_LATENCY_MS=100,COMMAND_LATENCY_SAFETY_FACTOR=1.15;
let commandLatencyEstimateMs=INITIAL_COMMAND_LATENCY_MS,lastTransitionEndTime=0,lastObservedMediaTime=0;
function number(value){const n=Number(value);return Number.isFinite(n)?n:0;}
function esc(value){return String(value??" ").replace(/\\/g,"\\\\").replace(/:/g,"\\:").replace(/'/g,"\\'").replace(/,/g,"\\,").replace(/%/g,"\\%");}
function commandEsc(value){return String(value??" ").replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/:/g,"\\:");}
function advance(char,size){if(/[0-9]/.test(char))return size*0.58;if(char===","||char==="."||char===":"||char==="'")return size*0.28;if(char==="+"||char==="-")return size*0.46;if(char===" ")return size*0.32;if(/[A-Z]/.test(char))return size*0.64;if(/[a-z]/.test(char))return size*0.54;return size*0.58;}
function cellsFor(value,field){const chars=Array.from(String(value??" ")),total=chars.reduce((sum,char)=>sum+advance(char,field.size),0);if(chars.length>field.maxSlots)throw Error("Odometer field "+field.key+" exceeded its reserved digit-cell count ("+chars.length+"/"+field.maxSlots+")");let x=field.textX+(field.align==="center"?(field.width-total)/2:0);const cells=[];for(let i=0;i<field.maxSlots;i++){const active=i<chars.length,char=active?chars[i]:" ",cellX=Math.round(x*100)/100;cells.push({char,active,x:cellX});if(active)x+=advance(char,field.size);}return cells;}
function createFieldPlans(layouts,values,fontFile,fontAlignment=false){return layouts.map(layout=>{const initial=String(values?.[layout.key]??" "),size=number(layout.size),rawX=number(layout.x),rawY=number(layout.y),width=Math.max(2,Math.floor(number(layout.width)/2)*2),height=Math.max(18,Math.ceil(size*1.36/2)*2),maxSlots=Math.min(32,Math.max(4,Array.from(initial).length+3)),cropX=Math.floor(rawX/2)*2,cropY=Math.floor(rawY/2)*2;return{...layout,size,width,height,maxSlots,fontFile,fontAlignment:!!fontAlignment,activeLayers:Array(maxSlots).fill("old"),cropX,cropY,textX:rawX-cropX,textY:rawY-cropY,baselineY:rawY-cropY,initialValue:initial};});}
function glyphYOffset(field,char){return field.fontAlignment||char!==","?0:Math.round(field.size*0.72);}
function drawtext(name,field,char,x,alpha){return"drawtext@"+name+"=fontfile='"+esc(field.fontFile)+"':text='"+esc(char)+"':x="+x+":y="+(number(field.baselineY)+glyphYOffset(field,char))+(field.fontAlignment?":y_align=font":"")+":fontsize="+field.size+":fontcolor="+field.color+":alpha="+alpha+":expansion=none:borderw=0:shadowcolor=black@0.36:shadowx=0:shadowy=1:fix_bounds=0";}
function fieldFilterChain(field){const initial=cellsFor(field.initialValue,field),filters=[];for(let i=0;i<field.maxSlots;i++){const slot=initial[i],base="odometer_digit_"+field.key+"_"+i;filters.push(drawtext(base+"_old",field,slot.char,slot.x,slot.active?1:0));filters.push(drawtext(base+"_new",field," ",slot.x,0));}return filters.join(",");}
function appendFieldGraphs(graph,inputLabel,plans){let current=inputLabel;for(let i=0;i<plans.length;i++){const field=plans[i],base="odometer_base_"+i,crop="odometer_crop_"+i,cell="odometer_cell_"+i,out="odometer_out_"+i;graph.push("["+current+"]split=2["+base+"]["+crop+"]","["+crop+"]crop="+field.width+":"+field.height+":"+field.cropX+":"+field.cropY+","+fieldFilterChain(field)+"["+cell+"]","["+base+"]["+cell+"]overlay="+field.cropX+":"+field.cropY+":format=auto:shortest=1["+out+"]");current=out;}return current;}
function absoluteField(field){return{...field,textX:number(field.textX)+number(field.cropX),baselineY:number(field.baselineY)+number(field.cropY)};}
function createAbsoluteUpdatePlans(plans){return(plans||[]).map(field=>({...absoluteField(field),activeLayers:field.activeLayers}));}
function clippingGroups(plans){const groups=[];for(const field of plans||[]){const conflicts=other=>{const intersects=(left,top,right,bottom,rect)=>left<rect.cropX+rect.width&&right>rect.cropX&&top<rect.cropY+rect.height&&bottom>rect.cropY;return intersects(field.cropX,field.cropY-field.height,field.cropX+field.width,field.cropY+2*field.height,other)||intersects(other.cropX,other.cropY-other.height,other.cropX+other.width,other.cropY+2*other.height,field);};let group=groups.find(items=>items.every(other=>!conflicts(other)));if(!group){group=[];groups.push(group);}group.push(field);}return groups;}
function appendFieldGraphsDirect(graph,inputLabel,plans){let current=inputLabel;const groups=clippingGroups(plans);for(let g=0;g<groups.length;g++){const base="odometer_direct_base_"+g,draw="odometer_direct_draw_"+g,mask="odometer_direct_clip_mask_"+g,out="odometer_direct_clipped_"+g;graph.push("["+current+"]split=2["+base+"]["+draw+"]");let drawn=draw;for(let i=0;i<groups[g].length;i++){const next="odometer_direct_draw_"+g+"_"+i;graph.push("["+drawn+"]"+fieldFilterChain(absoluteField(groups[g][i]))+"["+next+"]");drawn=next;}const boxes=groups[g].map(field=>"drawbox=x="+number(field.cropX)+":y="+number(field.cropY)+":w="+number(field.width)+":h="+number(field.height)+":color=white:t=fill").join(",");graph.push("color=c=black:s=1280x720:r=10,format=gray,"+boxes+"["+mask+"]","["+base+"]["+drawn+"]["+mask+"]maskedmerge["+out+"]");current=out;}return current;}
function appendFieldGraphsMasked(graph,inputLabel,plans){const base="odometer_mask_base",draw="odometer_mask_draw",mask="odometer_clip_mask";graph.push("["+inputLabel+"]split=2["+base+"]["+draw+"]");let current=draw;for(let i=0;i<plans.length;i++){const out="odometer_mask_draw_"+i;graph.push("["+current+"]"+fieldFilterChain(absoluteField(plans[i]))+"["+out+"]");current=out;}const boxes=plans.map(field=>"drawbox=x="+number(field.cropX)+":y="+number(field.cropY)+":w="+number(field.width)+":h="+number(field.height)+":color=white:t=fill").join(",");graph.push("color=c=black:s=1280x720:r=10,format=gray,"+boxes+"["+mask+"]","["+base+"]["+current+"]["+mask+"]maskedmerge[odometer_masked_output]");return"odometer_masked_output";}
function inspectFieldMask(plans){const rects=(plans||[]).map(field=>({key:field.key,x:number(field.cropX),y:number(field.cropY),width:number(field.width),height:number(field.height)})),overlaps=[],transitionSpillRiskPairs=[];for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){const a=rects[i],b=rects[j],intersects=(left,top,right,bottom,r)=>left<r.x+r.width&&right>r.x&&top<r.y+r.height&&bottom>r.y;if(intersects(a.x,a.y,a.x+a.width,a.y+a.height,b))overlaps.push([a.key,b.key]);if(intersects(a.x,a.y-a.height,a.x+a.width,a.y+2*a.height,b)||intersects(b.x,b.y-b.height,b.x+b.width,b.y+2*b.height,a))transitionSpillRiskPairs.push([a.key,b.key]);}const groups=clippingGroups(plans||[]).map(group=>group.map(field=>field.key));return{method:"conflict-separated grayscale field masks; one maskedmerge per safe group, not per field",fieldCount:rects.length,maskRectangles:rects.length,groupCount:groups.length,groups,overlappingRectanglePairs:overlaps,transitionSpillRiskPairs,transitionTravelAssumption:"Fields with intersecting one-height rolling travel envelopes are placed in different mask groups, preventing one field's glyphs from leaking into another field's clip rectangle.",unionMaskCannotDistinguishSourceField:false,productionSafe:false};}
function numericValue(value){const raw=String(value??"").replace(/,/g,"").replace(/[^\d.+-]/g,"");const n=Number(raw);return Number.isFinite(n)?n:null;}
function transitionDirection(before,after){const a=numericValue(before),b=numericValue(after);if(a!==null&&b!==null&&a!==b)return b>a?1:-1;return String(after)>String(before)?1:-1;}
function commandFor(name,char,x,y,alpha){return name+" reinit text='"+commandEsc(char)+"':x="+x+":y='"+y+"':alpha='"+alpha+"'";}
async function applyUpdates(client,plans,beforeValues,afterValues,mediaTime){
 const result={fields:[],commands:0,changedDigits:0,movedDigits:0,unchangedDigits:0,durationSeconds:DURATION_SECONDS};
 if(!client)return result;
 let clock=number(mediaTime);
 if(clock+1<lastObservedMediaTime)lastTransitionEndTime=0;
 const waitStarted=Date.now();
 if(lastTransitionEndTime>clock){const waitMs=(lastTransitionEndTime-clock)*1000;await new Promise(resolve=>setTimeout(resolve,waitMs));clock+=(Date.now()-waitStarted)/1000;}
 lastObservedMediaTime=clock;
 const jobs=[],latencyEstimateUsedMs=commandLatencyEstimateMs;
 for(const field of plans){
  const before=String(beforeValues?.[field.key]??field.initialValue),after=String(afterValues?.[field.key]??field.initialValue);
  if(before===after)continue;
  const oldCells=cellsFor(before,field),newCells=cellsFor(after,field),direction=transitionDirection(before,after),entry={key:field.key,direction:direction>0?"up":"down",changedCellIndexes:[],unchangedCellCount:0,commands:0};
  if(!Array.isArray(field.activeLayers))field.activeLayers=Array(field.maxSlots).fill("old");
  for(let i=0;i<field.maxSlots;i++){
   const old=oldCells[i],next=newCells[i],base="drawtext@odometer_digit_"+field.key+"_"+i,owner=field.activeLayers[i]==="new"?"new":"old",target=owner==="old"?"new":"old";
   if(old.char===next.char){
    if(!old.active&&!next.active){entry.unchangedCellCount++;result.unchangedDigits++;continue;}
    if(Math.abs(old.x-next.x)<0.5){entry.unchangedCellCount++;result.unchangedDigits++;continue;}
    jobs.push({field,index:i,entry,target:null,kind:"move",owner,old,next,base,direction,commands:[]});entry.commands++;continue;
   }
   jobs.push({field,index:i,entry,target,kind:"transition",owner,old,next,base,direction,commands:[]});entry.commands+=2;
  }
  if(entry.commands)result.fields.push(entry);
 }
 const commandCount=jobs.reduce((sum,job)=>sum+(job.kind==="transition"?2:1),0);
 if(!commandCount)return result;
 const start=clock+0.55+commandCount*latencyEstimateUsedMs*COMMAND_LATENCY_SAFETY_FACTOR/1000;
 const progress="clip((t-"+start.toFixed(3)+")/"+DURATION_SECONDS.toFixed(3)+",0,1)";
 for(const job of jobs){
  const {field,owner,target,old,next,base,direction}=job;
  if(job.kind==="move"){
   const x=String(old.x)+"+("+(next.x-old.x).toFixed(2)+")*("+progress+")",y=String(number(field.baselineY)+glyphYOffset(field,next.char));
   job.commands=[commandFor(base+"_"+owner,next.active?next.char:" ",x,y,"1")];
  }else{
   const oldAlpha="1-("+progress+")",newAlpha=progress,oldBaseY=number(field.baselineY)+glyphYOffset(field,old.char),nextBaseY=number(field.baselineY)+glyphYOffset(field,next.char),oldY=direction>0?String(oldBaseY)+"-"+field.height+"*("+progress+")":String(oldBaseY)+"+"+field.height+"*("+progress+")",newY=direction>0?String(nextBaseY)+"+"+field.height+"*(1-("+progress+"))":String(nextBaseY)+"-"+field.height+"*(1-("+progress+"))",oldCommand=commandFor(base+"_"+owner,old.active?old.char:" ",old.x,oldY,old.active?oldAlpha:"0"),newCommand=commandFor(base+"_"+target,next.active?next.char:" ",next.x,newY,next.active?newAlpha:"0");
   job.commands=[oldCommand,newCommand];
  }
 }
 const groups=jobs.map(job=>job.commands);let replies=[];
 if(typeof client.sendBatch==="function")replies=await client.sendBatch(groups);
 else{for(const group of groups){const groupReplies=[];for(const command of group)groupReplies.push(await client.send(command));replies.push(groupReplies);}}
 const failures=[],commandDurations=replies.flat().map(reply=>Number(reply?.durationMs)).filter(value=>Number.isFinite(value)&&value>=0),batchDurationMs=commandDurations.reduce((sum,value)=>sum+value,0);if(commandDurations.length){const observedAverage=commandDurations.reduce((sum,value)=>sum+value,0)/commandDurations.length;commandLatencyEstimateMs=Math.max(2,Math.min(500,commandLatencyEstimateMs*0.25+observedAverage*0.75));}
 for(let i=0;i<jobs.length;i++){
  const job=jobs[i],responses=replies[i]||[],ok=responses.length===job.commands.length&&responses.every(x=>x?.accepted===true);
  result.commands+=job.commands.length;
  if(!ok){failures.push(job.field.key+" cell "+job.index+": "+(responses.find(x=>!x?.accepted)?.response||"missing ZMQ reply"));continue;}
  job.entry.changedCellIndexes.push(job.index);result.changedDigits++;if(job.kind==="move")result.movedDigits++;
  if(job.kind==="transition")job.field.activeLayers[job.index]=job.target;
 }
 if(failures.length)throw Error("FFmpeg rejected batched odometer updates: "+failures.join("; "));
 lastTransitionEndTime=start+DURATION_SECONDS;
 result.batchDurationMs=batchDurationMs;result.scheduledCommandCount=commandCount;result.commandLatencyEstimateUsedMs=latencyEstimateUsedMs;result.commandLatencyEstimateNextMs=commandLatencyEstimateMs;result.transitionStartRangeSeconds={first:start,last:start,count:jobs.filter(job=>job.kind==="transition").length};result.predictedDispatchDurationMs=commandCount*latencyEstimateUsedMs;result.transitionWaitMs=Math.max(0,(start-(clock+0.55))*1000);
 return result;
}
function renderProofGraph(port,fontFile){const filters=[];for(let i=0;i<3;i++){const x=5+i*44,field={fontFile,size:48,color:"#ffffff",baselineY:8};filters.push(drawtext("odometer_digit_proof_"+i+"_old",field,"1",x,1),drawtext("odometer_digit_proof_"+i+"_new",field," ",x,0));}return["[0:v]split=2[proof_base][proof_crop]","[proof_crop]crop=132:72:24:24,"+filters.join(",")+"[proof_cell]","[proof_base][proof_cell]overlay=24:24:format=auto:shortest=1,drawbox@production_zmq_probe=x=0:y=0:w=1:h=1:color=black@0:t=fill,zmq=bind_address=tcp\\://127.0.0.1\\:"+port+"[v]"].join(";");}
function appendFieldGraphsScopedMasked(graph,inputLabel,plans){let current=inputLabel;for(let i=0;i<plans.length;i++){const field=plans[i],base="odometer_scoped_base_"+i,draw="odometer_scoped_draw_"+i,mask="odometer_scoped_mask_"+i,out="odometer_scoped_out_"+i;graph.push("["+current+"]split=2["+base+"]["+draw+"]","["+draw+"]"+fieldFilterChain(absoluteField(field))+"["+draw+"_text]","color=c=black:s=1280x720:r=10,format=gray,drawbox=x="+number(field.cropX)+":y="+number(field.cropY)+":w="+number(field.width)+":h="+number(field.height)+":color=white:t=fill["+mask+"]","["+base+"]["+draw+"_text]["+mask+"]maskedmerge["+out+"]");current=out;}return current;}
function inspectScopedFieldMask(plans){return{method:"independent full-frame grayscale mask and maskedmerge per odometer field",fieldCount:(plans||[]).length,maskCount:(plans||[]).length,mergeCount:(plans||[]).length,maskRectangles:(plans||[]).map(field=>({key:field.key,x:number(field.cropX),y:number(field.cropY),width:number(field.width),height:number(field.height)})),sourceFieldIsolation:true,productionSafe:false,visualValidation:"Decoded-frame field-boundary comparison is required before production use."};}
module.exports={createFieldPlans,createAbsoluteUpdatePlans,appendFieldGraphs,appendFieldGraphsDirect,appendFieldGraphsMasked,appendFieldGraphsScopedMasked,inspectFieldMask,clippingGroups,inspectScopedFieldMask,applyUpdates,renderProofGraph,cellsFor,commandFor};