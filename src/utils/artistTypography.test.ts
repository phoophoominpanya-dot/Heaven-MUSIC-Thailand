import test from 'node:test';
import assert from 'node:assert/strict';
import { getArtistTypographySpec } from './artistTypography';

test('maps Taylor Swift to tall condensed uppercase signature font matching reference', () => {
  const spec = getArtistTypographySpec('Taylor Swift', 'Pop');
  assert.equal(spec.id, 'taylor-swift-condensed');
  assert.equal(spec.textTransform, 'uppercase');
  assert.ok(spec.fontFamily.includes('Antonio'));
  assert.ok(spec.fontFamily.includes('Noto Sans Thai'));
});

test('gives distinct signature fonts to different major artists', () => {
  const weeknd = getArtistTypographySpec('The Weeknd', 'R&B/Soul');
  const billie = getArtistTypographySpec('Billie Eilish', 'Alternative');
  const charli = getArtistTypographySpec('Charli xcx', 'Pop');
  const lana = getArtistTypographySpec('Lana Del Rey', 'Alternative');

  assert.notEqual(weeknd.id, billie.id);
  assert.notEqual(billie.id, charli.id);
  assert.notEqual(charli.id, lana.id);
  assert.equal(charli.textTransform, 'lowercase');
  assert.equal(lana.fontStyle, 'italic');
});

test('uses crisp Thai display font when artist name contains Thai characters', () => {
  const thaiArtist = getArtistTypographySpec('Three Man Down / ทรีแมนดาวน์', 'Pop');
  assert.equal(thaiArtist.id, 'thai-editorial');
  assert.ok(thaiArtist.fontFamily.includes('Noto Sans Thai'));
  assert.equal(thaiArtist.textTransform, 'none');
});

test('selects appropriate signature display style from genre for unknown artists', () => {
  const hiphop = getArtistTypographySpec('Unknown Rapper X', 'Hip-Hop/Rap');
  const jazz = getArtistTypographySpec('Unknown Quartet', 'Jazz');
  assert.equal(hiphop.id, 'genre-hiphop-bold');
  assert.equal(jazz.id, 'genre-editorial-serif');
  assert.equal(jazz.fontStyle, 'italic');
});
