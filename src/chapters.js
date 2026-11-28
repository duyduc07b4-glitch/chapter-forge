// Core library for chapter-forge: subtitle cues -> chapter lists.
// Zero dependencies. Cues are { start, end, text } with times in ms.
// Chapters are { start, title } with start in ms.

// YouTube chapter rules (the ones that silently disable chapters when broken):
//   1. The first chapter must start at 0:00.
//   2. There must be at least 3 chapters.
//   3. Every chapter must be at least 10 seconds long.
export const MIN_CHAPTERS = 3;
export const MIN_CHAPTER_MS = 10000;

export const DEFAULTS = {
  gapMs: 5000,          // silence at least this long starts a new chapter
  intervalMs: 120000,   // fixed-interval strategy: one chapter per interval
  minChapterMs: MIN_CHAPTER_MS,
  maxTitleLength: 100,
};

// ---------- subtitle timestamps ----------

const SRT_TS = /^(\d+):(\d{2}):(\d{2})[,.](\d{3})$/;
const VTT_TS = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/;

export function parseTimestamp(str) {
  const s = String(str).trim();
  let m = SRT_TS.exec(s);
  if (m) return ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
  m = VTT_TS.exec(s);
  if (m) return (((+m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
  throw new Error(`Invalid timestamp: ${str}`);
}

// ---------- subtitle parsing ----------

const TIMING_LINE = /^(.+?)\s+-->\s+(.+?)(?:\s+.*)?$/;

function parseBlocks(text, { vtt }) {
  const normalized = String(text).replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const blocks = normalized.split(/\n{2,}/);
  const cues = [];
  for (const raw of blocks) {
    const block = raw.trim('\n');
    if (!block.trim()) continue;
    if (vtt && /^WEBVTT/.test(block)) continue;
    if (/^(NOTE|STYLE|REGION)\b/.test(block)) continue;
    const lines = block.split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti === -1) continue;
    const m = TIMING_LINE.exec(lines[ti].trim());
    if (!m) throw new Error(`Malformed timing line: ${lines[ti]}`);
    const start = parseTimestamp(m[1]);
    const end = parseTimestamp(m[2]);
    const body = lines.slice(ti + 1).join('\n').trim();
    cues.push({ start, end, text: body });
  }
  return cues;
}

export function parseSrt(text) { return parseBlocks(text, { vtt: false }); }
export function parseVtt(text) { return parseBlocks(text, { vtt: true }); }

export function parseSubtitles(text) {
  const head = String(text).replace(/^﻿/, '').trimStart();
  return /^WEBVTT/.test(head) ? parseVtt(text) : parseSrt(text);
}

// ---------- chapter titles ----------

// Turn a cue's raw text into a usable chapter title: strip markup
// (<i>, <v Speaker>, ...), collapse whitespace/newlines, cap the length.
export function cleanTitle(text, maxLen = DEFAULTS.maxTitleLength) {
  let t = String(text ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (maxLen > 3 && t.length > maxLen) t = t.slice(0, maxLen - 3).trimEnd() + '...';
  return t;
}

function titleAt(cues, index) {
  const t = cleanTitle(cues[index]?.text ?? '');
  return t || `Chapter ${index + 1}`;
}

// ---------- chapter building ----------

// Drop candidate starts that would leave the previous chapter shorter than
// minMs, and drop a trailing start whose chapter cannot reach minMs either.
function enforceMinDuration(candidates, totalMs, minMs) {
  const kept = [];
  for (const c of candidates) {
    if (kept.length === 0) { kept.push(c); continue; }
    if (c.start - kept[kept.length - 1].start >= minMs) kept.push(c);
  }
  while (kept.length > 1 && totalMs != null && totalMs - kept[kept.length - 1].start < minMs) {
    kept.pop();
  }
  return kept;
}

// Build a chapter list from cues.
//   strategy 'gap':      a new chapter starts at the first cue after a silence
//                        of at least gapMs (default 5s).
//   strategy 'interval': a new chapter starts at the first cue at or after
//                        each intervalMs boundary (default 120s).
// The first chapter is always anchored at 0, titled from the first cue.
// Chapters closer together than minChapterMs are merged, so the output is
// valid whenever the material allows it; validateChapters() has the last word.
export function buildChapters(cues, opts = {}) {
  const strategy = opts.strategy ?? 'gap';
  if (strategy !== 'gap' && strategy !== 'interval') {
    throw new Error(`Unknown strategy: ${strategy} (use "gap" or "interval")`);
  }
  const gapMs = opts.gapMs ?? DEFAULTS.gapMs;
  const intervalMs = opts.intervalMs ?? DEFAULTS.intervalMs;
  const minMs = opts.minChapterMs ?? DEFAULTS.minChapterMs;
  if (!cues || cues.length === 0) return [];

  const sorted = [...cues].sort((a, b) => a.start - b.start);
  const totalMs = Math.max(...sorted.map((c) => c.end));

  const candidates = [{ start: 0, title: titleAt(sorted, 0) }];
  if (strategy === 'gap') {
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start - sorted[i - 1].end >= gapMs) {
        candidates.push({ start: sorted[i].start, title: titleAt(sorted, i) });
      }
    }
  } else {
    if (!(intervalMs > 0)) throw new Error('intervalMs must be positive');
    for (let b = intervalMs; b < totalMs; b += intervalMs) {
      const i = sorted.findIndex((c) => c.start >= b);
      if (i === -1) break;
      if (candidates[candidates.length - 1].start === sorted[i].start) continue;
      candidates.push({ start: sorted[i].start, title: titleAt(sorted, i) });
    }
  }
  return enforceMinDuration(candidates, totalMs, minMs);
}

// ---------- YouTube rule validation ----------

// Check a chapter list against YouTube's chapter rules. totalMs (the media
// length) is needed to measure the LAST chapter; pass null to skip that one
// measurement. Returns a list of issues: { type, chapter?, message }.
export function validateChapters(chapters, totalMs = null) {
  const issues = [];
  if (!chapters || chapters.length === 0) {
    issues.push({ type: 'no-chapters', message: `No chapters at all — YouTube requires at least ${MIN_CHAPTERS}.` });
    return issues;
  }
  if (chapters.length < MIN_CHAPTERS) {
    issues.push({
      type: 'too-few-chapters',
      message: `Only ${chapters.length} chapter(s) — YouTube requires at least ${MIN_CHAPTERS}, otherwise chapters are ignored.`,
    });
  }
  if (chapters[0].start !== 0) {
    issues.push({
      type: 'first-not-zero',
      chapter: 1,
      message: `Chapter 1 starts at ${formatYoutubeTimestamp(chapters[0].start)} — the first chapter must start at 0:00.`,
    });
  }
  chapters.forEach((c, i) => {
    const n = i + 1;
    if (!c.title || !String(c.title).trim()) {
      issues.push({ type: 'empty-title', chapter: n, message: `Chapter ${n} has an empty title.` });
    }
    if (i > 0 && c.start <= chapters[i - 1].start) {
      issues.push({
        type: 'not-increasing',
        chapter: n,
        message: `Chapter ${n} starts at ${formatYoutubeTimestamp(c.start)}, which is not after chapter ${i} (${formatYoutubeTimestamp(chapters[i - 1].start)}) — timestamps must strictly increase.`,
      });
      return; // duration of a non-increasing chapter is meaningless
    }
    const end = i + 1 < chapters.length ? chapters[i + 1].start : totalMs;
    if (end != null && end - c.start < MIN_CHAPTER_MS) {
      issues.push({
        type: 'chapter-too-short',
        chapter: n,
        message: `Chapter ${n} is only ${((end - c.start) / 1000).toFixed(1)}s long — every chapter must be at least ${MIN_CHAPTER_MS / 1000}s.`,
      });
    }
  });
  return issues;
}

// ---------- formatting ----------

function pad(n, w = 2) { return String(n).padStart(w, '0'); }

function splitSec(ms) {
  const totalSec = Math.floor(Math.max(0, Math.round(ms)) / 1000);
  return {
    h: Math.floor(totalSec / 3600),
    m: Math.floor((totalSec % 3600) / 60),
    s: totalSec % 60,
  };
}

// YouTube style: 0:00, 1:05, 12:30, 1:02:03 (hours only when needed).
export function formatYoutubeTimestamp(ms) {
  const { h, m, s } = splitSec(ms);
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// Podcast style: always HH:MM:SS — 00:00:00, 00:01:05, 01:02:03.
export function formatPodcastTimestamp(ms) {
  const { h, m, s } = splitSec(ms);
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function formatChapters(chapters, format = 'youtube') {
  if (format !== 'youtube' && format !== 'podcast') {
    throw new Error(`Unknown format: ${format} (use "youtube" or "podcast")`);
  }
  const fmt = format === 'podcast' ? formatPodcastTimestamp : formatYoutubeTimestamp;
  if (!chapters || chapters.length === 0) return '';
  return chapters.map((c) => `${fmt(c.start)} ${c.title}`).join('\n') + '\n';
}

// ---------- chapter-list parsing (for `check`) ----------

const CHAPTER_LINE = /^(\d+):(\d{2})(?::(\d{2}))?\s+(.+)$/;

// Parse a "TIMESTAMP Title" list (M:SS, H:MM:SS or HH:MM:SS per line).
// Returns { chapters, errors } — bad lines land in errors with line numbers.
export function parseChapterList(text) {
  const chapters = [];
  const errors = [];
  String(text).replace(/\r\n?/g, '\n').split('\n').forEach((line, idx) => {
    const t = line.trim();
    if (!t) return;
    const m = CHAPTER_LINE.exec(t);
    if (!m) {
      errors.push({ line: idx + 1, message: `Line ${idx + 1}: not a "TIMESTAMP Title" line: ${t}` });
      return;
    }
    const secs = m[3] !== undefined
      ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])
      : (+m[1]) * 60 + (+m[2]);
    chapters.push({ start: secs * 1000, title: m[4].trim() });
  });
  return { chapters, errors };
}
