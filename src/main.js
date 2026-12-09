import './style.css';
import { appRoute } from './lib/paths.js';
import { route, startRouter } from './lib/router.js';
import { renderGallery } from './views/gallery.js';
import { renderReader } from './views/reader.js';
import { renderSubmit } from './views/submit.js';
import { renderContributors } from './views/contributors.js';
import { renderApi } from './views/api.js';
import { renderMySubmissions } from './views/my.js';
import { renderAdmin } from './views/admin.js';
import { loadSession, signInHref, signOut, trySilentSignIn } from './lib/session.js';
import { escapeHTML } from './lib/html.js';

// ---- Navigation ----
function renderNav() {
  const nav = document.getElementById('nav');
  nav.innerHTML = `
    <div class="nav-inner">
      <a href="${appRoute('/')}" class="nav-brand">Deep Dialogues</a>
      <div class="nav-links">
        <a href="${appRoute('/')}" class="nav-link">Gallery</a>
        <a href="${appRoute('/contributors')}" class="nav-link">Contributors</a>
        <a href="${appRoute('/submit')}" class="nav-link">Upload</a>
        <a href="${appRoute('/api')}" class="nav-link">API</a>
        <a href="https://github.com/tmad4000/deep-dialogues" target="_blank" rel="noopener" class="nav-link" title="GitHub">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
        </a>
        <details class="mobile-navigation"><summary>Menu</summary><div><a href="${appRoute('/')}">Gallery</a><a href="${appRoute('/contributors')}">Contributors</a><a href="${appRoute('/submit')}">Upload</a><a href="${appRoute('/api')}">API</a><a href="https://github.com/tmad4000/deep-dialogues" target="_blank" rel="noopener">GitHub</a></div></details>
        <span id="account-slot" class="account-slot"></span>
        <button class="theme-btn" id="theme-toggle" aria-label="Toggle theme"></button>
      </div>
    </div>
  `;

  // Theme toggle
  const btn = document.getElementById('theme-toggle');
  applyTheme();

  btn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    themeOverride = next;
    try { localStorage.setItem('theme', next); } catch {}
    applyTheme();
  });
}

let themeOverride;
function savedTheme() {
  try { return localStorage.getItem('theme'); } catch { return null; }
}
function applyTheme() {
  const saved = themeOverride || savedTheme();
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);

  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '\u2600\uFE0F' : '\uD83C\uDF19';
}

// Listen for system theme changes
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (!themeOverride && !savedTheme()) applyTheme();
});

// Optional Ideaflow account controls; reading never waits for or requires them.
async function renderAccount() {
  const slot = document.getElementById('account-slot');
  if (!slot) return;
  const session = await loadSession();
  if (!session.signInAvailable && !session.user) { slot.innerHTML = ''; return; }
  if (!session.user) {
    trySilentSignIn();
    slot.innerHTML = `<a class="nav-link nav-signin" href="${escapeHTML(signInHref())}" id="sign-in-link">Sign in with Ideaflow</a>`;
    // Return to wherever the reader is when they click, not where the page first loaded.
    slot.querySelector('a').addEventListener('click', event => { event.currentTarget.href = signInHref(); });
    return;
  }
  const name = session.user.name || session.user.email || 'Account';
  slot.innerHTML = `<details class="account-menu"><summary class="nav-link" aria-label="Account: ${escapeHTML(name)}">${escapeHTML(name.split(' ')[0])}</summary><div>
    <a href="${appRoute('/my')}">My submissions</a>${session.user.admin ? `<a href="${appRoute('/admin')}">Review</a>` : ''}<a href="${escapeHTML(signInHref())}&amp;mode=switch">Switch account</a><button type="button" id="sign-out">Sign out</button><button type="button" id="sign-out-local">Sign out of just this app</button><span role="status"></span></div></details>`;
  for (const button of slot.querySelectorAll('button')) button.addEventListener('click', async () => {
    try {
      if (!await signOut(button.id === 'sign-out-local')) location.reload();
    } catch { slot.querySelector('[role=status]').textContent = 'Sign-out could not be confirmed. Refresh to check the account.'; }
  });
}

// ---- Routes ----
const app = document.getElementById('app');

route('/', (container, params, query) => {
  document.title = 'Deep Dialogues \u2014 A Gallery of AI Conversations';
  renderGallery(container, params, query);
});

route(/^\/read\/(?<slug>[^/]+)$/, (container, params, query, context) => {
  return renderReader(container, params, query, context);
});

route('/contributors', (container) => {
  document.title = 'Contributors \u2014 Deep Dialogues';
  renderContributors(container);
});

route('/submit', (container) => {
  document.title = 'Upload a Conversation \u2014 Deep Dialogues';
  renderSubmit(container);
});

route('/my', (container, params, query, context) => {
  document.title = query.edit ? 'Edit submission \u2014 Deep Dialogues' : 'My submissions \u2014 Deep Dialogues';
  return renderMySubmissions(container, params, query, context);
});

route('/admin', (container, params, query, context) => {
  document.title = (query.status && query.status !== 'pending' ? 'Review \u00b7 ' + query.status : 'Review queue') + ' \u2014 Deep Dialogues';
  return renderAdmin(container, params, query, context);
});

route('/api', (container) => {
  document.title = 'API \u2014 Deep Dialogues';
  renderApi(container);
});

// ---- Init ----
renderNav();
// The static footer is already mounted before loading the inline feedback link.
const feedbackLoader = document.createElement('script');
feedbackLoader.src = 'https://worldissuetracker.com/widget/wit-feedback.js';
feedbackLoader.defer = true;
Object.assign(feedbackLoader.dataset, { trackerSlug: 'deep-dialogues-feedback', app: 'Deep Dialogues', mode: 'feedback', mountSelector: '#wit-feedback-mount', trigger: 'tab', label: 'Send feedback' });
document.body.appendChild(feedbackLoader);
renderAccount();
startRouter(app);
