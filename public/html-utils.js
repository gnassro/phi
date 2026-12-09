/**
 * html-utils.js — the single HTML escaper
 *
 * Every module that builds markup from text (messages, tool cards, picker rows, chips) uses
 * these two functions, so the escaping rules cannot drift between features.
 *
 * `escapeHtml` is for text that lands between tags, `escapeAttr` for text that lands inside a
 * double-quoted attribute value.
 */

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeAttr(text) {
  return escapeHtml(text).replace(/"/g, '&quot;');
}
