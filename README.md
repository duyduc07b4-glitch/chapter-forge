# chapter-forge

**Turn a subtitle file into a ready-to-paste YouTube chapter list — offline, no dependencies, and with YouTube's chapter rules checked for you.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

YouTube chapters are free navigation and SEO for your video — but writing them by hand means scrubbing through the timeline and typing timestamps, and if you break one of YouTube's quiet little rules (first chapter not at `0:00`, fewer than 3 chapters, a chapter under 10 seconds) the whole list is silently ignored.

If you already have subtitles, you already have chapters: the pauses between topics are right there in the timing. `chapter-forge` reads an SRT or WebVTT file, splits chapters at long silences (or at fixed intervals), titles each chapter from its first line of dialogue, and validates the result against every rule before you paste it into your description.

## Features

- **Build chapters from SRT or WebVTT** — format auto-detected
- **Two split strategies**: at long silences (`--strategy gap`, default) or at fixed time intervals (`--strategy interval`)
- **Titles from dialogue** — the first line of each chapter becomes its title, markup stripped and length capped
- **Rule validation built in** — first chapter at `0:00`, at least 3 chapters, every chapter ≥ 10 seconds, timestamps strictly increasing; violations are reported by name with a CI-friendly exit code
- **Two output formats**: YouTube (`0:00 Title`) and podcast (`00:00:00 Title`, HH:MM:SS)
- **`check` command** to validate a chapter list you wrote or generated elsewhere
- **Zero dependencies**, Node ≥ 18

## Quick start

```sh
# chapters at long pauses, YouTube format, printed to stdout
npx chapter-forge build video.srt

# fixed 2-minute chapters, written to a file
npx chapter-forge build video.vtt --strategy interval --interval 120 -o chapters.txt

# podcast chapter list (HH:MM:SS)
npx chapter-forge build video.srt --format podcast

# validate a hand-written list before pasting it into a description
npx chapter-forge check chapters.txt
```

Output for a typical video:

```
0:00 Welcome to the show
0:20 First topic begins here
0:45 Second topic starts now
```

## How splitting works

- **gap** (default): a new chapter starts at the first cue after a silence of at least `--gap` seconds (default 5). This follows the actual topic breaks in your narration.
- **interval**: a new chapter starts at the first cue at or after each `--interval`-second boundary (default 120).

Either way, the first chapter is anchored at `0:00` (a YouTube requirement) and titled from the first cue, and candidate chapters that would end up shorter than `--min` seconds (default 10) are merged into the previous one — so the output is valid whenever the material allows it. If it doesn't (say, a 20-second clip), you get the list plus a clear error naming the broken rule, and exit code 1.

## The rules, exactly

`validateChapters` / `chapter-forge check` enforce the conditions under which YouTube actually displays chapters:

| Rule | Issue type |
|---|---|
| First chapter starts at `0:00` | `first-not-zero` |
| At least 3 chapters | `too-few-chapters` |
| Every chapter ≥ 10 seconds (last chapter measured against the media length) | `chapter-too-short` |
| Timestamps strictly increase | `not-increasing` |
| Every chapter has a title | `empty-title` |

For `check`, pass `--duration <seconds>` (the media length) so the last chapter's length can be measured too.

## Library use

```js
import { parseSrt, buildChapters, formatChapters, validateChapters } from 'chapter-forge/src/chapters.js';

const cues = parseSrt(srtText);
const chapters = buildChapters(cues);                    // or { strategy: 'interval', intervalMs: 120000 }
console.log(formatChapters(chapters, 'youtube'));        // "0:00 ..." lines
console.log(formatChapters(chapters, 'podcast'));        // "00:00:00 ..." lines
const issues = validateChapters(chapters, cues.at(-1).end);
```

Cues are plain objects `{ start, end, text }` and chapters `{ start, title }`, times in milliseconds.

## Pairs well with srt-forge

Need to fix, shift, resync or convert the subtitles first? [srt-forge](https://github.com/duyduc07b4-glitch/srt-forge) is the companion toolkit from the same workshop: `chapter-forge` reads whatever `srt-forge` writes.

## License

MIT — see [LICENSE](LICENSE).
