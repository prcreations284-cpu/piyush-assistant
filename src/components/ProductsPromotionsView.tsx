import React from 'react';
import { Package, Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type {
  ProductItem,
  PromotionHistoryItem,
  RelationshipCategory,
  WeeklyPromotionSettings,
} from '../types';

const ALL_CATEGORIES: RelationshipCategory[] = [
  'New Contact',
  'Acquaintance',
  'Friend',
  'Regular Contact',
  'Business Contact',
  'Potential Customer',
  'Existing Customer',
];

export const ProductsPromotionsView: React.FC = () => {
  const [products, setProducts] = React.useState<ProductItem[]>([]);
  const [settings, setSettings] = React.useState<WeeklyPromotionSettings | null>(null);
  const [history, setHistory] = React.useState<PromotionHistoryItem[]>([]);
  const [brokenImages, setBrokenImages] = React.useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [showAdd, setShowAdd] = React.useState(false);
  const [newProd, setNewProd] = React.useState({
    name: '',
    price: '',
    description: '',
    purchaseLink: '',
    promotionalOffer: '',
    targetAudience: '',
    features: '',
    faqs: '',
  });

  const loadData = React.useCallback(async () => {
    const res = await api.getProductsData();
    setProducts(res.products);
    setSettings(res.settings);
    setHistory(res.history);
  }, []);

  React.useEffect(() => {
    loadData().catch((err) => setError((err as Error).message));
  }, [loadData]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.addProduct(newProd);
      setNewProd({
        name: '',
        price: '',
        description: '',
        purchaseLink: '',
        promotionalOffer: '',
        targetAudience: '',
        features: '',
        faqs: '',
      });
      setShowAdd(false);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleProductActive = async (prod: ProductItem) => {
    setError(null);
    try {
      await api.updateProduct(prod.id, { ...prod, active: !prod.active });
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteProduct = async (prodId: string) => {
    setError(null);
    try {
      await api.deleteProduct(prodId);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError(null);
    try {
      const updated = await api.updatePromotionSettings(settings);
      setSettings(updated);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleEligibleCategory = (cat: RelationshipCategory) => {
    if (!settings) return;
    const exists = settings.eligibleCategories.includes(cat);
    const next = exists
      ? settings.eligibleCategories.filter((c) => c !== cat)
      : [...settings.eligibleCategories, cat];
    setSettings({ ...settings, eligibleCategories: next });
  };

  return (
    <div className="space-y-6">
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
      {/* Product Catalog */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Approved Products &amp; Services ({products.length})
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Sales intelligence uses only verified prices, offers, FAQs, and purchase links configured here.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Product or Service</span>
          </button>
        </div>

        {showAdd && (
          <form
            onSubmit={handleAddProduct}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"
          >
            <input
              type="text"
              required
              placeholder="Product / Service Name"
              value={newProd.name}
              onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              required
              placeholder="Price (e.g. INR 1,499)"
              value={newProd.price}
              onChange={(e) => setNewProd({ ...newProd, price: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="url"
              placeholder="Purchase / Booking Link"
              value={newProd.purchaseLink}
              onChange={(e) => setNewProd({ ...newProd, purchaseLink: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              placeholder="Promotional Offer (optional)"
              value={newProd.promotionalOffer}
              onChange={(e) => setNewProd({ ...newProd, promotionalOffer: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              placeholder="Target Audience"
              value={newProd.targetAudience}
              onChange={(e) => setNewProd({ ...newProd, targetAudience: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              placeholder="Key Features"
              value={newProd.features}
              onChange={(e) => setNewProd({ ...newProd, features: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <textarea
              rows={2}
              placeholder="Product description"
              value={newProd.description}
              onChange={(e) => setNewProd({ ...newProd, description: e.target.value })}
              className="sm:col-span-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Save Product
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {products.map((prod) => (
            <article
              key={prod.id}
              className="flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-950"
            >
              {prod.imageUrl && !brokenImages[prod.id] ? (
                <img
                  src={prod.imageUrl}
                  alt={prod.name}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenImages((prev) => ({ ...prev, [prod.id]: true }))}
                  className="aspect-[4/3] w-full object-cover border-b border-slate-200 dark:border-slate-800"
                />
              ) : (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center border-b border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900">
                  <Package className="h-8 w-8" />
                  <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">{prod.name}</span>
                </div>
              )}

              <div className="flex flex-1 flex-col p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{prod.name}</h3>
                  <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums shrink-0 dark:text-white">
                    {prod.price}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{prod.description}</p>
                {prod.promotionalOffer && (
                  <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Offer: {prod.promotionalOffer}
                  </div>
                )}
                <div className="text-xs text-slate-500 dark:text-slate-400">Audience: {prod.targetAudience}</div>

                <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleToggleProductActive(prod)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      prod.active
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {prod.active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${prod.name}`}
                    onClick={() => handleDeleteProduct(prod.id)}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {settings && (
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Weekly Product Promotion Engine
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Recommends relevant products contextually and transparently, never exceeding configured frequency or messaging opted-out contacts.
              </p>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                  className="rounded border-slate-300 accent-blue-600"
                />
                <span>Enable Context-Aware Weekly Promotions</span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="promo-freq" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Frequency
                  </label>
                  <select
                    id="promo-freq"
                    value={settings.frequency}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        frequency: e.target.value as WeeklyPromotionSettings['frequency'],
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="once_per_week">Once per week (Default)</option>
                    <option value="biweekly">Every 2 weeks</option>
                    <option value="monthly">Once per month</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="promo-day" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Preferred Day
                  </label>
                  <select
                    id="promo-day"
                    value={settings.preferredDay}
                    onChange={(e) => setSettings({ ...settings, preferredDay: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(
                      (day) => (
                        <option key={day} value={day}>
                          {day}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="promo-time" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Preferred Time
                  </label>
                  <input
                    id="promo-time"
                    type="time"
                    value={settings.preferredTime}
                    onChange={(e) => setSettings({ ...settings, preferredTime: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  Eligible Contact Categories
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_CATEGORIES.map((cat) => {
                    const selected = settings.eligibleCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleEligibleCategory(cat)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="promo-tpl" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Transparent Promotion Message Template
                </label>
                <textarea
                  id="promo-tpl"
                  rows={2}
                  value={settings.promotionMessageTemplate}
                  onChange={(e) =>
                    setSettings({ ...settings, promotionMessageTemplate: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-3">
                {savedNotice && <span className="text-xs text-emerald-700 dark:text-emerald-400">Settings saved</span>}
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Promotion Schedule</span>
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Promotion &amp; Sales Lead History
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Prevents duplicate pitches and honours customer opt-outs automatically.
            </p>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {history.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No promotions sent yet.
              </p>
            ) : (
              history.map((item) => (
                <div key={item.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">{item.contactName}</span>
                    <span
                      className={`font-medium capitalize ${
                        item.status === 'interested'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.status === 'declined'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300">{item.productName}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.note}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
