// Handle suggestions under a text box, from Bluesky's public account search.
// Follows the ARIA combobox pattern, so it works with a keyboard and screen readers.
const SEARCH = 'https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead';

// The word being typed: what follows the last space or comma.
export function lastWord(value) {
  const word = value.match(/[^\s,]*$/)[0];
  return { before: value.slice(0, value.length - word.length), word: word.replace(/^@/, '') };
}

// Accounts that ask not to be shown to logged-out visitors are not suggested.
export const visible = actors => actors.filter(a => !a.labels?.some(l => l.val === '!no-unauthenticated' && l.src === a.did));

export function typeahead(input) {
  const make = (tag, attrs) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const id = `${input.id}-suggestions`;
  const list = make('ul', { id, role: 'listbox', class: 'suggestions', 'aria-label': 'Suggested accounts' });
  const count = make('span', { class: 'sr-only', 'aria-live': 'polite' });
  list.hidden = true;
  // The list sits inside the <label>, so name the box by the label's own words only.
  const label = input.labels?.[0]?.firstChild?.textContent.trim();
  if (label) input.setAttribute('aria-label', label);
  const wrap = make('span', { class: 'combo' });
  input.replaceWith(wrap);
  wrap.append(input, list, count);
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': id, 'aria-expanded': 'false' })) input.setAttribute(k, v);

  let actors = [], active = -1, timer, latest = 0;

  function close() {
    clearTimeout(timer);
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
  }
  function show() {
    list.replaceChildren(...actors.map((a, i) => {
      const item = make('li', { id: `${id}-${i}`, role: 'option', 'aria-selected': 'false' });
      const avatar = make('img', { alt: '', width: 32, height: 32 });
      if (a.avatar) avatar.src = a.avatar;
      const name = make('span', {});
      const display = make('strong', {});
      display.textContent = a.displayName || a.handle;
      const handle = make('small', {});
      handle.textContent = `@${a.handle}`;
      name.append(display, handle);
      item.append(avatar, name);
      // pointerdown would take the focus from the input and close the list before the click.
      item.addEventListener('pointerdown', e => e.preventDefault());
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
        const found = res.ok ? visible((await res.json()).actors) : [];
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
  input.addEventListener('blur', close);
  input.form?.addEventListener('submit', close);
}
