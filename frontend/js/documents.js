/**
 * Document management actions (upload, edit, delete) used by the documents tab.
 */
// Document action handlers.
const DOC = {
  async up(bid, cur) {
    const o = await form('Dokument hochladen', [
      ['category', 'Kategorie', 'select', DOCCATS],
      [
        'component_id',
        'Zugehörige Komponente (optional)',
        'select',
        ['', ...cur.map((c) => c.id + ' · ' + c.category)],
      ],
      ['file', 'Datei (PDF, JPG, PNG, WEBP; max. 20 MB)', 'file'],
    ]);
    if (!o) return;
    if (!o.file || !o.file.size) return toast('Bitte eine Datei wählen');
    const f = new FormData();
    f.append('file', o.file);
    f.append('category', o.category);
    f.append('component_id', parseInt(o.component_id) || '');
    const r = await fetch(`/api/bikes/${bid}/documents`, { method: 'POST', body: f });
    r.ok ? route() : toast((await r.json()).detail || 'Upload fehlgeschlagen');
  },
  rm: async (id) => {
    const x = S.d.documents.find((x) => x.id == id);
    if (confirm(tr(`Dokument „${x.name}“ endgültig löschen?`))) {
      await api('/documents/' + id, 'DELETE');
      route();
    }
  },
};
