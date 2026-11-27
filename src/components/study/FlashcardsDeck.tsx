import React, { useState } from 'react';
import { Flashcard, DocumentItem, StudyNote } from '../../types';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { documentService } from '../../services/documents';
import { DocumentSourcePicker } from './DocumentSourcePicker';
import { MathText } from './MathText';
import { learningIntelligence } from '../../services/learningIntelligence';
import { getStudyAiContext } from '../../services/studyAiContext';
import { MaterialSavePanel } from './MaterialSavePanel';
import { formatFlashcardExport, studyMaterialMarkdownFilename } from '../../services/studyMaterialExport';
import { StudyJobActivity, useStudyJobs } from '../../services/useStudyJobs';
import type { PersistentStudyJob } from '../../services/api';
import { scheduleSm2 } from '../../services/nali';
import {
  Layers,
  RotateCw,
  Check,
  X,
  Sparkles,
  Plus,
  Trash2,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Shuffle,
  Calendar,
  Award,
  BookOpen,
  Filter,
  Flame,
  FileText
} from 'lucide-react';

const LAST_GENERATED_DECK_KEY = 'nexora:last-generated-flashcard-deck';

function rememberGeneratedDeck(deck: { id: string; title: string; cards: Flashcard[] }) {
  try { localStorage.setItem(LAST_GENERATED_DECK_KEY, JSON.stringify({ id: deck.id, title: deck.title, cardIds: deck.cards.map((card) => card.id) })); } catch { /* The deck itself is already stored through storageService. */ }
}

