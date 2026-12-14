import React from 'react';
import { Check, ShoppingBag, X } from 'lucide-react';
import { api } from '../api/client';
import type { ContactRecord, ProductItem } from '../types';

interface ContactSalesModalProps {
  contact: ContactRecord;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const ContactSalesModal: React.FC<ContactSalesModalProps> = ({
  contact,
  onClose,
  onSaved,
}) => {
  const [enabled, setEnabled] = React.useState(Boolean(contact.salesModeEnabled));
  const [instructions, setInstructions] = React.useState(contact.salesProductInstructions || '');
  const [products, setProducts] = React.useState<ProductItem[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api
      .getProductsData()
      .then((data) => setProducts(data.products.filter((p) => p.active)))
      .catch(() => {});
  }, []);

  const handleApplyProduct = (product: ProductItem) => {
    const summary = [
      `Product: ${product.name} (${product.price})`,
      product.description ? `Summary: ${product.description}` : '',
      product.benefits ? `Key benefits: ${product.benefits}` : '',
      product.promotionalOffer ? `Current offer: ${product.promotionalOffer}` : '',
      product.purchaseLink ? `Order link: ${product.purchaseLink}` : '',
      'Explain benefits naturally, answer questions honestly, share pricing transparently if asked, and respect if they decline.',
    ]
      .filter(Boolean)
      .join('\n');
    setInstructions(summary);
    setEnabled(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.updateContact(contact.id, {
        salesModeEnabled: enabled,
        salesProductInstructions: instructions.trim(),
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="sales-modal-title" className="text-base font-semibold text-slate-900 truncate">
              Sales Mode — {contact.displayName}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Configure individual product/service sales guidance strictly for {contact.displayName}. Runs alongside compatible modes like Flirty Mode or AI Guide.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sales Mode"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5">
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <ShoppingBag className="h-4 w-4 text-slate-600" />
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Individual Sales Mode for {contact.displayName}
                </div>
                <div className="text-[11px] text-slate-500">
                  {enabled ? 'Active — assistant naturally presents the configured offer.' : 'Inactive — assistant chats without sales goals.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled(!enabled)}
              className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                enabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Sales Mode: {enabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {products.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                Quick-Fill from Your Product Catalog (Optional)
              </div>
              <div className="flex flex-wrap gap-2">
                {products.map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleApplyProduct(product)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-blue-300 hover:bg-blue-50/40 whitespace-nowrap"
                  >
                    {product.name} · {product.price}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="sales-instructions-textarea" className="block text-xs font-medium text-slate-700">
              Product / Service Details &amp; Sales Instructions for {contact.displayName}
            </label>
            <textarea
              id="sales-instructions-textarea"
              rows={6}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={`Example:\nProduct: Aura Vitamin C Serum (INR 1,499)\nBenefits: Fragrance-free daily glow for sensitive skin\nInstructions: Mention it naturally when skincare comes up, share honest pricing and code GLOW15, answer questions clearly, and respect if they decline.`}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <p className="text-[11px] text-slate-500">
              Honest Sales Standard: AI avoids deceptive claims, fake urgency, or pressure tactics, and immediately stops pitching if the contact declines.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save Sales Settings'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
