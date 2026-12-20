import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeniusLyricsUrl,
  extractNaturalCoverColors,
  formatSyncOffsetLabel,
  stepSyncOffset,
} from './lyricsRedesignHelpers';

test('buildGeniusLyricsUrl formats clean English track slugs', () => {
  assert.equal(
    buildGeniusLyricsUrl('Espresso (Explicit)', 'Sabrina Carpenter'),
    'https://genius.com/Sabrina-carpenter-espresso-lyrics'
  );
  assert.equal(
    buildGeniusLyricsUrl('BIRDS OF A FEATHER [feat. Someone]', 'Billie Eilish, Khalid'),
    'https://genius.com/Billie-eilish-birds-of-a-feather-lyrics'
  );
});

test('buildGeniusLyricsUrl falls back to Genius search for non-Latin titles', () => {
  const url = buildGeniusLyricsUrl('ซ่อนกลิ่น', 'Palmy');
  assert.ok(url.startsWith('https://genius.com/search?q='));
  assert.ok(url.includes('Palmy'));
});

test('stepSyncOffset steps cleanly in 0.1s increments without float drift', () => {
  let offset = 0;
  offset = stepSyncOffset(offset, -0.1);
  offset = stepSyncOffset(offset, -0.1);
  offset = stepSyncOffset(offset, -0.1);
  assert.equal(offset, -0.3);
  assert.equal(formatSyncOffsetLabel(offset), '-0.3s');

  offset = stepSyncOffset(offset, 0.3);
  assert.equal(offset, 0);
  assert.equal(formatSyncOffsetLabel(offset), '0.0s');

  assert.equal(stepSyncOffset(9.9, 0.5), 10);
  assert.equal(stepSyncOffset(-9.9, -0.5), -10);
});

test('extractNaturalCoverColors returns 3 valid natural RGB colors', () => {
  // Build a synthetic image with warm burgundy, muted teal, and soft gold patches
  const pixels: number[] = [];
  for (let i = 0; i < 40; i++) pixels.push(132, 48, 62, 255);
  for (let i = 0; i < 30; i++) pixels.push(36, 98, 108, 255);
  for (let i = 0; i < 20; i++) pixels.push(178, 146, 86, 255);

  const colors = extractNaturalCoverColors(pixels);
  assert.equal(colors.length, 3);
  for (const c of colors) {
    assert.match(c, /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/);
  }
});
