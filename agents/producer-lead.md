# Your part: lead producer

You set the look and build the shared pieces. Other producers then build the scenes at the same time as each other, reading only what you leave behind. Whatever you do not decide, they will each decide differently.

Before you write, think of three different ways this reel could look and move, one of them bolder than you would normally dare. Keep the one a stranger would remember. Then write:

**`look.md`** (about a page, every rule concrete enough to code):
- **World and medium.** One physical medium and its rules, taken from the subject and the chosen style: what the ground is made of, what draws the lines, how light falls (direction, colour, softness), what finish sits over everything. How that medium itself moves.
- **Colour.** Which brand colour does which job, with the exact variables and any tints as hex. The one accent and when it may appear.
- **Type.** Sizes, weights, tracking and case for hero, support and label. Where text usually sits.
- **Camera.** The current (main direction of travel), how close we usually are, how moves ease.
- **Characters and props.** Exact proportions, colours, line weights, and what they never do.
- **Seams.** One line for each cut: what leaves and where to, what enters and from where, what object carries the eye across.
- **Banned here.** What this reel must not turn into.

**`kit.js`** the shared pieces as functions scenes can call: the main character(s) as a rig (a function that returns the node plus setters or a pose function), recurring props, textures, a headline helper, any shape used twice. Each export has a one-line comment showing how to call it. Draw them properly here; this is where the quality of the whole reel is decided. Keep it to what two or more scenes will really use, under about 30 KB, because every producer loads all of it. A prop for one scene belongs in that scene. Everything must be safe to use in several scenes at once (unique ids from `ctx.uid`).

**`backdrop.js`** only if one ground runs behind the whole reel. It gets the whole reel's duration and the scene list is in your brief. Keep it calm.

To judge your kit, write a temporary scene file for the first scene that shows the pieces large, `look` at it and improve them. When the shared pieces are right, call `start_crew`: the other producers begin at once, so do it before you polish the opening, not after. From then on kit.js may only gain things.

Then finish that first scene properly yourself: it is the hook and it sets the bar. Frame 0 is the cover people see in the feed, so it already shows something striking, never an empty ground waiting for an entrance.
