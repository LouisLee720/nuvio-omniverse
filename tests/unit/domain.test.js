import assert from 'node:assert/strict';
import test from 'node:test';
import iconv from 'iconv-lite';

import { WatchAvailabilityProvider } from '../../src/providers/availability/watch-providers.js';
import { parseIso8601Duration, parseYouTubeAtomFeed } from '../../src/providers/streaming/youtube-provider.js';
import { deduplicateItems, rankSearchResults } from '../../src/utils/deduplicate.js';
import {
  detectQueryHints,
  foldVietnamese,
  normalizeTitle,
  parseSearchQuery,
  titleSimilarity,
} from '../../src/utils/normalize-title.js';
import {
  classifyVerifiedResolution,
  detectStreamFormat,
  scoreStreamCandidate,
} from '../../src/utils/quality.js';
import {
  decodeSubtitleBuffer,
  parseSubtitles,
  shiftSubtitles,
  toSrt,
  toVtt,
  verifyTimestampsPreserved,
} from '../../src/utils/subtitle-parser.js';

test('normalize-title: Vietnamese diacritic folding, CJK detection, and episode extraction', () => {
  assert.equal(foldVietnamese('Đào, Phở và Piano'), 'Dao, Pho va Piano');
  assert.equal(normalizeTitle('Mắt Biếc (Full HD Vietsub)'), 'mat biec');

  const parsed = parseSearchQuery('Attack on Titan S02E05 (2017)');
  assert.equal(parsed.cleanQuery, 'Attack on Titan');
  assert.equal(parsed.season, 2);
  assert.equal(parsed.episode, 5);
  assert.equal(parsed.year, 2017);

  const vnParsed = parseSearchQuery('Thám tử lừng danh Conan tập 12 mùa 1');
  assert.equal(vnParsed.episode, 12);
  assert.equal(vnParsed.season, 1);
  assert.equal(vnParsed.hints.hasVietnameseDiacritics, true);

  assert.equal(detectQueryHints('千と千尋の神隠し').hasJapanese, true);
  assert.equal(detectQueryHints('기생충').hasKorean, true);
  assert.ok(titleSimilarity('Mắt Biếc', 'Mat Biec') === 1);
});

test('deduplicate: merges duplicates by IMDb/title+year and preserves distinct remakes', () => {
  const items = [
    { id: 'tt1160419', type: 'movie', name: 'Dune', year: 2021, source: 'cinemeta', poster: 'p1' },
    { id: 'omni:tmdb:movie:438631', type: 'movie', name: 'Dune', year: 2021, source: 'tmdb', externalIds: { imdb: 'tt1160419', tmdb: 438631 }, description: 'Rich Vietnamese overview' },
    { id: 'tt0087182', type: 'movie', name: 'Dune', year: 1984, source: 'cinemeta' },
    { id: 'omni:ia:night_of_the_living_dead', type: 'movie', name: 'Night of the Living Dead', year: 1968, source: 'internet-archive', isFreeAvailable: true },
  ];

  const deduped = deduplicateItems(items);
  assert.equal(deduped.length, 3, '2021 Dune should merge while 1984 Dune stays distinct');

  const dune2021 = deduped.find((x) => x.year === 2021);
  assert.equal(dune2021.id, 'tt1160419', 'Must keep canonical tt... IMDb ID');
  assert.equal(dune2021.description, 'Rich Vietnamese overview');
  assert.ok(dune2021.sources.includes('tmdb') && dune2021.sources.includes('cinemeta'));

  const ranked = rankSearchResults(
    [
      { id: 'tt0063350', type: 'movie', name: 'Night of the Living Dead', year: 1968, isFreeAvailable: false },
      { id: 'omni:ia:notld', type: 'movie', name: 'Night of the Living Dead', year: 1968, isFreeAvailable: true, poster: 'x' },
    ],
    parseSearchQuery('Night of the Living Dead'),
    { freeFirst: true },
  );
  assert.equal(ranked[0].isFreeAvailable, true, 'Free-available title should rank first');
});

