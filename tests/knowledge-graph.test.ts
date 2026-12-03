import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalKnowledgeKey, normalizeKnowledgeLabel, parseKnowledgeExtraction, shouldUseKnowledgeGraph } from '../src/services/knowledgeGraphModel';

test('knowledge labels normalize Unicode, apostrophes, and spacing for duplicate merges', () => {
  assert.equal(normalizeKnowledgeLabel('  Bayes’   Theorem '), 'bayes theorem');
  assert.equal(canonicalKnowledgeKey('concept', ' Bayes theorem '), canonicalKnowledgeKey('concept', 'BAYES THEOREM'));
  assert.notEqual(canonicalKnowledgeKey('topic', 'Bayes theorem'), canonicalKnowledgeKey('concept', 'Bayes theorem'));
});

test('knowledge extraction keeps only bounded, typed, page cited graph records', () => {
  const result = parseKnowledgeExtraction(JSON.stringify({
    nodes: [
      { label: 'Conditional probability', type: 'concept', definition: 'Probability conditioned on evidence.', pageNumber: 2, quote: 'Conditional probability updates when evidence is known.', confidence: 1.5 },
      { label: 'Unsupported node', type: 'made_up', pageNumber: 2, quote: 'Not supported by schema.' },
      { label: 'Missing quote', type: 'concept', pageNumber: 2, quote: 'x' }
    ],
    edges: [
      { from: 'Conditional probability', to: 'Bayes theorem', relation: 'EXPLAINS', pageNumber: 2, quote: 'Bayes theorem relates conditional probabilities.', confidence: 0.8 },
      { from: 'Conditional probability', to: 'Unknown concept', relation: 'REQUIRES', pageNumber: 2, quote: 'The quote is long enough but endpoint is missing.' },
      { from: 'Conditional probability', to: 'Conditional probability', relation: 'REQUIRES', pageNumber: 2, quote: 'Same endpoint should not form an edge.' }
    ]
  }));
  assert.equal(result.nodes.length, 1);
  assert.equal(result.nodes[0].confidence, 1);
  assert.equal(result.edges.length, 0);
});

test('graph mode activates for relationship questions but leaves ordinary lookup to RAG', () => {
  assert.equal(shouldUseKnowledgeGraph('What are the prerequisites for Bayes theorem?'), true);
  assert.equal(shouldUseKnowledgeGraph('How are Bayes theorem and conditional probability related?'), true);
  assert.equal(shouldUseKnowledgeGraph('Define Bayes theorem.'), false);
});
