import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractSpotifyResource,
  parseSpotifyEmbedHtml,
  parseTracksFromClientPayload,
} from './clientPlaylistImport';

test('extractSpotifyResource parses URLs and URIs', () => {
  assert.deepEqual(extractSpotifyResource('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=123'), {
    type: 'playlist',
    id: '37i9dQZF1DXcBWIGoYBM5M',
  });
  assert.deepEqual(extractSpotifyResource('spotify:album:4yP0hdKOZPNshxUOjY0cZj'), {
    type: 'album',
    id: '4yP0hdKOZPNshxUOjY0cZj',
  });
});

test('parseSpotifyEmbedHtml extracts tracks from __NEXT_DATA__', () => {
  const html = `<html><head></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              name: 'Late Night Mix',
              coverArt: { sources: [{ url: 'https://i.scdn.co/image/cover.jpg' }] },
              trackList: [
                { title: 'BIRDS OF A FEATHER', subtitle: 'Billie Eilish', duration: 210000 },
                { title: 'Espresso', subtitle: 'Sabrina Carpenter', duration: 175000 },
              ],
            },
          },
        },
      },
    },
  })}</script></body></html>`;

  const result = parseSpotifyEmbedHtml(html, 'Fallback');
  assert.equal(result.name, 'Late Night Mix');
  assert.equal(result.sourceLabel, 'Spotify');
  assert.equal(result.tracks.length, 2);
  assert.equal(result.tracks[0].title, 'BIRDS OF A FEATHER');
  assert.equal(result.tracks[0].artist, 'Billie Eilish');
  assert.equal(result.tracks[0].duration, 210);
});

test('parseTracksFromClientPayload parses Deezer and iTunes JSON track arrays', () => {
  const itunesJson = JSON.stringify({
    results: [
      { wrapperType: 'collection', collectionName: 'HIT ME HARD AND SOFT' },
      {
        wrapperType: 'track',
        trackName: 'LUNCH',
        artistName: 'Billie Eilish',
        artworkUrl100: 'https://example.com/100x100.jpg',
        trackTimeMillis: 180000,
      },
    ],
  });
  const parsed = parseTracksFromClientPayload(itunesJson, 'Album', 'Apple Music');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].title, 'LUNCH');
  assert.equal(parsed.tracks[0].duration, 180);
});
