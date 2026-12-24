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
undercounts and never overcounts. A reading after the day's end never changes a view, a reach or a
rank. A post whose last reading is `unavailable` gained nothing.

Why the 24 hours: a post leaves the re-read list and can come back. One read on 27 November and next
on 3 December gained 6.4M views across six days; counted from the old reading, all of it landed on the
3rd and put a story of 25 November second on that day's front page. It had gained about 0.13M that
day. A day is never credited with views nobody saw being gained in it.

**What was not measured.** A story carries `measured`. It is false when none of its posts was read twice,
or once on the day it was written, so nobody knows what it gained. Its `reach` is then 0 and must be
printed as "not measured", never as a count.

**When in the day.** Each story carries `hours`: the views its posts gained in each Eastern hour, a
gain between two readings spread evenly over the time between them. An hour holds only what came in it:
a gain across midnight is split at midnight, and the hour of the day's last reading is drawn at the pace
it was last read at. The 24 figures add up to the story's reach exactly. The page draws them; they are the
record's, like every other number.

**Two counts of posts.** `gained` is the posts that gained views on the day, whenever they were written;
the day's views are theirs. `posts` is the posts written on the day, whenever they were found, less those
gone from X by its end. They are not the same posts and are never given one name. A post is often found
hours after it was written, so `posts` goes on growing for a few days after the edition, and with it the
accounts and a section's bars by the hour.

**How well the day was read.** `coverage` gives the runs that read X during the day and every
stretch of three hours or more inside it with no reading (`gap_hours`). A day the instrument missed
says so on its own page, under its date. A day with no run at all still has an edition if a story began on
it. Its views are given as 0 and are not known; no story ranks on it, and its stories stand in the order
they began. `coverage.opening` is what the day's older posts had gained by their first reading on it: `counted`
in the day, or `uncounted` because the reading before was too old to count from. The second is in no day's
figures, and the page says so where it comes to a twentieth of the day or more.

**Whether the editor was here.** `editor` gives the editor's passes on the day and the last one by its end,
from `editor/LOG.md`. The numbers refresh themselves with no editor, so a page whose words are old says so.

**Stories.** Every story in `moments/` begun by the day's end, with views on the day or begun that day. A
story begun later is never in an earlier day's edition, whatever its earlier posts gained: a front page carries
no headline from a later day. Its reach is the
sum of its counted posts' views on the day. Stories are ranked by reach, largest first. A rank is a place
by views, so a story that was not `measured` has none (`rank` is null) and stands after those that have one.
Each says the Eastern day it began (`began_day`): a story still moving from an earlier day belongs in the
edition, and must never pass for one of the day's own.

- **The lead** is the first story. **The briefing** is the first five, in order. Where the first story has no
  rank it is only the first to have begun, and no page calls it the largest.
- **Not yet a story** (`unreported`): posts the editor described on the pulse, cited by no story, in
  a news section (`news_sections` in `contract/paper.json`), largest first, one per account.
- **What the internet watched** (`watched`): the same, in every other section.
- Nothing appears that the editor did not describe or a story does not cite. A post's own text is
  never part of an edition. A described post carries the time it was written (`created_at`).

**Sections** are the desk groups in `contract/desks.json` (News, Money, Science and tech, Culture,
Sports, Life online). For each: posts created that day, views gained that day, its share of the day's
views, posts per Eastern hour, its stories in rank order, and its three largest described posts.

**The day to scale** (`scale`) says what every view of the day went to. Each section holds a box for
everything that gained a million views or more, and one block for the rest; they add up to the day's views.
A box is a story, a post the editor described, or a post with no words.

- **A box with no words is a post nobody here has ever written about.** It is a number and a desk. Its id,
  its account and its text are not in the edition: an id is a link, and nothing about a post is shown until
  the editor has passed it.
- **Words may come after the day.** A line written later stands in the box with the day it was written
  (`day`). A story that began later is named by its id and that day (`told`), never by its headline: the rule
  that a front page carries no headline from a later day holds here too. So a past edition can gain words for a
  few days. No view, reach or rank moves with them.

## Periods: the week, the month, the year

A period is the sum of its days' editions and nothing else (`tools/lib/period.mjs`, schema `mts.period/1`). A
story's reach on a day is the views its posts gained that day, and the days of a period partition it, so its reach
over a week is the sum of its reach on each day: no new rule makes a number. The build writes every period that
holds a full edition: `/week/2026-W50/`, `/month/2026-12/`, `/year/2026/`, and `/data/period/<id>.json`.

- **A week runs Monday to Sunday, Eastern**, named by ISO week; a month and a year are the calendar's.
- **A day read is a day X was read on.** `coverage.days` counts those. A day with an edition and no reading adds
  nothing to a figure; it is named (`coverage.unread`), and no story leads or takes a place on it.
- **Whole days only.** Today's partial edition is never in a period. A period under way is printed "so far",
  through yesterday, and says the days still to come are not in its figures.
- **A missing day is named.** A day of the record inside the period with no edition is listed under the
  dateline; a day before the record began is outside it, not missing.
- **So is a day without an editor** (`coverage.no_editor`), from the log and not from the editions, because a day
  with no edition can have had no editor either.
- **Stories** rank by views gained across the period; each says its days in the paper, the days it led, its
  best rank and the day it began; a story never measured on any of its days has no best rank. **Sections** give their share of the period's views and the change in
  points from the period before. Totals grow with how many posts the record reads, so periods are compared by
  share and rank, never by raw totals.
