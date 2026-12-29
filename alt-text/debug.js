// Loaded only with ?debug in the address: records what the browser does around a tap, on screen.
// Typed text is never recorded, only event names, which element they hit, and the screen's position.
export function startDebug() {
  const lines = [], begin = performance.now();
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:10;background:#000d;color:#8f8;font:11px monospace;max-height:30vh;overflow:auto;padding:4px';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy debug log';
  const out = document.createElement('pre');
  out.style.cssText = 'margin:4px 0;white-space:pre-wrap';
  box.append(copy, out);
  document.body.append(box);

  const name = t => t === window ? 'window' : t === window.visualViewport ? 'viewport' : t?.id ? `${t.nodeName}#${t.id}`
    : t?.closest?.('[role=option]') ? t.closest('[role=option]').id : t?.nodeName ?? '?';
  function record(text) {
    const v = window.visualViewport;
    lines.push(`${Math.round(performance.now() - begin)} ${text} [top ${Math.round(v?.offsetTop ?? 0)} h ${Math.round(v?.height ?? innerHeight)} y ${Math.round(scrollY)}]`);
    out.textContent = lines.slice(-12).join('\n');
  }
  const log = e => {
    if (box.contains(e.target)) return;
    record(`${e.type} ${name(e.target)}${e.defaultPrevented ? ' (cancelled)' : ''}`);
  };
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'mousedown', 'click', 'focusin', 'focusout']) {
    // Bubbling phase on window: whether a handler cancelled the event is known by then.
    addEventListener(type, log);
  }
  addEventListener('scroll', log);
  for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, e => record(`viewport ${e.type}`));
  // Messages can name accounts: blank anything that looks like a handle or an ID.
  const blank = text => String(text).replace(/@?did:\S+|@?[\w-]+(\.[\w-]+)+/g, '<name>');
  addEventListener('error', e => record(`error ${blank(e.message)}`));
  addEventListener('unhandledrejection', e => record(`error ${blank(e.reason?.message ?? e.reason)}`));
  addEventListener('submit', e => record(`submit${e.defaultPrevented ? ' (handled)' : ' (NOT handled: the page will reload)'}`));
  const status = document.getElementById('status');
  if (status) new MutationObserver(() => record(`status: ${blank(status.textContent)}`)).observe(status, { childList: true, characterData: true, subtree: true });
  record(navigator.userAgent);
  record(`scripts version ${new URL(import.meta.url).searchParams.get('v')}`);
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(lines.join('\n')); copy.textContent = 'Copied'; }
    catch { copy.textContent = 'Copy blocked: take a screenshot'; }
  };
}
