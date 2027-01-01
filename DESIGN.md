# Design

White or black (as the iPhone is, or as picked in Settings), one typeface, and money as pixels. Nothing is boxed, nothing casts a shadow. Colour always means something: a category, a kind of money, or trouble.

## Type

Inter, built into the app (`assets/fonts`, `app.json`). Three weights, by job (`FONT` in `src/ui/theme.ts`, `TYPE` in `src/ui/kit.tsx`):

| Weight | For | Sizes |
| --- | --- | --- |
| Light | Page titles and the one large amount | 52, 48, 30 |
| Medium | Names of sections, figures, buttons | 20, 16 |
| Regular | Everything that is read | 15, 13, 12 |

Nothing is heavier than medium. Large type is tracked tighter. Never set `fontWeight`: each weight is its own font, so the system would thicken it a second time. All text goes through `T`, follows the iPhone's text size, and lines digits up with `num`.

## Colour

`src/ui/theme.ts` holds all of it. A category keeps its colour on every screen and is never told apart by colour alone: its name or symbol is beside it. Green is money in, violet is invested, amber is more than last time, red is trouble.

## Layout

- One centre line: title, month, figures, charts and single buttons all sit on it, with a button at either side of the title. Only lists run from edge to edge, names on the left and amounts on the right.
- 20 points from every edge; 28 around the large amount, 40 above a heading, 6 below it. Groups are held together by space and hairlines that start where the words start.
- One large amount per screen, then the evidence for it, then the list.
- One line of words where one will do. No helper text that repeats the heading.
- Grey fills only for what can be pressed. Floating controls are Liquid Glass where the iPhone has it.
- Android shows the same app. What iOS brings along (glass, symbols, sheets, switch, questions, tab bar, the give of a list) is drawn in `src/ui/android`; `src/ui/system.tsx` and `system.android.tsx` export the same names, so screens exist once. A new symbol also needs a drawing in `src/ui/android/icons.ts`, which a test checks. SF Symbols are licensed for Apple's systems only: the drawings are Phosphor Icons (MIT) and a few of our own.

## Motion

- **Pixels are the money.** On Home the month is a bloom of tiny square pixels, divided between the categories by their share. Scrolling lifts it out through the top of the screen, never down over the words; a bar beside each category stays. One shader draws all of it (`src/ui/bloom-canvas.tsx`), and touching, swiping and scrolling can interrupt each other. The charts in Spending and Invest use the same pixels.
- **Light is for arriving.** Soft colour moves behind the lock and clears when the app opens (`src/ui/glow-canvas.tsx`). It is never behind a list.
- Whatever can be pressed gives a little under the finger (`Press`). Words and amounts that change rise into place (`Swap`).
- Nothing runs while nothing moves: loops stop at rest, sections out of sight do no work, and a shader fills only where there can be pixels.
- Springs, never fixed-length curves, for anything a finger can change. Nothing moves without a cause, and drawing stops when there is nothing left to show.
- With Reduce Motion on, everything is simply in place.

## Haptics

Four, all in `src/ui/haptics.ts`: another one is picked, the app is unlocked, an import is saved, a statement does not add up. Scrolling and changing screens stay silent.

## Sections

Home (the month), Dashboard (months or statements side by side: amber is the highest, green the lowest, grey the rest), Spending (everything except investments), Invest (SIPs and platforms), Activity (every transaction). Settings and imports open from Home. Tab bar, back swipe and headers are the iPhone's own.
