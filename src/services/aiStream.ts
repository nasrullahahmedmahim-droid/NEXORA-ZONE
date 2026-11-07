/** Return user-visible text only; reasoning-only OpenRouter chunks are not answers. */
export function visibleAssistantText(payload: any): string {
  const choice = payload?.choices?.[0];
  const content = choice?.delta?.content ?? choice?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('');
  return '';
}
