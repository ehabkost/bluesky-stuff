// A plain script, loaded first: says on the page when the scripts fail, instead of doing nothing.
addEventListener('error', show, true);
addEventListener('unhandledrejection', show);
function show(event) {
  if (event.target?.tagName === 'IMG') return; // a missing picture is not a failure
  const status = document.getElementById('status');
  if (!status) return;
  const what = event.reason?.message ?? event.message ?? 'a script did not load';
  status.textContent = `Something went wrong (${what}). Try reloading the page.`;
}
