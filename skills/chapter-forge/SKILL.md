---
name: chapter-forge
description: Turn an SRT or WebVTT subtitle file into a ready-to-paste YouTube chapter list, splitting at long silences or fixed intervals, titling each chapter from its first line of dialogue, and validating the result against YouTube's chapter rules (first chapter at 0:00, at least 3 chapters, each at least 10 seconds). Use when a video already has subtitles and needs chapters for its description, or to check a hand-written chapter list before pasting it. Never use it to edit subtitle timing or text, or for chapter formats other than YouTube and podcast HH:MM:SS lists.
---

# chapter-forge

`chapter-forge` turns a subtitle file into a **YouTube
chapter list** — offline, with YouTube's quiet rules
checked for you. If you already have subtitles, you
already have chapters: the pauses between topics are
right there in the timing. It reads an SRT or WebVTT
file (format auto-detected), splits chapters at long
silences or at fixed intervals, titles each chapter
from its first line of dialogue (markup stripped,
length capped), and validates the result before you
paste it into a description — because a list that
breaks a rule is silently ignored by YouTube.

Requires Node.js ≥ 18. Zero dependencies, fully offline.
Not on npm — run it in place from a clone of the
repository (the `npx chapter-forge` form in the README
only works once the package is published; from a clone
use the `node src/cli.js` form below).

## When to use

- Generating the chapter list for a video description
  from its subtitles, split at real topic breaks
  (`--strategy gap`) or at fixed intervals
  (`--strategy interval`).
- Producing a podcast chapter list with HH:MM:SS
  timestamps (`--format podcast`).
- Validating a hand-written or foreign chapter list
  with `check` before pasting it — in scripts and CI,
  since violations set exit code 1.

## When NOT to use

- Editing subtitles — retiming, fixing or converting
  subtitle files is the companion tool srt-forge's job;
  chapter-forge only reads them.
- Videos without subtitles — there is nothing to
  derive chapters from.
- Chapter formats beyond the two provided (YouTube
  `0:00 Title` and podcast `00:00:00 Title`).

## Commands

Run from the repository clone:

```bash
node src/cli.js build video.srt                          # chapters at long pauses, to stdout
node src/cli.js build video.vtt --strategy interval --interval 120 -o chapters.txt
node src/cli.js build video.srt --format podcast         # HH:MM:SS timestamps
node src/cli.js build video.srt --gap 8 --min 15         # tune the gap split
node src/cli.js check chapters.txt --duration 44         # validate a list; exit 1 on violations
node src/cli.js --help
```

Build options: `--strategy gap|interval` (default
gap), `--gap <seconds>` (silence that starts a
chapter, default 5), `--interval <seconds>` (default
120), `--min <seconds>` (chapters shorter than this
are merged into the previous one, default 10),
`--format youtube|podcast`, `-o <file>`.

Either way, the first chapter is anchored at `0:00`
and titled from the first cue. The generated list is
always validated: if the material cannot satisfy the
rules (say, a 20-second clip), you get the list plus a
clear error naming the broken rule, and exit code 1.

The rules `validateChapters` and `check` enforce —
the conditions under which YouTube actually displays
chapters:

| Rule | Issue type |
| --- | --- |
| First chapter starts at `0:00` | `first-not-zero` |
| At least 3 chapters | `too-few-chapters` |
| Every chapter ≥ 10 seconds (last chapter measured against the media length) | `chapter-too-short` |
| Timestamps strictly increase | `not-increasing` |
| Every chapter has a title | `empty-title` |

For `check`, pass `--duration <seconds>` (the media
length) so the last chapter's length can be measured
too.

Exit codes, verified below: `0` success, or a `check`
that passes; `1` a rule violation (each issue printed
to stderr by name); `2` an unreadable input file or a
usage error such as an unknown command.

## Verified behavior (smoke-tested 30/11/2026, fictional data)

- Building a fictional 44-second SRT (three topics
  separated by 7-second silences) printed
  `0:00 Welcome to the show`, `0:16 First topic begins
  here`, `0:32 Second topic starts now` and exited 0;
  `--format podcast` printed the same chapters as
  `00:00:00` / `00:00:16` / `00:00:32`, and
  `--strategy interval --interval 15` found the same
  boundaries.
- The same content as WebVTT produced the identical
  list — the format is auto-detected.
- `check` on the generated list with `--duration 44`
  printed `OK: 3 chapters, all YouTube chapter rules
  pass.` and exited 0.
- `check` on a two-chapter list starting at `0:05`
  exited 1 and named both problems on stderr:
  `too-few-chapters` and `first-not-zero`.
- Building chapters from a 20-second clip printed its
  single chapter plus the `too-few-chapters` error and
  exited 1 — the list is shown, the broken rule is
  named, nothing is silently "fixed".
- A nonexistent input file and an unknown command
  both exited 2 with a one-line error.
- Library calls verified: `parseSrt` returned the 6
  cues, `buildChapters` returned
  `[{start: 0, title: "Welcome to the show"}, …]` with
  starts in milliseconds, `formatChapters(chapters,
  'podcast')` produced the HH:MM:SS lines, and
  `validateChapters(chapters, lastCueEnd)` returned an
  empty issue list.

## Library use

```js
import { parseSrt, buildChapters, formatChapters, validateChapters } from './src/chapters.js';

const cues = parseSrt(srtText);
const chapters = buildChapters(cues);                    // or { strategy: 'interval', intervalMs: 120000 }
console.log(formatChapters(chapters, 'youtube'));        // "0:00 ..." lines
console.log(formatChapters(chapters, 'podcast'));        // "00:00:00 ..." lines
const issues = validateChapters(chapters, cues.at(-1).end);
```

Cues are plain objects `{ start, end, text }` and
chapters `{ start, title }`, times in milliseconds.

## Limitations

Honest list:

- Titles are the first line of dialogue in each
  chapter, capped in length — a chapter whose opening
  line is a filler word gets a filler title; review
  and rename before pasting.
- Splitting is purely timing-based (silences or fixed
  intervals); it does not understand topics, so a long
  pause mid-topic starts a chapter there.
- Input is SRT and WebVTT only, and the only outputs
  are the YouTube and podcast list formats.
