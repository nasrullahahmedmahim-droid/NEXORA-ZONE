import type { ExamAttempt } from '../types';
export interface Achievement { id:string; title:string; description:string; earned:boolean; evidenceIds:string[] }
export function buildAcademicAchievements(attempts:ExamAttempt[]) {
  const ordered=[...attempts].filter(a=>a.id&&Number.isFinite(a.percentage)&&a.percentage>=0&&a.percentage<=100).sort((a,b)=>Date.parse(a.completedAt)-Date.parse(b.completedAt));
  const improvement=ordered.some((attempt,index)=>ordered.slice(0,index).some(previous=>(attempt.topic||attempt.subject)===(previous.topic||previous.subject)&&attempt.percentage>=previous.percentage+10));
  const topics=new Map<string,ExamAttempt[]>();ordered.forEach(a=>{for(const topic of a.strongTopics||[])topics.set(topic,[...(topics.get(topic)||[]),a]);});
  const mastered=[...topics].filter(([,items])=>items.length>=2);
  const dayCount=new Set(ordered.map(a=>new Date(a.completedAt).toISOString().slice(0,10))).size;
  const achievements:Achievement[]=[
    {id:'problem_solver',title:'Problem Solver',description:'Complete a recorded practice attempt.',earned:ordered.length>0,evidenceIds:ordered.slice(-1).map(a=>a.id)},
    {id:'consistency',title:'Consistent Practice',description:'Practice on three separate days. Breaks are never penalized.',earned:dayCount>=3,evidenceIds:ordered.map(a=>a.id).slice(-20)},
    {id:'concept_master',title:'Concept Demonstrator',description:'Show strong results for the same topic in at least two attempts.',earned:mastered.length>0,evidenceIds:mastered.flatMap(([,items])=>items.map(a=>a.id))},
    {id:'improvement',title:'Measurable Improvement',description:'Improve by at least 10 percentage points on a later attempt for the same topic.',earned:improvement,evidenceIds:ordered.map(a=>a.id).slice(-20)}
  ];
  const points=ordered.reduce((sum,attempt)=>sum+5+Math.floor(attempt.percentage/20),0)+achievements.filter(a=>a.earned).length*10;
  return {points,level:Math.floor(points/100)+1,nextLevelAt:(Math.floor(points/100)+1)*100,achievements};
}
