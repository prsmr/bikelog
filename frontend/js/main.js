/**
 * Entry point: hash router.
 */
// Dispatch the current hash (#/, #/bike/ID/TAB, #/stock, #/tools, #/tool/ID, #/settings) to a view.
async function route() {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  const [, v, id, tab] = location.hash.split('/');
  $('#n-set').className = v == 'settings' ? 'on' : '';
  try {
    v == 'bike'
      ? await bikeView(id, tab)
      : v == 'settings'
        ? settings()
        : v == 'stock'
          ? await stockView()
          : v == 'tools'
            ? await toolsView()
            : v == 'tool'
              ? await toolView(id)
              : await home();
  } catch (e) {}
}
// Re-render on navigation.
addEventListener('hashchange', route);
route();
fetch('/api/version')
  .then((r) => r.json())
  .then((v) => ($('#ver').textContent = 'BikeLog v' + v.version))
  .catch(() => {});
