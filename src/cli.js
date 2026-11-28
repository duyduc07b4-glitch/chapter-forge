#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import {
  parseSubtitles, buildChapters, validateChapters,
  formatChapters, parseChapterList,
} from './chapters.js';

const VERSION = '0.1.0';

const HELP = `chapter-forge ${VERSION} — turn subtitles into a chapter list, with YouTube's rules enforced.

Usage:
  chapter-forge build <subs.srt|subs.vtt> [options] [-o out.txt]
                                                Build a chapter list from a subtitle file
  chapter-forge check <chapters.txt> [--duration <seconds>]
                                                Validate an existing chapter list against
                                                YouTube's rules; exit 1 on any violation

Build options:
  --strategy gap|interval   How chapters are split (default: gap)
                              gap      — a new chapter after a long silence
                              interval — a new chapter at fixed time intervals
  --gap <seconds>           Silence length that starts a chapter (default: 5)
  --interval <seconds>      Interval length for --strategy interval (default: 120)
  --min <seconds>           Merge chapters shorter than this (default: 10)
  --format youtube|podcast  youtube: "0:00 Title" (default)
                            podcast: "00:00:00 Title" (HH:MM:SS)

Chapter titles come from the first line of dialogue in each chapter.
The generated list is always validated: violations are printed to stderr
and the exit code is 1, so the command is safe to use in scripts and CI.`;

function fail(msg) {
  console.error(`chapter-forge: ${msg}`);
  process.exit(2);
}

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  const flags = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) opts[a.slice(2)] = argv[++i];
    else if (a === '-o') opts.o = argv[++i];
    else if (a.startsWith('-')) flags.add(a);
    else positional.push(a);
  }
  return { positional, opts, flags };
}

function readInput(file) {
  if (!file) fail('missing input file (try --help)');
  try { return readFileSync(file, 'utf8'); }
  catch { fail(`cannot read ${file}`); }
}

function secondsOpt(opts, name, fallback) {
  if (opts[name] === undefined) return fallback;
  const n = Number(opts[name]);
  if (!Number.isFinite(n) || n < 0) fail(`--${name} must be a non-negative number of seconds`);
  return n;
}

function reportIssues(issues) {
  for (const i of issues) console.error(`chapter-forge: ${i.type}: ${i.message}`);
}

function cmdBuild(file, opts) {
  const text = readInput(file);
  let cues;
  try { cues = parseSubtitles(text); }
  catch (e) { fail(e.message); }
  if (cues.length === 0) fail(`no cues found in ${file}`);

  const strategy = opts.strategy ?? 'gap';
  if (strategy !== 'gap' && strategy !== 'interval') fail('--strategy must be "gap" or "interval"');
  const format = opts.format ?? 'youtube';
  if (format !== 'youtube' && format !== 'podcast') fail('--format must be "youtube" or "podcast"');

  let chapters;
  try {
    chapters = buildChapters(cues, {
      strategy,
      gapMs: secondsOpt(opts, 'gap', 5) * 1000,
      intervalMs: secondsOpt(opts, 'interval', 120) * 1000,
      minChapterMs: secondsOpt(opts, 'min', 10) * 1000,
    });
  } catch (e) { fail(e.message); }

  const totalMs = Math.max(...cues.map((c) => c.end));
  const out = formatChapters(chapters, format);
  if (opts.o) writeFileSync(opts.o, out);
  else process.stdout.write(out);

  const issues = validateChapters(chapters, totalMs);
  if (issues.length > 0) {
    reportIssues(issues);
    process.exit(1);
  }
}

function cmdCheck(file, opts) {
  const text = readInput(file);
  const { chapters, errors } = parseChapterList(text);
  for (const e of errors) console.error(`chapter-forge: parse: ${e.message}`);
  const totalMs = opts.duration !== undefined ? secondsOpt(opts, 'duration') * 1000 : null;
  const issues = validateChapters(chapters, totalMs);
  if (errors.length === 0 && issues.length === 0) {
    console.log(`OK: ${chapters.length} chapters, all YouTube chapter rules pass.`);
    return;
  }
  reportIssues(issues);
  console.error(`chapter-forge: ${errors.length + issues.length} problem(s) in ${chapters.length} parsed chapter(s).`);
  process.exit(1);
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') { console.log(HELP); return; }
  if (cmd === '--version') { console.log(VERSION); return; }
  const { positional, opts } = parseArgs(rest);
  switch (cmd) {
    case 'build': cmdBuild(positional[0], opts); break;
    case 'check': cmdCheck(positional[0], opts); break;
    default: fail(`unknown command: ${cmd} (try --help)`);
  }
}

main();
