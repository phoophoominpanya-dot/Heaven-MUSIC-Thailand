import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLyricLanguage,
  fallbackTranslateLines,
  getKaraokeReading,
  japaneseToThaiPhonetic,
  koreanToThaiPhonetic,
  romanizeJapanese,
  romanizeKorean,
} from './lyricsHelpers';

test('detectLyricLanguage identifies Korean, Japanese, English, and Thai lyrics', () => {
  assert.equal(detectLyricLanguage([{ text: '아무 말도 없이 내 맘에 들어와' }]), 'ko');
  assert.equal(detectLyricLanguage([{ text: 'きみの声を聞かせて' }]), 'ja');
  assert.equal(detectLyricLanguage([{ text: 'Birds of a feather, we should stick together' }]), 'en');
  assert.equal(detectLyricLanguage([{ text: 'ในวันที่ฝนตกไหม' }]), 'th');
});

test('romanizeKorean and koreanToThaiPhonetic decompose Hangul accurately', () => {
  const roma = romanizeKorean('사랑해요');
  assert.equal(roma, 'sa-rang-hae-yo');

  const thai = koreanToThaiPhonetic('사랑해요');
  assert.ok(thai.includes('ซา'));
  assert.ok(thai.includes('รัง'));
  assert.ok(thai.includes('แฮ'));
  assert.ok(thai.includes('โย'));

  assert.equal(getKaraokeReading('사랑해요', 'ko', 'romaji'), 'sa-rang-hae-yo');
});

test('romanizeJapanese and japaneseToThaiPhonetic convert Kana and common lyric Kanji', () => {
  const roma = romanizeJapanese('夢をみて');
  assert.ok(roma.includes('yume'));
  assert.ok(roma.includes('mi'));
  assert.ok(roma.includes('te'));

  const thai = japaneseToThaiPhonetic('さくら');
  assert.ok(thai.includes('ซา'));
  assert.ok(thai.includes('คุ'));
  assert.ok(thai.includes('รา'));
});

test('fallbackTranslateLines provides built-in EN->TH and KO->TH/EN translations', () => {
  const [enToTh] = fallbackTranslateLines(["I'm super shy, super shy"], 'en', 'th');
  assert.ok(enToTh.length > 0);

  const [koToEn] = fallbackTranslateLines(['아무 말도 없이 내 맘에 들어와'], 'ko', 'en');
  assert.ok(koToEn.includes('heart'));

  const [koToTh] = fallbackTranslateLines(['아무 말도 없이 내 맘에 들어와'], 'ko', 'th');
  assert.ok(koToTh.includes('ใจ'));
});
