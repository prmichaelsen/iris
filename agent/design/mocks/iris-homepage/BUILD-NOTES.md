# askiris.site homepage: notes for the build directive

Not sent yet. Originator has the homepage on hold for changes
(2026-12-03). Fold these into the directive when it is sent.

1. The embedded chat preview must look and behave exactly like the real
   chat, not like the mock's approximation. Originator, 2026-12-03:
   "the embeded chat preview should look more like the actual chat
   (with audio controls and tap to preview functioning the same way)".
   Build it from the real chat components (client/App.tsx turn markup,
   the .replay button, WordHoverText with its word popover: lemma, CEFR
   badge, gloss, example), not a copy. Every word in the Iris message is
   tappable, as in the app. The mock only makes three words tappable.
2. The Iris clip is pre-rendered once with Iris's real voice and the
   model the app uses at build time, served as a static file. Visitors
   never trigger a TTS call. Its text mixes German and English.
3. The live app's replay button uses unicode glyphs for play/pause.
   Replace them with inline SVG icons (house rule: no emoji or unicode
   symbol icons) in the app and the homepage.
4. Before the page claims them, confirm or build: pronunciation feedback
   (speech-to-text gives words, not accent) and pen-pal corrections of
   the user's German.
5. Welcome credits: 1,000 (about 50 minutes) on sign-up.
6. No desktop mock yet; the page must still work at desktop width.
