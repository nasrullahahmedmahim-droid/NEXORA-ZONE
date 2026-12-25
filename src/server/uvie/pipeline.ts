import type { UnifiedChatMessage } from '../aiProviders';
import { extractVisualEvidence, formatVisualEvidence, inferVisualTask, localVision, visualStage, visualTrace } from './extraction';
import type { VisualEvidence } from './schema';

/** The original images remain in the messages for vision-capable inference. */
export async function buildVisualContext(messages: UnifiedChatMessage[], signal?: AbortSignal) {
  let images: string[] = [];
  let question = '';
  for (const message of messages) {
    if (message.role !== 'user') continue;
    if (typeof message.content === 'string') { question = message.content; continue; }
    const current = message.content.filter(p => p.type === 'image_url').map(p => p.image_url.url);
    const text = message.content.filter(p => p.type === 'text').map(p => p.text).join(' ');
    if (text) question = text;
    if (current.length) images = current;
  }
  const task = inferVisualTask(question);
  const evidence: VisualEvidence[] = [];
  for (const image of images.slice(0, 5)) {
    if (signal?.aborted) break;
    const result = await extractVisualEvidence(image, task, signal);
    if (result) evidence.push(result);
  }
  visualStage('UVIE_COMPLETED', { count: evidence.length });
  const fallback = evidence.map(formatVisualEvidence).filter(Boolean).join('\n\n---\n\n').slice(0, 18000) || null;
  const semantic = !signal?.aborted && images.length
    ? await localVision(images, question || 'Explain the images and mark uncertainty.', signal, evidence) : null;
  visualTrace('context_ready', { images: images.length, evidence: evidence.length, semantic: Boolean(semantic) });
  return { evidence, fallback, semantic };
}