export const FlashcardsDeck: React.FC = () => {
  const [cards, setCards] = useState<Flashcard[]>(storageService.getFlashcards());
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [activeDeck, setActiveDeck] = useState<string>('All');
  const [filterMode, setFilterMode] = useState<'all' | 'due' | 'learning' | 'mastered'>('all');

  // Generator states
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generationProgress, setGenerationProgress] = useState('');
  const subject = 'Uploaded material';
  const [topic, setTopic] = useState<string>('');
  const [cardCount, setCardCount] = useState<number>(25);
  const [selectedDocId, setSelectedDocId] = useState<string>('');

  // Manual Card Creation Modal
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [newFront, setNewFront] = useState<string>('');
  const [newBack, setNewBack] = useState<string>('');
  const [newTopic, setNewTopic] = useState<string>('');
  const [newDifficulty, setNewDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');

  const [documents, setDocuments] = useState<DocumentItem[]>(storageService.getDocuments());
  const [generationError, setGenerationError] = useState('');
  const [lastGeneratedDeck, setLastGeneratedDeck] = useState<{ id: string; title: string; cards: Flashcard[] } | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LAST_GENERATED_DECK_KEY) || 'null');
      if (!saved?.id || !Array.isArray(saved.cardIds)) return null;
      const cardIds = new Set(saved.cardIds);
      const generatedCards = cards.filter((card) => cardIds.has(card.id));
      return generatedCards.length ? { id: saved.id, title: String(saved.title || 'Study Flashcards'), cards: generatedCards } : null;
    } catch { return null; }
  });
  const studyJobs = useStudyJobs('flashcards', (job: PersistentStudyJob) => {
    const generated = job.result_data?.cards;
    if (!Array.isArray(generated) || !generated.length) return;
    const deckName = String(job.input_data?.deckName || job.input_data?.subject || 'Study');
    const restored = generated.map((card: any, index): Flashcard => ({
      id: card.id || `${job.id}_${index}`, front: card.front, back: card.back,
      subject: deckName, topic: card.topic || String(job.input_data?.topic || 'General'),
      difficulty: card.difficulty || 'medium', status: 'new', repetitions: 0,
      intervalDays: 1, easinessFactor: 2.5, deckName,
      sourceDocumentId: Array.isArray(job.document_ids) ? job.document_ids[0] : undefined,
      sourceReferences: Array.isArray(card.sourceReferences) ? card.sourceReferences : []
    }));
    setCards((current) => {
      const existing = new Set(current.map((card) => card.id));
      const additions = restored.filter((card) => !existing.has(card.id));
      if (!additions.length) return current;
      const next = [...additions, ...current];
      storageService.saveFlashcards(next);
      return next;
    });
    const deck = { id: job.id, title: `${String(job.input_data?.topic || job.input_data?.deckName || 'Study')} Flashcards`, cards: restored };
    setLastGeneratedDeck(deck);
    rememberGeneratedDeck(deck);
  });

  // Filter cards by deck and SM-2 status
  const now = new Date();
  const filteredCards = cards.filter((c) => {
    const deckMatch = activeDeck === 'All' || c.subject === activeDeck || c.deckName === activeDeck;
    if (!deckMatch) return false;

    if (filterMode === 'due') {
      if (!c.nextReviewDate) return true; // new cards are due
      return new Date(c.nextReviewDate) <= now;
    }
    if (filterMode === 'learning') return c.status === 'learning';
    if (filterMode === 'mastered') return c.status === 'mastered';
    return true;
  });

  const currentCard = filteredCards[currentIndex] || filteredCards[0];

  // SuperMemo-2 (SM-2) Spaced Repetition Scheduling Algorithm
  const handleSm2Review = (qualityScore: number) => {
    // quality: 1 = Again/Hard, 3 = Good, 5 = Easy
    if (!currentCard) return;

    const { repetitions = 0, intervalDays = 1, easinessFactor = 2.5 } = currentCard;
    const schedule = scheduleSm2(qualityScore, repetitions, easinessFactor, intervalDays);
    const { repetitions: nextRepetitions, intervalDays: nextInterval, ease: nextEase } = schedule;
    const nextStatus: 'new' | 'learning' | 'mastered' = qualityScore < 3 ? 'learning' : nextRepetitions >= 4 ? 'mastered' : 'learning';

    const updated = cards.map((c) => {
      if (c.id !== currentCard.id) return c;
      return {
        ...c,
        repetitions: nextRepetitions,
        intervalDays: nextInterval,
        easinessFactor: nextEase,
        status: nextStatus,
        lastReviewed: new Date().toISOString(),
        nextReviewDate: schedule.nextReviewAt
      };
    });

    setCards(updated);
    storageService.saveFlashcards(updated);
    const reviewEvidenceId = `${currentCard.id}:${Date.now()}`;
    learningIntelligence.recordEvent({ studentId: storageService.getProfile().id, eventType: 'flashcard_reviewed', module: 'flashcards', topicId: currentCard.topic || undefined, relatedResourceId: reviewEvidenceId, metadata: { quality: qualityScore, topic: currentCard.topic, correct: qualityScore >= 3, difficulty: currentCard.difficulty === 'hard' ? .8 : currentCard.difficulty === 'easy' ? .2 : .5, verifiedResult: true } });
    if (currentCard.topic) learningIntelligence.updateMastery(currentCard.topic, qualityScore >= 3, undefined, undefined, reviewEvidenceId);

    // Update profile mastered count
    const profile = storageService.getProfile();
    profile.stats.cardsMastered = updated.filter((c) => c.status === 'mastered').length;
    storageService.saveProfile(profile);

    // Advance to next
    handleNext();
  };

  const handleNext = () => {
    setIsFlipped(false);
    if (filteredCards.length > 0) {
      setCurrentIndex((prev) => (prev + 1) % filteredCards.length);
    }
  };

  const handlePrev = () => {
    setIsFlipped(false);
    if (filteredCards.length > 0) {
      setCurrentIndex((prev) => (prev - 1 + filteredCards.length) % filteredCards.length);
    }
  };

  const handleShuffle = () => {
    const shuffled = [...cards].sort(() => Math.random() - 0.5);
    setCards(shuffled);
    setCurrentIndex(0);
    setIsFlipped(false);
  };

  const handleGenerateCards = async () => {
    setGenerationError('');
    if (!selectedDocId && !topic.trim()) {
      setGenerationError('Add a document or enter a topic to generate flashcards.');
      return;
    }
    setIsGenerating(true);
    try {
      const sourceDoc = documents.find((d) => d.id === selectedDocId);
      const sourceText = sourceDoc ? documentService.citationContextFor(sourceDoc.id).trim() : '';
      if (sourceDoc && sourceText.length < 80) {
        throw new Error(`There is not enough extracted text in ${sourceDoc.name} to create reliable cards. Review the document extraction or upload a clearer/text-based copy.`);
      }
      const deckName = topic || sourceDoc?.name.replace(/\.[^.]+$/, '') || subject;
      setGenerationProgress(sourceDoc ? `Analyzing all extracted text from ${sourceDoc.name}…` : 'Preparing topic…');
      const generated = await apiService.generateFlashcards({
        subject: deckName,
        topic,
        count: cardCount,
        sourceText: sourceText || undefined,
        deckName,
        sourceDocumentId: sourceDoc?.id,
        academicContext: getStudyAiContext(deckName),
        onProgress: setGenerationProgress
      });

      const newCards: Flashcard[] = generated.map((g, idx) => ({
        id: g.id || `fc_${Date.now()}_${idx}`,
        front: g.front,
        back: g.back,
        subject: deckName,
        topic: g.topic || topic || 'General',
        difficulty: g.difficulty || 'medium',
        status: 'new',
        repetitions: 0,
        intervalDays: 1,
        easinessFactor: 2.5,
        deckName,
        sourceDocumentId: sourceDoc?.id,
        sourceReferences: Array.isArray(g.sourceReferences) ? g.sourceReferences : []
      }));

      if (newCards.length !== cardCount) throw new Error(`Requested ${cardCount} cards, but the AI produced ${newCards.length}. Please retry or choose a smaller deck.`);
      const combined = [...newCards, ...cards];
      setCards(combined);
      const deck = { id: `deck_${Date.now()}`, title: `${topic.trim() || sourceDoc?.name.replace(/\.[^.]+$/, '') || 'Study'} Flashcards`, cards: newCards };
      setLastGeneratedDeck(deck);
      rememberGeneratedDeck(deck);
      storageService.saveFlashcards(combined);
      setCurrentIndex(0);
      setIsFlipped(false);
      learningIntelligence.recordEvent({ studentId: storageService.getProfile().id, eventType: 'flashcard_deck_generated', module: 'flashcards', relatedResourceId: sourceDoc?.id, metadata: { count: newCards.length } });
    } catch (e) {
      console.error(e);
      setGenerationError(e instanceof Error ? e.message : 'Flashcard generation failed. Please try again.');
    } finally {
      setIsGenerating(false);
      setGenerationProgress('');
    }
  };

  const handleAddManualCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;

    const manualCard: Flashcard = {
      id: `fc_man_${Date.now()}`,
      front: newFront.trim(),
      back: newBack.trim(),
      subject,
      topic: newTopic.trim() || 'General Concept',
      difficulty: newDifficulty,
      status: 'new',
      repetitions: 0,
      intervalDays: 1,
      easinessFactor: 2.5,
      deckName: subject
    };

    const combined = [manualCard, ...cards];
    setCards(combined);
    storageService.saveFlashcards(combined);
    setNewFront('');
    setNewBack('');
    setShowAddModal(false);
  };

  const handleDeleteCurrent = () => {
    if (!currentCard) return;
    const updated = cards.filter((c) => c.id !== currentCard.id);
    setCards(updated);
    storageService.saveFlashcards(updated);
    setIsFlipped(false);
    setCurrentIndex(0);
  };

  // Stats
  const masteredCount = cards.filter((c) => c.status === 'mastered').length;
  const learningCount = cards.filter((c) => c.status === 'learning').length;
  const dueCount = cards.filter((c) => !c.nextReviewDate || new Date(c.nextReviewDate) <= now).length;

  return (
    <div className="space-y-6">
      
      {/* Top Banner & Flashcard Generator */}
      <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
                SM-2 Spaced Repetition Engine
              </span>
              <span className="text-xs text-slate-400">· Active Recall Mastery</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white">
              AI Flashcard Deck Studio
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl">
              Generates high-yield question & answer pairs from uploaded textbooks, slides, and notes. Uses the SuperMemo-2 spaced repetition algorithm to schedule revisions.
            </p>
          </div>

          {/* Quick Stats Strip */}
          <div className="flex items-center gap-2 sm:gap-4 bg-slate-950/80 p-3 rounded-2xl border border-slate-800 text-xs font-mono">
            <div className="text-center px-2">
              <div className="text-lg font-bold text-amber-400">{dueCount}</div>
              <div className="text-[10px] text-slate-400">Due Today</div>
            </div>
            <div className="w-px h-8 bg-slate-800" />
            <div className="text-center px-2">
              <div className="text-lg font-bold text-cyan-400">{learningCount}</div>
              <div className="text-[10px] text-slate-400">Learning</div>
            </div>
            <div className="w-px h-8 bg-slate-800" />
            <div className="text-center px-2">
              <div className="text-lg font-bold text-emerald-400">{masteredCount}</div>
              <div className="text-[10px] text-slate-400">Mastered</div>
            </div>
          </div>
        </div>

        {generationError && <p role="alert" className="text-sm text-rose-300">{generationError}</p>}
        {/* Generator Controls Strip */}
        <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Optional topic focus (or use the full uploaded document)..."
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-400 outline-none flex-1 min-w-[180px]"
            />

            <DocumentSourcePicker documents={documents} selectedDocId={selectedDocId} onSelect={setSelectedDocId} onDocumentsChange={setDocuments} />

            <input
              type="number"
              value={cardCount}
              min={1}
              max={500}
              onChange={(e) => setCardCount(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
              aria-label="Number of flashcards to generate"
              className="w-24 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-slate-200 outline-none"
            >
            </input>
            <span className="text-slate-400">cards (up to 500 per deck)</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowAddModal(true)}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 inline-flex items-center gap-1.5 font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Card</span>
            </button>

            <button
              onClick={handleGenerateCards}
              disabled={isGenerating}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold inline-flex items-center gap-1.5 shadow-md transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>Generate Deck</span>
            </button>
          </div>
        </div>
        {isGenerating && <p role="status" className="text-xs text-cyan-200">{generationProgress || 'Preparing complete document coverage…'}</p>}
        <StudyJobActivity jobs={studyJobs.jobs} error={studyJobs.error} retry={studyJobs.retry} cancel={studyJobs.cancel} />
      </div>

      {lastGeneratedDeck && <MaterialSavePanel key={lastGeneratedDeck.id} idempotencyKey={lastGeneratedDeck.id} title={lastGeneratedDeck.title} subject={lastGeneratedDeck.cards[0]?.subject || topic || 'Uploaded material'} category="Flashcards" description={`Generated a ${lastGeneratedDeck.cards.length}-card flashcard deck for ${topic || 'the selected source'}.`} fileName={studyMaterialMarkdownFilename(lastGeneratedDeck.title, 'Flashcards')} mimeType="text/markdown; charset=utf-8" content={formatFlashcardExport({ title: lastGeneratedDeck.title, subject: lastGeneratedDeck.cards[0]?.subject || topic || 'Uploaded material', cards: lastGeneratedDeck.cards })} />}

      {/* Filter Tabs & Shuffle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold">
          {[
            { id: 'all', label: `All Cards (${cards.length})` },
            { id: 'due', label: `Due Today (${dueCount})` },
            { id: 'learning', label: `Learning (${learningCount})` },
            { id: 'mastered', label: `Mastered (${masteredCount})` }
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => {
                setFilterMode(f.id as any);
                setCurrentIndex(0);
                setIsFlipped(false);
              }}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                filterMode === f.id
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          onClick={handleShuffle}
          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Shuffle className="w-3.5 h-3.5" />
          <span>Shuffle Deck</span>
        </button>
      </div>

      {/* The 3D Interactive Flashcard Presentation Area */}
      {filteredCards.length > 0 && currentCard ? (
        <div className="max-w-2xl mx-auto space-y-4">
          
          {/* Card Meta Indicator */}
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span className="flex items-center gap-2">
              <span className="text-cyan-400 font-bold">{currentCard.subject}</span>
              <span>·</span>
              <span>{currentCard.topic}</span>
            </span>
            <span className="font-semibold text-slate-300">
              Card {currentIndex + 1} of {filteredCards.length}
            </span>
          </div>

          {/* Interactive Flip Card (Click to Flip) */}
          <div
            onClick={() => setIsFlipped(!isFlipped)}
            className="relative h-80 rounded-3xl p-8 cursor-pointer border border-cyan-500/30 bg-slate-900/90 shadow-2xl backdrop-blur-xl flex flex-col justify-between transition-all duration-300 hover:border-cyan-400/60 select-none group"
          >
            {/* Top Indicator */}
            <div className="flex items-center justify-between text-xs">
              <span className="px-2.5 py-0.5 rounded-full bg-slate-950 border border-slate-800 text-[10px] font-mono font-semibold uppercase text-slate-400">
                {isFlipped ? 'Answer (Reverse)' : 'Question (Prompt)'}
              </span>
              <span className="flex items-center gap-1.5 text-cyan-400/80 text-[11px] font-mono group-hover:text-cyan-300">
                <RotateCw className="w-3.5 h-3.5" />
                <span>Click anywhere to flip</span>
              </span>
            </div>

            {/* Main Center Content */}
            <div className="my-auto text-center px-4">
              <h3 className="text-base sm:text-xl font-bold text-white leading-relaxed">
                <MathText>
                {isFlipped ? currentCard.back : currentCard.front}
                </MathText>
              </h3>
            </div>

            {/* Bottom Meta Bar */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800/80 text-[11px] font-mono text-slate-400">
              <span>Reps: {currentCard.repetitions || 0}</span>
              <span>Interval: {currentCard.intervalDays || 1}d</span>
              <span className={`capitalize font-bold ${
                currentCard.status === 'mastered' ? 'text-emerald-400' : 'text-cyan-400'
              }`}>
                {currentCard.status}
              </span>
            </div>
          </div>

          {isFlipped && currentCard.sourceReferences?.length ? <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
            <span className="font-semibold uppercase tracking-wide">Source:</span>
            {currentCard.sourceReferences.map((reference) => <span key={reference} className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-cyan-200">{reference}</span>)}
          </div> : null}

          {/* SM-2 Spaced Repetition Grading Controls */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-slate-300">
              Rate your recall quality:
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleSm2Review(1)}
                className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                title="Forgot answer (Reset interval to 1 day)"
              >
                Again (1d)
              </button>
              <button
                onClick={() => handleSm2Review(3)}
                className="px-3.5 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-bold transition-colors cursor-pointer"
                title="Recalled with effort"
              >
                Hard
              </button>
              <button
                onClick={() => handleSm2Review(4)}
                className="px-3.5 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-bold transition-colors cursor-pointer"
                title="Good recall"
              >
                Good
              </button>
              <button
                onClick={() => handleSm2Review(5)}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shadow-md transition-transform active:scale-95 cursor-pointer"
                title="Perfect instantaneous recall"
              >
                Easy (Mastered)
              </button>
            </div>
          </div>

          {/* Navigation & Delete Bar */}
          <div className="flex items-center justify-between pt-1">
            <button
              onClick={handlePrev}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>

            <button
              onClick={handleDeleteCurrent}
              className="p-2 rounded-xl text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
              title="Delete this card"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <button
              onClick={handleNext}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

        </div>
      ) : (
        <div className="p-12 text-center rounded-3xl bg-slate-900/60 border border-slate-800 space-y-3">
          <Layers className="w-10 h-10 text-cyan-400 mx-auto" />
          <h3 className="text-base font-bold text-white">No cards in this deck view</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            All reviews completed or no cards generated yet. Click "Generate Deck" or "Create Card" above to build your study collection.
          </p>
        </div>
      )}

      {/* Manual Card Creation Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 [padding-top:max(.75rem,env(safe-area-inset-top))] [padding-bottom:max(.75rem,env(safe-area-inset-bottom))] bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150">
          <div className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-slate-800 bg-slate-900 p-4 text-slate-100 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white text-sm">Create Flashcard</h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddManualCard} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Subtopic</label>
                <input
                  type="text"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="e.g. Dijkstra Invariants, Memory Paging"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Front (Question or Prompt)</label>
                <textarea
                  rows={2}
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  placeholder="What is the time complexity of..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white outline-none focus:border-cyan-400 resize-none"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Back (Answer or Derivation)</label>
                <textarea
                  rows={3}
                  value={newBack}
                  onChange={(e) => setNewBack(e.target.value)}
                  placeholder="The time complexity is bounded by O(log N)..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white outline-none focus:border-cyan-400 resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newFront.trim() || !newBack.trim()}
                  className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
                >
                  Save Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