test('quality: never fabricates 1080p/4K and ranks verified free direct streams highest', () => {
  assert.equal(classifyVerifiedResolution({}).verified, false);
  assert.equal(classifyVerifiedResolution({}).label, 'Unverified');
  assert.equal(classifyVerifiedResolution({ height: 2160 }).label, '4K UHD');
  assert.equal(classifyVerifiedResolution({ height: 1080 }).label, '1080p');
  assert.equal(classifyVerifiedResolution({ height: 720 }).label, '720p');
  assert.equal(classifyVerifiedResolution({ height: 480 }).label, '480p');

  assert.equal(detectStreamFormat('https://cdn.example/video.m3u8').adaptive, true);
  assert.equal(detectStreamFormat('https://cdn.example/video.mp4').nuvioCompatible, true);
  assert.equal(detectStreamFormat('https://cdn.example/video.ogv').nuvioCompatible, false);

  const freeMp4 = { url: 'https://archive.org/a.mp4', _meta: { isFree: true, verified: true, qualityLabel: '1080p', height: 1080 } };
  const paidExt = { externalUrl: 'https://netflix.com/watch/1', _meta: { isFree: false, verified: true, qualityLabel: 'Official App' } };
  assert.ok(scoreStreamCandidate(freeMp4) > scoreStreamCandidate(paidExt));
});

test('subtitle-parser: repairs Windows-1258/BOM, parses SRT/VTT, shifts delay, and checks timestamp integrity', () => {
  const sampleSrt = `1\r\n00:00:01,500 --> 00:00:04,000\r\nXin chào thế giới!\r\n\r\n2\r\n00:00:05,000 --> 00:00:08,250\r\nChào mừng đến Nuvio Omniverse.\r\n`;
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(sampleSrt, 'utf8')]);
  assert.equal(decodeSubtitleBuffer(utf8Bom).startsWith('1'), true);

  // Windows-1258 legacy encoding decode test
  const win1258Buf = iconv.encode('1\n00:00:01,000 --> 00:00:03,000\nXin chao\n', 'win1258');
  const decoded = decodeSubtitleBuffer(win1258Buf);
  assert.match(decoded, /Xin chao/);

  const cues = parseSubtitles(sampleSrt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startMs, 1500);
  assert.equal(cues[1].endMs, 8250);

  // Shift forward by +2000ms and backward by -5000ms (clamped >= 0)
  const delayed = shiftSubtitles(cues, 2000);
  assert.equal(delayed[0].startMs, 3500);
  assert.equal(delayed[0].endMs, 6000);

  const clamped = shiftSubtitles(cues, -5000);
  assert.equal(clamped[0].startMs, 0);

  // SRT <-> VTT roundtrip
  const vtt = toVtt(cues);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.equal(parseSubtitles(vtt).length, 2);
  assert.match(toSrt(cues), /00:00:01,500 --> 00:00:04,000/);

  // Timestamp integrity verification
  const validTranslated = cues.map((c) => ({ ...c, text: 'Hello world' }));
  const tamperedTranslated = [{ ...cues[0], startMs: 9999 }, cues[1]];
  assert.equal(verifyTimestampsPreserved(cues, validTranslated), true);
  assert.equal(verifyTimestampsPreserved(cues, tamperedTranslated), false);
});

test('youtube-provider: parses official Atom XML feed and ISO-8601 durations', () => {
  assert.equal(parseIso8601Duration('PT1H42M10S'), '1h 42m');
  assert.equal(parseIso8601Duration('PT24M00S'), '24m');

  const xml = `<feed>
    <entry>
      <yt:videoId>dQw4w9WgXcQ</yt:videoId>
      <title>Official Episode 1 &amp; Trailer</title>
      <published>2026-10-01T10:00:00+00:00</published>
      <media:description>Free legal release</media:description>
    </entry>
  </feed>`;
  const items = parseYouTubeAtomFeed(xml, {
    id: 'UC7HSkveUtUDfvHoqzAk4Qmg',
    name: 'Ani-One Vietnam',
    category: 'Official Anime (VN/SEA)',
    regions: ['VN'],
    language: 'vi',
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'omni:yt:dQw4w9WgXcQ');
  assert.equal(items[0].ytId, 'dQw4w9WgXcQ');
  assert.equal(items[0].name, 'Official Episode 1 & Trailer');
  assert.equal(items[0].isFreeAvailable, true);
});

test('watch-providers: flags geo-restricted FAST platforms in VN and includes JustWatch attribution', () => {
  const wp = new WatchAvailabilityProvider();
  const formatted = wp.formatRegionAvailability(
    {
      VN: {
        link: 'https://www.themoviedb.org/movie/1/watch?locale=VN',
        free: [{ provider_id: 1, provider_name: 'Tubi TV', logo_path: '/tubi.jpg' }],
        flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/nf.jpg' }],
      },
    },
    'VN',
  );
  assert.equal(formatted.hasLocalData, true);
  assert.equal(formatted.free[0].geoWarning, 'May be geo-restricted in Vietnam');
  assert.equal(formatted.flatrate[0].isFree, false);
  assert.match(formatted.attribution, /JustWatch/);
});
