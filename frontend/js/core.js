/**
 * Core utilities shared by every other script.
 * Loaded first: DOM helpers, language/number/date/currency settings, translation engine,
 * API wrapper and theme handling. Everything here is global (classic scripts share one scope).
 */
// $ = querySelector shorthand, S = shared UI state (current bike data, filters, ...), esc = HTML escaping for template strings.
const $ = (s) => document.querySelector(s),
  S = {},
  esc = (s) =>
    String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Language data injected by the bootstrap in index.html (frontend/i18n/*.json).
const I18 = window.I18N || {},
  LANGS = window.LANGUAGES || [
    { code: 'de', name: 'Deutsch' },
    { code: 'en', name: 'English' },
  ];
// User preferences from localStorage: language, number format (de/us), date format, currency.
// CURS = selectable currencies, CSYM = symbol of the chosen one, cs() swaps the "(€)" in labels for it.
const LANG = localStorage.getItem('bl_lang') || 'de',
  NF = localStorage.getItem('bl_numfmt') || (I18.meta || {}).numberFormat || 'de',
  LOC = NF == 'us' ? 'en-US' : 'de-DE',
  DFMT = localStorage.getItem('bl_datefmt') || 'DD.MM.YYYY',
  CUR = localStorage.getItem('bl_currency') || 'EUR',
  CURS = [
    'EUR',
    'USD',
    'GBP',
    'CHF',
    'SEK',
    'NOK',
    'DKK',
    'PLN',
    'CZK',
    'HUF',
    'RON',
    'CAD',
    'AUD',
    'NZD',
    'JPY',
    'CNY',
    'INR',
    'BRL',
    'MXN',
    'TRY',
    'ZAR',
  ],
  CSYM = (() => {
    try {
      return new Intl.NumberFormat(NF == 'us' ? 'en-US' : 'de-DE', {
        style: 'currency',
        currency: CUR,
        currencyDisplay: 'narrowSymbol',
      })
        .formatToParts(0)
        .find((x) => x.type == 'currency').value;
    } catch (e) {
      return CUR;
    }
  })(),
  cs = (t) => (CUR == 'EUR' ? t : t.split('(€)').join('(' + CSYM + ')'));
// Date handling: DFMT is the user format (DD.MM.YYYY, MM/DD/YYYY, ...). Dates are stored as ISO (YYYY-MM-DD) and only formatted for display.
const DSEP = DFMT.match(/[./-]/)[0],
  DORD = DFMT.split(DSEP);
// Format an ISO date with the given pattern.
const fmtWith = (f, iso) => {
    const [y, m, d] = String(iso).slice(0, 10).split('-'),
      sp = f.match(/[./-]/)[0];
    return f
      .split(sp)
      .map((t) => (t == 'DD' ? d : t == 'MM' ? m : y))
      .join(sp);
  },
  fmtD = (iso) => fmtWith(DFMT, iso);
// Parse user input in the chosen date format back to ISO; returns null when invalid.
const parseD = (s) => {
  const p = s.trim().split(DSEP);
  if (p.length != 3 || p.some((x) => !/^\d+$/.test(x))) return null;
  const o = {};
  DORD.forEach((t, i) => (o[t] = p[i]));
  if (o.YYYY.length != 4 || o.MM.length != 2 || o.DD.length != 2) return null;
  const dd = new Date(+o.YYYY, o.MM - 1, +o.DD);
  return dd.getDate() == +o.DD && dd.getMonth() == o.MM - 1 ? `${o.YYYY}-${o.MM}-${o.DD}` : null;
};
// Number handling: thousands separator (TSEP) and decimal separator (DEC) depend on the chosen number format.
const TSEP = NF == 'us' ? ',' : '.',
  DEC = NF == 'us' ? '.' : ',';
// Format a number for display / for input fields.
const fmtNum = (v) => {
  if (v == null || v === '') return '';
  const n = Number(v);
  return isNaN(n) ? String(v) : n.toLocaleString(LOC, { maximumFractionDigits: 20 });
};
// Parse a localized number string; returns null for invalid input and "" for empty input.
const parseNum = (s) => {
  s = String(s).trim();
  if (!s) return '';
  const t = s.split(TSEP).join('').replace(DEC, '.');
  return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? t : null;
};
// Input mask for number fields: inserts thousands separators while typing.
function maskNum(raw, e) {
  if (e && e.data === TSEP) raw = raw.slice(0, -1) + DEC;
  const hasDec = raw.includes(DEC);
  let [i, ...f] = raw.split(DEC);
  i = i.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!i && hasDec) i = '0';
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, TSEP);
  return i + (hasDec ? DEC + f.join('').replace(/\D/g, '') : '');
}
// Input mask for date fields: adds separators automatically while typing ("02" -> "02.").
function maskDate(raw, e) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.test(raw.trim());
  if (iso) return fmtD(raw.trim());
  const L = DORD.map((g) => (g == 'YYYY' ? 4 : 2)),
    del = e && e.inputType && e.inputType.startsWith('delete');
  let d = raw.replace(/\D/g, '').slice(0, 8);
  if (e && e.data === DSEP) {
    let c = 0;
    for (const n of L) {
      if (d.length - c == 1 && n == 2) {
        d = d.slice(0, c) + '0' + d.slice(c);
        break;
      }
      c += n;
    }
  }
  const parts = [];
  let c = 0;
  for (const n of L) {
    const p = d.slice(c, c + n);
    if (!p) break;
    parts.push(p);
    c += n;
  }
  let out = parts.join(DSEP);
  const li = parts.length - 1;
  if (!del && parts.length && parts[li].length == L[li] && li < L.length - 1) out += DSEP;
  return out;
}
// Date placeholder in the language of the UI (e.g. TT.MM.JJJJ).
const DH = () => {
    const T = (I18.meta || {}).dateTokens || { DD: 'TT', MM: 'MM', YYYY: 'JJJJ' };
    return DORD.map((t) => T[t] || t).join(DSEP);
  },
  DPAT = DORD.map((t) => (t == 'YYYY' ? '[0-9]{4}' : '[0-9]{2}')).join('[' + DSEP + ']');
// Translation engine. German is the source language: tr() looks a text up in `strings`, then in regex `patterns`
// ($1 = capture, $t1 = translated capture, $u2 = unit lookup), and falls back to the original text.
const I18S = I18.strings || {},
  I18U = I18.units || {},
  I18P = (I18.patterns || []).map((p) => [new RegExp(p.match), p.text]),
  I18ON = Object.keys(I18S).length > 0 || I18P.length > 0;
// Translate one UI text (returns the input unchanged for German or unknown texts).
function tr(s) {
  if (!I18ON || !s) return s;
  if (Object.hasOwn(I18S, s)) return I18S[s];
  for (const [re, txt] of I18P) {
    const m = re.exec(s);
    if (m)
      return txt.replace(/\$([tu]?)(\d)/g, (_, k, i) => {
        const v = m[+i] || '';
        return k == 't' ? tr(v) : k == 'u' ? I18U[v] || v : v;
      });
  }
  for (const sep of [' · ', ' – ']) {
    if (s.includes(sep)) {
      const r = s.split(sep).map(tr).join(sep);
      if (r !== s) return r;
    }
  }
  let m = /^(.+?) \(([^()]*)\)$/.exec(s);
  if (m) {
    const a = tr(m[1]),
      b = tr(m[2]);
    if (a !== m[1] || b !== m[2]) return a + ' (' + b + ')';
  }
  m = /^([^:]{2,40}): (.+)$/.exec(s);
  if (m) {
    const a = tr(m[1]),
      b = tr(m[2]);
    if (a !== m[1] || b !== m[2]) return a + ': ' + b;
  }
  return s;
}
// DOM translation: walks existing and newly inserted nodes (MutationObserver) and translates text nodes and
// placeholder/title/aria-label attributes; also applies the currency symbol.
if (I18ON || CUR != 'EUR') {
  document.documentElement.lang = LANG;
  const skip = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']),
    AT = ['placeholder', 'title', 'aria-label', 'label'];
  const fixT = (n) => {
    if (skip.has(n.parentNode?.nodeName)) return;
    const v = n.nodeValue,
      c = v.trim();
    if (!c) return;
    const t = cs(tr(c));
    if (t !== c) n.nodeValue = v.replace(c, () => t);
  };
  const run = (r) => {
    if (r.nodeType == 3) return fixT(r);
    if (r.nodeType != 1) return;
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT),
      L = [];
    let n;
    while ((n = w.nextNode())) L.push(n);
    L.forEach(fixT);
    [r, ...r.querySelectorAll('[placeholder],[title],[aria-label]')].forEach((e) =>
      AT.forEach((a) => {
        const v = e.getAttribute?.(a);
        if (v) {
          const t = cs(tr(v));
          if (t !== v) e.setAttribute(a, t);
        }
      })
    );
  };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(run))).observe(document.body, {
    childList: true,
    subtree: true,
  });
  run(document.body);
}

// Small formatting helpers: fd = date, eur = money, nu = number with unit, kv = key/value block.
const fd = (d) => (d ? fmtD(d) : ''),
  eur = (n) => (n == null ? '' : n.toLocaleString(LOC, { style: 'currency', currency: CUR })),
  nu = (n, u) => (n == null ? '' : n.toLocaleString(LOC) + ' ' + u);
const kv = (l, v) => (v ? `<div class="kv"><small>${l}</small><b>${v}</b></div>` : '');
// Show a short error/notice message at the bottom of the page.
function toast(m) {
  const t = $('#toast');
  t.textContent = tr(m);
  t.style.display = 'block';
  setTimeout(() => (t.style.display = 'none'), 3500);
}
// JSON API wrapper: api(path, method, body). Throws (and shows a toast) on HTTP errors.
async function api(p, m = 'GET', b) {
  const r = await fetch('/api' + p, {
    method: m,
    headers: b ? { 'Content-Type': 'application/json' } : {},
    body: b ? JSON.stringify(b) : undefined,
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    toast(typeof e.detail == 'string' ? e.detail : 'Fehler');
    throw 0;
  }
  return r.status == 204 ? null : r.json();
}
// Save a UI preference: localStorage copy for a fast start + server copy (shared by all browsers/devices).
const setPref = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch (e) {}
  // Returns the request so callers that reload the page can wait for it: otherwise the reload may cancel the save and
  // the old server value would overwrite the new local one on the next start.
  return fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ [k]: v }),
    keepalive: true,
  }).catch(() => {});
};
// Responsive tables: every table inside .tw gets a label (its column header) on each cell, so CSS can show
// rows as stacked cards on narrow screens. Re-run whenever #app changes (also after translation).
const stackTables = () =>
  document.querySelectorAll('#app .tw table').forEach((t) => {
    t.classList.add('st');
    const h = [...(t.rows[0]?.cells || [])].filter((c) => c.tagName == 'TH').map((c) => c.textContent.trim());
    if (!h.length) return;
    [...t.rows].forEach((r) => {
      if (r.cells[0]?.tagName == 'TH') return r.classList.add('sh');
      let i = 0;
      [...r.cells].forEach((td) => {
        if (td.colSpan > 1) return (i += td.colSpan);
        td.dataset.l = h[i++] || '';
      });
    });
  });
new MutationObserver(() => requestAnimationFrame(stackTables)).observe($('#app'), {
  childList: true,
  subtree: true,
  characterData: true,
});
// Theme: follows the OS unless the user picked light/dark (bl_theme). Also recolours the favicon with the accent colour.
const mq = matchMedia('(prefers-color-scheme: light)');
const ICON = (c) =>
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='#0f1218'/><g transform='translate(16 16) scale(1.2) translate(-12 -12.75)' fill='none' stroke='${c}' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><circle cx='5.5' cy='16' r='3.5'/><circle cx='18.5' cy='16' r='3.5'/><path d='M5.5 16 9 8h6l3.5 8M9 8l4 8h-1M15 8l-1-2h-2'/></g></svg>`;
function theme() {
  const ic = document.querySelector('link[rel=icon]');
  if (ic)
    ic.href =
      'data:image/svg+xml,' + encodeURIComponent(ICON(localStorage.getItem('bl_accent') || '#2f80ff'));
  const t = localStorage.getItem('bl_theme') || 'auto';
  document.documentElement.dataset.t = t == 'auto' ? (mq.matches ? 'light' : 'dark') : t;
  document.documentElement.style.setProperty('--ac', localStorage.getItem('bl_accent') || '#2f80ff');
}
mq.onchange = theme;
theme();
