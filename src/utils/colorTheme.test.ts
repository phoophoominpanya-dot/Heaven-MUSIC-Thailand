import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlbumSurfacePalette,
  buildArtistAdaptiveTheme,
  isDarkCoverTone,
  relativeLuminance,
} from './colorTheme';

test('detects dark cover tones accurately from RGB luminance and brightness hint', () => {
  assert.equal(isDarkCoverTone('18, 22, 30'), true);
  assert.equal(isDarkCoverTone('245, 242, 236'), false);
  assert.equal(isDarkCoverTone('120, 120, 120', 0.25), true);
  assert.equal(isDarkCoverTone('120, 120, 120', 0.72), false);
});

test('buildAlbumSurfacePalette creates deep tinted gradient stops preserving contrast for green covers', () => {
  const palette = buildAlbumSurfacePalette('34, 197, 94');
  // Dominant green top/mid stops keep green hue clearly higher than red/blue and dark enough for white text contrast
  const parseHex = (hex: string) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [tr, tg, tb] = parseHex(palette.topBg);
  assert.ok(tg > tr && tg > tb, 'Green channel must dominate green cover gradient');
  assert.ok(relativeLuminance(tr, tg, tb) < 0.12, 'Top surface must remain dark enough for white typography');
  assert.ok(palette.pageGradientCss.includes(palette.topBg));
  assert.ok(palette.pageGradientCss.includes(palette.bottomBg));
});

test('buildArtistAdaptiveTheme activates matching dark atmosphere on dark artist covers even in light mode', () => {
  const darkCoverTheme = buildArtistAdaptiveTheme('20, 28, 52', false, 0.22);
  assert.equal(darkCoverTheme.useDarkAtmosphere, true);
  assert.notEqual(darkCoverTheme.heroFadeBottomColor, '#f5f6f8');

  const brightCoverLightTheme = buildArtistAdaptiveTheme('240, 210, 195', false, 0.82);
  assert.equal(brightCoverLightTheme.useDarkAtmosphere, false);
  assert.equal(brightCoverLightTheme.heroFadeBottomColor, '#f5f6f8');
});
