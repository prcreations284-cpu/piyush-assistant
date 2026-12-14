import type { ContactAiInstruction, ProductItem } from '../types.ts';

export interface ParsedContactGuideFallback {
  extractedInstructions: Array<{
    instruction: string;
    category: ContactAiInstruction['category'];
  }>;
  shouldEnableSalesMode: boolean;
  shouldDisableSalesMode: boolean;
  shouldEnableFlirtyMode: boolean;
  shouldDisableFlirtyMode: boolean;
  shouldClearInstructions: boolean;
  assistantReply: string;
}

export function categorizeContactInstruction(text: string): ContactAiInstruction['category'] {
  const lower = text.toLowerCase();
  if (
    lower.includes('sell') ||
    lower.includes('product') ||
    lower.includes('service') ||
    lower.includes('price') ||
    lower.includes('offer') ||
    lower.includes('purchas') ||
    lower.includes('buy') ||
    lower.includes('bechna')
  ) {
    return 'sales';
  }
  if (
    lower.includes("don't") ||
    lower.includes('do not') ||
    lower.includes('never') ||
    lower.includes('avoid') ||
    lower.includes('mat ') ||
    lower.includes('stop') ||
    lower.includes('limit')
  ) {
    return 'boundary';
  }
  if (
    lower.includes('topic') ||
    lower.includes('mention') ||
    lower.includes('about ') ||
    lower.includes('follow up') ||
    lower.includes('followup') ||
    lower.includes('interest')
  ) {
    return 'topic';
  }
  if (
    lower.includes('friend') ||
    lower.includes('caring') ||
    lower.includes('emotional') ||
    lower.includes('funny') ||
    lower.includes('playful') ||
    lower.includes('hinglish') ||
    lower.includes('hindi') ||
    lower.includes('english') ||
    lower.includes('emoji') ||
    lower.includes('tone') ||
    lower.includes('sweet') ||
    lower.includes('romantic')
  ) {
    return 'tone';
  }
  return 'general';
}

export function parseContactGuideChatFallback(
  userMessage: string,
  contactName: string
): ParsedContactGuideFallback {
  const trimmed = userMessage.trim();
  const lower = trimmed.toLowerCase();

  const shouldClearInstructions =
    /\b(?:clear|reset|remove|delete)\s+(?:all\s+)?(?:instructions|guide|rules)\b/i.test(lower);
  const shouldEnableSalesMode =
    /\b(?:turn on|enable|activate|start)\s+sales\s*mode\b/i.test(lower);
  const shouldDisableSalesMode =
    /\b(?:turn off|disable|stop)\s+sales\s*mode\b/i.test(lower);
  const shouldEnableFlirtyMode =
    /\b(?:turn on|enable|activate|start)\s+flirt(?:y|ing)?\s*mode\b/i.test(lower);
  const shouldDisableFlirtyMode =
    /\b(?:turn off|disable|stop)\s+flirt(?:y|ing)?\s*mode\b/i.test(lower);

  const isPureModeCommand =
    shouldClearInstructions ||
    ((shouldEnableSalesMode || shouldDisableSalesMode || shouldEnableFlirtyMode || shouldDisableFlirtyMode) &&
      trimmed.length < 45);

  const isPureQuestion =
    trimmed.endsWith('?') &&
    !lower.includes('should') &&
    !lower.includes('always') &&
    !lower.includes('never') &&
    !lower.includes("don't") &&
    !lower.includes('talk') &&
    !lower.includes('try to') &&
    !lower.includes('use ') &&
    !lower.includes('be more');

  const extractedInstructions: ParsedContactGuideFallback['extractedInstructions'] = [];

  if (!isPureModeCommand && !isPureQuestion && trimmed.length >= 4) {
    const parts = trimmed
      .split(/(?:\n+|;\s+|\.\s+)/)
      .map((part) => part.trim())
      .filter((part) => part.length >= 4);

    if (parts.length > 1) {
      for (const part of parts) {
        extractedInstructions.push({
          instruction: part,
          category: categorizeContactInstruction(part),
        });
      }
    } else {
      extractedInstructions.push({
        instruction: trimmed,
        category: categorizeContactInstruction(trimmed),
      });
    }
  }

  if (shouldClearInstructions) {
    return {
      extractedInstructions: [],
      shouldEnableSalesMode,
      shouldDisableSalesMode,
      shouldEnableFlirtyMode,
      shouldDisableFlirtyMode,
      shouldClearInstructions: true,
      assistantReply: `Theek hai, maine ${contactName} ke saare purane AI Guide instructions clear kar diye hain. Ab unke liye fresh instructions de sakte ho 👍`,
    };
  }

  const modeNotes: string[] = [];
  if (shouldEnableSalesMode) modeNotes.push('Sales Mode ON');
  if (shouldDisableSalesMode) modeNotes.push('Sales Mode OFF');
  if (shouldEnableFlirtyMode) modeNotes.push('Flirty Mode ON');
  if (shouldDisableFlirtyMode) modeNotes.push('Flirty Mode OFF');

  if (extractedInstructions.length > 0) {
    const summary = extractedInstructions.map((item) => `"${item.instruction}"`).join(', ');
    const modeSuffix = modeNotes.length > 0 ? ` (${modeNotes.join(', ')})` : '';
    return {
      extractedInstructions,
      shouldEnableSalesMode,
      shouldDisableSalesMode,
      shouldEnableFlirtyMode,
      shouldDisableFlirtyMode,
      shouldClearInstructions: false,
      assistantReply: `Haan samajh gayi! Maine sirf ${contactName} ke liye yeh instruction save kar liya hai: ${summary}${modeSuffix}. Kisi aur contact par iska asar nahi padega 👍`,
    };
  }

  if (modeNotes.length > 0) {
    return {
      extractedInstructions: [],
      shouldEnableSalesMode,
      shouldDisableSalesMode,
      shouldEnableFlirtyMode,
      shouldDisableFlirtyMode,
      shouldClearInstructions: false,
      assistantReply: `Done! ${contactName} ke liye ${modeNotes.join(' aur ')} update kar diya hai 👍`,
    };
  }

  return {
    extractedInstructions: [],
    shouldEnableSalesMode: false,
    shouldDisableSalesMode: false,
    shouldEnableFlirtyMode: false,
    shouldDisableFlirtyMode: false,
    shouldClearInstructions: false,
    assistantReply: `Main ${contactName} ke AI Guide ke liye ready hoon! Mujhe koi specific instruction do — jaise "Talk like a close friend", "Use fewer emojis", ya "Try to sell Aura Serum naturally" — main sirf ${contactName} ke liye save kar lungi.`,
  };
}

