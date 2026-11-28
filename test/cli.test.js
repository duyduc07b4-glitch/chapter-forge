import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));

function run(args, opts = {}) {
  return execFileSync('node', [CLI, ...args], { encoding: 'utf8', ...opts });
}

function tmpFile(name, content) {
  const dir = mkdtempSync(join(tmpdir(), 'chapter-forge-'));
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
}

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

const YOUTUBE_OUT = '0:00 Welcome to the show\n0:20 First topic begins here\n0:45 Second topic starts now\n';

test('CLI build converts an SRT file to a YouTube chapter list', () => {
  const f = tmpFile('in.srt', SRT);
  assert.equal(run(['build', f]), YOUTUBE_OUT);
});

test('CLI build converts a VTT file to the same list', () => {
  const f = tmpFile('in.vtt', VTT);
  assert.equal(run(['build', f]), YOUTUBE_OUT);
});

test('CLI build --format podcast prints HH:MM:SS timestamps', () => {
  const f = tmpFile('in.srt', SRT);
  const out = run(['build', f, '--format', 'podcast']);
  assert.equal(out, '00:00:00 Welcome to the show\n00:00:20 First topic begins here\n00:00:45 Second topic starts now\n');
});

test('CLI build --strategy interval splits on fixed boundaries', () => {
  const f = tmpFile('in.srt', SRT);
  assert.equal(run(['build', f, '--strategy', 'interval', '--interval', '20']), YOUTUBE_OUT);
});

test('CLI build writes the list to a file with -o', () => {
  const f = tmpFile('in.srt', SRT);
  const out = join(mkdtempSync(join(tmpdir(), 'chapter-forge-')), 'chapters.txt');
  run(['build', f, '-o', out]);
  assert.equal(readFileSync(out, 'utf8'), YOUTUBE_OUT);
});

test('CLI build exits 1 when the material cannot yield 3 valid chapters', () => {
  const tiny = tmpFile('tiny.srt', '1\n00:00:00,000 --> 00:00:08,000\nToo short for chapters\n');
  assert.throws(
    () => run(['build', tiny], { stdio: ['ignore', 'pipe', 'pipe'] }),
    (e) => e.status === 1 && /too-few-chapters/.test(e.stderr),
  );
});

test('CLI check passes a valid chapter list', () => {
  const f = tmpFile('chapters.txt', YOUTUBE_OUT);
  assert.ok(run(['check', f]).includes('all YouTube chapter rules pass'));
});

test('CLI check exits 1 when the first chapter is not 0:00', () => {
  const f = tmpFile('chapters.txt', '0:05 Late start\n0:30 Middle\n1:00 End\n');
  assert.throws(
    () => run(['check', f], { stdio: ['ignore', 'pipe', 'pipe'] }),
    (e) => e.status === 1 && /first-not-zero/.test(e.stderr),
  );
});

test('CLI check exits 1 on non-increasing timestamps', () => {
  const f = tmpFile('chapters.txt', '0:00 Intro\n0:30 Later\n0:25 Backwards\n');
  assert.throws(
    () => run(['check', f], { stdio: ['ignore', 'pipe', 'pipe'] }),
    (e) => e.status === 1 && /not-increasing/.test(e.stderr),
  );
});

test('CLI check exits 1 on a chapter shorter than 10 seconds', () => {
  const f = tmpFile('chapters.txt', '0:00 Intro\n0:20 Short one\n0:25 Real topic\n');
  assert.throws(
    () => run(['check', f], { stdio: ['ignore', 'pipe', 'pipe'] }),
    (e) => e.status === 1 && /chapter-too-short/.test(e.stderr),
  );
});
