/* OcuEd Manual Thesis — "+ Image" on every subheading and figure placeholder.
 * Admin-only, no AI, no paid service.
 * Every subheading (H2/H3/H4) in the chapter editor and in FOT editing gets its own "+ Image" button,
 * and every figure placeholder gets "Add image here". Choosing an approved gallery image inserts it at
 * the end of that subsection (before the next subheading of the same or a higher level) or in place of
 * the placeholder, keeping the placeholder's caption. No cursor placement is needed.
 * The buttons live in a separate layer over the editor, never inside the thesis text, so they are never
 * saved or exported. Uses only existing OcuEd classes (btn, small, ghost, panel, muted, hint, empty).
 */
(() => {
  'use strict';

  // ------------------------------------------------------------ pure helpers (tested in Node)
  const LEVEL = { H1: 1, H2: 2, H3: 3, H4: 4 };
  const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Top-level child of root that contains node.
  function topLevel(root, node) {
    let n = node;
    while (n && n.parentNode !== root) n = n.parentNode;
    return n || null;
  }

  // Element before which an image for this heading's subsection goes (null = append at the end).
  function subsectionEnd(root, heading) {
    const start = topLevel(root, heading);
    if (!start) return null;
    const level = LEVEL[heading.tagName] || 2;
    for (let n = start.nextElementSibling; n; n = n.nextElementSibling) {
      const l = LEVEL[n.tagName];
      if (l && l <= level) return n;
    }
    return null;
  }

  function figureHtml(asset, captionText) {
    const caption = (captionText || asset.caption || asset.original_name || 'Figure').replace(/^Figure\s+\d+\s*[—–:-]\s*/i, '').replace(/\s*·\s*Source:.*$/i, '').trim();
    const source = (asset.source_description || asset.source_url || '').trim();
    return '<figure><img data-manual-asset-id="' + escapeHtml(asset.id) + '" alt="' + escapeHtml(caption) + '"><figcaption>Figure 1 — ' +
      escapeHtml(caption) + (source ? ' · Source: ' + escapeHtml(source) : '') + '</figcaption></figure>';
  }

  // Insert an image for a subheading or placeholder. Returns the new <figure>.
  function insertImage(root, target, asset, doc) {
    const holder = doc.createElement('div');
    if (target.tagName === 'FIGURE' && target.hasAttribute('data-manual-placeholder')) {
      holder.innerHTML = figureHtml(asset, target.querySelector('figcaption')?.textContent);
      const fig = holder.firstElementChild;
      target.parentNode.insertBefore(fig, target);
      target.remove();
      return fig;
    }
    holder.innerHTML = figureHtml(asset);
    const fig = holder.firstElementChild;
    const before = subsectionEnd(root, target);
    if (before) root.insertBefore(fig, before); else root.appendChild(fig);
    return fig;
  }

  // Insert an image where the cursor is: in place of a placeholder the cursor is in, otherwise right
  // after the paragraph / heading / figure / table the cursor is in (never inside a sentence).
  function insertAtCursor(root, node, asset, doc) {
    const el = node && (node.nodeType === 1 ? node : node.parentNode);
    const placeholder = el && el.closest ? el.closest('figure[data-manual-placeholder]') : null;
    if (placeholder && root.contains(placeholder)) return insertImage(root, placeholder, asset, doc);
    const holder = doc.createElement('div');
    holder.innerHTML = figureHtml(asset);
    const fig = holder.firstElementChild;
    const block = node && node !== root ? topLevel(root, node) : null;
    if (block && block.nextSibling) root.insertBefore(fig, block.nextSibling);
    else if (block) root.appendChild(fig);
    else root.insertBefore(fig, root.firstChild);
    return fig;
  }

  const api = { subsectionEnd, insertImage, insertAtCursor, figureHtml, topLevel };
  if (typeof window !== 'undefined') window.OcuEdSubsectionImages = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined' || window.__OcuEdSubsectionTest) return;

  // ------------------------------------------------------------ browser layer
  const style = document.createElement('style');
  style.textContent =
    '[data-subsection-images]>h2,[data-subsection-images]>h3,[data-subsection-images]>h4{padding-right:96px}' +
    '[data-subsection-images] figure[data-manual-placeholder]{padding-top:42px}' +
    '.subsection-image-layer{position:absolute;inset:0;pointer-events:none;overflow:visible}' +
    '.subsection-image-layer>button{position:absolute;right:8px;pointer-events:auto;z-index:2}' +
    '.subsection-image-picker{position:absolute;right:8px;left:8px;max-width:420px;margin-left:auto;pointer-events:auto;z-index:3;max-height:320px;overflow:auto;box-shadow:0 8px 24px rgba(0,0,0,.18)}' +
    '.subsection-image-picker .item{cursor:pointer}' +
    '.subsection-image-picker img{width:56px;height:42px;object-fit:cover;border-radius:4px;flex:none}';
  document.head.appendChild(style);

  function attach(editable, opts) {
    if (!editable || editable.__subsectionImages) return;
    editable.__subsectionImages = true;
    editable.setAttribute('data-subsection-images', '');
    const wrap = document.createElement('div');
    wrap.style.position = 'relative';
    editable.parentNode.insertBefore(wrap, editable);
    wrap.appendChild(editable);
    const layer = document.createElement('div');
    layer.className = 'subsection-image-layer';
    layer.setAttribute('aria-label', 'Insert images by subsection');
    wrap.appendChild(layer);
    let picker = null, frame = 0;

    const targets = () => [...editable.querySelectorAll(':scope > h2, :scope > h3, :scope > h4, figure[data-manual-placeholder]')];

    function place() {
      frame = 0;
      const wr = wrap.getBoundingClientRect(), er = editable.getBoundingClientRect();
      const list = targets();
      // Reuse buttons: one per target, in order.
      const own = () => [...layer.querySelectorAll(':scope > button:not([data-sub-here])')];
      while (own().length > list.length) own().pop().remove();
      const buttons = own();
      list.forEach((t, i) => {
        let b = buttons[i];
        if (!b) {
          b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ghost';
          b.addEventListener('mousedown', e => e.preventDefault());
          b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openPicker(b.__target, b); });
          layer.insertBefore(b, here);
        }
        const isPlaceholder = t.tagName === 'FIGURE';
        b.__target = t;
        b.textContent = isPlaceholder ? '+ Add image here' : '+ Image';
        b.title = isPlaceholder ? 'Insert an image in place of this placeholder' : 'Insert an image at the end of “' + (t.textContent || '').trim().slice(0, 80) + '”';
        const r = t.getBoundingClientRect();
        const top = r.top - wr.top + (isPlaceholder ? 6 : Math.max(0, (r.height - 30) / 2));
        const visible = r.bottom > er.top + 2 && r.top < er.bottom - 20;
        b.style.top = top + 'px';
        b.style.display = visible ? '' : 'none';
      });
      if (picker && picker.__button) {
        const br = picker.__button.getBoundingClientRect();
        if (picker.__button.style.display === 'none' && picker.__button !== here) closePicker();
        else picker.style.top = (br.bottom - wr.top + 4) + 'px';
      }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };

    function closePicker() { if (picker) { picker.remove(); picker = null; } }

    function openPicker(target, button) {
      closePicker();
      if (target.cursor) {
        // Phone keyboards replace text nodes while typing: remember the paragraph/placeholder element
        // and its position, so the image still goes to the right place.
        const el = target.node && (target.node.nodeType === 1 ? target.node : target.node.parentNode);
        target.placeholder = el && el.closest ? el.closest('figure[data-manual-placeholder]') : null;
        target.block = target.node && editable.contains(target.node) ? topLevel(editable, target.node) : null;
        target.index = target.block ? [...editable.children].indexOf(target.block) : -1;
      }
      const assets = (opts.getAssets?.() || []).filter(a => a.signedUrl);
      picker = document.createElement('div');
      picker.className = 'panel subsection-image-picker';
      picker.__button = button;
      const inPlaceholder = target.cursor && target.node && (target.node.nodeType === 1 ? target.node : target.node.parentNode)?.closest?.('figure[data-manual-placeholder]');
      const label = inPlaceholder ? 'Replace this placeholder with:' : target.cursor ? 'Insert an image here (after this paragraph):'
        : target.tagName === 'FIGURE' ? 'Replace this placeholder with:' : 'Add an image at the end of “' + escapeHtml((target.textContent || '').trim().slice(0, 60)) + '”:';
      picker.innerHTML = '<div class="panel-head"><strong>' + label + '</strong><button class="btn small ghost" type="button" data-sub-close>Close</button></div>' +
        (assets.length
          ? '<div class="item-list">' + assets.map(a => '<button type="button" class="item" data-sub-asset="' + escapeHtml(a.id) + '" style="display:flex;gap:10px;align-items:center;width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;touch-action:manipulation"><img src="' + escapeHtml(a.signedUrl) + '" alt=""><span>' + escapeHtml(a.caption || a.original_name) + '</span></button>').join('') + '</div>'
          : '<div class="empty">No approved images yet. Upload them in the Image Gallery (or under the project’s documents) and confirm permission' + ' — clinical images also need consent.</div><div class="row-actions"><button class="btn small" type="button" data-sub-gallery>Open Image Gallery</button></div>') +
        '<p class="hint">Only images with confirmed permission (and consent for clinical images) are listed.</p>';
      picker.addEventListener('mousedown', e => { if (!e.target.closest('input,select,textarea')) e.preventDefault(); });
      picker.addEventListener('click', e => {
        e.stopPropagation();
        if (e.target.closest('[data-sub-close]')) return closePicker();
        if (e.target.closest('[data-sub-gallery]')) { closePicker(); return opts.openGallery?.(); }
        const row = e.target.closest('[data-sub-asset]');
        if (!row) return;
        const asset = assets.find(a => a.id === row.dataset.subAsset);
        if (!asset) { opts.notify?.('error', 'That image is no longer available. Reload the page and try again.'); return closePicker(); }
        let fig;
        if (target.cursor) {
          if (target.placeholder && editable.contains(target.placeholder)) fig = insertImage(editable, target.placeholder, asset, document);
          else {
            let block = target.block && target.block.parentNode === editable ? target.block : null;
            if (!block && target.index >= 0) block = editable.children[Math.min(target.index, editable.children.length - 1)] || null;
            fig = insertAtCursor(editable, block || (editable.lastChild || null), asset, document);
          }
        } else {
          if (!editable.contains(target)) { opts.notify?.('error', 'That part of the text changed. Tap + Image again.'); return closePicker(); }
          fig = insertImage(editable, target, asset, document);
        }
        closePicker();
        opts.onChange?.(fig);
        fig.scrollIntoView({ behavior: 'smooth', block: 'center' });
        opts.notify?.('success', 'Image inserted. Save to keep it.');
        schedule();
      });
      picker.addEventListener('keydown', e => { if (e.key === 'Escape') closePicker(); });
      layer.appendChild(picker);
      place();
    }

    // "+ Image here" follows the cursor inside this editor.
    const here = document.createElement('button');
    here.type = 'button'; here.className = 'btn small'; here.textContent = '+ Image here';
    here.title = 'Insert an image where the cursor is';
    here.style.display = 'none'; here.setAttribute('data-sub-here', '');
    layer.appendChild(here);
    let cursorNode = null, hideTimer = 0;
    const keep = e => { e.preventDefault(); clearTimeout(hideTimer); };
    here.addEventListener('pointerdown', keep); here.addEventListener('mousedown', keep); here.addEventListener('touchstart', () => clearTimeout(hideTimer), { passive: true });
    here.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); clearTimeout(hideTimer); openPicker({ cursor: true, node: cursorNode }, here); });
    function placeHere() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !editable.contains(sel.anchorNode)) {
        if (picker && picker.__button === here) return;
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => { if (!(picker && picker.__button === here)) here.style.display = 'none'; }, 400);
        return;
      }
      clearTimeout(hideTimer);
      cursorNode = sel.anchorNode;
      const range = sel.getRangeAt(0).cloneRange(); range.collapse(true);
      let r = range.getBoundingClientRect();
      if (!r || (!r.top && !r.bottom)) { const el = cursorNode.nodeType === 1 ? cursorNode : cursorNode.parentElement; r = el.getBoundingClientRect(); }
      const wr = wrap.getBoundingClientRect(), er = editable.getBoundingClientRect();
      if (r.bottom < er.top || r.top > er.bottom) { here.style.display = 'none'; return; }
      here.style.top = Math.min(er.bottom - wr.top - 34, r.bottom - wr.top + 6) + 'px';
      here.style.display = '';
    }
    document.addEventListener('selectionchange', placeHere);
    editable.addEventListener('scroll', () => { if (here.style.display !== 'none') placeHere(); }, { passive: true });

    editable.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    editable.addEventListener('input', schedule);
    editable.addEventListener('load', schedule, true); // images changing height
    new MutationObserver(schedule).observe(editable, { childList: true, subtree: true, characterData: true });
    document.addEventListener('click', e => { if (picker && !picker.contains(e.target)) closePicker(); });
    if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(editable);
    schedule();
    return { refresh: schedule };
  }
  api.attach = attach;

  // Chapter editor.
  const editor = document.getElementById('manualThesisChapterBody');
  if (editor && typeof client !== 'undefined') {
    attach(editor, {
      getAssets: () => (typeof manualThesisEditorState !== 'undefined' ? manualThesisEditorState.assets : []),
      onChange: () => {
        manualThesisEditorState.dirty = true;
        manualThesisRenumberElements(editor);
        manualThesisRehydrateImages();
        manualThesisUpdatePreview();
      },
      notify: (type, msg) => manualThesisNotice(type, msg),
      openGallery: () => { if (typeof manualThesisTab === 'function') manualThesisTab('images'); }
    });
  }
})();
