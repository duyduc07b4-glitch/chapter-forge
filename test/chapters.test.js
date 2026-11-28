import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSrt, parseVtt, parseSubtitles, cleanTitle, buildChapters,
  validateChapters, formatYoutubeTimestamp, formatPodcastTimestamp,
  formatChapters, parseChapterList,
} from '../src/chapters.js';

// Three topics separated by long silences (11s and 12s); total length 60s.
const SRT = `1
00:00:00,000 --> 00:00:04,000
Welcome to the show

2
00:00:04,500 --> 00:00:09,000
Today we talk about chapters

3
00:00:20,000 --> 00:00:26,000
First topic begins here

4
00:00:27,000 --> 00:00:33,000
More about the first topic

5
00:00:45,000 --> 00:00:52,000
Second topic starts now

6
00:00:53,000 --> 00:01:00,000
Wrapping up the second topic
`;

const VTT = `WEBVTT

00:00:00.000 --> 00:00:04.000
Welcome to the show

00:00:04.500 --> 00:00:09.000
Today we talk about chapters

00:00:20.000 --> 00:00:26.000
First topic begins here

00:00:27.000 --> 00:00:33.000
More about the first topic

00:00:45.000 --> 00:00:52.000
Second topic starts now

00:00:53.000 --> 00:01:00.000
Wrapping up the second topic
`;

const EXPECTED = [
  { start: 0, title: 'Welcome to the show' },
  { start: 20000, title: 'First topic begins here' },
  { start: 45000, title: 'Second topic starts now' },
];

test('parseSrt parses cues with millisecond times', () => {
  const cues = parseSrt(SRT);
  assert.equal(cues.length, 6);
  assert.deepEqual(cues[0], { start: 0, end: 4000, text: 'Welcome to the show' });
  assert.deepEqual(cues[5], { start: 53000, end: 60000, text: 'Wrapping up the second topic' });
});

test('parseVtt parses cues, including the WEBVTT header', () => {
  const cues = parseVtt(VTT);
  assert.equal(cues.length, 6);
  assert.deepEqual(cues[2], { start: 20000, end: 26000, text: 'First topic begins here' });
});

test('parseSubtitles auto-detects SRT vs VTT', () => {
  assert.equal(parseSubtitles(SRT).length, 6);
  assert.equal(parseSubtitles(VTT).length, 6);
});

test('buildChapters (gap) converts SRT into the expected chapters', () => {
  assert.deepEqual(buildChapters(parseSrt(SRT)), EXPECTED);
});

test('buildChapters (gap) converts VTT into the same chapters', () => {
  assert.deepEqual(buildChapters(parseVtt(VTT)), EXPECTED);
});

test('first chapter is anchored at 0 even when speech starts later', () => {
  const cues = [
    { start: 3000, end: 8000, text: 'Cold open line' },
    { start: 20000, end: 26000, text: 'Topic one' },
    { start: 21000, end: 30000, text: 'Still topic one' },
    { start: 45000, end: 60000, text: 'Topic two' },
  ];
  const chapters = buildChapters(cues);
  assert.equal(chapters[0].start, 0);
  assert.equal(chapters[0].title, 'Cold open line');
});

test('buildChapters (interval) splits at fixed time boundaries', () => {
  const chapters = buildChapters(parseSrt(SRT), { strategy: 'interval', intervalMs: 20000 });
  assert.deepEqual(chapters, EXPECTED);
});

test('chapters closer than the minimum length are merged', () => {
  const cues = [
    { start: 0, end: 5000, text: 'Intro' },
    { start: 20000, end: 25000, text: 'Topic one' },
    { start: 26000, end: 30000, text: 'Quick aside' }, // 11s gap -> candidate at 26s, only 6s after 20s
    { start: 45000, end: 60000, text: 'Topic two' },
  ];
  const chapters = buildChapters(cues);
  assert.deepEqual(chapters.map((c) => c.start), [0, 20000, 45000]);
});

test('cleanTitle strips markup and collapses whitespace', () => {
  assert.equal(cleanTitle('<i>Hello</i>\n  brave   new <b>world</b>'), 'Hello brave new world');
  assert.equal(cleanTitle('<v Alice>Hi there</v>'), 'Hi there');
});

test('cleanTitle truncates very long titles', () => {
  const long = 'word '.repeat(40).trim();
  const t = cleanTitle(long, 50);
  assert.equal(t.length, 50);
  assert.ok(t.endsWith('...'));
});

