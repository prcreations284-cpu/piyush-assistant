import React from 'react';
import { Check, Save } from 'lucide-react';
import { api } from '../api/client';
import type { LanguagePreference, PersonaGender, PersonalityConfig } from '../types';

interface PersonalityStudioProps {
  personality: PersonalityConfig;
  onUpdated: (next: PersonalityConfig) => void;
}

export const PersonalityStudio: React.FC<PersonalityStudioProps> = ({
  personality,
  onUpdated,
}) => {
  const [form, setForm] = React.useState<PersonalityConfig>(personality);
  const [saving, setSaving] = React.useState(false);
  const [savedBanner, setSavedBanner] = React.useState(false);

  React.useEffect(() => {
    setForm(personality);
  }, [personality]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedBanner(false);
    try {
      const next = await api.updatePersonality(form);
      onUpdated(next);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 3000);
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Core Identity, Gender & Language */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:col-span-6">
          <div className="border-b border-slate-200 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Identity, Gender Persona &amp; Language
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Configure your AI&apos;s persona independently of your account profile. Gender controls Hindi &amp; Hinglish verb inflection consistently.
            </p>
          </div>

          <div>
            <label htmlFor="persona-name" className="block text-xs font-medium text-slate-700">
              Persona Name
            </label>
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
                <option value="none">None</option>
                <option value="minimal">Minimal</option>
                <option value="moderate">Moderate</option>
              </select>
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

        <div className="flex items-center justify-end gap-3 pt-2">
          {savedBanner && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <Check className="h-4 w-4" />
              <span>Personality configuration saved</span>
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving...' : 'Save Personality Settings'}</span>
          </button>
        </div>
      </section>
    </form>
  );
};
