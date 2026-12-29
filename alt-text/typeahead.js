// Handle suggestions under a text box, from Bluesky's public account search.
// Follows the ARIA combobox pattern, so it works with a keyboard and screen readers.
const SEARCH = 'https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead';

// The word being typed: what follows the last space or comma.
export function lastWord(value) {
  const word = value.match(/[^\s,]*$/)[0];
  return { before: value.slice(0, value.length - word.length), word: word.replace(/^@/, '') };
}

// An account that asks not to be shown to logged-out visitors is suggested only to someone who has
// typed its whole name (the handle, or the part before its first dot), and by its handle alone.
export function visible(actors, word) {
  const typed = word.toLowerCase();
  return actors.flatMap(a => {
    if (!a.labels?.some(l => l.val === '!no-unauthenticated' && l.src === a.did)) return [a];
    const handle = a.handle.toLowerCase();
    return typed === handle || typed === handle.split('.')[0] ? [{ did: a.did, handle: a.handle }] : [];
  });
}

let debugging = false;

export function typeahead(input) {
  if (!debugging && new URLSearchParams(location.search).has('debug')) {
    debugging = true;
    import('./debug.js?v=1a62b912da').then(m => m.startDebug());
  }
  const make = (tag, attrs) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const id = `${input.id}-suggestions`;
  const list = make('ul', { id, role: 'listbox', class: 'suggestions', 'aria-label': 'Suggested accounts' });
  const count = make('span', { class: 'sr-only', 'aria-live': 'polite' });
  list.hidden = true;
  const wrap = make('div', { class: 'combo' });
  input.replaceWith(wrap);
  wrap.append(input, list, count);
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': id, 'aria-expanded': 'false' })) input.setAttribute(k, v);

  let actors = [], active = -1, timer, latest = 0, leaving, touching = false;

  function close() {
    clearTimeout(timer);
    clearTimeout(leaving);
    latest++;
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    count.textContent = '';
  }
  function highlight(i) {
    active = (i + actors.length) % actors.length;
    [...list.children].forEach((item, n) => item.setAttribute('aria-selected', String(n === active)));
    input.setAttribute('aria-activedescendant', `${id}-${active}`);
    list.children[active].scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    input.value = lastWord(input.value).before + actors[i].handle;
    close();
    input.focus();
  }
  function show() {
    list.replaceChildren(...actors.map((a, i) => {
      const item = make('li', { id: `${id}-${i}`, role: 'option', 'aria-selected': 'false' });
      const avatar = make('img', { alt: '', width: 32, height: 32 });
      if (a.avatar) avatar.src = a.avatar;
      const name = make('span', {});
      const display = make('strong', {});
      display.textContent = a.displayName || `@${a.handle}`;
      const handle = make('small', {});
      handle.textContent = `@${a.handle}`;
      // With no display name the handle is the title, so don't say it twice.
      name.append(display, ...(a.displayName ? [handle] : []));
      item.append(avatar, name);
      // Act on the touch itself: on iPhone Safari the keyboard can close and move the page before
      // a click arrives, which then misses. Cancelling the touchend keeps the keyboard up.
      let start;
      item.addEventListener('touchstart', e => { start = e.changedTouches[0]; }, { passive: true });
      item.addEventListener('touchend', e => {
        const end = e.changedTouches[0];
        if (!start || Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) > 10) return; // a scroll
        e.preventDefault();
        choose(i);
      });
      item.addEventListener('click', () => choose(i));
      return item;
    }));
    active = -1;
    input.removeAttribute('aria-activedescendant');
    list.hidden = !actors.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    count.textContent = actors.length ? `${actors.length} suggestions, use up and down arrows` : 'No suggestions';
  }

  input.addEventListener('input', () => {
    const { word } = lastWord(input.value);
    close();
    if (word.length < 2 || word.startsWith('did:') || word.includes('/')) return;
    const request = latest;
    timer = setTimeout(async () => {
      try {
        const res = await fetch(`${SEARCH}?${new URLSearchParams({ q: word, limit: 8 })}`);
        const found = res.ok ? visible((await res.json()).actors, word) : [];
        if (request !== latest) return; // typed on since
        actors = found;
        show();
      } catch { /* suggestions are optional: the handle can still be typed */ }
    }, 250);
  });
  input.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') highlight(active + 1);
    else if (e.key === 'ArrowUp') highlight(active < 0 ? actors.length - 1 : active - 1);
    else if (e.key === 'Enter' && active >= 0) choose(active);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  });
  // iPhone Safari takes the focus from the box before the tap on a suggestion arrives, so wait
  // before closing, and longer while a finger is still on the list.
  const closeSoon = () => { leaving = setTimeout(() => touching ? closeSoon() : close(), 400); };
  input.addEventListener('blur', closeSoon);
  input.addEventListener('focus', () => clearTimeout(leaving));
  list.addEventListener('mousedown', e => e.preventDefault()); // keeps the focus where the browser allows
  list.addEventListener('touchstart', () => { touching = true; }, { passive: true });
  for (const type of ['touchend', 'touchcancel']) list.addEventListener(type, () => { touching = false; });
  input.form?.addEventListener('submit', close);
}
