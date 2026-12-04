# The paper

Monitoring the Situation is becoming a daily newspaper of the internet: you open it and learn what is
going on. This document is the backbone every page of it is built on, whichever design it wears. It
changes nothing about how the record is made (`GRABBER.md`, `EDITOR.md`); it says how a day of the
record becomes an edition, and where the one letter in it comes from.

## Who writes what

| Part of the paper | Written by | Rule |
|---|---|---|
| The numbers (views, counts, rank, sections) | Grok reads them from X; `tools/lib/edition.mjs` computes everything else | Nobody types a number. |
| The news (stories, the pulse's lines) | Claude, the editor | Describes and attributes; never an opinion. Unchanged. |
| The order of the front page | The edition builder, from the numbers | No hand ranks a story. The largest story leads. |
| The Newsletter (one letter a day; the Paper prints its read) | Soochiebot, kept by grokbot | `newsletter/<day>.json` to `contract/NEWSLETTER.md`, labelled as a program's, set apart from the news. |

Soochiebot writes words, which the grabber does not: this is Sean's decision of 2026-11-14 and is
held to one folder (`newsletter/`) and the rules in `contract/NEWSLETTER.md`.

## An edition

An edition is one Eastern day, midnight to midnight, published the next morning. It is a pure
function of the record: the same captures, ledger, stories, pulse history and letter give the same
edition, byte for byte. `tools/edition.mjs --day 2026-11-13` writes it; `tools/lib/edition.mjs`
holds every rule and touches no file.

**What counts.** A post counts only when the ledger has it as `ok`, no flag in `private_individual`,
`minor`, `nsfw`, `graphic` is on it, and its desk is a desk in `contract/desks.json`. Its desk is the
editor's (the pulse) where the editor described it, else the grabber's (the first capture that gives
one: a later capture can carry a post again with no desk), else the first desk of a story citing it.

**Views on the day.** A post's views for the day are the views it gained between midnight and
midnight: its last reading at or before the day's end, less its last reading at or before the day's
start (zero for a post created that day). That earlier reading stands for midnight only if it was
taken in the 24 hours before the day began (`base_hours` in `contract/paper.json`). A post with no
reading in those 24 hours, created earlier, is measured from its first reading that day, which
undercounts and never overcounts. A reading after the day's end never changes the edition. A post
whose last reading is `unavailable` gained nothing.

Why the 24 hours: a post leaves the re-read list and can come back. One read on 27 November and next
on 3 December gained 6.4M views across six days; counted from the old reading, all of it landed on the
3rd and put a story of 25 November second on that day's front page. It had gained about 0.13M that
day. A day is never credited with views nobody saw being gained in it.

**When in the day.** Each story carries `hours`: the views its posts gained in each Eastern hour, a
gain between two readings spread evenly over the time between them. The 24 figures add up to the
story's reach exactly. The page draws them; they are the record's, like every other number.

**How well the day was read.** `coverage` gives the runs that read X during the day and every
stretch of three hours or more inside it with no reading (`gap_hours`). A day the instrument missed
says so on its own page, under its date.

**Stories.** Every story in `moments/` begun by the day's end, with views on the day or begun that day. A
story begun later is never in an earlier day's edition, whatever its earlier posts gained: a front page carries
no headline from a later day. Its reach is the
sum of its counted posts' views on the day. Stories are ranked by reach, largest first. Each says the
Eastern day it began (`began_day`): a story still moving from an earlier day belongs in the edition,
and must never pass for one of the day's own.

- **The lead** is the first story. **The briefing** is the first five, in order.
- **Not yet a story** (`unreported`): posts the editor described on the pulse, cited by no story, in
  a news section (`news_sections` in `contract/paper.json`), largest first, one per account.
- **What the internet watched** (`watched`): the same, in every other section.
- Nothing appears that the editor did not describe or a story does not cite. A post's own text is
  never part of an edition. A described post carries the time it was written (`created_at`).

**Sections** are the desk groups in `contract/desks.json` (News, Money, Science and tech, Culture,
Sports, Life online). For each: posts created that day, views gained that day, its share of the day's
views, posts per Eastern hour, its stories in rank order, and its three largest described posts.

## The letter

The day's letter is the Newsletter's (`contract/NEWSLETTER.md`): `newsletter/<day>.json`, written by Soochiebot from
that day's edition. The edition checks it: a story it cites must be in the edition; a post must be one X confirmed
that the record holds and may show (which takes in a post the editor described the morning after). A broken
letter refuses the edition with every reason. The letter rides in the edition whole, and the Paper's band prints
its read. Replaced the one-editorial-a-day opinion of the same morning, before any was written.

## One record, one edition

`tools/edition.mjs` and the build read the record through the same code (`tools/lib/record.mjs`):
every capture, each post once, every reading. The file the tool writes for a day and the site's
`/data/edition/<day>.json` are the same bytes, and a test holds them to it. A letter written from one
stands on the other.

## The dateline: what every design must print

Whichever design the paper wears, these hold (`tests/build.test.mjs` pins each):

- **A time names its day.** Thu 3 Dec, 14:05 ET. A page holds posts and stories from more than one day,
  and a clock time on its own passes for today's. The year is written on a page that is kept (a story)
  and wherever it is not the year the page was read in.
- **The edition's day is a heading.** The front page of a morning is the last full day; its date stands
  over it, with what kind of day it is and the days either side.
- **Today so far is its own box**, dated, ending at the as-of time. It lists the stories that began
  today apart from those still moving from an earlier day. It is never mixed into the edition.
- **In an edition, a story says when it began.** The hour if that day; the day, set in bold, if before.
- **A story that is no longer current says so** above its headline, with the day it began and the day
  it was last written up.
- **The pulse is the last 36 hours**, and the build holds that between the editor's passes.

## What is left to the design

Everything else visual. All three directions drawn on 2026-11-14 (the Broadsheet, the Wire, the
Record) read the same edition. The design picked becomes the site's next edition (`site/`); the old
pages' addresses keep working. Edition 4 (2026-12-04) is the Broadsheet with the dateline above.
