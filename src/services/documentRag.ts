import type { DocumentItem } from '../types';
import type { RagQueryRequest } from './api';
import type { StudyAiContext } from './studyAiContext';

/** Build a grounded reader request from exactly the page currently displayed. */
export function buildReaderPageRagRequest(
  doc: DocumentItem,
  pageNumber: number,
  query: string,
  academicContext?: StudyAiContext
): RagQueryRequest {
  const page = doc.pages?.find((item) => item.pageNumber === pageNumber);
  const content = page?.normalizedText || page?.text || '';
  const kind = doc.type === 'pptx' ? 'Slide' : 'Page';
  const citationLabel = page?.citationLabel || `${kind} ${pageNumber}`;
  return {
    query,
    docId: doc.id,
    docTitle: doc.name,
    sourceType: doc.type,
    targetPage: pageNumber,
    selectedPageContent: content,
    pages: content ? [{ pageNumber, citationLabel, title: page?.title, text: content }] : [],
    mode: 'qa',
    academicContext
  };
}
