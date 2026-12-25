# Checking the answers

Mirror turns a typed question into one of a fixed set of operations, by rules in
[`interpret.ts`](../apps/extension/lib/interpret.ts), then with a small table of learnt weights in
[`second-reader.ts`](../apps/extension/lib/second-reader.ts), and then with a small language model in
[`question-reader.ts`](../apps/extension/lib/question-reader.ts). [`ask.ts`](../apps/extension/lib/ask.ts)
works the answer out from the figures. The question sets here check the rules, the weights and the
answers. The model has a section of its own, and so does a larger one that was tried and left out.

Every set is made up. A turn passes only if the answer is of an allowed kind, says each figure it
should, and says none it should not. Follow-up questions depend on the ones before them.

| Set | Turns | Written |
| --- | --- | --- |
| `questions.mjs` | 53 | With the feature, so it was never unseen |
| `held-out.mjs` | 80 | Apart from the code |
| `final.mjs` | 67 | Apart from the code, after `held-out` had been used |
| `fresh.mjs` | 62 | Apart from the code, after `final` had been used |
| `fifth.mjs` | 92 | Apart from the code, after `fresh` had been used |
| `sixth.mjs` | 86 | Apart from the code, after `fifth` had been used |
| `seventh.mjs` | 100 | Apart from the code, after `sixth` had been used |
| `eighth.mjs`, `ninth.mjs`, `tenth.mjs` | 63, 64, 64 | Apart from the code, after `seventh` had been used, each in a different person's voice |
| `eleventh.mjs` | 65 | Apart from the code, after those three had been used |
| `twelfth.mjs` | 90 | Apart from the code, after `eleventh` had been used |
| `thirteenth.mjs` | 90 | Apart from the code, after `twelfth` had been used, in three voices: clipped, formal and chatty |
| `fourteenth.mjs` | 90 | Apart from the code, after `thirteenth` had been used, in three voices: dictated, English as a second language, and brisk |
| `fifteenth.mjs` | 100 | Apart from the code and from the weights, in four voices |

```bash
pnpm eval                               # Mirror on every set, with and without the weights, in seconds
node eval/model/fetch.mjs qwen-2b       # download a model, checking its size and SHA-256
node eval/model/run.mjs qwen-2b         # ask it the final set in Chrome
```

## Results, 24 December 2026

The first score on a set is the one that counts. After it the reader was corrected for the kinds of
question it had missed, so later scores show only that nothing went backwards.

| Reader | Set | First score | Now |
| --- | --- | --- | --- |
| Mirror | `held-out` | 43 of 80 (54%) | 80 of 80 |
| Mirror | `final` | 49 of 67 (73%) | 67 of 67 |
| Mirror | `fresh` | 44 of 62 (71%) | 61 of 62 |
| Mirror | `fifth` | 65 of 92 (71%) | 89 of 92 |
| Mirror | `sixth` | 74 of 86 (86%) | 84 of 86 |
| Mirror | `seventh` | 65 of 100 (65%) | 100 of 100 |
| Mirror | `eighth` | 49 of 63 (78%) | 55 of 63 |
| Mirror | `ninth` | 55 of 64 (86%) | 63 of 64 |
| Mirror | `tenth` | 45 of 64 (70%) | 60 of 64 |
| Mirror | `eleventh` | 40 of 65 (62%) | 49 of 65 |
| Mirror | `twelfth` | 58 of 90 (64%) | 84 of 90 |
| Mirror | `thirteenth` | 47 of 90 (52%) | 67 of 90 |
| Mirror | `fourteenth` | 61 of 90 (68%) | 61 of 90 |
| Mirror | `fifteenth` | 60 of 100 (60%) | 60 of 100 |

