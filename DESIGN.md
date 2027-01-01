# Design

Quartz (https://design.how/systems/quartz) on an iPhone: one ink on paper, white and black modes, small type, few words.
Tokens live in `src/ui/theme.ts`, components in `src/ui/kit.tsx`, charts in `src/ui/charts.tsx`. Change them there, not in screens.

## Colour

| | Light | Dark | Use |
|---|---|---|---|
| ink | `#101621` | `#f0f4f7` | text, icons, the main button, the chosen column |
| paper | `#fefeff` | `#0f131a` | panels, fields, buttons |
| card | `#eff1f3` | `#191e27` | the frame around a panel |
| canvas | `#fbfcfd` | `#080b11` | behind everything |
| warn | `#855412` | `#f5ad5a` | totals do not match, out of date |
| fail | `#b72728` | `#fe8b82` | errors and erasing; line `#ec1627` / `#f94341` |

Quieter things are ink at an opacity: second text .80, third text .66, disabled .40, chart cells .07, rules .08, pressed .08,
selected .09, control edges .16, frames .14 light and .20 dark. Text is at least 5.3:1 on every surface.

Colour means trouble and nothing else. Money in has a `+`; selected has a tick; a warning has a symbol and words.

## Type

System font, weight 400 throughout, sentence case, tabular figures for money.
Stat 40/44 (one a screen), title 20/24, heading 16/20, label 14/18, body 14/20, small 13/18, mini 12/16.
Each size follows the iPhone's own text setting. At large sizes an amount or chart wraps under its name; nothing is cut.

## Space and shape

Steps 2 4 8 12 16 20 24 32. Screen edge 16, 12 between cards. Radius 6 for controls and panels, 10 for frames.
A card is a 1px frame, a 40 title row and a paper panel. No shadows, no cards inside panels.
Rows are 40, or 44 when they can be tapped, and 56 with facts under the name. Buttons are 32 high with a 44 or larger touch area;
the one main button is 44.

## Charts

- Share of spending: a bar on a track that stands for the whole month, the same length in every row.
- Months and days: quiet columns with an ink cap, the chosen one solid and named in the card title. One scale, no colours by category.
- Each chart is one VoiceOver element with words; months and days step with a swipe up or down.
- No comparison is shown for a month the statements do not cover.

## Words

One short line, or none. No dashes as pauses, no dots between facts (use a gap), "None" for nothing. Always kept, briefly:
totals that do not match, "so far" for a month in progress, what undo and erase do, what is stored where.

## Motion

Press states only, plus the iPhone's own sheets and tab changes, which follow Reduce Motion.

## Where this differs from Quartz

- Tappable rows are 44, not 40, and the smallest text is 12: fingers and Dynamic Type.
- Columns have an ink cap, because cells at .07 alone are too faint to read a height from.
- Titles, tabs, search and sheets are the iPhone's own.
