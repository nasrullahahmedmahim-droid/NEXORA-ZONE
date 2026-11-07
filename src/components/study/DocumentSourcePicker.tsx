import React, { useRef, useState } from 'react';
import { DocumentItem } from '../../types';
import { storageService } from '../../services/storage';
import { documentService } from '../../services/documents';
import { UploadCloud } from 'lucide-react';

interface DocumentSourcePickerProps {
  documents: DocumentItem[];
  selectedDocId: string;
  onSelect: (id: string) => void;
  onDocumentsChange: (documents: DocumentItem[]) => void;
}

export const DocumentSourcePicker: React.FC<DocumentSourcePickerProps> = ({ documents, selectedDocId, onSelect, onDocumentsChange }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const result = await documentService.upload(file, storageService.getProfile().id);
      if (result.error || !result.document) throw new Error(result.error || 'Document extraction returned no document.');
      const parsed = result.document;
      if (!parsed.extractedText?.trim() && !parsed.pages?.some((page) => page.text?.trim())) throw new Error('No readable content was extracted. This file may be empty, encrypted, or unsupported.');
      const next = [parsed, ...documents.filter((doc) => doc.id !== parsed.id)];
      storageService.saveDocuments(next);
      onDocumentsChange(next);
      onSelect(parsed.id);
    } catch (err: any) {
      setError(err?.message || 'Document analysis failed. Please try another file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={selectedDocId} onChange={(event) => onSelect(event.target.value)} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-cyan-300 outline-none max-w-[220px] truncate" aria-label="Choose study document">
        <option value="">Use a topic instead</option>
        {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
      </select>
      <input ref={inputRef} type="file" accept=".pdf,.pptx,.docx,.txt,.md,.markdown,.csv,.xlsx,.png,.jpg,.jpeg,.webp" onChange={upload} className="hidden" />
      <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="px-3 py-2 rounded-xl bg-slate-900 border border-cyan-500/30 text-cyan-300 hover:bg-slate-800 text-xs inline-flex items-center gap-1.5 disabled:opacity-50">
        <UploadCloud className="w-4 h-4" />{busy ? 'Analyzing…' : 'Add document'}
      </button>
      {error && <span role="alert" className="w-full text-xs text-rose-300">{error}</span>}
    </div>
  );
};
