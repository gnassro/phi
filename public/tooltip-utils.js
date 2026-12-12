/**
 * tooltip-utils.js — Keeps CSS tooltips inside the webview
 *
 * Tooltips are `::after` pseudo-elements centred on their trigger (`left: 50%` plus
 * `translateX(-50%)` in style.css). A trigger near the edge of a narrow sidebar pushes the
 * tooltip past the webview, where it gets clipped and loses words.
 *
 * CSS cannot fix that on its own: it has no way to know where the trigger sits, and these
 * triggers move (the header wraps, the model label shrinks with the sidebar). So on hover
 * we measure the rendered tooltip and nudge it back inside through `--tooltip-shift`, which
 * the pseudo-element adds to its own -50% offset. The measured layout is never changed.
 */

const EDGE_PADDING = 8;

/** Last measurement, so moving inside one trigger does not re-measure */
let lastKey = '';

/** The single floating tooltip element (created on first use) */
let floatEl = null;

/**
 * Keep tooltips inside the webview: registers the delegated handler that measures the
 * tooltip on hover and sets `--tooltip-shift`. Called once from app.js; being delegated,
 * it also covers tooltips that appear later (e.g. the compact selectors).
 *
 * It also drives the floating variant (`data-tooltip-float`): elements inside a scrolling
 * box — the file chips in the message input — cannot use the `::after` tooltip, because
 * the input's `overflow` clips it and the pseudo-element would add scroll bars. Those get
 * a `position: fixed` element placed above the trigger, outside the clipping box.
 */
export function initializeTooltipPlacement() {
  document.addEventListener('mouseover', (e) => {
    const floatTrigger = e.target?.closest?.('[data-tooltip-float]');
    if (floatTrigger) showFloatTooltip(floatTrigger);
    else hideFloatTooltip();

    const trigger = e.target?.closest?.('.has-tooltip[data-tooltip]');
    if (!trigger) return;

    // Re-measure when the trigger changes or the sidebar was resized
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const key = `${trigger.dataset.tooltip}|${rect.left}|${viewportWidth}`;
    if (key === lastKey) return;
    lastKey = key;

    const pseudo = getComputedStyle(trigger, '::after');
    const width =
      parseFloat(pseudo.width) +
      parseFloat(pseudo.paddingLeft) + parseFloat(pseudo.paddingRight) +
      parseFloat(pseudo.borderLeftWidth) + parseFloat(pseudo.borderRightWidth);
    if (!width) return;

    const center = rect.left + rect.width / 2;
    const left = center - width / 2;
    const right = center + width / 2;

    let shift = 0;
    if (left < EDGE_PADDING) shift = EDGE_PADDING - left;
    else if (right > viewportWidth - EDGE_PADDING) shift = viewportWidth - EDGE_PADDING - right;

    trigger.style.setProperty('--tooltip-shift', `${shift}px`);
  });

  // A tooltip pinned to a scrolled-away position is worse than no tooltip
  document.addEventListener('scroll', hideFloatTooltip, true);

  // Leaving the webview (or the trigger disappearing under the pointer) fires `mouseout`
  // with no related target, and no `mouseover` follows to hide the floating tooltip.
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) hideFloatTooltip();
  });
}

function showFloatTooltip(trigger) {
  const text = trigger.dataset.tooltipFloat || '';
  if (!floatEl) {
    floatEl = document.createElement('div');
    floatEl.className = 'float-tooltip';
    document.body.appendChild(floatEl);
  }

  floatEl.textContent = text;
  floatEl.classList.add('visible');

  // Measure once the text is in place, then place it above the trigger —
  // or below when there is no room left.
  const triggerRect = trigger.getBoundingClientRect();
  const size = floatEl.getBoundingClientRect();
  const above = triggerRect.top - size.height - 4;
  const top = above < EDGE_PADDING ? triggerRect.bottom + 4 : above;
  const viewportWidth = document.documentElement.clientWidth;
  const left = Math.max(
    EDGE_PADDING,
    Math.min(
      triggerRect.left + triggerRect.width / 2 - size.width / 2,
      viewportWidth - EDGE_PADDING - size.width
    )
  );

  floatEl.style.top = `${top}px`;
  floatEl.style.left = `${left}px`;
}

export function hideFloatTooltip() {
  floatEl?.classList.remove('visible');
}
