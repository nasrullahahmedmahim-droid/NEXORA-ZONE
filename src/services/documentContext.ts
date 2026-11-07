import { DocumentItem, DocumentPage } from '../types';

export interface RetrievedDocumentPassage {
  docId: string;
  docTitle: string;
  pageNumber: number;
  citation: string;
  title?: string;
  text: string;
  score: number;
}

const STOP_WORDS = new Set(['the','and','for','with','that','this','from','what','when','where','which','who','why','how','does','did','are','was','were','have','has','had','can','could','would','should','about','into','than','then','them','they','their','there','your','you','our','please','explain','describe','tell','give','show','inside','slide','slides','page','pages','sum','up','it']);
const terms = (text: string) => text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{3,}/gu)?.filter((word) => !STOP_WORDS.has(word)) || [];
const broadIntent = (query: string) => /\b(sum\s*up|summari[sz](?:e|ing|ation)?|overview|what(?:'s| is) (?:inside|in|on) (?:the )?(?:slides?|presentation|document|file)|what(?:'s| is) this|explain (?:this|it|these)|help me understand|(?:the )?whole (?:chapter|document|file|presentation)|all slides|key points|generate .{0,30}(?:mcq|question|exam).{0,25}(?:this|document|slide|material)|from this material)\b/i.test(query);
const pageRequest = (query: string) => query.match(/\b(?:slide|page)\s*#?\s*(\d+)\b/i);
const assignmentRequest = (query: string) => /\b(?:solve|answer|work\s*out|complete|do)\b.*\b(?:all|every|each|part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b|\b(?:all|every)\s+(?:part\s*(?:\d+|one|two|three)|questions?|problems?|ode|maths?|mathematics)\b/i.test(query);
const questionRequest = (query: string) => query.match(/\b(?:question|problem|q)\s*#?\s*(\d+)\b/i);

function evenly<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  if (count <= 1) return [items[0]];
  return Array.from({ length: count }, (_, i) => items[Math.round(i * (items.length - 1) / (count - 1))]);
}

function citation(doc: DocumentItem, page: DocumentPage): string {
  if (page.citationLabel) return `[Source: ${doc.name} | ${page.citationLabel}${page.title && page.title !== page.citationLabel ? ` · ${page.title}` : ''}]`;
  const ext = (doc.type || doc.name.split('.').pop() || '').toLowerCase();
  const kind = ['ppt','pptx'].includes(ext) ? 'Slide' : ext === 'pdf' ? 'Page' : 'Section';
  return `[Source: ${doc.name} | ${kind} ${page.pageNumber}${page.title ? ` · ${page.title}` : ''}]`;
}

export function retrieveDocumentPassages(docs: DocumentItem[], query: string, topK = 8): RetrievedDocumentPassage[] {
  const passages = docs.flatMap((doc) => (doc.pages?.length ? doc.pages : [{ pageNumber: 1, title: doc.name, text: doc.extractedText || '' }])
    .filter((page) => page.text?.trim())
    .map((page) => ({ doc, page, tokens: terms(`${page.title || ''} ${page.text}`) })));
  if (!passages.length) return [];

  const requested = pageRequest(query);
  if (requested) {
    const number = Number(requested[1]);
    const index = passages.findIndex(({ page }) => page.pageNumber === number);
    if (index < 0) return [];
    return passages.slice(Math.max(0, index - 1), Math.min(passages.length, index + 2)).map(({ doc, page }) => ({
      docId: doc.id, docTitle: doc.name, pageNumber: page.pageNumber, citation: citation(doc, page),
      title: page.title, text: page.text.slice(0, 3600), score: page.pageNumber === number ? 10 : 2
    }));
  }

  // Follow-ups such as "explain question 3" must resolve against the active
  // document even when the user does not repeat its filename or page number.
  const requestedQuestion = questionRequest(query);
  if (requestedQuestion) {
    const number = requestedQuestion[1];
    const matches = passages.filter(({ page }) => new RegExp(`(?:^|\\n)\\s*${number}\\s*[.)]\\s+`, 'm').test(page.text));
    if (!matches.length) return [];
    return matches.slice(0, 10).map(({ doc, page }) => ({ docId: doc.id, docTitle: doc.name, pageNumber: page.pageNumber,
      citation: citation(doc, page), title: page.title, text: page.text.slice(0, 7000), score: 10 }));
  }

  const queryTerms = terms(query);
  if (broadIntent(query) || assignmentRequest(query) || queryTerms.length === 0) {
    // Assignment requests need contiguous source coverage so the model can
    // identify the requested section and every problem in it. For large files
    // the cap keeps one generation request bounded; citations remain page based.
    const selected = assignmentRequest(query)
      ? passages.slice(0, Math.min(passages.length, 20))
      : evenly(passages, Math.max(1, Math.min(topK, 10)));
    return selected.map(({ doc, page }, index) => ({ docId: doc.id, docTitle: doc.name, pageNumber: page.pageNumber,
      citation: citation(doc, page), title: page.title, text: page.text.slice(0, 3600), score: selected.length - index }));
  }

  const df = new Map(queryTerms.map((term) => [term, passages.filter((p) => p.tokens.includes(term)).length]));
  const average = passages.reduce((sum, p) => sum + p.tokens.length, 0) / passages.length;
  const ranked = passages.map((entry, index) => {
    const lengthNorm = 0.75 + 0.25 * entry.tokens.length / Math.max(1, average);
    let score = 0;
    for (const term of new Set(queryTerms)) {
      const tf = entry.tokens.filter((token) => token === term).length;
      if (!tf) continue;
      const idf = Math.log(1 + (passages.length - (df.get(term) || 0) + 0.5) / ((df.get(term) || 0) + 0.5));
      score += idf * ((tf * 2.2) / (tf + 1.2 * lengthNorm));
    }
    return { ...entry, index, score };
  }).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  const chosen = ranked.slice(0, Math.max(1, Math.min(topK, 10)));
  return chosen.map(({ doc, page, score }) => ({ docId: doc.id, docTitle: doc.name, pageNumber: page.pageNumber,
    citation: citation(doc, page), title: page.title, text: page.text.slice(0, 3600), score }));
}

export function documentFollowUps(docs: DocumentItem[]): string[] {
  if (!docs.length) return [];
  const doc = docs[0];
  const slides = /\.pptx?$/i.test(doc.name) || /pptx?/i.test(doc.type);
  const pages = doc.pages || [];
  const titled = pages.find((page) => page.title?.trim() && !/^(slide|page|section|topic)\s+\d+$/i.test(page.title));
  const location = titled ? (titled.citationLabel || `${slides ? 'Slide' : 'Page'} ${titled.pageNumber}`) : (pages[0]?.citationLabel || (slides ? 'the opening slides' : 'the opening section'));
  const shortName = doc.name.length > 48 ? `${doc.name.slice(0, 45)}…` : doc.name;
  return [
    `Summarize the main ideas in ${shortName} and cite the source locations.`,
    `Explain ${location}${titled?.title ? ` (“${titled.title}”)` : ''} from ${shortName}.`,
    `Create 20 source-grounded MCQs from ${shortName}.`,
    slides ? `What are the key ideas across the slides in ${shortName}?` : `Which definitions and formulas matter most in ${shortName}?`
  ];
}
