import test from 'node:test';
import assert from 'node:assert/strict';
import { formatExamExport, formatFlashcardExport, formatStudyNoteExport, markdownToReadableText, studyMaterialFilename, studyMaterialMarkdownFilename } from '../src/services/studyMaterialExport';

test('Markdown export keeps academic structure and notation without raw Markdown markers', () => {
  const text = markdownToReadableText(`# Chapter 1: **Graphs**\n\nA graph is $G=(V,E)$.\n\n- **Vertices** are nodes.\n- Edges connect vertices.\n\n| Type | Meaning |\n| --- | --- |\n| Simple | No loops |\n\n\`\`\`ts\nconst x = 1;\n\`\`\``);
  assert.match(text, /Chapter 1: Graphs/);
  assert.match(text, /A graph is \$G=\(V,E\)\$\./);
  assert.match(text, /• Vertices are nodes\./);
  assert.match(text, /Type: Simple\nMeaning: No loops/);
  assert.match(text, /const x = 1;/);
  assert.doesNotMatch(text, /\*\*|^#{1,6} |^\|/m);
});

test('flashcard and exam exports are readable and keep the answer key separate', () => {
  const cards = formatFlashcardExport({ title: 'Graphs', subject: 'Discrete Mathematics', cards: [{ front: 'Define a tree', back: 'A connected acyclic graph', topic: 'Trees', difficulty: 'medium', sourceReferences: ['Page 4'] }] });
  assert.match(cards, /## Card 1/);
  assert.match(cards, /\*\*Question\*\*\s+Define a tree/);
  assert.match(cards, /\*\*Answer\*\*\s+A connected acyclic graph/);
  assert.match(cards, /\*\*Source:\*\* Page 4/);
  assert.doesNotMatch(cards, /\{"title"/);

  const note = formatStudyNoteExport({ title: 'Graph Notes', subject: 'Discrete Mathematics', topic: 'Trees', content: '## Definition\n\nA **tree** is connected and acyclic.\n\n| Property | Meaning |\n| --- | --- |\n| Connected | A path joins every pair |' });
  assert.match(note, /# Graph Notes/);
  assert.match(note, /## Definition/);
  assert.match(note, /\| Property \| Meaning \|/);
  assert.match(note, /\*\*Course or subject:\*\* Discrete Mathematics/);

  const exam = formatExamExport({ title: 'Graph Exam', questions: [{ question: 'Which graph is acyclic?', options: ['Tree', 'Cycle'], correctOptionIndex: 0, explanation: 'A tree has no cycles.' }] });
  assert.ok(exam.indexOf('QUESTIONS') < exam.indexOf('ANSWER KEY'));
  assert.match(exam, /A\. Tree/);
  assert.match(exam, /1\. Tree\nExplanation: A tree has no cycles\./);
});

test('export filenames are safe and date-versioned', () => {
  const filename = studyMaterialFilename('Discrete Mathematics / Graphs', 'AI Notes');
  assert.match(filename, /^Discrete_Mathematics_Graphs_AI_Notes_\d{4}-\d{2}-\d{2}\.txt$/);
  assert.match(studyMaterialMarkdownFilename('Discrete Mathematics / Graphs', 'Flashcards'), /^Discrete_Mathematics_Graphs_Flashcards_\d{4}-\d{2}-\d{2}\.md$/);
});
