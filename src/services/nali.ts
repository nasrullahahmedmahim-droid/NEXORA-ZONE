/** Shared deterministic NALI model. Only verified results update mastery. */
export type NaliModule = 'tutor' | 'rag' | 'flashcards' | 'notes' | 'exam' | 'coding' | 'library' | 'onlyoffice' | 'canva' | 'study' | 'classroom' | 'booknote' | 'study_locker' | 'pomodoro' | 'viva' | 'mistake_dna' | 'focus_guardian' | 'academic_navigator';
const MODULE_ALIASES: Record<string,NaliModule> = {
 tutor:'tutor',ai_tutor:'tutor',rag:'rag',documents:'library',document_reader:'library',library:'library',
 flashcards:'flashcards',notes:'notes',exam:'exam',quiz_battle:'exam',qbank:'exam',mistake_drill:'exam',
 coding:'coding',coding_lab:'coding',study:'study',curriculum:'study',classroom:'classroom',live_classroom:'classroom',
 onlyoffice:'onlyoffice',canva:'canva',booknote:'booknote',study_locker:'study_locker',pomodoro:'pomodoro',viva:'viva',mistake_dna:'mistake_dna',focus_guardian:'focus_guardian',academic_navigator:'academic_navigator'
};
export function normalizeNaliModule(module:string):NaliModule { return MODULE_ALIASES[module.toLocaleLowerCase()] || 'study'; }
export interface NaliEvent { id:string; userId:string; courseId?:string; topicId?:string; conceptId?:string; module:NaliModule; source?:string; eventType:string; occurredAt:string; schemaVersion?:1; idempotencyKey?:string; outcome?:{correct?:boolean;score?:number;durationSeconds?:number;difficulty?:number}; evidence?:Record<string,unknown>; evidenceKind:'verified_result'|'attempt'|'artifact'|'interaction' }
export interface BktParameters { pInitial:number; pLearn:number; pForget:number; pSlip:number; pGuess:number }
export interface ConceptState { userId:string; conceptId:string; courseId?:string; mastery:number; confidence:number; evidenceCount:number; uniqueEvidenceCount:number; correctCount:number; incorrectCount:number; lastEvaluatedAt?:string; parameters:BktParameters; version:1; evidenceIds?:string[] }
export interface ConceptLink { conceptId:string; prerequisiteId:string; strength?:number }
export interface NaliRecommendation { conceptId:string; priority:number; reason:string; mastery:number; confidence:number }
export interface NaliStudentLearningProfile { userId:string; schemaVersion:1; updatedAt?:string; mastery:ConceptState[]; memories:RankedLearningMemory[] }

