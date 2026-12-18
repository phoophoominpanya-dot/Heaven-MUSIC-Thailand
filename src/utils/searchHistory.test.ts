import test from 'node:test';
import assert from 'node:assert/strict';
import { addSearchQuery, mergeSearchHistories, removeSearchQuery } from './searchHistory';

test('addSearchQuery deduplicates case-insensitively and places latest first', () => {
  let hist = addSearchQuery([], 'Taylor Swift', 100);
  hist = addSearchQuery(hist, 'NewJeans', 200);
  hist = addSearchQuery(hist, 'taylor swift', 300);

  assert.equal(hist.length, 2);
  assert.equal(hist[0].query, 'taylor swift');
  assert.equal(hist[0].updatedAt, 300);
  assert.equal(hist[1].query, 'NewJeans');
});

test('removeSearchQuery deletes matching entry case-insensitively', () => {
  const hist = [
    { query: 'Three Man Down', updatedAt: 200 },
    { query: 'Sabrina Carpenter', updatedAt: 100 },
  ];
  const next = removeSearchQuery(hist, 'three man down');
  assert.equal(next.length, 1);
  assert.equal(next[0].query, 'Sabrina Carpenter');
});

test('mergeSearchHistories merges local and cloud entries preserving newest timestamp', () => {
  const local = [
    { query: 'Billie Eilish', updatedAt: 500 },
    { query: 'SZA', updatedAt: 100 },
  ];
  const remote = [
    { query: 'billie eilish', updatedAt: 250 },
    { query: 'ILLIT', updatedAt: 400 },
  ];
  const merged = mergeSearchHistories(local, remote);
  assert.deepEqual(
    merged.map((x) => x.query),
    ['Billie Eilish', 'ILLIT', 'SZA']
  );
});
