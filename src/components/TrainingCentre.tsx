import React from 'react';
import { FileUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { ContactRecord, RelationshipCategory, TrainingExample, TrainingScope } from '../types';

interface TrainingCentreProps {
  contacts: ContactRecord[];
}

const CATEGORIES: RelationshipCategory[] = [
  'New Contact',
  'Acquaintance',
  'Friend',
  'Regular Contact',
  'Business Contact',
  'Potential Customer',
  'Existing Customer',
];

export const TrainingCentre: React.FC<TrainingCentreProps> = ({ contacts }) => {
  const [examples, setExamples] = React.useState<TrainingExample[]>([]);
  const [exampleType, setExampleType] = React.useState<TrainingExample['exampleType']>('correction');
  const [inputText, setInputText] = React.useState('');
  const [originalAiReply, setOriginalAiReply] = React.useState('');
  const [preferredReply, setPreferredReply] = React.useState('');
  const [scope, setScope] = React.useState<TrainingScope>('category');
  const [scopeTarget, setScopeTarget] = React.useState<string>('Friend');

  const [exportRawText, setExportRawText] = React.useState('');
  const [screenshotFile, setScreenshotFile] = React.useState<File | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [analysisResult, setAnalysisResult] = React.useState<{
    extractedText: string;
    styleSummary: string;
    suggestedPairs: Array<{ inputText: string; preferredReply: string }>;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.getTraining().then(setExamples).catch(() => {});
  }, []);

  const handleScopeChange = (nextScope: TrainingScope) => {
    setScope(nextScope);
    if (nextScope === 'global') setScopeTarget('all');
    else if (nextScope === 'category') setScopeTarget('Friend');
    else setScopeTarget(contacts[0]?.id || '');
  };

  const handleAddExample = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const updated = await api.addTraining({
        exampleType,
        inputText,
        originalAiReply: originalAiReply || undefined,
        preferredReply,
        scope,
        scopeTarget,
      });
      setExamples(updated);
      setInputText('');
      setOriginalAiReply('');
      setPreferredReply('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAnalyzeMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAnalyzing(true);
    try {
      const fd = new FormData();
      fd.append('rawText', exportRawText);
      if (screenshotFile) {
        fd.append('screenshot', screenshotFile);
      }
      const res = await api.analyzeTraining(fd);
      setAnalysisResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleApproveSuggestion = async (pair: { inputText: string; preferredReply: string }) => {
    setError(null);
    try {
      const updated = await api.addTraining({
        exampleType: 'conversation_export',
        inputText: pair.inputText,
        preferredReply: pair.preferredReply,
        scope: 'global',
        scopeTarget: 'all',
      });
      setExamples(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const updated = await api.deleteTraining(id);
      setExamples(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Add Manual Q&A / Correction / Instruction */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Add Scoped Correction, Q&amp;A or Instruction
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Choose whether each rule applies to one specific contact, one relationship category, or all conversations.
            </p>
          </div>

          <form onSubmit={handleAddExample} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="train-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Example Type
                </label>
                <select
                  id="train-type"
                  value={exampleType}
                  onChange={(e) => setExampleType(e.target.value as TrainingExample['exampleType'])}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="correction">Correction to AI Reply</option>
                  <option value="qa_pair">Preferred Q&amp;A Pair</option>
                  <option value="instruction">Custom Instruction</option>
                  <option value="writing_sample">Personal Writing Sample</option>
                </select>
              </div>

              <div>
                <label htmlFor="train-scope" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Rule Scope
                </label>
                <select
                  id="train-scope"
                  value={scope}
                  onChange={(e) => handleScopeChange(e.target.value as TrainingScope)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="contact">Single Contact Only</option>
                  <option value="category">One Relationship Category</option>
                  <option value="global">All Conversations</option>
                </select>
              </div>
            </div>

            {scope !== 'global' && (
              <div>
                <label htmlFor="train-target" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {scope === 'contact' ? 'Target Contact' : 'Target Category'}
                </label>
                <select
                  id="train-target"
                  value={scopeTarget}
                  onChange={(e) => setScopeTarget(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {scope === 'contact'
                    ? contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName} ({c.relationshipCategory})
                        </option>
                      ))
                    : CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="train-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Incoming Message or Topic
              </label>
              <input
                id="train-input"
                type="text"
                required
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder='e.g. "Are you free this evening?"'
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {exampleType === 'correction' && (
              <div>
                <label htmlFor="train-orig" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Original AI Response (Optional)
                </label>
                <input
                  id="train-orig"
                  type="text"
                  value={originalAiReply}
                  onChange={(e) => setOriginalAiReply(e.target.value)}
                  placeholder='e.g. "Okay, I will check."'
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            )}

            <div>
              <label htmlFor="train-preferred" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Your Preferred Response / Instruction
              </label>
              <textarea
                id="train-preferred"
                rows={3}
                required
                value={preferredReply}
                onChange={(e) => setPreferredReply(e.target.value)}
                placeholder='e.g. "Haan, dekh ke batata hun."'
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Save Approved Training Example</span>
            </button>
          </form>
        </section>

        {/* Export & Screenshot Analysis */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Analyze Conversation Exports or Screenshots
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Paste Telegram chat exports or upload a screenshot image to extract text and analyze your communication patterns with NVIDIA NIM.
            </p>
          </div>

          <form onSubmit={handleAnalyzeMaterial} className="space-y-4">
            <div>
              <label htmlFor="export-text" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Telegram Export / Writing Sample Text
              </label>
              <textarea
                id="export-text"
                rows={4}
                value={exportRawText}
                onChange={(e) => setExportRawText(e.target.value)}
                placeholder="Paste conversation snippets or writing samples here..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="export-screenshot" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Chat Screenshot (Optional Image OCR)
              </label>
              <div className="mt-1.5 flex items-center gap-3">
                <input
                  id="export-screenshot"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setScreenshotFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:file:border-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={analyzing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {screenshotFile ? <FileUp className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span>{analyzing ? 'Analyzing with NVIDIA NIM...' : 'Extract & Analyze Style'}</span>
            </button>
          </form>

          {analysisResult && (
            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Extracted Style Profile
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {analysisResult.styleSummary}
              </p>
              {analysisResult.suggestedPairs.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Suggested Training Pairs
                  </div>
                  {analysisResult.suggestedPairs.map((pair, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="text-slate-600 dark:text-slate-400">Input: {pair.inputText}</div>
                      <div className="font-medium text-slate-900 dark:text-white">Reply: {pair.preferredReply}</div>
                      <div>
                        <button
                          type="button"
                          onClick={() => handleApproveSuggestion(pair)}
                          className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                        >
                          Approve &amp; Save
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Saved Training Examples */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Approved Personality Training Material ({examples.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {examples.map((ex) => (
            <div key={ex.id} className="flex items-start justify-between gap-4 px-6 py-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 capitalize dark:text-slate-200">
                    {ex.exampleType.replace('_', ' ')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">Scope: {ex.scope} ({ex.scopeTarget})</span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Input:</span> {ex.inputText}
                </div>
                {ex.originalAiReply && (
                  <div className="text-xs text-slate-400 line-through">
                    AI Draft: {ex.originalAiReply}
                  </div>
                )}
                <div className="text-sm text-slate-900 dark:text-white">{ex.preferredReply}</div>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(ex.id)}
                aria-label={`Remove training example ${ex.id}`}
                className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
