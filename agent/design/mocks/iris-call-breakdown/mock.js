// Shared pieces for the iris-call-breakdown mocks.
// Numbers are from a real spike call (conv_3701m9y1d6a3fffa2b0x1ndt9ryd,
// 291 s): talking 2.85 min, quiet 2.01 min, Iris speaking 83 s, 8 replies.
// Credits: call = ElevenLabs charge $0.2358 x 2.5 x 100 = 59
// (talking 57 + quiet 2); replies are an example Claude-only figure.

// Lucide icons (lucide.dev, ISC), inlined
const svg = (d, s = 18) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
export const ICON = {
  clock: svg('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
  reply: svg('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>'),
  audio: svg('<path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/>'),
  phoneOff: svg('<path d="M10.1 13.9a14 14 0 0 0 3.732 2.668 1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2C10.059 22 2 13.941 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 .244.473"/><path d="m2 2 20 20"/>'),
  chevDown: svg('<path d="m6 9 6 6 6-6"/>'),
  chevLeft: svg('<path d="m15 18-6-6 6-6"/>', 22),
  x: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 22),
  more: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>', 22),
}

export const CALL = {
  callTime: '4:51', talking: '2:51', quiet: '2:00', irisSpeaking: '1:23',
  replies: 8, callCredits: 59, talkingCredits: 57, quietCredits: 2,
  replyCredits: 84, total: 143,
}

// The breakdown table every option uses.
export function breakdown(c = CALL) {
  return `<div class="bd">
  <div class="r"><span class="k">${ICON.clock}Call time</span><span class="v">${c.callTime}<span class="cr">${c.callCredits} credits</span></span></div>
  <div class="r sub"><span class="k">Talking time</span><span class="v">${c.talking}<span class="cr">${c.talkingCredits} credits</span></span></div>
  <div class="r sub"><span class="k">Quiet time</span><span class="v">${c.quiet}<span class="cr">${c.quietCredits} credits</span></span></div>
  <div class="r"><span class="k">${ICON.reply}Replies</span><span class="v">${c.replies}<span class="cr">${c.replyCredits} credits</span></span></div>
  <div class="r"><span class="k">${ICON.audio}Iris speaking</span><span class="v">${c.irisSpeaking}<span class="cr">in call time</span></span></div>
  <div class="r tot"><span class="k">Total</span><span class="v">${c.total} credits</span></div>
</div>`
}

export function header() {
  return `<div class="hdr"><div class="col"><b>Iris</b><button class="ib" aria-label="Menu">${ICON.more}</button></div></div>`
}

export const CHAT = `
<div class="bub you"><span class="who">YOU</span>Nein, das ist alles.</div>
<div class="bub iris"><span class="who">IRIS</span>Gut. Das macht ein Euro zwanzig. Bitte schön!</div>
<div class="bub you"><span class="who">YOU</span>Hier ist das.</div>
<div class="bub iris"><span class="who">IRIS</span>Danke! Mach's gut, tschüss!</div>`

export function footerLive() {
  return `<div class="foot"><div class="col"><button class="pill end">end call</button><button class="pill live">live <span class="dot"></span></button></div></div>`
}
export function footerIdle() {
  return `<div class="foot"><div class="col"><button class="pill go">go live</button></div></div>`
}

// Render the same screen into a phone frame and a desktop frame.
export function both(label, screen) {
  document.body.innerHTML = `<div class="stage"><p class="opt">${label}</p>
  <div class="phone">${screen('phone')}</div>
  <div class="desk">${screen('desk')}</div></div>`
}
