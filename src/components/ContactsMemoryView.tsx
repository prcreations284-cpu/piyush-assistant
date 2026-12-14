import React from 'react';
import { Edit3, Plus, Save, Trash2, UserPlus } from 'lucide-react';
import { api } from '../api/client';
import type {
  ContactRecord,
  DecisionAction,
  LanguagePreference,
  MemoryItem,
  RelationshipCategory,
} from '../types';

interface ContactsMemoryViewProps {
  contacts: ContactRecord[];
  onRefreshContacts: () => Promise<void>;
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

const MEMORY_TYPES: MemoryItem['memoryType'][] = [
  'hobby',
  'interest',
  'topic',
  'preference',
  'discussion',
  'pending_question',
  'personal_detail',
  'product_interest',
];

export const ContactsMemoryView: React.FC<ContactsMemoryViewProps> = ({
  contacts,
  onRefreshContacts,
}) => {
  const [selectedId, setSelectedId] = React.useState<string>(contacts[0]?.id || '');
  const [search, setSearch] = React.useState('');
  const [memories, setMemories] = React.useState<MemoryItem[]>([]);
  const [newMemType, setNewMemType] = React.useState<MemoryItem['memoryType']>('preference');
  const [newMemContent, setNewMemContent] = React.useState('');
  const [editingMemId, setEditingMemId] = React.useState<string | null>(null);
  const [editingMemContent, setEditingMemContent] = React.useState('');
  const [editingMemType, setEditingMemType] = React.useState<MemoryItem['memoryType']>('preference');

  const [showAddContact, setShowAddContact] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [newUsername, setNewUsername] = React.useState('');
  const [newCategory, setNewCategory] = React.useState<RelationshipCategory>('New Contact');
  const [error, setError] = React.useState<string | null>(null);

  const selectedContact = contacts.find((c) => c.id === selectedId) || contacts[0] || null;

  React.useEffect(() => {
    if (!selectedContact && contacts[0]) {
      setSelectedId(contacts[0].id);
    }
  }, [contacts, selectedContact]);

  React.useEffect(() => {
    if (selectedContact) {
      api.getMemories(selectedContact.id).then(setMemories).catch((err) => setError((err as Error).message));
    } else {
      setMemories([]);
    }
  }, [selectedContact?.id]);

  const filteredContacts = contacts.filter(
    (c) =>
      c.displayName.toLowerCase().includes(search.toLowerCase()) ||
      c.username.toLowerCase().includes(search.toLowerCase()) ||
      c.relationshipCategory.toLowerCase().includes(search.toLowerCase())
  );

  const handleUpdateContact = async (patch: Partial<ContactRecord>) => {
    if (!selectedContact) return;
    setError(null);
    try {
      await api.updateContact(selectedContact.id, patch);
      await onRefreshContacts();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(null);
    try {
      await api.createContact({
        displayName: newName,
        username: newUsername,
        relationshipCategory: newCategory,
      });
      setNewName('');
      setNewUsername('');
      setShowAddContact(false);
      await onRefreshContacts();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContact || !newMemContent.trim()) return;
    setError(null);
    try {
      const updated = await api.addMemory(selectedContact.id, newMemType, newMemContent);
      setMemories(updated);
      setNewMemContent('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveMemoryEdit = async (memId: string) => {
    if (!selectedContact) return;
    setError(null);
    try {
      await api.updateMemory(memId, editingMemType, editingMemContent);
      setEditingMemId(null);
      const updated = await api.getMemories(selectedContact.id);
      setMemories(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteMemory = async (memId: string) => {
    if (!selectedContact) return;
    setError(null);
    try {
      await api.deleteMemory(memId);
      const updated = await api.getMemories(selectedContact.id);
      setMemories(updated);
    } catch (err) {
      setError((err as Error).message);
    }
  };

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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Contacts Directory */}
      <section className="rounded-xl border border-slate-200 bg-white lg:col-span-4 flex flex-col dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-4 space-y-3 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Authorised Contacts ({contacts.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowAddContact(!showAddContact)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>

          {showAddContact && (
            <form
              onSubmit={handleAddContact}
              className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
            >
              <input
                type="text"
                required
                placeholder="Display Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <input
                type="text"
                placeholder="@username (optional)"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as RelationshipCategory)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="w-full rounded-md bg-blue-600 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                Save Contact
              </button>
            </form>
          )}

          <div>
            <label htmlFor="contact-search" className="sr-only">
              Search authorised contacts
            </label>
            <input
              id="contact-search"
              type="search"
              placeholder="Search name, username, category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-200 overflow-y-auto max-h-[620px] dark:divide-slate-800">
          {filteredContacts.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No contacts yet for this assistant. Add a contact above or connect Telegram to sync incoming private chats.
            </p>
          ) : (
            filteredContacts.map((contact) => {
              const active = selectedContact?.id === contact.id;
              return (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => setSelectedId(contact.id)}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    active ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm font-medium ${active ? 'text-blue-900 dark:text-blue-200' : 'text-slate-900 dark:text-white'}`}>
                      {contact.displayName}
                    </span>
                    <span className="font-mono text-xs text-slate-400">{contact.username}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{contact.relationshipCategory}</span>
                    <span aria-hidden="true">·</span>
                    <span>{contact.manualTakeover ? 'Manual' : contact.automationAllowed ? 'AI On' : 'AI Off'}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Contact Rules + Isolated Memory */}
      {selectedContact && (
        <div className="space-y-6 lg:col-span-8">
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {selectedContact.displayName}
                </h2>
                <div className="mt-0.5 text-xs text-slate-500 font-mono dark:text-slate-400">
                  {selectedContact.telegramUserId} · {selectedContact.username || 'No username'} · {selectedContact.phone || 'Phone hidden'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleUpdateContact({ manualTakeover: !selectedContact.manualTakeover })}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedContact.manualTakeover
                      ? 'bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {selectedContact.manualTakeover ? 'Manual Takeover Active' : 'Enable Manual Takeover'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="c-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Relationship Category
                </label>
                <select
                  id="c-category"
                  value={selectedContact.relationshipCategory}
                  onChange={(e) =>
                    handleUpdateContact({
                      relationshipCategory: e.target.value as RelationshipCategory,
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="c-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Language Preference
                </label>
                <select
                  id="c-lang"
                  value={selectedContact.languageOverride}
                  onChange={(e) =>
                    handleUpdateContact({
                      languageOverride: e.target.value as LanguagePreference | 'inherit',
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="inherit">Use Global Setting</option>
                  <option value="auto">Automatic Detection</option>
                  <option value="hindi">Hindi</option>
                  <option value="english">English</option>
                  <option value="hinglish">Hinglish</option>
                </select>
              </div>

              <div>
                <label htmlFor="c-rule" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Decision Rule Override
                </label>
                <select
                  id="c-rule"
                  value={selectedContact.customRuleAction}
                  onChange={(e) =>
                    handleUpdateContact({
                      customRuleAction: e.target.value as DecisionAction | 'auto',
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="auto">Dynamic Decision Engine</option>
                  <option value="reply_immediately">Reply Immediately</option>
                  <option value="reply_delayed">Reply After Delay</option>
                  <option value="request_approval">Always Request Approval</option>
                  <option value="wait_for_context">Wait for Context</option>
                  <option value="ask_followup">Ask Follow-Up Question</option>
                  <option value="notify_admin">Notify Admin</option>
                  <option value="transfer_manual">Transfer to Manual</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={selectedContact.automationAllowed}
                  onChange={(e) => handleUpdateContact({ automationAllowed: e.target.checked })}
                  className="rounded border-slate-300 accent-blue-600"
                />
                <span>Allow AI Automation</span>
              </label>

              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={selectedContact.promotionalOptIn}
                  onChange={(e) => handleUpdateContact({ promotionalOptIn: e.target.checked })}
                  className="rounded border-slate-300 accent-blue-600"
                />
                <span>Eligible for Weekly Product Promotions</span>
              </label>
            </div>
          </section>

          {/* Isolated Per-Contact Memory Engine */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Isolated Relationship Memory — {selectedContact.displayName}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Strictly isolated to this assistant and Telegram user ID. Never exposed to other contacts or users.
              </p>
            </div>

            <form onSubmit={handleAddMemory} className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="mem-type" className="sr-only">
                Memory type
              </label>
              <select
                id="mem-type"
                value={newMemType}
                onChange={(e) => setNewMemType(e.target.value as MemoryItem['memoryType'])}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {MEMORY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace('_', ' ')}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={newMemContent}
                onChange={(e) => setNewMemContent(e.target.value)}
                placeholder={`Add memory for ${selectedContact.displayName}...`}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Memory</span>
              </button>
            </form>

            {memories.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No memories stored for {selectedContact.displayName} yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {memories.map((mem) => (
                  <div key={mem.id} className="py-3 flex items-start justify-between gap-4">
                    {editingMemId === mem.id ? (
                      <div className="flex-1 flex flex-col sm:flex-row gap-2">
                        <select
                          value={editingMemType}
                          onChange={(e) => setEditingMemType(e.target.value as MemoryItem['memoryType'])}
                          className="rounded-md border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        >
                          {MEMORY_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t.replace('_', ' ')}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={editingMemContent}
                          onChange={(e) => setEditingMemContent(e.target.value)}
                          className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveMemoryEdit(mem.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white"
                        >
                          <Save className="h-3 w-3" />
                          <span>Save</span>
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium capitalize text-slate-700 dark:text-slate-300">
                            {mem.memoryType.replace('_', ' ')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Source: {mem.source}</span>
                        </div>
                        <p className="mt-1 text-sm text-slate-900 dark:text-white">{mem.content}</p>
                      </div>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Edit memory ${mem.id}`}
                        onClick={() => {
                          setEditingMemId(mem.id);
                          setEditingMemContent(mem.content);
                          setEditingMemType(mem.memoryType);
                        }}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete memory ${mem.id}`}
                        onClick={() => handleDeleteMemory(mem.id)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      </div>
    </div>
  );
};
