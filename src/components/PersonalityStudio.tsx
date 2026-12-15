import React from 'react';
import { Check, MessageSquarePlus, RotateCcw, Save } from 'lucide-react';
import { api } from '../api/client';
import type { LanguagePreference, PersonaGender, PersonalityConfig } from '../types';

interface PersonalityStudioProps {
  personality: PersonalityConfig;
  onUpdated: (next: PersonalityConfig) => void;
  onNavigateTraining: () => void;
}

export const PersonalityStudio: React.FC<PersonalityStudioProps> = ({
  personality,
  onUpdated,
  onNavigateTraining,
}) => {
  const [form, setForm] = React.useState<PersonalityConfig>(personality);
  const [saving, setSaving] = React.useState(false);
  const [savedBanner, setSavedBanner] = React.useState<string | null>(null);
  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [confirmReset, setConfirmReset] = React.useState(false);

  React.useEffect(() => {
    setForm(personality);
  }, [personality]);

  const showSaved = (msg: string) => {
    setSavedBanner(msg);
    setErrorBanner(null);
    window.setTimeout(() => {
      setSavedBanner((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.personaName.trim()) {
      setErrorBanner('Assistant Name cannot be empty.');
      return;
    }
    setSaving(true);
    setSavedBanner(null);
    try {
      const next = await api.updatePersonality({
        ...form,
        personaName: form.personaName.trim(),
      });
      onUpdated(next);
      showSaved('Personality settings saved');
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefaultName = async () => {
    setSaving(true);
    try {
      const next = await api.restoreDefaultName();
      setForm(next);
      onUpdated(next);
      showSaved(`Assistant Name restored to ${next.personaName}`);
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetPersonality = async () => {
    setSaving(true);
    try {
      const next = await api.resetPersonality();
      setForm(next);
      onUpdated(next);
      setConfirmReset(false);
      showSaved(`Personality reset to ${next.personaName} default`);
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const grammarExample =
    form.gender === 'male'
      ? '"Haan, samajh gaya. Main dekh ke batata hoon."'
      : form.gender === 'female'
        ? '"Haan, samajh gayi. Main dekh ke batati hoon."'
        : '"Haan, bilkul clear hai. Check karke update mil jayega."';

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            {form.personaName || 'Sakshi'} — Personality &amp; Conversational Style
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Custom training instructions from Train Your Assistant take Priority 1 over these baseline personality settings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNavigateTraining}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>Train Your Assistant</span>
          </button>

          {confirmReset ? (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs">
              <span className="font-medium text-red-800 whitespace-nowrap">Reset to Sakshi?</span>
              <button
                type="button"
                disabled={saving}
                onClick={handleResetPersonality}
                className="rounded bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-red-200 hover:text-red-700 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Personality</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Core Identity, Gender & Language */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:col-span-6">
          <div className="border-b border-slate-200 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Identity, Gender Persona &amp; Language
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Change Assistant Name anytime or tune gender &amp; language. Gender controls Hindi &amp; Hinglish verb inflection consistently.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="persona-name" className="block text-xs font-medium text-slate-700">
                Assistant Name
              </label>
              <button
                type="button"
                disabled={saving || form.personaName.trim() === 'Sakshi'}
                onClick={handleRestoreDefaultName}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:text-slate-400 whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restore Default (Sakshi)</span>
              </button>
            </div>
            <input
              id="persona-name"
              type="text"
              required
              value={form.personaName}
              onChange={(e) => setForm({ ...form, personaName: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Gender Persona (Determines Grammatical Inflection)
            </span>
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-100 p-1">
              {(['male', 'female', 'neutral'] as PersonaGender[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setForm({ ...form, gender: g })}
                  className={`rounded-md py-2 text-xs font-medium capitalize transition-colors ${
                    form.gender === g
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Grammar preview: <span className="font-medium text-slate-900">{grammarExample}</span>
            </p>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Default Language Mode
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'hindi', label: 'Hindi' },
                  { id: 'english', label: 'English' },
                  { id: 'hinglish', label: 'Hinglish' },
                  { id: 'auto', label: 'Auto Detect' },
                ] as Array<{ id: LanguagePreference; label: string }>
              ).map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => setForm({ ...form, language: lang.id })}
                  className={`rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    form.language === lang.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="availability-status" className="block text-xs font-medium text-slate-700">
              Real Availability Status (Used When Contacts Ask If You Are Free)
            </label>
            <input
              id="availability-status"
              type="text"
              value={form.availabilityStatus}
              onChange={(e) => setForm({ ...form, availabilityStatus: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </section>

        {/* Tone Calibration */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:col-span-6">
          <div className="border-b border-slate-200 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Tone, Length &amp; Expressiveness
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Calibrate formality, humour, warmth, reply length, and emoji usage.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <label htmlFor="slider-formality">Formality</label>
                <span className="font-mono tabular-nums text-slate-500">{form.formality} / 10</span>
              </div>
              <input
                id="slider-formality"
                type="range"
                min={1}
                max={10}
                value={form.formality}
                onChange={(e) => setForm({ ...form, formality: Number(e.target.value) })}
                className="mt-1.5 w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <label htmlFor="slider-humour">Humour</label>
                <span className="font-mono tabular-nums text-slate-500">{form.humour} / 10</span>
              </div>
              <input
                id="slider-humour"
                type="range"
                min={1}
                max={10}
                value={form.humour}
                onChange={(e) => setForm({ ...form, humour: Number(e.target.value) })}
                className="mt-1.5 w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700">
                <label htmlFor="slider-emotional">Emotional Warmth</label>
                <span className="font-mono tabular-nums text-slate-500">{form.emotionalTone} / 10</span>
              </div>
              <input
                id="slider-emotional"
                type="range"
                min={1}
                max={10}
                value={form.emotionalTone}
                onChange={(e) => setForm({ ...form, emotionalTone: Number(e.target.value) })}
                className="mt-1.5 w-full accent-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sentence-length" className="block text-xs font-medium text-slate-700">
                Sentence Length
              </label>
              <select
                id="sentence-length"
                value={form.sentenceLength}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sentenceLength: e.target.value as PersonalityConfig['sentenceLength'],
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="short">Short (1–2 lines)</option>
                <option value="medium">Medium (2–4 lines)</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>

            <div>
              <label htmlFor="emoji-freq" className="block text-xs font-medium text-slate-700">
                Emoji Frequency
              </label>
              <select
                id="emoji-freq"
                value={form.emojiFrequency}
                onChange={(e) =>
                  setForm({
                    ...form,
                    emojiFrequency: e.target.value as PersonalityConfig['emojiFrequency'],
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="none">None (0 emojis)</option>
                <option value="minimal">Minimal (1 / 10 msgs)</option>
                <option value="moderate">Standard (1 / 10 msgs)</option>
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Strict limit: at most 1 allowed emoji once every 10 outgoing messages.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Behavioral Rules */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Vocabulary &amp; Situational Behaviour Rules
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="vocab-notes" className="block text-xs font-medium text-slate-700">
              Vocabulary &amp; Phrasing Notes
            </label>
            <textarea
              id="vocab-notes"
              rows={3}
              value={form.vocabularyNotes}
              onChange={(e) => setForm({ ...form, vocabularyNotes: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="conv-behaviour" className="block text-xs font-medium text-slate-700">
              Conversational Behaviour
            </label>
            <textarea
              id="conv-behaviour"
              rows={3}
              value={form.conversationalBehaviour}
              onChange={(e) => setForm({ ...form, conversationalBehaviour: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prof-behaviour" className="block text-xs font-medium text-slate-700">
              Professional Behaviour
            </label>
            <textarea
              id="prof-behaviour"
              rows={3}
              value={form.professionalBehaviour}
              onChange={(e) => setForm({ ...form, professionalBehaviour: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="casual-behaviour" className="block text-xs font-medium text-slate-700">
              Casual Behaviour
            </label>
            <textarea
              id="casual-behaviour"
              rows={3}
              value={form.casualBehaviour}
              onChange={(e) => setForm({ ...form, casualBehaviour: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {errorBanner && (
            <span className="text-xs font-medium text-red-700">{errorBanner}</span>
          )}
          {savedBanner && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <Check className="h-4 w-4" />
              <span>{savedBanner}</span>
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </section>
    </form>
  );
};