These are the rules alone. What the weights add is [below](#learnt-weights).

`fourteenth` and `fifteenth` have not been used to correct the rules. `thirteenth` has the lowest first score of any set but
the first, although it came after twelve others: correcting
the misses on one set does little for people who write differently. Most of its misses were long,
polite or chatty questions that Mirror said it did not follow. It now takes courtesies and remarks off
a question it could not read, and tries again.

Four turns, in `held-out`, `fresh`, `eighth` and `ninth`, expected no figure for what a practice of two
spent its time on. Such figures are now shown, so on 23 December 2026 those turns were changed to expect them.

On `fresh` and `fifth`, some misses were worse than not understanding: a word Mirror did not know,
often a person's name, was passed over and the figures of the whole practice were given. The rules now
decline a question with such a word in it, and name the word. On `sixth`, which came after that, two
of the 86 turns gave a figure they should not have: one for a client letter that does not exist and
one for the date a return was due. A third, about "my" time on one computer, was answered with that
computer's time, which Mirror means to do. Both faults are corrected.

Most misses on the later sets are questions Mirror says it did not follow. The ones that matter more
are follow-up questions: on `eleventh`, five lost what an earlier turn had left out or supposed, and
gave the figure for something wider or narrower. Each answer names what its figure is for, so this can
be seen, but it is not what was asked.

### Learnt weights

The rules know the ways of asking that someone thought of. The weights are learnt from 13,805 example
questions, made up for this in twenty-four voices, with some plain everyday ones, and labelled with what they ask. None comes from a real person,
practice or client, and the first names in some are invented. They are kept apart from every set here and are not in
this repository, so the table cannot be built again from what is here. The model is a logistic regression on words, parts of words, what the
rules made of the question and what was asked before it. It has 12,000 rows, takes 0.9 MB and needs about 1 to 5 ms
a question. It can only choose an operation, so it cannot put a figure in an answer.

It is used only when it is at least 0.7 sure, or above 0.5 where the rules made nothing of the question.
It never answers when there is a fair chance that Mirror should decline.

| Set | Rules alone | With the weights |
| --- | --- | --- |
| `questions` to `twelfth`, used for corrections before | 845 of 886 | 845 of 886 |
| `thirteenth`, used to choose the limits | 68 of 90 | 76 of 90 |
| `fourteenth` | 62 of 90 | 73 of 90 |
| `fifteenth` | 61 of 100 | 70 of 100 |

`fourteenth` and `fifteenth` were unseen by the first version of the weights, which scored 68 and 66 on them.
They have been looked at since, so their later scores are not those of an unseen set.

### Asking which was meant

When neither the rules nor the weights are sure, Mirror offers up to three readings and gives no figure
until one is chosen. Before there was a model, this was scored on 24 December 2026 on questions nobody had looked at: 299 turns
in three new voices, kept unopened until the reader was finished and then scored once, with the version before beside it.
Fourteen more turns were left out because the same words had been used before. The questions are not in this repository.

| On 299 unseen turns | Version before | Now |
| --- | --- | --- |
| Right at once | 164 (55%) | 179 (60%) |
| Right after one choice | 51 (17%) | 49 (16%) |
| Asked, with the right reading not among the choices | 10 (3%) | 9 (3%) |
| Said it did not follow, or declined, when it should not have | 41 (14%) | 35 (12%) |
| Answered something else | 33 (11%) | 27 (9%) |

Of the 49, 11 had been right already, so the choice was one press too many. The marking is strict: some answers
give the right figure in another form, such as "It didn't make a loss" for a question about profit. Nothing has been
changed since that score. An earlier set of 252 turns in two voices, scored the same way the same day by the version before,
was read differently: 69% right at once, 6% after one choice and 13% answered with something else.

It is harder on people who write unlike any of the examples. Learnt without some of the voices and tried on those, four
times over, it was right at once or with one choice for 69%, 59%, 57% and 45%, and answered something else for
15%, 19%, 12% and 11%. The lowest were tried on terse and unusual writing, which Mirror mostly said it did not follow.

The questions offered as buttons are read by the rules, which know all of them. One of those, or one suggested while
typing, is taken the same way when it is typed word for word.

### With a small language model

A model of 34 MB, `bge-small-en-v1.5` taught further on 14,523 made-up questions, is given the question and what the
rules made of it. It says how likely each kind of question is. It chooses among the same operations, and writes
nothing. A name with a capital that Mirror does not have, a name that could be either of two clients, "the other client" and
"without Client A" stay with the rules. Where the rules find a name in small letters that Mirror does not have, the model
may not answer with the client asked about before, or with one that shares a word of the name. It can still answer with
the figures of the whole practice, and a name that is also an everyday word can still be missed.

It was scored on 25 December 2026 on 535 turns in three new voices, kept unopened until the model, the code and the
limits were fixed. The version without the model answered the same turns. A review of the code then found ways a name
could be given another client's figures. They were corrected without looking at the turns, and the same turns were scored a
second time, so the first score is the only one on unseen turns and the second is that of the code here.

| On 535 turns | Without the model | With it, unseen | With it, as corrected |
| --- | --- | --- | --- |
| Right at once | 204 (38%) | 253 (47%) | 253 (47%) |
| Right after one choice | 73 (14%) | 107 (20%) | 104 (19%) |
| Asked, with the right reading not among the choices | 64 (12%) | 70 (13%) | 72 (13%) |
| Said it did not follow, or declined, when it should not have | 100 (19%) | 49 (9%) | 48 (9%) |
| Answered something else | 94 (18%) | 56 (10%) | 58 (11%) |

As corrected, right at once or after a choice went up by 15.0 points (95% range 10.0 to 20.3), and something else went
down by 6.7 points (2.9 to 10.6). Mirror asks which was meant more often: a third of the time, against a quarter.

These turns are harder than the 299 above, on which the version without the model did better, so the two tables are not
to be compared with each other. The model's own examples and these turns were made up in the same way, so what people
really type may be read better or worse. The turns are not in this repository.

On an Intel Core i5-1038NG7 in Chrome 159, half of 660 questions were read in under 41 ms and 19 in 20 in under 57 ms,
once the model was open.

So on these turns one typed question in three is still not answered as it should be, and one in ten is answered with
something else. Typed questions stay marked as experimental, and each answer says what it is a figure of.

### Asking what to do next

`advice.mjs` has seven sets of requests for a recommendation, each with questions that look like one
and are not: a fee to set, a client to drop, a member of staff, or a plain figure. Each version of the
reader was scored once on sets written after it, and then corrected.

| Sets | Requests read, first score | Others left alone, first score |
| --- | --- | --- |
| 1 | 7 of 40 (18%) | 19 of 20 |
| 2, 3 | 52 of 70 (74%) | 48 of 50 |
| 4, 5 | 59 of 70 (84%) | 43 of 50 |
| 6, 7 | 62 of 70 (89%) | 70 of 70 |

A request that is missed is answered as an ordinary question, or Mirror says it did not follow. The
recommendation itself comes from the figures and is the same however it is asked for.

The aim is 90% on a set it has not seen, with no figure given for something else. It has not been
met on any set, so typed questions are marked as experimental. The questions offered as buttons, and the
findings, use the same calculations without having to read a sentence.

### A larger language model

`onnx-community/Qwen3.5-2B-ONNX-OPT`, revision `ed446636739b`, 4-bit weights with 16-bit arithmetic,
on WebGPU. It chooses the operation and never sees a name or a figure. Refusals are decided before it
is asked.

| On `final`, unseen | Correct |
| --- | --- |
| Mirror's rules alone, at the time | 49 of 67 (73%) |
| The model for every question | 30 of 67 (45%) |
| The model only where Mirror could not read the question | 51 of 67 (76%) |

One of the model's turns gave an answer of a kind that was not allowed.

| Measured | |
| --- | --- |
| Computer | Intel Core i5-1038NG7, integrated graphics, 16 GB, macOS, Chrome 159 |
| Download | 1.40 GB |
| Loading from disk | 19.7 s |
| First question after loading | 13.2 s |
| First word, middle value | 8.7 s |
| Whole answer, middle value and 95th percentile | 12.3 s and 15.2 s |
| Browser memory before and after loading | 0.36 GB and 3.0 GB |

It was less accurate than Mirror's rules, slow, and heavy, so Mirror does not include it, and nothing
extra is downloaded. The converted weights also state no licence of their own; the model they come
from is under Apache 2.0.

`onnx-community/granite-4.0-1b-ONNX-web`, revision `d65b1a480bfa`, 4-bit weights, was then run in the
same way on every second conversation of `fourteenth`, 48 turns. The instructions that every question
starts with are read once and kept, so each question adds only its own words.

| On half of `fourteenth`, unseen | Correct |
| --- | --- |
| Mirror's reader alone | 32 of 48 (67%) |
| The model for every question | 23 of 48 (48%) |
| The model only where Mirror could not read the question | 34 of 48 (71%) |

| Measured, on the same computer | |
| --- | --- |
| Download | 1.78 GB |
| Loading from disk, then reading the instructions | 26.0 s, then 69.7 s |
| First word, middle value | 3.6 s |
| Whole answer, middle value and 95th percentile | 10.7 s and 60.3 s |
| Browser memory just after loading, and the most while answering | 7.5 GB and 3.1 GB |

Where Mirror could not read the question the model gained three turns and lost one. Mirror does not
include it either. Its smaller weights, with 16-bit arithmetic, gave nothing but one repeated
character on this computer's graphics, so the larger ones were used.

Qwen was then asked the same 48 turns, for a fair comparison.

| On half of `fourteenth`, unseen | Mirror alone | The model for every question | The model where Mirror could not read it | Whole answer, middle value |
| --- | --- | --- | --- | --- |
| Granite 4.0 1B | 32 of 48 | 23 | 34 | 10.7 s |
| Qwen3.5 2B | 32 of 48 | 19 | 32 | 16.0 s |

### Suggesting the question that was meant

The small model that already recognises pages was tried on questions Mirror said it did not follow. It
compared each with 186 questions Mirror can answer. One that Mirror answers correctly was among the
nearest three for 8 of 11 on `thirteenth`, which the reader had been corrected on, and for 2 of 7 on
`fourteenth`, which it had not. It is not used for this.

Of the 29 turns missed on `fourteenth`, Mirror said it did not follow 7. For 9 it wrongly said that it did not know
or would not answer, and for 13 it answered something other than what was asked. A suggestion offered only when
Mirror is lost would not have reached those 13.

### Not tested

- `qwen-4b`, which can be run in the same way. It needs more memory than this computer could spare.
- Other models, Microsoft Edge, Windows, and computers with a separate graphics card.
- Whether measuring keeps time while a model is answering.
