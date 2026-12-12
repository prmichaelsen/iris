# Iris animated ad mocks — shared spec

Each ad is ONE self-contained HTML file that plays an animated
Instagram ad for Iris (askiris.site), a German tutor you talk to out
loud. No audio, no voice. These are motion mocks the originator will
watch in a browser (often on an iPhone) before any voice is added.

## The originator's brief (verbatim)

> "consider that most of our ads would probably be on in a square
> shape, or in Instagram's like 4-3 shape. So we're probably going to
> be targeting Instagram first. Also, like, instead of just like doing
> a bunch of like screenshots, could you add some like animations and
> shit? ... jazz it up, bro. Like, just make one like HTML page that
> kind of like has a bunch of cool animations and like has some like 3D
> rendering for like, you know, some sort of like slide in, like start
> with like learn with Iris, and then it like opens up, and it
> shouldn't start with I'm new. It should start with Iris like
> introducing herself, right? Maybe a condensed version of that, and
> then it could respond with like, oh, I'm new, right? And then at the
> end, I mean, the ending was kind of pretty much right, but I don't
> think your tagline is what we normally did. ... a 15-second, maybe
> 30-second, maybe 45-second ad"

## Frame

- The ad renders in a stage element with two aspect ratios, switchable
  by two small buttons under the stage: **1:1** (1080x1080, default)
  and **4:5** (1080x1350, Instagram's portrait feed shape). The stage
  scales to fit the viewport (width and height), never overflowing;
  design at a 1080-wide coordinate space and scale with a CSS
  transform or container units so both ratios compose well.
- Under the stage: Replay button, the two ratio buttons, and a thin
  progress bar with elapsed / total seconds. The ad autoplays once on
  load, then holds the end card. Page background is near-black;
  nothing else on the page (no notes, no narrative).
- Controls: 44px targets, visible focus, no emoji; icons are inline
  SVG (Lucide shapes). Respect prefers-reduced-motion by jumping to
  the end card with a Replay that plays anyway.

## Story spine (every ad follows it, compressed to its length)

1. Open: "Learn with Iris" — a 3D slide-in / reveal that opens up into
   the product (each ad has its own way of doing this).
2. Iris introduces herself first (condensed), e.g.
   "Hi, I'm Iris! I'll help you learn Deutsch. Tell me what you know
   so far?" (shorten freely; keep her voice warm and simple).
3. The learner replies: "I'm completely new to it."
4. Middle beats from the real session (use what fits the length):
   - Iris: "No problem — let's start with 'hallo' and 'tschüss'."
   - You: "Hallo and Tschüss."
   - Six words: hallo/hello, tschüss/bye, danke/thanks,
     bitte/please, ja/yes, nein/no (each once, never a duplicate).
   - Flashcards, result "6 / 6 correct".
   - You: "Ich heiße Patrick." Iris: "Schön, dich kennenzulernen,
     Patrick!"
   - Quiz: "How would you respond if someone says 'Freut mich'?"
     correct answer "Freut mich auch!", "Richtig!"
   - You: "Let's call it a day. How do I say that in German?"
     Iris: "Machen wir Schluss für heute!"
   - Iris: "Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!"
   - If time labels appear, use elapsed labels ("Start", "2 min in"
     ... "15 min in"), never clock times.
5. End card: the Iris wordmark, the line
   **"Learn German by talking with Iris."** (the homepage headline;
   use exactly this), then **askiris.site**, and optionally a pill
   "Start talking" in the primary style.

No other claims: no user counts, prices, ratings, testimonials,
"fluent in N days", or competitor names.

## Look

Iris's own brand: dark warm ground (#151311 / #1c1a17 surfaces), cream
text (#e9e3d8), muted (#a59d90), accent orange (#c8643c family; match
the app). Two type families only: Georgia (serif, used for Iris's
messages and the wordmark "Iris" in italic) and the system sans
(labels, UI). Chat bubbles should look like the app: read the live CSS
in the iris repo at origin/main `client/styles.css` and the control
session's demo mock
`/tmp/claude-1000/-mnt-ext-reflection/695f19ff-d2d6-5c74-b661-ad7363c59bf7/scratchpad/iris-demo/index.html`
(which copies that CSS verbatim: Iris bubbles with "IRIS" label and a
round orange play icon, "YOU" bubbles right-aligned, the bottom bar
with an orange "hold to talk" pill and a "go live" ghost pill,
flashcard result rows with green checks). Reuse those pieces; you may
restyle scale and add motion, glow, depth and 3D.

Motion: CSS 3D transforms (perspective, rotateX/Y, translateZ),
keyframes, and/or the Web Animations API; a single JS timeline that
schedules every beat from t=0 so Replay is exact. three.js is allowed
only from cdnjs (pinned version) if a scene truly needs it; most ads
should not. No external images, fonts or fetches (CSP blocks them);
everything inline. Must run smoothly on an iPhone: animate transform
and opacity only, keep layers few.

## Deliverable

Write each ad to
`/tmp/claude-1000/-mnt-ext-reflection/695f19ff-d2d6-5c74-b661-ad7363c59bf7/scratchpad/iris-ads/NN-slug.html`
with `<title>Iris ad NN: Name</title>` and a
`<meta name="claude:search" content="...">` (2-3 plain sentences on
what the page is) right after the title.

Check your work: open each file with Playwright Chromium
(`NODE_PATH=$(npm root -g) node script.js`; WebKit cannot launch on
this box), take screenshots at several timestamps in both 1:1 and 4:5
at 390x844 and 1280x800 viewports, look at them, and fix anything
clipped, overlapping, unreadable, or off-brand. Confirm zero console
errors. Report the file paths and a one-line description of each ad's
motion idea.
