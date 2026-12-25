export type TutorIntent = 'greeting' | 'casual' | 'text' | 'math' | 'code' | 'document' | 'image' | 'multimodal' | 'recommendation' | 'research';

export interface TutorRoute {
  intent: TutorIntent;
  usePreviousImage: boolean;
  usePreviousDocument: boolean;
  useLearningSnapshot: boolean;
  historyMessages: number;
}

/** Route using only the current request and attachment presence. No model calls. */
export function routeTutorRequest(input: {
  text: string; hasDocument?: boolean; hasImage?: boolean; hasPreviousImage?: boolean; hasPreviousDocument?: boolean;
}): TutorRoute {
  const text = input.text.trim();
  const greeting = /^(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|how are you|thanks(?: a lot)?|thank you|okay|ok|bye|goodbye)[\s!?. ,]*$/i.test(text);
  const visualReference = /\b(?:this|that|previous|above|attached|the)\s+(?:image|picture|diagram|graph|chart|figure|screenshot|photo|illustration|equation|drawing)\b|\b(?:in|on) (?:it|that)\b/i.test(text);
  const documentReference = /\b(?:page|slide|chapter|section)\s*#?\s*\d+\b|\b(?:this|that|previous|same|uploaded|attached)\s+(?:document|file|pdf|presentation|slides|notes|chapter)\b|\b(?:in|from) (?:it|that document|the document)\b/i.test(text);
  const usePreviousImage = !input.hasImage && !input.hasDocument && !greeting && !documentReference && Boolean(input.hasPreviousImage && visualReference);
  const usePreviousDocument = !input.hasDocument && !input.hasImage && !usePreviousImage && !greeting &&
    Boolean(input.hasPreviousDocument && documentReference);
  let intent: TutorIntent = 'text';
  if (input.hasImage && input.hasDocument) intent = 'multimodal';
  else if (input.hasImage || usePreviousImage) intent = 'image';
  else if (input.hasDocument || usePreviousDocument) intent = 'document';
  else if (greeting) intent = 'greeting';
  else if (/\b(?:recommend|suggest|study plan|learning plan|my (?:weak|strong|progress|mastery)|what should I (?:study|learn)|personaliz[ea])\b/i.test(text)) intent = 'recommendation';
  else if (/\b(?:research|literature review|compare sources|survey papers)\b/i.test(text)) intent = 'research';
  else if (/\b(?:code|program|debug|algorithm|python|javascript|typescript|compiler)\b/i.test(text)) intent = 'code';
  else if (/\b(?:solve|calculate|derive|derivatives?|integrals?|differentiate|equations?|matrix|matrices|theorems?|mathematics)\b|[∫∑√]/i.test(text)) intent = 'math';
  else if (/^(?:how(?:'s| is) it going|what's up)[\s!?.]*$/i.test(text)) intent = 'casual';
  return { intent, usePreviousImage, usePreviousDocument, useLearningSnapshot: intent === 'recommendation', historyMessages: greeting ? 2 : 6 };
}
