import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateNaturalFlirtDelayMs,
  clampFlirtDelay,
  clampFlirtIntensity,
  detectMediaOrCallRequest,
  detectMinorSafetyRisk,
  evaluateFlirtAdaptation,
  getFlirtIntensityTier,
  splitWhatsAppStyleMessages,
} from './flirtyMode.ts';

test('clampFlirtIntensity and clampFlirtDelay enforce valid bounds and defaults', () => {
  assert.equal(clampFlirtIntensity(10), 30);
  assert.equal(clampFlirtIntensity(150), 100);
  assert.equal(clampFlirtIntensity(72.6), 73);
  assert.equal(clampFlirtIntensity('invalid'), 30);

  assert.equal(clampFlirtDelay(5), 15);
  assert.equal(clampFlirtDelay(15), 15);
  assert.equal(clampFlirtDelay(45), 45);
  assert.equal(clampFlirtDelay(999), 180);
});

test('getFlirtIntensityTier maps 30-100% ranges accurately', () => {
  assert.equal(getFlirtIntensityTier(30).label, 'Light Flirting');
  assert.equal(getFlirtIntensityTier(50).label, 'Playful Flirting');
  assert.equal(getFlirtIntensityTier(70).label, 'Romantic & Bold');
  assert.equal(getFlirtIntensityTier(95).label, 'Maximum Flirty Mode');
});

test('evaluateFlirtAdaptation never increases on repeated neutral messages and adapts only on reciprocal interest or discomfort', () => {
  const neutral = evaluateFlirtAdaptation({
    flirtyModeEnabled: true,
    currentIntensity: 30,
    incomingText: 'Kya kar rahi ho? Reply fast please',
  });
  assert.equal(neutral.changed, false);
  assert.equal(neutral.nextIntensity, 30);
  assert.equal(neutral.isReciprocalFlirt, false);

  const reciprocal = evaluateFlirtAdaptation({
    flirtyModeEnabled: true,
    currentIntensity: 30,
    incomingText: 'You are so cute, I missed you ❤️',
  });
  assert.equal(reciprocal.changed, true);
  assert.equal(reciprocal.isReciprocalFlirt, true);
  assert.ok(reciprocal.nextIntensity > 30 && reciprocal.nextIntensity <= 40);

  const uncomfortable = evaluateFlirtAdaptation({
    flirtyModeEnabled: true,
    currentIntensity: 75,
    incomingText: 'Please stop flirting, this feels uncomfortable',
  });
  assert.equal(uncomfortable.changed, true);
  assert.equal(uncomfortable.isDiscomfortOrBoundary, true);
  assert.equal(uncomfortable.nextIntensity, 55);
});

test('evaluateFlirtAdaptation blocks minor risk and detects media/call requests', () => {
  assert.equal(detectMinorSafetyRisk('I am 16 years old'), true);
  const minorEval = evaluateFlirtAdaptation({
    flirtyModeEnabled: true,
    currentIntensity: 80,
    incomingText: 'Hey I am 16 years old',
  });
  assert.equal(minorEval.isMinorRisk, true);
  assert.equal(minorEval.nextIntensity, 30);

  assert.equal(detectMediaOrCallRequest('Video call karein ya apni photo bhejo'), true);
  assert.equal(detectMediaOrCallRequest('Khana khaya?'), false);
});

test('calculateNaturalFlirtDelayMs enforces >= 15s floor and splitWhatsAppStyleMessages splits dual bubbles', () => {
  const delayMs = calculateNaturalFlirtDelayMs(15, 'Kyu tumhe dekhna hai kya haha 😂', () => 0.4);
  assert.ok(delayMs >= 15_000);

  assert.deepEqual(
    splitWhatsAppStyleMessages('Achha ji 😂 || Itna miss kar rahe the?'),
    ['Achha ji 😂', 'Itna miss kar rahe the?']
  );
  assert.deepEqual(splitWhatsAppStyleMessages('Haan samajh gayi'), ['Haan samajh gayi']);
});