test('empty cue text falls back to a generated chapter name', () => {
  const cues = [
    { start: 0, end: 15000, text: '' },
    { start: 20000, end: 35000, text: 'Named topic' },
    { start: 45000, end: 60000, text: 'Last topic' },
  ];
  const chapters = buildChapters(cues);
  assert.equal(chapters[0].title, 'Chapter 1');
});

test('formatYoutubeTimestamp follows YouTube style', () => {
  assert.equal(formatYoutubeTimestamp(0), '0:00');
  assert.equal(formatYoutubeTimestamp(65000), '1:05');
  assert.equal(formatYoutubeTimestamp(750000), '12:30');
  assert.equal(formatYoutubeTimestamp(3723000), '1:02:03');
});

test('formatPodcastTimestamp is always HH:MM:SS', () => {
  assert.equal(formatPodcastTimestamp(0), '00:00:00');
  assert.equal(formatPodcastTimestamp(65000), '00:01:05');
  assert.equal(formatPodcastTimestamp(3723000), '01:02:03');
});

test('formatChapters renders the YouTube list exactly', () => {
  assert.equal(
    formatChapters(EXPECTED, 'youtube'),
    '0:00 Welcome to the show\n0:20 First topic begins here\n0:45 Second topic starts now\n',
  );
});

test('formatChapters renders the podcast list exactly', () => {
  assert.equal(
    formatChapters(EXPECTED, 'podcast'),
    '00:00:00 Welcome to the show\n00:00:20 First topic begins here\n00:00:45 Second topic starts now\n',
  );
});

test('validateChapters passes a rule-abiding list', () => {
  assert.deepEqual(validateChapters(EXPECTED, 60000), []);
});

test('validateChapters catches a first chapter not at 0:00', () => {
  const bad = [
    { start: 5000, title: 'Late start' },
    { start: 20000, title: 'Middle' },
    { start: 45000, title: 'End' },
  ];
  const issues = validateChapters(bad, 60000);
  assert.ok(issues.some((i) => i.type === 'first-not-zero'));
});

test('validateChapters catches fewer than 3 chapters', () => {
  const bad = [
    { start: 0, title: 'Only' },
    { start: 30000, title: 'Two' },
  ];
  const issues = validateChapters(bad, 60000);
  assert.ok(issues.some((i) => i.type === 'too-few-chapters'));
});

test('validateChapters catches a chapter shorter than 10 seconds', () => {
  const bad = [
    { start: 0, title: 'Intro' },
    { start: 20000, title: 'Blink and miss it' },
    { start: 25000, title: 'Real topic' },
  ];
  const issues = validateChapters(bad, 60000);
  const short = issues.filter((i) => i.type === 'chapter-too-short');
  assert.equal(short.length, 1);
  assert.equal(short[0].chapter, 2);
});

test('validateChapters catches a too-short LAST chapter when duration is known', () => {
  const bad = [
    { start: 0, title: 'Intro' },
    { start: 20000, title: 'Middle' },
    { start: 55000, title: 'Outro fragment' },
  ];
  const issues = validateChapters(bad, 60000);
  assert.ok(issues.some((i) => i.type === 'chapter-too-short' && i.chapter === 3));
});

test('validateChapters catches non-increasing timestamps', () => {
  const backwards = [
    { start: 0, title: 'Intro' },
    { start: 30000, title: 'Later' },
    { start: 25000, title: 'Earlier again' },
  ];
  assert.ok(validateChapters(backwards, 60000).some((i) => i.type === 'not-increasing'));
  const equal = [
    { start: 0, title: 'Intro' },
    { start: 20000, title: 'Same' },
    { start: 20000, title: 'Same again' },
  ];
  assert.ok(validateChapters(equal, 60000).some((i) => i.type === 'not-increasing'));
});

test('validateChapters reports an empty list', () => {
  assert.ok(validateChapters([], 60000).some((i) => i.type === 'no-chapters'));
});

test('parseChapterList round-trips a formatted list', () => {
  const { chapters, errors } = parseChapterList(formatChapters(EXPECTED, 'youtube'));
  assert.deepEqual(errors, []);
  assert.deepEqual(chapters, EXPECTED);
  const podcast = parseChapterList(formatChapters(EXPECTED, 'podcast'));
  assert.deepEqual(podcast.chapters, EXPECTED);
});

test('parseChapterList reports malformed lines with line numbers', () => {
  const { chapters, errors } = parseChapterList('0:00 Fine\nnot a chapter line\n1:00 Also fine\n');
  assert.equal(chapters.length, 2);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line, 2);
});
