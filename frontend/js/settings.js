/**
 * Settings page: theme, accent colour, language, date/number format, currency, backup/export.
 */
// Render the settings page.
function settings() {
  const t = localStorage.getItem('bl_theme') || 'auto',
    o = (k, l, c) => `<option value="${k}" ${c == k ? 'selected' : ''}>${l}</option>`;
  $('#app').innerHTML =
    `<h1>Einstellungen</h1><div class="card" style="max-width:420px;margin-top:16px"><label>Sprache<select id="lg">${LANGS.map((l) => o(l.code, l.name, LANG)).join('')}</select></label><br><br><label>Datumsformat<select id="df">${['DD.MM.YYYY', 'DD-MM-YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].map((f) => o(f, `${f} (${fmtWith(f, '2026-12-31')})`, DFMT)).join('')}</select></label><br><br><label>Zahlenformat<select id="nf">${o('de', '1.234,56 (deutsch)', NF)}${o('us', '1,234.56 (US/UK)', NF)}</select></label><br><br><label>Währung<select id="cu">${CURS.map((k) => o(k, `${k} (${new Intl.NumberFormat(LOC, { style: 'currency', currency: k, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((x) => x.type == 'currency').value})`, CUR)).join('')}</select></label><br><br><label>Darstellung<select id="th">${o('auto', 'Auto (System)', t)}${o('dark', 'Dunkel', t)}${o('light', 'Hell', t)}</select></label><br><br><label>Akzentfarbe<input id="ac" type="color" value="${localStorage.getItem('bl_accent') || '#2f80ff'}" style="height:44px"></label><br><br><label class="chk" style="display:flex;gap:8px;align-items:center"><input id="vw" type="checkbox" style="width:auto" ${viewsOn() ? 'checked' : ''}>Zusätzlich Heck- und Cockpitansicht anzeigen</label></div>${dataCard()}`;
  $('#vw').onchange = (e) => setPref('bl_views', e.target.checked ? '1' : '0');
  $('#lg').onchange = async (e) => {
    await setPref('bl_lang', e.target.value);
    location.reload();
  };
  $('#df').onchange = async (e) => {
    await setPref('bl_datefmt', e.target.value);
    location.reload();
  };
  $('#cu').onchange = async (e) => {
    await setPref('bl_currency', e.target.value);
    location.reload();
  };
  $('#nf').onchange = async (e) => {
    await setPref('bl_numfmt', e.target.value);
    location.reload();
  };
  $('#bx').onclick = dataExport;
  $('#bi').onclick = dataImport;
  $('#th').onchange = (e) => {
    setPref('bl_theme', e.target.value);
    theme();
  };
  $('#ac').oninput = (e) => {
    setPref('bl_accent', e.target.value);
    theme();
  };
}
