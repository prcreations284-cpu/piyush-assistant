import React from 'react';
import { ExternalLink, Link2, Mic, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { LanguagePreference, LinkResource, PersonaGender, VoiceClip } from '../types';

const VOICE_CATEGORIES: VoiceClip['category'][] = [
  'Greetings',
  'Casual replies',
  'Thank-you messages',
  'General responses',
  'Business conversations',
  'Availability',
  'Custom recordings',
];

const LINK_CATEGORIES: LinkResource['category'][] = [
  'Instagram',
  'Website',
  'Business page',
  'Google Drive',
  'Portfolio',
  'Product',
  'Booking',
  'Social media',
];

export const VoiceAndLinksView: React.FC = () => {
  const [voices, setVoices] = React.useState<VoiceClip[]>([]);
  const [links, setLinks] = React.useState<LinkResource[]>([]);
  const [voiceSearch, setVoiceSearch] = React.useState('');
  const [voiceCategoryFilter, setVoiceCategoryFilter] = React.useState<string>('All');

  const [vLabel, setVLabel] = React.useState('');
  const [vCategory, setVCategory] = React.useState<VoiceClip['category']>('Greetings');
  const [vTags, setVTags] = React.useState('');
  const [vTranscript, setVTranscript] = React.useState('');
  const [vGender, setVGender] = React.useState<PersonaGender | 'any'>('female');
  const [vLanguage, setVLanguage] = React.useState<LanguagePreference>('hinglish');
  const [vFile, setVFile] = React.useState<File | null>(null);

  const [lTitle, setLTitle] = React.useState('');
  const [lCategory, setLCategory] = React.useState<LinkResource['category']>('Website');
  const [lUrl, setLUrl] = React.useState('');
  const [lDesc, setLDesc] = React.useState('');
  const [lKeywords, setLKeywords] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const audioInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    api.getVoices().then(setVoices).catch((err) => setError((err as Error).message));
    api.getLinks().then(setLinks).catch((err) => setError((err as Error).message));
  }, []);

  const handleUploadVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const fd = new FormData();
      fd.append('label', vLabel);
      fd.append('category', vCategory);
      fd.append('situationalTags', vTags);
      fd.append('transcript', vTranscript);
      fd.append('genderMatch', vGender);
      fd.append('language', vLanguage);
      if (vFile) fd.append('audio', vFile);

      const updated = await api.uploadVoice(fd);
      setVoices(updated);
      setVLabel('');
      setVTags('');
      setVTranscript('');
      setVFile(null);
      if (audioInputRef.current) audioInputRef.current.value = '';
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const updated = await api.addLink({
        title: lTitle,
        category: lCategory,
        url: lUrl,
        description: lDesc,
        triggerKeywords: lKeywords,
      });
      setLinks(updated);
      setLTitle('');
      setLUrl('');
      setLDesc('');
      setLKeywords('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteVoice = async (id: string) => {
    setError(null);
    try {
      const updated = await api.deleteVoice(id);
      setVoices(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteLink = async (id: string) => {
    setError(null);
    try {
      const updated = await api.deleteLink(id);
      setLinks(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filteredVoices = voices.filter((v) => {
    const matchesCat = voiceCategoryFilter === 'All' || v.category === voiceCategoryFilter;
    const matchesQuery =
      !voiceSearch.trim() ||
      v.label.toLowerCase().includes(voiceSearch.toLowerCase()) ||
      v.situationalTags.toLowerCase().includes(voiceSearch.toLowerCase()) ||
      v.transcript.toLowerCase().includes(voiceSearch.toLowerCase());
    return matchesCat && matchesQuery;
  });

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-medium text-red-700 underline hover:text-red-900 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Voice Library */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 xl:col-span-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Pre-Recorded Voice Library ({voices.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Upload your own audio recordings (.ogg, .mp3, .wav). The AI selects a matching recording only when contextually relevant and never claims an old clip was freshly recorded.
          </p>
        </div>

        <form
          onSubmit={handleUploadVoice}
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="v-label" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Clip Label
              </label>
              <input
                id="v-label"
                type="text"
                required
                value={vLabel}
                onChange={(e) => setVLabel(e.target.value)}
                placeholder="e.g. Morning Greeting"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="v-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                id="v-category"
                value={vCategory}
                onChange={(e) => setVCategory(e.target.value as VoiceClip['category'])}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {VOICE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="v-gender" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Persona Match
              </label>
              <select
                id="v-gender"
                value={vGender}
                onChange={(e) => setVGender(e.target.value as PersonaGender | 'any')}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="any">Any</option>
              </select>
            </div>
            <div>
              <label htmlFor="v-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Language
              </label>
              <select
                id="v-lang"
                value={vLanguage}
                onChange={(e) => setVLanguage(e.target.value as LanguagePreference)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="hinglish">Hinglish</option>
                <option value="hindi">Hindi</option>
                <option value="english">English</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="v-tags" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Situational Trigger Keywords (Comma-separated)
            </label>
            <input
              id="v-tags"
              type="text"
              value={vTags}
              onChange={(e) => setVTags(e.target.value)}
              placeholder="e.g. hi, hello, namaste, morning"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="v-transcript" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Transcript / Spoken Words
            </label>
            <input
              id="v-transcript"
              type="text"
              required
              value={vTranscript}
              onChange={(e) => setVTranscript(e.target.value)}
              placeholder="Exact words spoken in the recording"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="v-file" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Audio File (.ogg, .mp3, .wav, .m4a)
            </label>
            <input
              ref={audioInputRef}
              id="v-file"
              type="file"
              accept="audio/*"
              onChange={(e) => setVFile(e.target.files?.[0] || null)}
              className="mt-1 block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:py-1 file:text-xs file:font-medium dark:file:border-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200"
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Mic className="h-3.5 w-3.5" />
            <span>Add Voice Recording</span>
          </button>
        </form>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="search"
            placeholder="Search voice clips..."
            value={voiceSearch}
            onChange={(e) => setVoiceSearch(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <select
            aria-label="Filter voice clips by category"
            value={voiceCategoryFilter}
            onChange={(e) => setVoiceCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            <option value="All">All Categories</option>
            {VOICE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredVoices.map((clip) => (
            <div key={clip.id} className="py-3.5 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">{clip.label}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {clip.category} · <span className="capitalize">{clip.language}</span> · {clip.genderMatch} ·{' '}
                    <span className="font-mono tabular-nums">{clip.durationSeconds}s</span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete voice clip ${clip.label}`}
                  onClick={() => handleDeleteVoice(clip.id)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">&ldquo;{clip.transcript}&rdquo;</p>
              {clip.fileUrl ? (
                <audio controls src={clip.fileUrl} className="h-8 w-full" />
              ) : (
                <div className="text-xs text-amber-700 dark:text-amber-400">
                  No audio file attached yet — upload an .ogg/.mp3 file to enable Telegram voice playback.
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Smart Link Library */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 xl:col-span-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Smart Approved Link Library ({links.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Only pre-approved URLs stored here can be shared contextually by NVIDIA NIM. Unapproved or invented links are strictly blocked.
          </p>
        </div>

        <form
          onSubmit={handleAddLink}
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="l-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Resource Title
              </label>
              <input
                id="l-title"
                type="text"
                required
                value={lTitle}
                onChange={(e) => setLTitle(e.target.value)}
                placeholder="e.g. Instagram Profile"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="l-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                id="l-cat"
                value={lCategory}
                onChange={(e) => setLCategory(e.target.value as LinkResource['category'])}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {LINK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="l-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Approved URL
            </label>
            <input
              id="l-url"
              type="url"
              required
              value={lUrl}
              onChange={(e) => setLUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="l-keywords" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Contextual Trigger Keywords
            </label>
            <input
              id="l-keywords"
              type="text"
              value={lKeywords}
              onChange={(e) => setLKeywords(e.target.value)}
              placeholder="e.g. portfolio, work, instagram, book, pricing"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="l-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <input
              id="l-desc"
              type="text"
              value={lDesc}
              onChange={(e) => setLDesc(e.target.value)}
              placeholder="When should the AI share this link?"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Approved Link</span>
          </button>
        </form>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {links.map((link) => (
            <div key={link.id} className="py-3.5 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <Link2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="text-sm font-medium text-slate-900 dark:text-white">{link.title}</span>
                  <span className="text-xs text-slate-400">· {link.category}</span>
                </div>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-mono text-blue-600 hover:underline break-all dark:text-blue-400"
                >
                  <span>{link.url}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                <p className="text-xs text-slate-600 dark:text-slate-400">{link.description}</p>
                <div className="text-xs text-slate-400">Triggers: {link.triggerKeywords}</div>
              </div>
              <button
                type="button"
                aria-label={`Delete link ${link.title}`}
                onClick={() => handleDeleteLink(link.id)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>
      </div>
    </div>
  );
};