export function evaluateBktBaseline(): { model: string; assumptions: string[]; qualityMetricsAvailable: boolean; note: string } {
 return { model: 'Bayesian Knowledge Tracing (BKT), transparent TypeScript baseline',
  assumptions: ['Each topic is modeled independently as learned or not yet learned.', 'An observed answer can be affected by a guess or slip.', 'Learning probability updates after verified practice and mastery can decay over elapsed time.', 'One correct answer is not enough to demonstrate mastery; NEXORA requires at least five unique evidence items.'],
  qualityMetricsAvailable: false, note: 'NEXORA has not yet run a representative labeled dataset comparison against pyBKT or a baseline. Predictive accuracy is not claimed.' };
}
export interface NaliContextRequest { userId:string; query:string; courseId?:string; topicId?:string; maxMemories?:number; maxEvents?:number }
export interface NaliContextSnapshot { userId:string; generatedAt:string; memories:RankedLearningMemory[]; recentEvents:NaliEvent[] }
export interface NaliLearningEventService { append(event:NaliEvent, authenticatedUserId:string):Promise<void> }
export interface NaliConceptMasteryService { getProfile(userId:string, courseId?:string):Promise<NaliStudentLearningProfile|null>; recordEvidence(userId:string, conceptId:string, correct:boolean, evidenceId:string):Promise<ConceptState> }
export interface NaliContextAggregator { build(request:NaliContextRequest):Promise<NaliContextSnapshot> }
export interface NaliRecommendationService { recommend(states:ConceptState[], links?:ConceptLink[]):NaliRecommendation[] }
export interface RankedLearningMemory { memory_type:string; content:string; confidence:number; updated_at?:string; course_id?:string|null; topic_id?:string|null; importance?:number }
export type StudyTaskType = 'document_question'|'image_question'|'mathematical_reasoning'|'programming_explanation'|'exam_preparation'|'practice_generation'|'concept_explanation'|'general_academic';
export function rankLearningMemories<T extends RankedLearningMemory>(memories:T[], query:string, courseId?:string, topicId?:string, limit=8):T[] {
 const terms=(value:string)=>new Set(value.toLocaleLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{3,}/gu)||[]);
 const queryTerms=terms(query);
 const scored=memories.map((memory,index)=>{
  const contentTerms=terms(memory.content);
  const overlap=[...queryTerms].filter(term=>contentTerms.has(term)).length/Math.max(1,queryTerms.size);
  const topicMatch=Boolean(topicId&&memory.topic_id&&memory.topic_id.toLocaleLowerCase()===topicId.toLocaleLowerCase());
  const courseMatch=Boolean(courseId&&memory.course_id&&memory.course_id===courseId);
  const age=memory.updated_at?Math.max(0,Date.now()-Date.parse(memory.updated_at)):Infinity;
  const recency=Number.isFinite(age)?Math.max(0,.08*(1-age/(90*86400000))):0;
  const importance=Math.max(0,Math.min(1,memory.importance??.5));
  const score=overlap*.7+(topicMatch?.35:0)+(courseMatch?.18:0)+recency+Math.max(0,Math.min(1,memory.confidence))*.12+importance*.05;
  return {memory,index,score};
 }).sort((a,b)=>b.score-a.score||a.index-b.index);
 const relevant=scored.filter(item=>item.score>=.12).slice(0,Math.max(1,limit));
 if(relevant.length)return relevant.map(item=>item.memory);
 return scored.filter(item=>item.memory.memory_type==='semantic'&&item.memory.confidence>=.7).slice(0,Math.min(2,limit)).map(item=>item.memory);
}
export function classifyStudyTask(question:string,hasDocument=false,hasImage=false):StudyTaskType {
 const q=question.toLowerCase();
 if(hasImage) return 'image_question';
 if(hasDocument || /\b(page|slide|chapter|section|uploaded|attached document|in this pdf|in this file)\b/i.test(q)) return 'document_question';
 if(/\b(solve|calculate|prove|derive|integral|differentiate|matrix|equation|theorem|graph theory)\b/i.test(q)) return 'mathematical_reasoning';
 if(/\b(code|program|debug|algorithm|complexity|function|compiler|python|javascript|typescript|c\+\+)\b/i.test(q)) return 'programming_explanation';
 if(/\b(exam|test|past paper|marks|revision|quiz|mcq)\b/i.test(q)) return 'exam_preparation';
 if(/\b(flashcards?|practice questions?|make questions?|generate questions?)\b/i.test(q)) return 'practice_generation';
 if(/\b(explain|define|what is|how does|why does|concept)\b/i.test(q)) return 'concept_explanation';
 return 'general_academic';
}
export const DEFAULT_BKT:BktParameters={pInitial:.2,pLearn:.15,pForget:.01,pSlip:.1,pGuess:.2};
const clamp=(n:number)=>Math.max(0,Math.min(1,Number.isFinite(n)?n:0));
export function validateLearningEvent(input:NaliEvent, authenticatedUserId:string):NaliEvent {
  if(!input||!authenticatedUserId||input.userId!==authenticatedUserId) throw new Error('Learning event owner does not match authenticated user.');
  if(!['tutor','rag','flashcards','notes','exam','coding','library','onlyoffice','canva','study','classroom','booknote','study_locker','pomodoro','viva','mistake_dna','focus_guardian','academic_navigator'].includes(input.module)) throw new Error('Unsupported learning module.');
  if(typeof input.id!=='string'||!input.id.trim()||input.id.length>160||typeof input.eventType!=='string'||! /^[a-z][a-z0-9_.-]{0,79}$/i.test(input.eventType)) throw new Error('Invalid learning event identity.');
  if(!Number.isFinite(Date.parse(input.occurredAt))) throw new Error('Invalid learning event timestamp.');
  for(const id of [input.courseId,input.topicId,input.conceptId,input.idempotencyKey]) if(id!=null&&(typeof id!=='string'||id.length>200)) throw new Error('Invalid learning event reference.');
  if(input.source!=null&&(typeof input.source!=='string'||!input.source.trim()||input.source.length>80)) throw new Error('Invalid learning event source.');
  if(input.schemaVersion!=null&&input.schemaVersion!==1) throw new Error('Unsupported learning event schema version.');
  if(input.outcome){
    const {correct,score,durationSeconds,difficulty}=input.outcome;
    if(correct!=null&&typeof correct!=='boolean') throw new Error('Invalid learning outcome.');
    if(score!=null&&(!Number.isFinite(score)||score<0)) throw new Error('Invalid learning outcome score.');
    if(durationSeconds!=null&&(!Number.isFinite(durationSeconds)||durationSeconds<0||durationSeconds>86400)) throw new Error('Invalid duration.');
    if(difficulty!=null&&(!Number.isFinite(difficulty)||difficulty<0||difficulty>1)) throw new Error('Invalid learning outcome difficulty.');
  }
  let evidence:Record<string,unknown>|undefined;
  if(input.evidence!=null){
    if(typeof input.evidence!=='object'||Array.isArray(input.evidence)) throw new Error('Learning evidence must be an object.');
    try { if(JSON.stringify(input.evidence).length>4000) throw new Error('Learning evidence exceeds size limit.'); }
    catch(error){ if(error instanceof Error&&error.message==='Learning evidence exceeds size limit.') throw error; throw new Error('Learning evidence must be serializable.'); }
    evidence=Object.fromEntries(Object.entries(input.evidence).slice(0,24));
  }
  return {...input,schemaVersion:1,evidence};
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
