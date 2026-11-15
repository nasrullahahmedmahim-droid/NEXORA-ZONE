/** Shared deterministic NALI model. Only verified results update mastery. */
export type NaliModule = 'tutor' | 'rag' | 'flashcards' | 'notes' | 'exam' | 'library' | 'onlyoffice' | 'canva' | 'study';
export interface NaliEvent { id:string; userId:string; courseId?:string; topicId?:string; conceptId?:string; module:NaliModule; eventType:string; occurredAt:string; idempotencyKey?:string; outcome?:{correct?:boolean;score?:number;durationSeconds?:number;difficulty?:number}; evidence?:Record<string,unknown>; evidenceKind:'verified_result'|'attempt'|'artifact'|'interaction' }
export interface BktParameters { pInitial:number; pLearn:number; pForget:number; pSlip:number; pGuess:number }
export interface ConceptState { userId:string; conceptId:string; courseId?:string; mastery:number; confidence:number; evidenceCount:number; uniqueEvidenceCount:number; correctCount:number; incorrectCount:number; lastEvaluatedAt?:string; parameters:BktParameters; version:1; evidenceIds?:string[] }
export interface ConceptLink { conceptId:string; prerequisiteId:string; strength?:number }
export interface NaliRecommendation { conceptId:string; priority:number; reason:string; mastery:number; confidence:number }
export const DEFAULT_BKT:BktParameters={pInitial:.2,pLearn:.15,pForget:.01,pSlip:.1,pGuess:.2};
const clamp=(n:number)=>Math.max(0,Math.min(1,Number.isFinite(n)?n:0));
export function validateLearningEvent(input:NaliEvent, authenticatedUserId:string):NaliEvent {
  if(!input||input.userId!==authenticatedUserId) throw new Error('Learning event owner does not match authenticated user.');
  if(!['tutor','rag','flashcards','notes','exam','library','onlyoffice','canva','study'].includes(input.module)) throw new Error('Unsupported learning module.');
  if(!input.id||!input.eventType||input.eventType.length>80) throw new Error('Invalid learning event identity.');
  if(input.evidence&&JSON.stringify(input.evidence).length>4000) throw new Error('Learning evidence exceeds size limit.');
  if(input.outcome?.durationSeconds!=null&&(!Number.isFinite(input.outcome.durationSeconds)||input.outcome.durationSeconds<0)) throw new Error('Invalid duration.');
  return {...input,evidence:input.evidence?Object.fromEntries(Object.entries(input.evidence).slice(0,24)):undefined};
}
export function updateBkt(previous:ConceptState|undefined,input:{userId:string;conceptId:string;courseId?:string;correct:boolean;evidenceId:string;at?:string;parameters?:Partial<BktParameters>;difficulty?:number}):ConceptState {
  const p={...DEFAULT_BKT,...input.parameters};
  if(Object.values(p).some(v=>!Number.isFinite(v)||v<0||v>1)||p.pGuess+p.pSlip>=1) throw new Error('Invalid BKT parameters.');
  if(previous&&previous.userId!==input.userId) throw new Error('Concept state owner mismatch.');
  if(previous?.evidenceIds?.includes(input.evidenceId)) return previous;
  const at=input.at||new Date().toISOString(), last=previous?.lastEvaluatedAt?Date.parse(previous.lastEvaluatedAt):NaN;
  const days=Number.isFinite(last)?Math.max(0,(Date.parse(at)-last)/86400000):0;
  const prior=previous?previous.mastery*Math.pow(1-p.pForget,days):p.pInitial;
  const difficulty=clamp(input.difficulty??.5), slip=clamp(p.pSlip*(1+.5*(difficulty-.5))), guess=clamp(p.pGuess*(1-.5*(difficulty-.5)));
  const known=input.correct?1-slip:slip, unknown=input.correct?guess:1-guess, den=prior*known+(1-prior)*unknown;
  const posterior=den?prior*known/den:prior, mastery=clamp(posterior+(1-posterior)*p.pLearn);
  const evidenceIds=[...new Set([...(previous?.evidenceIds||[]),input.evidenceId])].slice(-500), uniqueEvidenceCount=evidenceIds.length;
  return {userId:input.userId,conceptId:input.conceptId,courseId:input.courseId??previous?.courseId,mastery,
    confidence:clamp(1-Math.exp(-uniqueEvidenceCount/5)),evidenceCount:(previous?.evidenceCount||0)+1,uniqueEvidenceCount,
    correctCount:(previous?.correctCount||0)+(input.correct?1:0),incorrectCount:(previous?.incorrectCount||0)+(input.correct?0:1),lastEvaluatedAt:at,parameters:p,version:1,evidenceIds};
}
export function recommendNext(states:ConceptState[],links:ConceptLink[]=[],options:{examTopics?:string[];availableMinutes?:number}={}):NaliRecommendation[] {
 const byId=new Map(states.map(s=>[s.conceptId,s]));
 return states.filter(s=>s.uniqueEvidenceCount>0).map(s=>{
  const weakPrereq=links.some(l=>l.conceptId===s.conceptId&&(byId.get(l.prerequisiteId)?.mastery??0)<.6);
  const gap=(1-s.mastery)*.48, forgetting=Math.max(0,.7-s.mastery)*.2, exam=options.examTopics?.includes(s.conceptId)?.15:0;
  const uncertainty=(1-s.confidence)*.1, recent=s.lastEvaluatedAt&&Date.now()-Date.parse(s.lastEvaluatedAt)<3600000, repetition=recent?.12:0;
  const priority=clamp(gap+forgetting+exam+uncertainty+(weakPrereq?.08:0)-repetition-(options.availableMinutes!=null&&options.availableMinutes<10?.05:0));
  const reason=weakPrereq?'A prerequisite concept needs attention before this topic.':s.mastery<.5?'Recent verified results show a substantial knowledge gap.':s.confidence<.6?'More practice will make the mastery estimate more reliable.':'A spaced review can help retain this concept.';
  return {conceptId:s.conceptId,priority,reason,mastery:s.mastery,confidence:s.confidence};
 }).sort((a,b)=>b.priority-a.priority);
}
export function scheduleSm2(quality:number,repetitions:number,ease:number,intervalDays:number){
 const q=Math.max(0,Math.min(5,Math.round(quality))), nextEase=Math.max(1.3,ease+(0.1-(5-q)*(0.08+(5-q)*0.02)));
 const nextRepetitions=q<3?0:repetitions+1, nextIntervalDays=q<3?1:nextRepetitions===1?1:nextRepetitions===2?6:Math.max(1,Math.round(intervalDays*nextEase));
 const due=new Date();due.setDate(due.getDate()+nextIntervalDays);return {ease:nextEase,repetitions:nextRepetitions,intervalDays:nextIntervalDays,nextReviewAt:due.toISOString()};
}