- **When it moved:** the views the period's stories gained, by weekday and Eastern hour.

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

## The data

What `/data/edition/<day>.json` and `/data/period/<id>.json` hold. Times are UTC, days are Eastern. A field is
described in its own row or in the row of the field that holds it; `tests/paper.test.mjs` fails on one that is in
neither. A field may be added without a new schema number. One that changes its meaning is written up in
`DECISIONS.md` and here.

### An edition: `mts.edition/3`

| Field | What it is |
|---|---|
| `schema`, `edition` | the shape's name; and `kind` (always "day"), `day`, `label` for a reader, and its first and last instant, `from` and `to` |
| `counts` | `views` gained on the day; `gained` and `posts`, the two counts of posts; `accounts` that wrote the second; `desks`; `stories`, and how many of them `began` that day |
| `lead`, `briefing` | the id of the first story, or null; the ids of the first five |
| `stories` | `id`, `title`, `dek`, `standing`, `desks`, `sections`; `started_at` and `began_day`; `reach`, `measured`, `hours` (24 figures) and `rank`, which can be null; and `posts` |
| `stories.posts` | `id`, its `role` in the story, `views` on the day, `handle` |
| `unreported`, `watched`, `sections.items` | described posts: `id`, `handle`, `desk`, `section`, `views` on the day, `created_at`, the editor's `line` |
| `sections` | `id`, `name`; `gained` and `posts`, as in `counts`; `views`, their `share` of the day's (0 to 1); `hours`, its `posts` by the hour they were written; the ids of its `stories`; its `items` |
| `coverage` | `runs` that read X on the day (none: it was not read), the time the record reaches (`to`), `gaps` and `opening`. Null when the edition was not told about the runs |
| `coverage.gaps` | each stretch without a reading, `from` and `to`, and the reading before it, `last_read`, or null |
| `coverage.opening` | `counted` and `uncounted` |
| `coverage.opening.counted`, `coverage.opening.uncounted` | `posts` and the `views` they had gained since they were last read |
| `editor` | `passes` on the day, and the `last` one by its end, or null. Null when there is no log |
| `scale` | `least`, the views a box starts at; `views`, all of the day's; `large`, `worded`, `worded_views` (the views of every post with words, large or small); `sections` |
| `scale.large` | the `posts` that gained `least` or more, and their `views` |
| `scale.worded` | how many of those `posts` have words, their `views`, and how many had none until `later` than the day |
| `scale.sections` | `id`, `name`, `views`, `share`, its `boxes`, largest first, and the `rest` |
| `scale.sections.boxes` | `views`, how many `posts`, `desk`. Then one of: `story`, with `first` true on its largest box; `post`, `handle` and `line`, with `day` if it was written later; `told` and `day`; or nothing more, a blank box |
| `scale.sections.rest` | the `posts` under `least` and their `views` |
| `letter` | the day's letter, whole (`contract/NEWSLETTER.md`), or null |

### A period: `mts.period/1`

| Field | What it is |
|---|---|
| `schema`, `period` | the shape's name; and `kind`, `id`, `label`; its days, `from` and `to`; the part of them the record can hold, `start` and `through`; `so_far`; the ids of the `previous` and `next` |
| `coverage` | `days` X was read on, `of` how many; the days `missing` an edition; the days `unread` that have one; `runs`; the days with `no_editor` |
| `counts` | `stories`, and how many `began` inside it; `posts` written, `posts_per_day`; `views` |
| `days` | one for each edition: `day`, `label`, whether X was `read`, `views`, `posts`, `stories`, how many `began` that day, its `lead` or null, its `gaps` as in an edition |
| `days.lead` | `id`, `title`, `reach` |
| `days.gaps` | `from`, `to`, `last_read` |
| `stories` | `id`, `title`, `dek`, `standing`, `desks`, `sections`, `began_day`; `reach` and `rank` across the period; `days` in the paper, the `first_day` and the `last_day`; days it `led`; its `best` rank on a day, or null |
| `sections` | `id`, `name`, `posts`, `views`, `share`, its `change` from the period before or null, the ids of its `stories` |
| `week_hours` | seven rows, Monday first, of 24 Eastern hours: views the stories gained |
| `letters` | `day` and `subject` of each |

## The dateline: what every design must print

Whichever design the paper wears, these hold (`tests/build.test.mjs` pins each):

- **A time names its day.** Thu 3 Dec, 14:05 ET. A page holds posts and stories from more than one day,
  and a clock time on its own passes for today's. The year is written on a page that is kept (a story)
  and wherever it is not the year the page was read in.
- **The edition's day is a heading.** The front page of a morning is the last full day; its date stands
  over it, with what kind of day it is and the days either side. Every page has one main heading: the
  nameplate on the front page, the day on a day's own page, the subject on a letter's.
- **Today so far is its own box**, dated, ending at the as-of time. It lists the stories that began
  today apart from those still moving from an earlier day. It is never mixed into the edition.
- **In an edition, a story says when it began.** The hour if that day; the day, set in bold, if before.
- **A story that is no longer current says so** above its headline, with the day it began and the day
  it was last written up.
- **The pulse is the last 36 hours**, and the build holds that between the editor's passes.

## What is left to the design

Everything else visual. All three directions drawn on 2026-11-14 (the Broadsheet, the Wire, the
Record) read the same edition. The design picked becomes the site's next edition (`site/`); the old
pages' addresses keep working. Edition 3 (2026-11-14) is the Broadsheet. Edition 4 is the Broadsheet with the
dateline above (2026-12-04) and the day to scale (2026-12-23).
