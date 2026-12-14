import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSalesModeDirective,
  categorizeContactInstruction,
  composePerContactBehaviorDirectives,
  parseContactGuideChatFallback,
} from './contactGuide.ts';
import type { ContactAiInstruction, ProductItem } from '../types.ts';

test('categorizeContactInstruction detects sales, boundary, topic, and tone', () => {
  assert.equal(categorizeContactInstruction('Try to sell my skincare product naturally'), 'sales');
  assert.equal(categorizeContactInstruction('Never mention politics or family drama'), 'boundary');
  assert.equal(categorizeContactInstruction('Follow up with this person about purchasing'), 'sales');
  assert.equal(categorizeContactInstruction('Talk like a close friend and use fewer emojis'), 'tone');
  assert.equal(categorizeContactInstruction('Ask about their upcoming travel trip'), 'topic');
});

test('parseContactGuideChatFallback extracts multiple contact-specific instructions and mode toggles', () => {
  const res = parseContactGuideChatFallback(
    'Talk like a close friend; Never mention crypto; Turn on sales mode',
    'Rohan'
  );
  assert.equal(res.shouldEnableSalesMode, true);
  assert.equal(res.shouldClearInstructions, false);
  assert.equal(res.extractedInstructions.length, 3);
  assert.match(res.assistantReply, /Rohan/);
});

test('parseContactGuideChatFallback handles clear instructions command', () => {
  const res = parseContactGuideChatFallback('Clear all instructions for Ananya', 'Ananya');
  assert.equal(res.shouldClearInstructions, true);
  assert.equal(res.extractedInstructions.length, 0);
});

test('buildSalesModeDirective includes honest sales ethics and product details when active', () => {
  const product: ProductItem = {
    id: 'p-1',
    name: 'Aura Serum',
    imageUrl: '',
    description: 'Vitamin C serum',
    price: 'INR 1,499',
    website: 'https://example.com',
    purchaseLink: 'https://example.com/buy',
    features: 'Vitamin C',
    benefits: 'Glow',
    targetAudience: 'All',
    promotionalOffer: '15% off',
    faqs: 'Fragrance free',
    active: true,
    createdAt: new Date().toISOString(),
  };

  const off = buildSalesModeDirective({
    salesModeEnabled: false,
    salesProductInstructions: 'Sell serum',
    matchedProduct: product,
    contactName: 'Ananya',
  });
  assert.equal(off, '');

  const on = buildSalesModeDirective({
    salesModeEnabled: true,
    salesProductInstructions: 'Recommend Aura Serum gently and answer pricing honestly',
    matchedProduct: product,
    contactName: 'Ananya',
  });
  assert.match(on, /PER-CONTACT SALES MODE/);
  assert.match(on, /Aura Serum/);
  assert.match(on, /NEVER deceive/i);
  assert.match(on, /respect their decision/i);
});

test('composePerContactBehaviorDirectives allows Sales + Flirty + AI Guide + Custom Personality simultaneously', () => {
  const rules: ContactAiInstruction[] = [
    {
      id: 'ci-1',
      contactId: 'c-1',
      instruction: 'Use fewer emojis and keep replies warm',
      category: 'tone',
      active: true,
      sourceMessageId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const out = composePerContactBehaviorDirectives({
    contactName: 'Rohan',
    personalityMode: 'custom',
    customPersonalityPrompt: 'Extra empathetic and witty evening vibe',
    contactInstructions: rules,
    salesModeEnabled: true,
    salesProductInstructions: 'Offer 1:1 wellness consultation politely',
    matchedProduct: null,
    flirtyModeActive: true,
    flirtIntensity: 55,
  });

  assert.match(out, /PER-CONTACT CUSTOM PERSONALITY/);
  assert.match(out, /PER-CONTACT AI GUIDE INSTRUCTIONS/);
  assert.match(out, /PER-CONTACT SALES MODE/);
  assert.match(out, /MULTI-MODE COORDINATION/);
  assert.match(out, /Flirty Mode \(55%\)/);
  assert.match(out, /ISOLATED TO THIS USER ONLY/);
});
