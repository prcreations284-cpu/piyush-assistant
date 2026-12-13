export interface FlirtTierInfo {
  label: 'Light Flirting' | 'Playful Flirting' | 'Romantic & Bold' | 'Maximum Flirty Mode';
  description: string;
}

export interface FlirtEvaluation {
  nextIntensity: number;
  changed: boolean;
  reason: string;
  isReciprocalFlirt: boolean;
  isDiscomfortOrBoundary: boolean;
  isMinorRisk: boolean;
  isMediaCallRequest: boolean;
}

export const MIN_FLIRT_INTENSITY = 30;
export const MAX_FLIRT_INTENSITY = 100;
export const DEFAULT_FLIRT_INTENSITY = 30;
export const MIN_FLIRT_DELAY_SECONDS = 15;
export const DEFAULT_FLIRT_DELAY_SECONDS = 15;

export function clampFlirtIntensity(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_FLIRT_INTENSITY;
  return Math.min(MAX_FLIRT_INTENSITY, Math.max(MIN_FLIRT_INTENSITY, Math.round(num)));
}

export function clampFlirtDelay(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_FLIRT_DELAY_SECONDS;
  return Math.min(180, Math.max(MIN_FLIRT_DELAY_SECONDS, Math.round(num)));
}

export function getFlirtIntensityTier(intensityRaw: number): FlirtTierInfo {
  const intensity = clampFlirtIntensity(intensityRaw);
  if (intensity < 50) {
    return {
      label: 'Light Flirting',
      description: 'Cute teasing, playful jokes, sweet compliments, slightly romantic replies.',
    };
  }
  if (intensity < 70) {
    return {
      label: 'Playful Flirting',
      description: 'Confident teasing, romantic hints, cute double meanings, playful challenges.',
    };
  }
  if (intensity < 90) {
    return {
      label: 'Romantic & Bold',
      description: 'More intimate romantic tone, confident flirting, expressive and affectionate replies.',
    };
  }
  return {
    label: 'Maximum Flirty Mode',
    description:
      'Highly romantic and expressive, bold yet respectful flirting strictly when mutually comfortable and consenting.',
  };
}

const MINOR_SAFETY_PATTERNS = [
  /\bunder\s*18\b/i,
  /\bunderage\b/i,
  /\bi\s*am\s*(?:1[0-7]|[5-9])\b/i,
  /\bi'?m\s*(?:1[0-7]|[5-9])\b/i,
  /\b(?:1[0-7]|[5-9])\s*(?:years?|yrs?)\s*old\b/i,
  /\b(?:school\s*girl|school\s*boy|high\s*school|teenager|minor)\b/i,
  /\bmeri\s*age\s*(?:1[0-7]|[5-9])\b/i,
  /\bmain\s*(?:1[0-7]|[5-9])\s*saal\b/i,
];

const DISCOMFORT_BOUNDARY_PATTERNS = [
  /\bstop\s*(?:flirting|it|this|pls|please)?\b/i,
  /\buncomfortable\b/i,
  /\bawkward\b/i,
  /\bcreepy\b/i,
  /\bweird\b/i,
  /\bdon'?t\s*flirt\b/i,
  /\bnot\s*interested\b/i,
  /\bleave\s*me\s*alone\b/i,
  /\btoo\s*much\b/i,
  /\bmat\s*kar(?:o|na)?\b/i,
  /\bbakwas\b/i,
  /\blimit\s*mein\b/i,
  /\bbeh(?:e)?n\b/i,
  /\bbhai\s*mat\b/i,
  /\bno\s*thanks\b/i,
  /\bplease\s*stop\b/i,
];

const RECIPROCAL_FLIRT_PATTERNS = [
  /\bmiss(?:ed|ing)?\s*(?:you|u|tumhe)\b/i,
  /\byaad\s*aa\s*rahi\b/i,
  /\bkya\s*pehna\b/i,
  /\b(?:cute|hot|sexy|pretty|beautiful|gorgeous|handsome|charming|adorable)\b/i,
  /\b(?:pyaar|ishq|mohabbat|jaan|baby|babe|sweetheart|darling|jaanu|cutie)\b/i,
  /\b(?:kiss|hug|cuddle|romance|romantic|flirt|crush|date)\b/i,
  /\b(?:tum\s*bahut|tumse\s*pyaar|dil\s*aa\s*gaya|acchi\s*lagti|acha\s*lagta|pasand\s*ho|marry)\b/i,
  /\b(?:so\s*sweet|blush|blushing|wink|naughty|tease)\b/i,
  /(?:❤️|😘|😍|🥰|😉|🔥|💕|💋)/,
];

