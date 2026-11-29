import './styles.css';
import './login.css';
import gsap from 'gsap';
import { createInk } from './ink.js';
import { LINKS } from './links.js';
import { pauseOnLeave, prefetchPage } from './leave.js';
import { signInWithGoogle, describe } from './auth.js';

const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const google = $('#google'), msg = $('#msg');

function say(text, tone = 'info') { msg.textContent = text; msg.dataset.tone = tone; }

google.addEventListener('click', async () => {
  google.disabled = true;
  say('Connecting to Google…');
  try {
    await signInWithGoogle();
    try { sessionStorage.removeItem('momentum-new-lot'); } catch { /* Storage may be unavailable. */ }
    location.replace(LINKS.dashboard);
  } catch (error) {
    say(describe(error), 'error');
    google.disabled = false;
    google.focus();
  }
});

/* the same liquid ink as the landing page hero */
const pointer = { x: 0.5, y: 0.5 };
let lastMove = -1e9;
addEventListener('pointermove', (e) => { pointer.x = e.clientX / innerWidth; pointer.y = e.clientY / innerHeight; lastMove = performance.now(); }, { passive: true });
let ink = null;
try { ink = createInk($('#ink')); } catch { ink = null; }
const state = { intro: reduced ? 1 : 0 };
if (ink) {
  let clock = 0;
  if (reduced) { ink.update(0.016, 4, pointer, false, 1, 1); ink.render(4); }
  else {
    gsap.to(state, { intro: 1, duration: 2.2, ease: 'power2.out', delay: 0.15 });
    gsap.ticker.add((time, delta) => {
      const dt = Math.min(delta, 100) / 1000; clock += dt;
      ink.update(dt, clock, pointer, performance.now() - lastMove < 2600, 1, state.intro);
      ink.render(clock);
    });
    gsap.ticker.lagSmoothing(0);
  }
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => ink.resize(), 120); });
}

pauseOnLeave();
prefetchPage('/');
root.classList.add('is-ready');
if (!reduced) {
  gsap.from('.auth__intro > *', { opacity: 0, y: 18, duration: 1, stagger: 0.12, ease: 'power3.out', delay: 0.1 });
  gsap.from('.auth__card', { opacity: 0, y: 26, duration: 1.1, ease: 'power3.out', delay: 0.25 });
}