export function buildSalesModeDirective(params: {
  salesModeEnabled: boolean;
  salesProductInstructions: string;
  matchedProduct: ProductItem | null;
  contactName: string;
}): string {
  if (!params.salesModeEnabled) {
    return '';
  }

  const brief = params.salesProductInstructions.trim();
  const productDetails = params.matchedProduct
    ? `\n- Linked Catalog Product: ${params.matchedProduct.name} | Price: ${params.matchedProduct.price} | Offer: ${params.matchedProduct.promotionalOffer || 'None'} | Link: ${params.matchedProduct.purchaseLink || params.matchedProduct.website} | Benefits: ${params.matchedProduct.benefits} | FAQs: ${params.matchedProduct.faqs}`
    : '';

  return `
PER-CONTACT SALES MODE (ACTIVE ONLY FOR ${params.contactName.toUpperCase()}):
- Sales Goal & Product Guidance: ${brief || 'Introduce relevant approved products/services naturally when conversation fits.'}${productDetails}
- Natural Sales Behaviour:
  * Act like a warm, helpful, consultative salesperson—weave product/service benefits naturally into the chat instead of sounding pushy or scripted.
  * Answer product questions clearly, address genuine objections thoughtfully, share only accurate pricing/offers/links provided above or in Approved Resources, and follow up politely when appropriate.
- STRICT SALES ETHICS & BOUNDARIES:
  * NEVER deceive the person, invent fake scarcity/urgency ("only 1 left!"), fabricate medical/income guarantees, or make up discounts/links not explicitly given.
  * NEVER threaten, guilt-trip, spam, or pressure the person. If ${params.contactName} says no or asks to stop, respect their decision immediately and gracefully.`;
}

export function composePerContactBehaviorDirectives(params: {
  contactName: string;
  personalityMode: 'normal' | 'custom';
  customPersonalityPrompt: string;
  contactInstructions: ContactAiInstruction[];
  salesModeEnabled: boolean;
  salesProductInstructions: string;
  matchedProduct: ProductItem | null;
  flirtyModeActive: boolean;
  flirtIntensity: number;
}): string {
  const activeGuideRules = params.contactInstructions.filter(
    (item) => item.active && item.instruction.trim().length > 0
  );

  const sections: string[] = [];

  if (params.personalityMode === 'custom' && params.customPersonalityPrompt.trim()) {
    sections.push(`PER-CONTACT CUSTOM PERSONALITY (ACTIVE ONLY FOR ${params.contactName.toUpperCase()}):
- ${params.customPersonalityPrompt.trim()}`);
  }

  if (activeGuideRules.length > 0) {
    const formattedRules = activeGuideRules
      .map((rule, idx) => `${idx + 1}. [${rule.category.toUpperCase()}] ${rule.instruction}`)
      .join('\n');
    sections.push(`PER-CONTACT AI GUIDE INSTRUCTIONS (HIGHEST PRIORITY FOR ${params.contactName.toUpperCase()} — ISOLATED TO THIS USER ONLY):
Follow these user-specific instructions ahead of default tone/style whenever safe and ethical:
${formattedRules}`);
  }

  const salesDirective = buildSalesModeDirective({
    salesModeEnabled: params.salesModeEnabled,
    salesProductInstructions: params.salesProductInstructions,
    matchedProduct: params.matchedProduct,
    contactName: params.contactName,
  });
  if (salesDirective) {
    sections.push(salesDirective.trim());
  }

  if (sections.length > 1 || (sections.length > 0 && params.flirtyModeActive)) {
    const activeModes = [
      params.personalityMode === 'custom' ? 'Custom Personality' : 'Normal Mode',
      activeGuideRules.length > 0 ? `AI Guide (${activeGuideRules.length} rules)` : null,
      params.salesModeEnabled ? 'Sales Mode' : null,
      params.flirtyModeActive ? `Flirty Mode (${params.flirtIntensity}%)` : null,
    ].filter(Boolean);

    sections.push(`MULTI-MODE COORDINATION FOR ${params.contactName.toUpperCase()}:
- Active modes running together: ${activeModes.join(' + ')}.
- Blend compatible modes smoothly (for example, keep playful/warm rapport while naturally guiding towards the sales brief, while obeying all AI Guide boundaries and Core Safety & Honesty Rules).`);
  }

  return sections.length > 0 ? `\n\n${sections.join('\n\n')}` : '';
}
