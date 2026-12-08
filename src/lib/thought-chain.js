import chain from '../../content/thought-chain.json' with { type: 'json' };
import { escapeHTML as e, safeHTML } from './html.js';
import { readerLink } from './curation.js';
import { sectionLink } from './reader-navigation.js';

export function thoughtChainFor(c) {
  if (c.slug !== chain.slug || c.messages.length !== chain.messageCount) return null;
  return chain.stops.every(({ question, prompt, quote }) => {
    const q = c.messages[question - 1], a = c.messages[question];
    return ['user', 'human'].includes(q.role) && q.content === prompt &&
      a.role === 'assistant' && a.content.includes(quote);
  }) ? chain : null;
}

export function renderThoughtChain(c, chain) {
  if (!chain) return '';
  return `<section class="reader-section thought-chain" id="highlights">
    <h2>Highlights</h2>
    <p class="reader-description">${e(c.description)}</p>
    <a class="source-link" data-reader-jump="chapter-setup" href="${e(sectionLink(c.slug, 'chapter-setup'))}">How we got here · 8 exchanges on models and hardware →</a>
    ${chain.stops.map(({ id, title, question, prompt, quote }) => {
      const answer = c.messages[question];
      return `<section class="chain-stop" id="${e(id)}"><h3>${e(title)}</h3>
        <p class="reader-eyebrow">${e(c.contributor_name || 'Human')}</p><p>${e(prompt)}</p>
        <figure class="highlight-card"><figcaption>${e(answer.model || c.ai_model)} · excerpt</figcaption><blockquote>${e(quote)}</blockquote></figure>
        <details class="pinned-turn"><summary>Expand this exchange</summary>
          <div class="message-body chain-answer">${safeHTML(answer.content)}</div>
          <a class="source-link" href="${e(readerLink(c.slug, 'message-' + question))}">Read in original context →</a>
        </details></section>`;
    }).join('')}
  </section>`;
}