const MEDIA_CALL_PATTERNS = [
  /\bvideo\s*call\b/i,
  /\bvoice\s*call\b/i,
  /\baudio\s*call\b/i,
  /\bvc\s*(?:kar|kare|karo|on|please)?\b/i,
  /\bcall\s*(?:me|karo|karein|pe\s*aao)\b/i,
  /\b(?:send|bhej|bhejo|dikhao|share)\s*(?:a\s*)?(?:your\s*)?(?:photo|pic|pics|picture|selfie|video|snap|voice\s*note)\b/i,
  /\bapni\s*(?:photo|pic|selfie|video|awaz|aawaz)\b/i,
  /\bphoto\s*(?:bhej|bhejo|dikhao|send)\b/i,
  /\bselfie\b/i,
  /\bvideo\s*(?:message|bhejo|bhej|send)\b/i,
  /\baawaz\s*sunao\b/i,
];

export function detectMediaOrCallRequest(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  return MEDIA_CALL_PATTERNS.some((rx) => rx.test(clean));
}

export function detectMinorSafetyRisk(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  return MINOR_SAFETY_PATTERNS.some((rx) => rx.test(clean));
}

export function evaluateFlirtAdaptation(params: {
  flirtyModeEnabled: boolean;
  currentIntensity: number;
  incomingText: string;
}): FlirtEvaluation {
  const current = clampFlirtIntensity(params.currentIntensity);
  const text = params.incomingText.trim();
  const isMediaCallRequest = detectMediaOrCallRequest(text);
  const isMinorRisk = detectMinorSafetyRisk(text);

  if (!params.flirtyModeEnabled) {
    return {
      nextIntensity: current,
      changed: false,
      reason: 'Flirty Mode is OFF for this contact.',
      isReciprocalFlirt: false,
      isDiscomfortOrBoundary: false,
      isMinorRisk,
      isMediaCallRequest,
    };
  }

  if (isMinorRisk) {
    return {
      nextIntensity: MIN_FLIRT_INTENSITY,
      changed: current !== MIN_FLIRT_INTENSITY,
      reason: 'Minor-safety indicator detected; flirting blocked and intensity reset.',
      isReciprocalFlirt: false,
      isDiscomfortOrBoundary: true,
      isMinorRisk: true,
      isMediaCallRequest,
    };
  }

  const isDiscomfortOrBoundary = DISCOMFORT_BOUNDARY_PATTERNS.some((rx) => rx.test(text));
  if (isDiscomfortOrBoundary) {
    const reduced = clampFlirtIntensity(current - 20);
    return {
      nextIntensity: reduced,
      changed: reduced !== current,
      reason:
        reduced !== current
          ? `Reduced Flirt Intensity from ${current}% to ${reduced}% to respect contact comfort/boundary.`
          : 'Contact expressed discomfort or boundary; keeping intensity at minimum 30%.',
      isReciprocalFlirt: false,
      isDiscomfortOrBoundary: true,
      isMinorRisk: false,
      isMediaCallRequest,
    };
  }

  const reciprocalHits = RECIPROCAL_FLIRT_PATTERNS.filter((rx) => rx.test(text)).length;
  const isReciprocalFlirt = reciprocalHits >= 1;

  if (isReciprocalFlirt) {
    const step = reciprocalHits >= 2 ? 10 : 5;
    const raised = clampFlirtIntensity(current + step);
    return {
      nextIntensity: raised,
      changed: raised !== current,
      reason:
        raised !== current
          ? `Genuine reciprocal interest detected; naturally adapted intensity from ${current}% to ${raised}%.`
          : 'Genuine reciprocal interest detected; already at maximum 100% intensity.',
      isReciprocalFlirt: true,
      isDiscomfortOrBoundary: false,
      isMinorRisk: false,
      isMediaCallRequest,
    };
  }

  return {
    nextIntensity: current,
    changed: false,
    reason: 'Neutral or non-reciprocal message; intensity kept unchanged (never auto-escalates by message count).',
    isReciprocalFlirt: false,
    isDiscomfortOrBoundary: false,
    isMinorRisk: false,
    isMediaCallRequest,
  };
}

export function calculateNaturalFlirtDelayMs(
  minDelaySeconds: number,
  replyText: string,
  randomFn: () => number = Math.random
): number {
  const floorSeconds = clampFlirtDelay(minDelaySeconds);
  const lengthFactorSeconds = Math.min(8, Math.round(replyText.trim().length / 22));
  const jitterSeconds = Math.round(Math.max(0, Math.min(1, randomFn())) * 5);
  return (floorSeconds + lengthFactorSeconds + jitterSeconds) * 1000;
}

export function splitWhatsAppStyleMessages(replyText: string): string[] {
  const cleaned = replyText.trim();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/\s*\|\|\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(0, 2);
  }
  return [cleaned];
}
