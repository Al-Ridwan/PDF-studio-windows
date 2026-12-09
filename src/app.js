(function () {
  'use strict';

  /* Configure PDF.js worker safely for both normal & sandboxed origins */
  if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      './node_modules/pdfjs-dist/build/pdf.worker.min.js';
  }

  /* ==================== STATE ==================== */
  const state = {
    docTitle: 'Service_Agreement_2026',
    pages: [],
    currentPageIndex: 0,
    selectedId: null,
    tool: 'select',
    zoom: 0.9,
    showGrid: false,
    snapGuides: true,
    theme: 'dark',
    toolDefaults: {
      color: '#111827',
      fillColor: '#ffffff',
      fillEnabled: false,
      strokeWidth: 3,
      fontSize: 15,
      fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      bold: false,
      italic: false,
      align: 'left',
      opacity: 1
    },
    savedSignatures: [],
    metadata: { title: '', author: '', subject: '', keywords: '', creator: 'PDF Studio Desktop' },
    security: null,
    history: { past: [], future: [] }
  };

  /* Store raw original PDF bytes in memory keyed by sourcePdfId so pdf-lib preserves crisp vectors on export */
  const sourcePdfStore = new Map();
  const formValuesBySource = new Map();
  const searchState = { open: false, query: '', matches: [], activeIndex: -1 };
  let activeSnapGuides = [];
  const imageCache = new Map();
  let uidCounter = 1;
  function nextId(prefix) {
    return (prefix || 'el') + '_' + Date.now().toString(36) + '_' + (uidCounter++);
  }

  /* ==================== DOM REFS ==================== */
  const els = {
    docTitleInput: document.getElementById('docTitleInput'),
    pageList: document.getElementById('pageList'),
    pageCountLabel: document.getElementById('pageCountLabel'),
    pageIndicator: document.getElementById('pageIndicator'),
    pageDimsLabel: document.getElementById('pageDimsLabel'),
    selectPageBg: document.getElementById('selectPageBg'),
    canvasStage: document.getElementById('canvasStage'),
    canvasFrame: document.getElementById('canvasFrame'),
    canvas: document.getElementById('editorCanvas'),
    inlineTextEditor: document.getElementById('inlineTextEditor'),
    zoomReadout: document.getElementById('zoomReadout'),
    inspectorTitle: document.getElementById('inspectorTitle'),
    selectionBadge: document.getElementById('selectionBadge'),
    selectionActionsSection: document.getElementById('selectionActionsSection'),
    inputColor: document.getElementById('inputColor'),
    chkFillEnabled: document.getElementById('chkFillEnabled'),
    inputFillColor: document.getElementById('inputFillColor'),
    inputFontFilter: document.getElementById('inputFontFilter'),
    selectFontFamily: document.getElementById('selectFontFamily'),
    rangeFontSize: document.getElementById('rangeFontSize'),
    fontSizeVal: document.getElementById('fontSizeVal'),
    btnBold: document.getElementById('btnBold'),
    btnItalic: document.getElementById('btnItalic'),
    btnAlignCycle: document.getElementById('btnAlignCycle'),
    rangeStrokeWidth: document.getElementById('rangeStrokeWidth'),
    strokeWidthVal: document.getElementById('strokeWidthVal'),
    rangeOpacity: document.getElementById('rangeOpacity'),
    opacityVal: document.getElementById('opacityVal'),
    btnUndo: document.getElementById('btnUndo'),
    btnRedo: document.getElementById('btnRedo'),
    btnToggleGrid: document.getElementById('btnToggleGrid'),
    sidebarLeft: document.getElementById('sidebarLeft'),
    sidebarRight: document.getElementById('sidebarRight'),
    fileInputPdf: document.getElementById('fileInputPdf'),
    fileInputMerge: document.getElementById('fileInputMerge'),
    fileInputStampImg: document.getElementById('fileInputStampImg'),
    sigModal: document.getElementById('sigModal'),
    sigCanvas: document.getElementById('sigCanvas'),
    sigDrawPanel: document.getElementById('sigDrawPanel'),
    sigTypePanel: document.getElementById('sigTypePanel'),
    inputTypedSig: document.getElementById('inputTypedSig'),
    typedSigPreview: document.getElementById('typedSigPreview'),
    savedSigsWrap: document.getElementById('savedSigsWrap'),
    savedSigList: document.getElementById('savedSigList'),
    newPageModal: document.getElementById('newPageModal'),
    newPageSize: document.getElementById('newPageSize'),
    newPageTemplate: document.getElementById('newPageTemplate'),
    dropOverlay: document.getElementById('dropOverlay'),
    loadingOverlay: document.getElementById('loadingOverlay'),
    loadingText: document.getElementById('loadingText'),
    toastStack: document.getElementById('toastStack'),
    printContainer: document.getElementById('printContainer')
  };

  const ctx = els.canvas.getContext('2d');

  function setLoading(show, text) {
    if (text) els.loadingText.textContent = text;
    els.loadingOverlay.classList.toggle('visible', !!show);
  }

  /* ==================== TOASTS ==================== */
  function showToast(msg, type) {
    const div = document.createElement('div');
    div.className = 'toast' + (type ? ' ' + type : '');
    div.textContent = msg;
    els.toastStack.appendChild(div);
    setTimeout(function () {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s';
      setTimeout(function () { div.remove(); }, 260);
    }, 3200);
  }

  /* ==================== STORAGE (SAFE) ==================== */
  function loadPrefs() {
    try {
      const savedTheme = localStorage.getItem('offline_pdf_theme');
      if (savedTheme === 'light' || savedTheme === 'dark') {
        state.theme = savedTheme;
        document.body.classList.toggle('theme-light', state.theme === 'light');
      }
      const sigs = localStorage.getItem('offline_pdf_sigs');
      if (sigs) {
        const parsed = JSON.parse(sigs);
        if (Array.isArray(parsed)) state.savedSignatures = parsed;
      }
    } catch (e) { /* sandbox storage fallback */ }
  }

  function savePrefs() {
    try {
      localStorage.setItem('offline_pdf_theme', state.theme);
      localStorage.setItem('offline_pdf_sigs', JSON.stringify(state.savedSignatures.slice(0, 6)));
    } catch (e) { /* ignore quota or sandbox restrictions */ }
  }

  /* ==================== SAMPLE DOCUMENT ==================== */
  function createSampleDocument() {
    const p1 = {
      id: nextId('pg'),
      width: 612,
      height: 792,
      rotation: 0,
      bgType: 'blank',
      bgColor: '#ffffff',
      bgImageDataUrl: null,
      sourcePdfId: null,
      sourcePageIndex: null,
      elements: [
        {
          id: nextId('el'), type: 'rect', x: 42, y: 40, w: 528, h: 78,
          strokeColor: '#1e3a8a', fillColor: '#1e3a8a', fillEnabled: true, strokeWidth: 1, opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 60, y: 55, w: 400, h: 30,
          text: 'SERVICE AGREEMENT & PROJECT BRIEF',
          fontSize: 19, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#ffffff', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 60, y: 86, w: 460, h: 22,
          text: 'Document Ref: SA-2026-041  |  Processed Locally  |  Drop Any PDF Here',
          fontSize: 11, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#bfdbfe', bold: false, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 46, y: 142, w: 520, h: 24,
          text: '1. Open or Drag & Drop Any Real PDF',
          fontSize: 14, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#0f172a', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 46, y: 170, w: 516, h: 72,
          text: 'Click "Open PDF" in the top bar or drag any multi-page PDF directly onto this workspace. Every page renders cleanly with PDF.js, and exporting with pdf-lib keeps your original PDF text crisp and selectable with your edits layered right on top.',
          fontSize: 12, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#334155', bold: false, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'rect', x: 46, y: 256, w: 520, h: 120,
          strokeColor: '#cbd5e1', fillColor: '#f8fafc', fillEnabled: true, strokeWidth: 1.5, opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 62, y: 270, w: 488, h: 22,
          text: 'Key Deliverables & Milestones',
          fontSize: 13, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#1e293b', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 62, y: 298, w: 488, h: 70,
          text: '• Phase 1: Full Multi-Page PDF Rendering & Vector Export\n• Phase 2: Local In-Browser Annotations, Whiteout & Signatures\n• Phase 3: Page Reordering, Rotation, Merging & Deletion',
          fontSize: 11.5, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#334155', bold: false, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'highlight',
          points: [{ x: 62, y: 325 }, { x: 410, y: 325 }],
          strokeColor: '#facc15', strokeWidth: 16, opacity: 0.42
        },
        {
          id: nextId('el'), type: 'text', x: 46, y: 404, w: 520, h: 24,
          text: '2. Privacy Guarantee',
          fontSize: 14, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#0f172a', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 46, y: 432, w: 516, h: 56,
          text: 'Your documents are processed 100% locally in your browser memory—no files are ever uploaded to a cloud server.',
          fontSize: 12, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#334155', bold: false, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'stamp', x: 410, y: 506, w: 148, h: 42,
          label: 'DRAFT', color: '#d97706', rotation: -7, opacity: 0.88
        },
        {
          id: nextId('el'), type: 'text', x: 46, y: 565, w: 220, h: 20,
          text: 'Authorized Signature:',
          fontSize: 12, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#0f172a', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'line', x1: 46, y1: 636, x2: 280, y2: 636,
          strokeColor: '#64748b', strokeWidth: 1.5, opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 46, y: 644, w: 234, h: 18,
          text: 'Click "Sign" in the toolbar to place signature',
          fontSize: 10.5, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#64748b', bold: false, italic: true, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 340, y: 565, w: 200, h: 20,
          text: 'Date:',
          fontSize: 12, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#0f172a', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 344, y: 612, w: 180, h: 22,
          text: 'December 8, 2026',
          fontSize: 12.5, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#1e293b', bold: false, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'line', x1: 340, y1: 636, x2: 550, y2: 636,
          strokeColor: '#64748b', strokeWidth: 1.5, opacity: 1
        }
      ]
    };

    const p2 = {
      id: nextId('pg'),
      width: 612,
      height: 792,
      rotation: 0,
      bgType: 'lined',
      bgColor: '#ffffff',
      bgImageDataUrl: null,
      sourcePdfId: null,
      sourcePageIndex: null,
      elements: [
        {
          id: nextId('el'), type: 'text', x: 52, y: 52, w: 500, h: 30,
          text: 'Review Checklist & Field Notes',
          fontSize: 18, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#0f172a', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 52, y: 108, w: 480, h: 22,
          text: '✓   Open or drag & drop any real multi-page .pdf file',
          fontSize: 13, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#059669', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 52, y: 140, w: 480, h: 22,
          text: '✓   Annotate, whiteout, sign, reorder, rotate, or merge PDFs',
          fontSize: 13, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#059669', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        },
        {
          id: nextId('el'), type: 'text', x: 52, y: 172, w: 480, h: 22,
          text: '✓   Export back to a clean .pdf preserving original text',
          fontSize: 13, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#059669', bold: true, italic: false, align: 'left', fillEnabled: false, fillColor: '#ffffff', opacity: 1
        }
      ]
    };

    state.pages = [p1, p2];
    state.currentPageIndex = 0;
    state.selectedId = null;
  }

  /* ==================== HISTORY ==================== */
  function snapshot() {
    return JSON.stringify({
      pages: state.pages,
      currentPageIndex: state.currentPageIndex
    });
  }

  function pushHistory() {
    const snap = snapshot();
    const past = state.history.past;
    if (past.length && past[past.length - 1] === snap) return;
    past.push(snap);
    if (past.length > 35) past.shift();
    state.history.future = [];
    updateUndoButtons();
  }

  function undo() {
    if (state.history.past.length <= 1) return;
    const current = state.history.past.pop();
    state.history.future.push(current);
    const prev = JSON.parse(state.history.past[state.history.past.length - 1]);
    state.pages = prev.pages;
    state.currentPageIndex = Math.min(prev.currentPageIndex, state.pages.length - 1);
    state.selectedId = null;
    closeInlineEditor(false);
    updateUndoButtons();
    renderAll();
  }

  function redo() {
    if (!state.history.future.length) return;
    const nextSnap = state.history.future.pop();
    state.history.past.push(nextSnap);
    const next = JSON.parse(nextSnap);
    state.pages = next.pages;
    state.currentPageIndex = Math.min(next.currentPageIndex, state.pages.length - 1);
    state.selectedId = null;
    closeInlineEditor(false);
    updateUndoButtons();
    renderAll();
  }

  function updateUndoButtons() {
    els.btnUndo.disabled = state.history.past.length <= 1;
    els.btnRedo.disabled = state.history.future.length === 0;
  }

  /* ==================== HELPERS ==================== */
  function currentPage() {
    return state.pages[state.currentPageIndex] || null;
  }

  function getEffectivePageSize(page) {
    if (!page) return { w: 612, h: 792 };
    const rot = ((page.rotation || 0) % 360 + 360) % 360;
    if (rot === 90 || rot === 270) {
      return { w: page.height, h: page.width };
    }
    return { w: page.width, h: page.height };
  }

  function getSelectedElement() {
    const pg = currentPage();
    if (!pg || !state.selectedId) return null;
    return pg.elements.find(function (e) { return e.id === state.selectedId; }) || null;
  }

  function getCachedImage(dataUrl, onLoadCb) {
    if (!dataUrl) return null;
    if (imageCache.has(dataUrl)) {
      const entry = imageCache.get(dataUrl);
      return entry.loaded ? entry.img : null;
    }
    const img = new Image();
    const entry = { img: img, loaded: false };
    imageCache.set(dataUrl, entry);
    img.onload = function () {
      entry.loaded = true;
      if (onLoadCb) onLoadCb();
      renderCanvas();
      renderThumbnails();
    };
    img.src = dataUrl;
    return null;
  }

  /* ==================== RENDERING ==================== */
  function drawPageToContext(c, page, scale, includeSelection, annotationsOnly, customElements) {
    const size = getEffectivePageSize(page);
    c.save();
    c.scale(scale, scale);

    if (!annotationsOnly) {
      // White paper base
      c.fillStyle = page.bgColor || '#ffffff';
      c.fillRect(0, 0, size.w, size.h);

      // Background image (rendered PDF page or imported image, rotated with page)
      if (page.bgImageDataUrl) {
        const img = getCachedImage(page.bgImageDataUrl);
        if (img) {
          c.save();
          const rot = ((page.rotation || 0) % 360 + 360) % 360;
          if (rot === 90) {
            c.translate(size.w, 0);
            c.rotate(Math.PI / 2);
            c.drawImage(img, 0, 0, page.width, page.height);
          } else if (rot === 180) {
            c.translate(size.w, size.h);
            c.rotate(Math.PI);
            c.drawImage(img, 0, 0, page.width, page.height);
          } else if (rot === 270) {
            c.translate(0, size.h);
            c.rotate(-Math.PI / 2);
            c.drawImage(img, 0, 0, page.width, page.height);
          } else {
            c.drawImage(img, 0, 0, page.width, page.height);
          }
          c.restore();
        }
      }

      // Page Templates
      if (page.bgType === 'lined') {
        c.strokeStyle = '#dbeafe';
        c.lineWidth = 1;
        for (let y = 84; y < size.h - 36; y += 28) {
          c.beginPath();
          c.moveTo(36, y);
          c.lineTo(size.w - 36, y);
          c.stroke();
        }
        c.strokeStyle = '#fecaca';
        c.beginPath();
        c.moveTo(46, 36);
        c.lineTo(46, size.h - 36);
        c.stroke();
      } else if (page.bgType === 'grid') {
        c.strokeStyle = '#e2e8f0';
        c.lineWidth = 0.75;
        for (let x = 24; x < size.w; x += 24) {
          c.beginPath();
          c.moveTo(x, 0);
          c.lineTo(x, size.h);
          c.stroke();
        }
        for (let y = 24; y < size.h; y += 24) {
          c.beginPath();
          c.moveTo(0, y);
          c.lineTo(size.w, y);
          c.stroke();
        }
      }

      // Alignment grid overlay (editor only)
      if (includeSelection && state.showGrid) {
        c.strokeStyle = 'rgba(59, 130, 246, 0.14)';
        c.lineWidth = 0.75;
        for (let x = 20; x < size.w; x += 20) {
          c.beginPath();
          c.moveTo(x, 0);
          c.lineTo(x, size.h);
          c.stroke();
        }
        for (let y = 20; y < size.h; y += 20) {
          c.beginPath();
          c.moveTo(0, y);
          c.lineTo(size.w, y);
          c.stroke();
        }
      }
    }

    // Draw Elements
    const drawList = Array.isArray(customElements) ? customElements : page.elements;
    for (let i = 0; i < drawList.length; i++) {
      const el = drawList[i];
      if (includeSelection && editingTextId === el.id) continue;
      drawElement(c, el);
    }

    // Active drawing preview
    if (includeSelection && activeDraftEl) {
      drawElement(c, activeDraftEl);
    }

    // Highlight detected existing PDF text blocks in Edit Text mode
    if (includeSelection && page.pdfTextBlocks && page.pdfTextBlocks.length) {
      for (let bi = 0; bi < page.pdfTextBlocks.length; bi++) {
        const blk = page.pdfTextBlocks[bi];
        if (blk.edited) continue;
        const isHovered = hoveredPdfBlockId === blk.id;
        if (state.tool === 'edit-text' || isHovered) {
          c.save();
          c.strokeStyle = isHovered ? '#2563eb' : 'rgba(59, 130, 246, 0.42)';
          c.fillStyle = isHovered ? 'rgba(59, 130, 246, 0.12)' : 'rgba(59, 130, 246, 0.04)';
          c.lineWidth = (isHovered ? 1.4 : 0.9) / state.zoom;
          c.setLineDash([4 / state.zoom, 3 / state.zoom]);
          c.fillRect(blk.x - 2, blk.y - 1, blk.w + 4, blk.h + 2);
          c.strokeRect(blk.x - 2, blk.y - 1, blk.w + 4, blk.h + 2);
          c.restore();
        }
      }
    }

    // Crop margin preview overlay (editor only)
    if (includeSelection && page.crop && (page.crop.top > 0 || page.crop.right > 0 || page.crop.bottom > 0 || page.crop.left > 0)) {
      const cr = page.crop;
      c.save();
      c.fillStyle = 'rgba(15, 23, 42, 0.45)';
      if (cr.top > 0) c.fillRect(0, 0, size.w, cr.top);
      if (cr.bottom > 0) c.fillRect(0, size.h - cr.bottom, size.w, cr.bottom);
      if (cr.left > 0) c.fillRect(0, cr.top, cr.left, size.h - cr.top - cr.bottom);
      if (cr.right > 0) c.fillRect(size.w - cr.right, cr.top, cr.right, size.h - cr.top - cr.bottom);
      c.strokeStyle = '#3b82f6';
      c.lineWidth = 1.25 / state.zoom;
      c.setLineDash([5 / state.zoom, 4 / state.zoom]);
      c.strokeRect(cr.left, cr.top, size.w - cr.left - cr.right, size.h - cr.top - cr.bottom);
      c.restore();
    }

    // Search highlights (editor only)
    if (includeSelection && searchState.open && searchState.matches.length > 0) {
      for (let mi = 0; mi < searchState.matches.length; mi++) {
        const m = searchState.matches[mi];
        if (m.pageIndex !== state.currentPageIndex) continue;
        const isActive = mi === searchState.activeIndex;
        c.save();
        c.fillStyle = isActive ? 'rgba(249, 115, 22, 0.35)' : 'rgba(250, 204, 21, 0.32)';
        c.strokeStyle = isActive ? '#ea580c' : '#ca8a04';
        c.lineWidth = (isActive ? 2 : 1) / state.zoom;
        c.fillRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4);
        c.strokeRect(m.x - 2, m.y - 2, m.w + 4, m.h + 4);
        c.restore();
      }
    }

    // Selection box & handles
    if (includeSelection && state.selectedId) {
      const sel = page.elements.find(function (e) { return e.id === state.selectedId; });
      if (sel && editingTextId !== sel.id) {
        drawSelectionOverlay(c, sel);
      }
    }

    // Live Smart Alignment & Auto-Margin Snap Guides (while dragging)
    if (includeSelection && activeSnapGuides.length > 0) {
      const invZ = 1 / Math.max(0.25, state.zoom);
      for (let gi = 0; gi < activeSnapGuides.length; gi++) {
        const g = activeSnapGuides[gi];
        const isMargin = g.kind === 'margin';
        const color = isMargin ? '#06b6d4' : '#ec4899';
        c.save();
        c.strokeStyle = color;
        c.lineWidth = 1.15 * invZ;
        if (g.kind === 'margin' || g.kind === 'center') {
          c.setLineDash([4 * invZ, 3 * invZ]);
        }
        c.beginPath();
        if (g.axis === 'x') {
          c.moveTo(g.pos, g.start);
          c.lineTo(g.pos, g.end);
        } else {
          c.moveTo(g.start, g.pos);
          c.lineTo(g.end, g.pos);
        }
        c.stroke();

        if (g.label) {
          c.setLineDash([]);
          const fontSize = Math.max(9, 10 * invZ);
          c.font = '600 ' + fontSize + 'px system-ui, sans-serif';
          const tw = c.measureText(g.label).width;
          const padX = 5 * invZ;
          const padY = 2.5 * invZ;
          const bh = fontSize + padY * 2;
          const bw = tw + padX * 2;
          let bx = g.axis === 'x' ? Math.min(size.w - bw - 4, Math.max(4, g.pos + 5 * invZ)) : 8 * invZ;
          let by = g.axis === 'y' ? Math.min(size.h - bh - 4, Math.max(4, g.pos - bh - 4 * invZ)) : 8 * invZ;
          c.fillStyle = color;
          c.fillRect(bx, by, bw, bh);
          c.fillStyle = '#ffffff';
          c.textBaseline = 'top';
          c.fillText(g.label, bx + padX, by + padY);
        }
        c.restore();
      }
    }

    c.restore();
  }

  function drawElement(c, el) {
    c.save();
    c.globalAlpha = el.opacity != null ? el.opacity : 1;

    if (el.type === 'rect' || el.type === 'redact') {
      if (el.fillEnabled || el.type === 'redact') {
        c.fillStyle = el.fillColor || (el.type === 'redact' ? '#ffffff' : '#e2e8f0');
        c.fillRect(el.x, el.y, el.w, el.h);
      }
      if (el.type === 'rect' && el.strokeWidth > 0) {
        c.strokeStyle = el.strokeColor || '#111827';
        c.lineWidth = el.strokeWidth;
        c.strokeRect(el.x, el.y, el.w, el.h);
      }
    } else if (el.type === 'ellipse') {
      const cx = el.x + el.w / 2;
      const cy = el.y + el.h / 2;
      const rx = Math.abs(el.w / 2);
      const ry = Math.abs(el.h / 2);
      c.beginPath();
      c.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      if (el.fillEnabled) {
        c.fillStyle = el.fillColor || '#e2e8f0';
        c.fill();
      }
      c.strokeStyle = el.strokeColor || '#111827';
      c.lineWidth = el.strokeWidth || 2;
      c.stroke();
    } else if (el.type === 'line' || el.type === 'arrow') {
      c.strokeStyle = el.strokeColor || '#111827';
      c.fillStyle = el.strokeColor || '#111827';
      c.lineWidth = el.strokeWidth || 2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(el.x1, el.y1);
      c.lineTo(el.x2, el.y2);
      c.stroke();
      if (el.type === 'arrow') {
        const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
        const headLen = Math.max(10, (el.strokeWidth || 2) * 3.8);
        c.beginPath();
        c.moveTo(el.x2, el.y2);
        c.lineTo(el.x2 - headLen * Math.cos(angle - Math.PI / 6), el.y2 - headLen * Math.sin(angle - Math.PI / 6));
        c.lineTo(el.x2 - headLen * Math.cos(angle + Math.PI / 6), el.y2 - headLen * Math.sin(angle + Math.PI / 6));
        c.closePath();
        c.fill();
      }
    } else if (el.type === 'pen' || el.type === 'highlight') {
      const pts = el.points || [];
      if (pts.length > 0) {
        c.strokeStyle = el.strokeColor || (el.type === 'highlight' ? '#facc15' : '#111827');
        c.lineWidth = el.strokeWidth || (el.type === 'highlight' ? 16 : 3);
        c.lineCap = 'round';
        c.lineJoin = 'round';
        if (el.type === 'highlight') {
          c.globalCompositeOperation = 'multiply';
        }
        c.beginPath();
        c.moveTo(pts[0].x, pts[0].y);
        for (let j = 1; j < pts.length; j++) {
          c.lineTo(pts[j].x, pts[j].y);
        }
        if (pts.length === 1) {
          c.lineTo(pts[0].x + 0.5, pts[0].y + 0.5);
        }
        c.stroke();
      }
    } else if (el.type === 'text') {
      if (el.origMask) {
        c.save();
        c.globalAlpha = 1;
        c.fillStyle = el.origMask.color || '#ffffff';
        c.fillRect(el.origMask.x - 2, el.origMask.y - 1.5, el.origMask.w + 4, el.origMask.h + 3);
        c.restore();
      }
      if (el.fillEnabled) {
        c.fillStyle = el.fillColor || '#ffffff';
        c.fillRect(el.x, el.y, el.w, el.h);
      }
      const weight = el.bold ? '700 ' : '400 ';
      const style = el.italic ? 'italic ' : '';
      const fs = el.fontSize || 15;
      c.font = style + weight + fs + 'px ' + (el.fontFamily || 'system-ui, sans-serif');
      c.fillStyle = el.color || '#111827';
      c.textBaseline = 'top';
      const lines = wrapText(c, el.text || '', Math.max(40, el.w - 6));
      const lineH = fs * 1.32;
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        let tx = el.x + 3;
        if (el.align === 'center') {
          const tw = c.measureText(line).width;
          tx = el.x + (el.w - tw) / 2;
        } else if (el.align === 'right') {
          const tw = c.measureText(line).width;
          tx = el.x + el.w - tw - 3;
        }
        c.fillText(line, tx, el.y + 3 + li * lineH);
      }
    } else if (el.type === 'image') {
      const img = getCachedImage(el.dataUrl);
      if (img) {
        c.drawImage(img, el.x, el.y, el.w, el.h);
      } else {
        c.strokeStyle = '#94a3b8';
        c.strokeRect(el.x, el.y, el.w, el.h);
      }
    } else if (el.type === 'stamp') {
      const cx = el.x + el.w / 2;
      const cy = el.y + el.h / 2;
      c.translate(cx, cy);
      c.rotate(((el.rotation || -8) * Math.PI) / 180);
      const col = el.color || '#dc2626';
      c.strokeStyle = col;
      c.lineWidth = 2.6;
      c.strokeRect(-el.w / 2, -el.h / 2, el.w, el.h);
      c.lineWidth = 1;
      c.strokeRect(-el.w / 2 + 4, -el.h / 2 + 4, el.w - 8, el.h - 8);
      c.fillStyle = col;
      c.font = '800 ' + Math.max(12, Math.min(22, el.h * 0.44)) + 'px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(el.label || 'STAMP', 0, 1);
    } else if (el.type === 'watermark') {
      const cx = el.x + el.w / 2;
      const cy = el.y + el.h / 2;
      c.translate(cx, cy);
      c.rotate(((el.rotation != null ? el.rotation : -35) * Math.PI) / 180);
      c.fillStyle = el.color || '#dc2626';
      c.font = '700 ' + (el.fontSize || 56) + 'px ' + (el.fontFamily || 'Helvetica, sans-serif');
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(el.text || 'CONFIDENTIAL', 0, 0);
    }

    c.restore();
  }

  function wrapText(c, text, maxWidth) {
    const paragraphs = String(text).split('\n');
    const out = [];
    for (let p = 0; p < paragraphs.length; p++) {
      const words = paragraphs[p].split(' ');
      let line = '';
      for (let w = 0; w < words.length; w++) {
        const test = line ? line + ' ' + words[w] : words[w];
        if (c.measureText(test).width > maxWidth && line) {
          out.push(line);
          line = words[w];
        } else {
          line = test;
        }
      }
      out.push(line);
    }
    return out;
  }

  function getElementBounds(el) {
    if (el.type === 'line' || el.type === 'arrow') {
      const minX = Math.min(el.x1, el.x2);
      const minY = Math.min(el.y1, el.y2);
      return { x: minX - 6, y: minY - 6, w: Math.max(12, Math.abs(el.x2 - el.x1) + 12), h: Math.max(12, Math.abs(el.y2 - el.y1) + 12) };
    }
    if (el.type === 'pen' || el.type === 'highlight') {
      const pts = el.points || [];
      if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
      let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].x < minX) minX = pts[i].x;
        if (pts[i].x > maxX) maxX = pts[i].x;
        if (pts[i].y < minY) minY = pts[i].y;
        if (pts[i].y > maxY) maxY = pts[i].y;
      }
      const pad = Math.max(6, (el.strokeWidth || 4) / 2);
      return { x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
    }
    return { x: el.x, y: el.y, w: el.w, h: el.h };
  }

  function drawSelectionOverlay(c, el) {
    c.save();
    c.strokeStyle = '#3b82f6';
    c.lineWidth = 1.4 / state.zoom;
    c.setLineDash([5 / state.zoom, 3 / state.zoom]);

    if (el.type === 'line' || el.type === 'arrow') {
      c.beginPath();
      c.moveTo(el.x1, el.y1);
      c.lineTo(el.x2, el.y2);
      c.stroke();
      c.setLineDash([]);
      drawHandle(c, el.x1, el.y1);
      drawHandle(c, el.x2, el.y2);
    } else {
      const b = getElementBounds(el);
      c.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      c.setLineDash([]);
      if (el.type !== 'pen' && el.type !== 'highlight') {
        drawHandle(c, b.x - 2, b.y - 2);
        drawHandle(c, b.x + b.w + 2, b.y - 2);
        drawHandle(c, b.x - 2, b.y + b.h + 2);
        drawHandle(c, b.x + b.w + 2, b.y + b.h + 2);
      }
    }
    c.restore();
  }

  function drawHandle(c, x, y) {
    const r = 4.5 / state.zoom;
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#2563eb';
    c.lineWidth = 1.6 / state.zoom;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.strokeRect(x - r, y - r, r * 2, r * 2);
  }

  function renderCanvas() {
    const pg = currentPage();
    if (!pg) return;
    const size = getEffectivePageSize(pg);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.round(size.w * state.zoom);
    const cssH = Math.round(size.h * state.zoom);

    els.canvas.style.width = cssW + 'px';
    els.canvas.style.height = cssH + 'px';
    els.canvas.width = Math.round(cssW * dpr);
    els.canvas.height = Math.round(cssH * dpr);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
    drawPageToContext(ctx, pg, state.zoom * dpr, true, false);

    els.pageIndicator.textContent = 'Page ' + (state.currentPageIndex + 1) + ' / ' + state.pages.length;
    els.pageDimsLabel.textContent = Math.round(size.w) + ' × ' + Math.round(size.h) + ' pt';
    els.selectPageBg.value = pg.bgType === 'image' ? 'blank' : (pg.bgType || 'blank');
    els.zoomReadout.textContent = Math.round(state.zoom * 100) + '%';
  }

  function renderThumbnails() {
    els.pageCountLabel.textContent = String(state.pages.length);
    els.pageList.innerHTML = '';
    state.pages.forEach(function (pg, idx) {
      const card = document.createElement('div');
      card.className = 'page-thumb-card' + (idx === state.currentPageIndex ? ' active' : '');
      card.addEventListener('click', function () {
        closeInlineEditor(true);
        state.currentPageIndex = idx;
        state.selectedId = null;
        renderAll();
      });

      const wrap = document.createElement('div');
      wrap.className = 'thumb-preview-wrap';
      const size = getEffectivePageSize(pg);
      wrap.style.aspectRatio = size.w + ' / ' + size.h;

      const tc = document.createElement('canvas');
      const thumbW = 164;
      const thumbScale = thumbW / size.w;
      tc.width = thumbW;
      tc.height = Math.round(size.h * thumbScale);
      const tctx = tc.getContext('2d');
      drawPageToContext(tctx, pg, thumbScale, false, false);
      wrap.appendChild(tc);

      const meta = document.createElement('div');
      meta.className = 'thumb-meta';
      const numSpan = document.createElement('span');
      numSpan.textContent = 'Page ' + (idx + 1);
      meta.appendChild(numSpan);

      const actions = document.createElement('div');
      actions.className = 'thumb-actions';

      const btnUp = document.createElement('button');
      btnUp.className = 'thumb-action-btn';
      btnUp.title = 'Move Up';
      btnUp.textContent = '↑';
      btnUp.disabled = idx === 0;
      btnUp.addEventListener('click', function (ev) {
        ev.stopPropagation();
        movePage(idx, idx - 1);
      });

      const btnDown = document.createElement('button');
      btnDown.className = 'thumb-action-btn';
      btnDown.title = 'Move Down';
      btnDown.textContent = '↓';
      btnDown.disabled = idx === state.pages.length - 1;
      btnDown.addEventListener('click', function (ev) {
        ev.stopPropagation();
        movePage(idx, idx + 1);
      });

      actions.appendChild(btnUp);
      actions.appendChild(btnDown);
      meta.appendChild(actions);

      card.appendChild(wrap);
      card.appendChild(meta);
      els.pageList.appendChild(card);
    });
  }

  function syncInspector() {
    const sel = getSelectedElement();
    if (sel) {
      els.inspectorTitle.textContent = 'Properties';
      els.selectionBadge.textContent = sel.type.toUpperCase();
      els.selectionActionsSection.style.display = 'flex';
      const col = sel.color || sel.strokeColor || '#111827';
      els.inputColor.value = normalizeHex(col);
      els.chkFillEnabled.checked = !!sel.fillEnabled;
      els.inputFillColor.value = normalizeHex(sel.fillColor || '#ffffff');
      if (sel.fontFamily) ensureFontOptionSelected(sel.fontFamily, sel.fontLabel);
      if (sel.fontSize) {
        els.rangeFontSize.value = sel.fontSize;
        els.fontSizeVal.textContent = sel.fontSize;
      }
      els.btnBold.classList.toggle('btn-active', !!sel.bold);
      els.btnItalic.classList.toggle('btn-active', !!sel.italic);
      els.btnAlignCycle.textContent = cap(sel.align || 'left');
      const sw = sel.strokeWidth || 3;
      els.rangeStrokeWidth.value = sw;
      els.strokeWidthVal.textContent = sw;
      const op = Math.round((sel.opacity != null ? sel.opacity : 1) * 100);
      els.rangeOpacity.value = op;
      els.opacityVal.textContent = op;
    } else {
      els.inspectorTitle.textContent = 'Tool Settings';
      els.selectionBadge.textContent = state.tool.toUpperCase();
      els.selectionActionsSection.style.display = 'none';
      const d = state.toolDefaults;
      els.inputColor.value = normalizeHex(d.color);
      els.chkFillEnabled.checked = d.fillEnabled;
      els.inputFillColor.value = normalizeHex(d.fillColor);
      ensureFontOptionSelected(d.fontFamily);
      els.rangeFontSize.value = d.fontSize;
      els.fontSizeVal.textContent = d.fontSize;
      els.btnBold.classList.toggle('btn-active', d.bold);
      els.btnItalic.classList.toggle('btn-active', d.italic);
      els.btnAlignCycle.textContent = cap(d.align);
      els.rangeStrokeWidth.value = d.strokeWidth;
      els.strokeWidthVal.textContent = d.strokeWidth;
      const op = Math.round(d.opacity * 100);
      els.rangeOpacity.value = op;
      els.opacityVal.textContent = op;
    }
    document.querySelectorAll('#colorSwatches .swatch').forEach(function (sw) {
      sw.classList.toggle('active', sw.dataset.color.toLowerCase() === els.inputColor.value.toLowerCase());
    });

    // Context-aware inspector sections
    const textSec = document.getElementById('textPropsSection');
    const strokeSec = document.getElementById('strokePropsSection');
    const isTextContext = sel
      ? (sel.type === 'text')
      : (state.tool === 'text' || state.tool === 'edit-text' || state.tool === 'select');
    const isStrokeContext = sel
      ? (sel.type !== 'text' && sel.type !== 'image')
      : (state.tool !== 'text' && state.tool !== 'edit-text');
    if (textSec) textSec.classList.toggle('context-hidden', !isTextContext);
    if (strokeSec) strokeSec.classList.toggle('context-hidden', !isStrokeContext && isTextContext);
  }

  function normalizeHex(c) {
    if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    return '#111827';
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function renderAll() {
    renderCanvas();
    renderThumbnails();
    syncInspector();
  }

  /* ==================== INTERACTION ==================== */
  let isPointerDown = false;
  let dragMode = null;
  let resizeCorner = null;
  let startPt = { x: 0, y: 0 };
  let origElSnapshot = null;
  let activeDraftEl = null;
  let editingTextId = null;
  let hoveredPdfBlockId = null;

  function hitTestPdfTextBlock(pt) {
    const pg = currentPage();
    if (!pg || !pg.pdfTextBlocks || !pg.pdfTextBlocks.length) return null;
    for (let i = pg.pdfTextBlocks.length - 1; i >= 0; i--) {
      const b = pg.pdfTextBlocks[i];
      if (b.edited) continue;
      if (pt.x >= b.x - 3 && pt.x <= b.x + b.w + 3 && pt.y >= b.y - 3 && pt.y <= b.y + b.h + 3) {
        return b;
      }
    }
    return null;
  }

  function editExistingPdfBlock(blk) {
    const pg = currentPage();
    if (!pg || !blk) return;
    blk.edited = true;
    const el = {
      id: nextId('el'),
      type: 'text',
      x: blk.x,
      y: blk.y,
      w: Math.max(60, blk.w + 18),
      h: Math.max(20, blk.h + 4),
      text: blk.text,
      fontSize: Math.round(blk.fontSize),
      fontFamily: blk.fontFamily || 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      fontLabel: blk.fontLabel || null,
      color: blk.color || '#111827',
      bold: !!blk.bold,
      italic: !!blk.italic,
      align: 'left',
      fillEnabled: false,
      fillColor: blk.maskColor || '#ffffff',
      opacity: 1,
      origMask: {
        x: blk.x,
        y: blk.y,
        w: blk.w,
        h: blk.h,
        color: blk.maskColor || '#ffffff'
      },
      sourceBlockId: blk.id
    };
    pg.elements.push(el);
    state.selectedId = el.id;
    hoveredPdfBlockId = null;
    openInlineEditor(el);
  }

  function getCanvasPoint(ev) {
    const rect = els.canvas.getBoundingClientRect();
    let x = (ev.clientX - rect.left) / state.zoom;
    let y = (ev.clientY - rect.top) / state.zoom;
    if (state.showGrid && state.tool !== 'pen' && state.tool !== 'highlight') {
      x = Math.round(x / 10) * 10;
      y = Math.round(y / 10) * 10;
    }
    return { x: x, y: y };
  }

  function hitTestHandle(el, pt) {
    const tol = 9 / state.zoom;
    if (el.type === 'line' || el.type === 'arrow') {
      if (Math.hypot(pt.x - el.x1, pt.y - el.y1) <= tol) return 'endpoint1';
      if (Math.hypot(pt.x - el.x2, pt.y - el.y2) <= tol) return 'endpoint2';
      return null;
    }
    if (el.type === 'pen' || el.type === 'highlight') return null;
    const b = getElementBounds(el);
    const corners = [
      { name: 'nw', x: b.x - 2, y: b.y - 2 },
      { name: 'ne', x: b.x + b.w + 2, y: b.y - 2 },
      { name: 'sw', x: b.x - 2, y: b.y + b.h + 2 },
      { name: 'se', x: b.x + b.w + 2, y: b.y + b.h + 2 }
    ];
    for (let i = 0; i < corners.length; i++) {
      if (Math.hypot(pt.x - corners[i].x, pt.y - corners[i].y) <= tol) return corners[i].name;
    }
    return null;
  }

  function hitTestElements(pt) {
    const pg = currentPage();
    if (!pg) return null;
    for (let i = pg.elements.length - 1; i >= 0; i--) {
      const el = pg.elements[i];
      if (el.type === 'watermark') continue;
      const b = getElementBounds(el);
      if (pt.x >= b.x - 4 && pt.x <= b.x + b.w + 4 && pt.y >= b.y - 4 && pt.y <= b.y + b.h + 4) {
        return el;
      }
    }
    return null;
  }

  els.canvas.addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0) return;
    closeInlineEditor(true);
    const pg = currentPage();
    if (!pg) return;
    const pt = getCanvasPoint(ev);
    startPt = pt;
    isPointerDown = true;
    els.canvas.setPointerCapture(ev.pointerId);

    if (state.tool === 'edit-text') {
      const hitEl = hitTestElements(pt);
      if (hitEl && hitEl.type === 'text') {
        state.selectedId = hitEl.id;
        isPointerDown = false;
        openInlineEditor(hitEl);
        return;
      }
      const pdfBlk = hitTestPdfTextBlock(pt);
      if (pdfBlk) {
        isPointerDown = false;
        editExistingPdfBlock(pdfBlk);
        return;
      }
      state.selectedId = null;
      isPointerDown = false;
      renderCanvas();
      syncInspector();
      return;
    }

    if (state.tool === 'select') {
      const curSel = getSelectedElement();
      if (curSel) {
        const h = hitTestHandle(curSel, pt);
        if (h) {
          dragMode = (h === 'endpoint1' || h === 'endpoint2') ? h : 'resize';
          resizeCorner = h;
          origElSnapshot = JSON.parse(JSON.stringify(curSel));
          return;
        }
      }
      const hit = hitTestElements(pt);
      if (hit) {
        state.selectedId = hit.id;
        dragMode = 'move';
        origElSnapshot = JSON.parse(JSON.stringify(hit));
        renderCanvas();
        syncInspector();
      } else {
        state.selectedId = null;
        dragMode = null;
        renderCanvas();
        syncInspector();
      }
      return;
    }

    if (state.tool === 'text') {
      const d = state.toolDefaults;
      const newText = {
        id: nextId('el'),
        type: 'text',
        x: pt.x,
        y: pt.y - 10,
        w: 220,
        h: 34,
        text: '',
        fontSize: d.fontSize,
        fontFamily: d.fontFamily,
        color: d.color,
        bold: d.bold,
        italic: d.italic,
        align: d.align,
        fillEnabled: d.fillEnabled,
        fillColor: d.fillColor,
        opacity: d.opacity
      };
      pg.elements.push(newText);
      state.selectedId = newText.id;
      isPointerDown = false;
      setTool('select');
      openInlineEditor(newText);
      return;
    }

    if (state.tool === 'check' || state.tool === 'cross') {
      const isCheck = state.tool === 'check';
      const mark = {
        id: nextId('el'),
        type: 'text',
        x: pt.x - 12,
        y: pt.y - 14,
        w: 32,
        h: 30,
        text: isCheck ? '✓' : '✕',
        fontSize: 22,
        fontFamily: 'system-ui, sans-serif',
        color: isCheck ? '#059669' : '#dc2626',
        bold: true,
        italic: false,
        align: 'center',
        fillEnabled: false,
        fillColor: '#ffffff',
        opacity: 1
      };
      pg.elements.push(mark);
      state.selectedId = mark.id;
      isPointerDown = false;
      pushHistory();
      renderAll();
      return;
    }

    dragMode = 'draw';
    const d = state.toolDefaults;
    if (state.tool === 'pen' || state.tool === 'highlight') {
      const isHl = state.tool === 'highlight';
      activeDraftEl = {
        id: nextId('el'),
        type: state.tool,
        points: [{ x: pt.x, y: pt.y }],
        strokeColor: isHl ? (d.color === '#111827' ? '#facc15' : d.color) : d.color,
        strokeWidth: isHl ? Math.max(14, d.strokeWidth * 3) : d.strokeWidth,
        opacity: isHl ? 0.42 : d.opacity
      };
    } else if (state.tool === 'rect' || state.tool === 'ellipse' || state.tool === 'redact') {
      const isRed = state.tool === 'redact';
      activeDraftEl = {
        id: nextId('el'),
        type: state.tool,
        x: pt.x,
        y: pt.y,
        w: 2,
        h: 2,
        strokeColor: d.color,
        fillColor: isRed ? '#ffffff' : d.fillColor,
        fillEnabled: isRed ? true : d.fillEnabled,
        strokeWidth: isRed ? 0 : d.strokeWidth,
        opacity: isRed ? 1 : d.opacity
      };
    } else if (state.tool === 'line' || state.tool === 'arrow') {
      activeDraftEl = {
        id: nextId('el'),
        type: state.tool,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        strokeColor: d.color,
        strokeWidth: d.strokeWidth,
        opacity: d.opacity
      };
    }
    renderCanvas();
  });

  els.canvas.addEventListener('pointermove', function (ev) {
    if (!isPointerDown) {
      if (state.tool === 'edit-text' || state.tool === 'select') {
        const ptHover = getCanvasPoint(ev);
        const blk = hitTestPdfTextBlock(ptHover);
        const newId = blk ? blk.id : null;
        if (newId !== hoveredPdfBlockId) {
          hoveredPdfBlockId = newId;
          els.canvas.style.cursor = newId ? 'text' : (state.tool === 'edit-text' ? 'text' : 'default');
          renderCanvas();
        }
      }
      return;
    }
    const pt = getCanvasPoint(ev);
    const dx = pt.x - startPt.x;
    const dy = pt.y - startPt.y;

    if (dragMode === 'move' && origElSnapshot) {
      const sel = getSelectedElement();
      if (!sel) return;
      let moveDx = dx;
      let moveDy = dy;
      activeSnapGuides = [];

      if (state.snapGuides && !ev.altKey && window.PDFStudioProTools) {
        const pg = currentPage();
        const origBounds = getElementBounds(origElSnapshot);
        const tentative = {
          x: origBounds.x + moveDx,
          y: origBounds.y + moveDy,
          w: origBounds.w,
          h: origBounds.h
        };
        const others = [];
        if (pg && pg.elements) {
          for (let oi = 0; oi < pg.elements.length; oi++) {
            const other = pg.elements[oi];
            if (!other || other.id === sel.id || other.type === 'watermark') continue;
            others.push(getElementBounds(other));
          }
        }
        if (pg && pg.pdfTextBlocks) {
          for (let bi = 0; bi < pg.pdfTextBlocks.length; bi++) {
            const blk = pg.pdfTextBlocks[bi];
            if (!blk || blk.edited) continue;
            others.push({ x: blk.x, y: blk.y, w: blk.w, h: blk.h });
          }
        }
        const snapTol = 5 / Math.max(0.5, state.zoom);
        const snap = window.PDFStudioProTools.computeSmartGuides(
          tentative,
          getEffectivePageSize(pg),
          others,
          snapTol
        );
        moveDx += snap.dx;
        moveDy += snap.dy;
        activeSnapGuides = snap.guides;
      }

      if (sel.type === 'line' || sel.type === 'arrow') {
        sel.x1 = origElSnapshot.x1 + moveDx;
        sel.y1 = origElSnapshot.y1 + moveDy;
        sel.x2 = origElSnapshot.x2 + moveDx;
        sel.y2 = origElSnapshot.y2 + moveDy;
      } else if (sel.type === 'pen' || sel.type === 'highlight') {
        sel.points = origElSnapshot.points.map(function (p) { return { x: p.x + moveDx, y: p.y + moveDy }; });
      } else {
        sel.x = origElSnapshot.x + moveDx;
        sel.y = origElSnapshot.y + moveDy;
      }
      renderCanvas();
    } else if (dragMode === 'resize' && origElSnapshot) {
      const sel = getSelectedElement();
      if (!sel) return;
      let nx = origElSnapshot.x, ny = origElSnapshot.y, nw = origElSnapshot.w, nh = origElSnapshot.h;
      if (resizeCorner === 'se') { nw += dx; nh += dy; }
      else if (resizeCorner === 'sw') { nx += dx; nw -= dx; nh += dy; }
      else if (resizeCorner === 'ne') { ny += dy; nw += dx; nh -= dy; }
      else if (resizeCorner === 'nw') { nx += dx; ny += dy; nw -= dx; nh -= dy; }
      if (nw > 16) { sel.x = nx; sel.w = nw; }
      if (nh > 14) { sel.y = ny; sel.h = nh; }
      renderCanvas();
    } else if ((dragMode === 'endpoint1' || dragMode === 'endpoint2') && origElSnapshot) {
      const sel = getSelectedElement();
      if (!sel) return;
      if (dragMode === 'endpoint1') { sel.x1 = pt.x; sel.y1 = pt.y; }
      else { sel.x2 = pt.x; sel.y2 = pt.y; }
      renderCanvas();
    } else if (dragMode === 'draw' && activeDraftEl) {
      if (activeDraftEl.type === 'pen' || activeDraftEl.type === 'highlight') {
        const last = activeDraftEl.points[activeDraftEl.points.length - 1];
        if (Math.hypot(pt.x - last.x, pt.y - last.y) > 1.8) {
          activeDraftEl.points.push({ x: pt.x, y: pt.y });
        }
      } else if (activeDraftEl.type === 'line' || activeDraftEl.type === 'arrow') {
        activeDraftEl.x2 = pt.x;
        activeDraftEl.y2 = pt.y;
      } else {
        activeDraftEl.x = Math.min(startPt.x, pt.x);
        activeDraftEl.y = Math.min(startPt.y, pt.y);
        activeDraftEl.w = Math.max(4, Math.abs(pt.x - startPt.x));
        activeDraftEl.h = Math.max(4, Math.abs(pt.y - startPt.y));
      }
      renderCanvas();
    }
  });

  els.canvas.addEventListener('pointerup', function () {
    if (!isPointerDown) return;
    isPointerDown = false;
    const pg = currentPage();
    if (dragMode === 'draw' && activeDraftEl && pg) {
      const valid = (activeDraftEl.type === 'pen' || activeDraftEl.type === 'highlight')
        ? activeDraftEl.points.length >= 1
        : (activeDraftEl.type === 'line' || activeDraftEl.type === 'arrow')
          ? Math.hypot(activeDraftEl.x2 - activeDraftEl.x1, activeDraftEl.y2 - activeDraftEl.y1) > 4
          : (activeDraftEl.w > 4 && activeDraftEl.h > 4);
      if (valid) {
        pg.elements.push(activeDraftEl);
        state.selectedId = activeDraftEl.id;
        pushHistory();
      }
      activeDraftEl = null;
      renderAll();
    } else if ((dragMode === 'move' || dragMode === 'resize' || dragMode === 'endpoint1' || dragMode === 'endpoint2') && origElSnapshot) {
      if (activeSnapGuides.length > 0) {
        activeSnapGuides = [];
        renderCanvas();
      }
      pushHistory();
      renderThumbnails();
    }
    activeSnapGuides = [];
    dragMode = null;
    origElSnapshot = null;
  });

  els.canvas.addEventListener('dblclick', function (ev) {
    const pt = getCanvasPoint(ev);
    const hit = hitTestElements(pt);
    if (hit && hit.type === 'text') {
      state.selectedId = hit.id;
      openInlineEditor(hit);
      return;
    }
    const pdfBlk = hitTestPdfTextBlock(pt);
    if (pdfBlk) {
      editExistingPdfBlock(pdfBlk);
    }
  });

  function openInlineEditor(el) {
    editingTextId = el.id;
    const ed = els.inlineTextEditor;
    ed.style.display = 'block';
    ed.style.left = Math.round(el.x * state.zoom) + 'px';
    ed.style.top = Math.round(el.y * state.zoom) + 'px';
    ed.style.width = Math.max(120, Math.round(el.w * state.zoom)) + 'px';
    ed.style.minHeight = Math.max(32, Math.round(el.h * state.zoom)) + 'px';
    ed.style.fontSize = Math.round((el.fontSize || 15) * state.zoom) + 'px';
    ed.style.fontFamily = el.fontFamily || 'system-ui, sans-serif';
    ed.style.fontWeight = el.bold ? '700' : '400';
    ed.style.fontStyle = el.italic ? 'italic' : 'normal';
    ed.style.textAlign = el.align || 'left';
    ed.style.color = el.color || '#111827';
    ed.value = el.text || '';
    renderCanvas();
    ed.focus();
    ed.select();
  }

  function closeInlineEditor(save) {
    if (!editingTextId) return;
    const pg = currentPage();
    const ed = els.inlineTextEditor;
    const el = pg ? pg.elements.find(function (e) { return e.id === editingTextId; }) : null;
    if (el && save) {
      const val = ed.value;
      if (!val.trim()) {
        if (el.origMask) {
          el.text = '';
        } else {
          pg.elements = pg.elements.filter(function (e) { return e.id !== el.id; });
          state.selectedId = null;
        }
      } else {
        el.text = val;
        el.w = Math.max(40, Math.round(ed.offsetWidth / state.zoom));
        el.h = Math.max(24, Math.round(ed.offsetHeight / state.zoom));
      }
      pushHistory();
    }
    editingTextId = null;
    ed.style.display = 'none';
    renderAll();
  }

  els.inlineTextEditor.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeInlineEditor(true);
  });

  /* ==================== TOOL & INSPECTOR WIRING ==================== */
  const TOOL_HINTS = {
    select: 'Select & move elements, or press E to edit PDF text',
    'edit-text': 'Click any highlighted PDF text to edit while preserving its original font',
    text: 'Click anywhere on the page to place a new vector text box',
    pen: 'Click and drag to draw freehand ink strokes',
    highlight: 'Click and drag to highlight text on the page',
    redact: 'Draw a redaction box — permanently strips underlying text on Export PDF',
    rect: 'Click and drag to draw a rectangle',
    ellipse: 'Click and drag to draw a circle or ellipse',
    arrow: 'Click and drag to place a directional arrow',
    check: 'Click anywhere to stamp a checkmark',
    cross: 'Click anywhere to stamp an X mark'
  };

  function setTool(toolName) {
    state.tool = toolName;
    document.querySelectorAll('.tool-btn[data-tool]').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.tool === toolName);
    });
    els.canvas.style.cursor = toolName === 'select' ? 'default' : ((toolName === 'text' || toolName === 'edit-text') ? 'text' : 'crosshair');
    const hintEl = document.getElementById('toolHintLabel');
    if (hintEl && TOOL_HINTS[toolName]) hintEl.textContent = TOOL_HINTS[toolName];
    renderCanvas();
    syncInspector();
  }

  document.querySelectorAll('.tool-btn[data-tool]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      closeInlineEditor(true);
      setTool(btn.dataset.tool);
    });
  });

  function applyPropToSelectedOrDefault(updater) {
    const sel = getSelectedElement();
    if (sel) {
      updater(sel, true);
      pushHistory();
      renderAll();
    } else {
      updater(state.toolDefaults, false);
      syncInspector();
    }
  }

  els.inputColor.addEventListener('input', function () {
    const val = els.inputColor.value;
    applyPropToSelectedOrDefault(function (target, isEl) {
      if (isEl) {
        if (target.type === 'text' || target.type === 'stamp') target.color = val;
        else target.strokeColor = val;
      } else {
        target.color = val;
      }
    });
  });

  document.querySelectorAll('#colorSwatches .swatch').forEach(function (sw) {
    sw.addEventListener('click', function () {
      els.inputColor.value = sw.dataset.color;
      els.inputColor.dispatchEvent(new Event('input'));
    });
  });

  els.chkFillEnabled.addEventListener('change', function () {
    const checked = els.chkFillEnabled.checked;
    applyPropToSelectedOrDefault(function (target) { target.fillEnabled = checked; });
  });

  els.inputFillColor.addEventListener('input', function () {
    const val = els.inputFillColor.value;
    applyPropToSelectedOrDefault(function (target) { target.fillColor = val; });
  });

  els.selectFontFamily.addEventListener('change', function () {
    const val = els.selectFontFamily.value;
    const selectedOpt = els.selectFontFamily.options[els.selectFontFamily.selectedIndex];
    const lbl = selectedOpt ? selectedOpt.textContent : null;
    applyPropToSelectedOrDefault(function (target) {
      target.fontFamily = val;
      if (lbl) target.fontLabel = lbl;
    });
  });

  els.rangeFontSize.addEventListener('input', function () {
    const val = Number(els.rangeFontSize.value);
    els.fontSizeVal.textContent = val;
    applyPropToSelectedOrDefault(function (target) { target.fontSize = val; });
  });

  els.btnBold.addEventListener('click', function () {
    applyPropToSelectedOrDefault(function (target) { target.bold = !target.bold; });
  });

  els.btnItalic.addEventListener('click', function () {
    applyPropToSelectedOrDefault(function (target) { target.italic = !target.italic; });
  });

  els.btnAlignCycle.addEventListener('click', function () {
    const order = ['left', 'center', 'right'];
    applyPropToSelectedOrDefault(function (target) {
      const cur = target.align || 'left';
      target.align = order[(order.indexOf(cur) + 1) % order.length];
    });
  });

  els.rangeStrokeWidth.addEventListener('input', function () {
    const val = Number(els.rangeStrokeWidth.value);
    els.strokeWidthVal.textContent = val;
    applyPropToSelectedOrDefault(function (target) { target.strokeWidth = val; });
  });

  els.rangeOpacity.addEventListener('input', function () {
    const val = Number(els.rangeOpacity.value) / 100;
    els.opacityVal.textContent = Math.round(val * 100);
    applyPropToSelectedOrDefault(function (target) { target.opacity = val; });
  });

  document.getElementById('btnBringFront').addEventListener('click', function () {
    const pg = currentPage();
    if (!pg || !state.selectedId) return;
    const idx = pg.elements.findIndex(function (e) { return e.id === state.selectedId; });
    if (idx >= 0 && idx < pg.elements.length - 1) {
      const item = pg.elements.splice(idx, 1)[0];
      pg.elements.push(item);
      pushHistory();
      renderAll();
    }
  });

  document.getElementById('btnSendBack').addEventListener('click', function () {
    const pg = currentPage();
    if (!pg || !state.selectedId) return;
    const idx = pg.elements.findIndex(function (e) { return e.id === state.selectedId; });
    if (idx > 0) {
      const item = pg.elements.splice(idx, 1)[0];
      pg.elements.unshift(item);
      pushHistory();
      renderAll();
    }
  });

  document.getElementById('btnDuplicateEl').addEventListener('click', duplicateSelected);
  document.getElementById('btnDeleteEl').addEventListener('click', deleteSelected);

  function duplicateSelected() {
    const pg = currentPage();
    const sel = getSelectedElement();
    if (!pg || !sel) return;
    const copy = JSON.parse(JSON.stringify(sel));
    copy.id = nextId('el');
    if (copy.type === 'line' || copy.type === 'arrow') {
      copy.x1 += 18; copy.y1 += 18; copy.x2 += 18; copy.y2 += 18;
    } else if (copy.type === 'pen' || copy.type === 'highlight') {
      copy.points = copy.points.map(function (p) { return { x: p.x + 18, y: p.y + 18 }; });
    } else {
      copy.x += 18; copy.y += 18;
    }
    pg.elements.push(copy);
    state.selectedId = copy.id;
    pushHistory();
    renderAll();
  }

  function deleteSelected() {
    const pg = currentPage();
    if (!pg || !state.selectedId) return;
    const target = pg.elements.find(function (e) { return e.id === state.selectedId; });
    if (target && target.sourceBlockId && pg.pdfTextBlocks) {
      const blk = pg.pdfTextBlocks.find(function (b) { return b.id === target.sourceBlockId; });
      if (blk) blk.edited = false;
    }
    pg.elements = pg.elements.filter(function (e) { return e.id !== state.selectedId; });
    state.selectedId = null;
    pushHistory();
    renderAll();
  }

  document.querySelectorAll('.stamp-chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      const pg = currentPage();
      if (!pg) return;
      const size = getEffectivePageSize(pg);
      const stamp = {
        id: nextId('el'),
        type: 'stamp',
        x: Math.round(size.w / 2 - 80),
        y: Math.round(size.h / 2 - 22),
        w: 160,
        h: 44,
        label: chip.dataset.stamp,
        color: chip.dataset.color,
        rotation: -8,
        opacity: 0.9
      };
      pg.elements.push(stamp);
      state.selectedId = stamp.id;
      setTool('select');
      pushHistory();
      renderAll();
      showToast('Added "' + stamp.label + '" stamp', 'success');
    });
  });

  /* ==================== PAGE OPERATIONS ==================== */
  function movePage(fromIdx, toIdx) {
    if (toIdx < 0 || toIdx >= state.pages.length) return;
    const moved = state.pages.splice(fromIdx, 1)[0];
    state.pages.splice(toIdx, 0, moved);
    state.currentPageIndex = toIdx;
    pushHistory();
    renderAll();
  }

  els.selectPageBg.addEventListener('change', function () {
    const pg = currentPage();
    if (!pg) return;
    pg.bgType = els.selectPageBg.value;
    pushHistory();
    renderAll();
  });

  document.getElementById('btnRotatePage').addEventListener('click', function () {
    const pg = currentPage();
    if (!pg) return;
    pg.rotation = ((pg.rotation || 0) + 90) % 360;
    pushHistory();
    renderAll();
    showToast('Rotated page 90° clockwise');
  });

  document.getElementById('btnDuplicatePage').addEventListener('click', function () {
    const pg = currentPage();
    if (!pg) return;
    const copy = JSON.parse(JSON.stringify(pg));
    copy.id = nextId('pg');
    copy.elements.forEach(function (e) { e.id = nextId('el'); });
    state.pages.splice(state.currentPageIndex + 1, 0, copy);
    state.currentPageIndex += 1;
    state.selectedId = null;
    pushHistory();
    renderAll();
    showToast('Duplicated current page', 'success');
  });

  document.getElementById('btnDeletePage').addEventListener('click', function () {
    if (state.pages.length <= 1) {
      showToast('Document must have at least one page', 'error');
      return;
    }
    state.pages.splice(state.currentPageIndex, 1);
    state.currentPageIndex = Math.max(0, state.currentPageIndex - 1);
    state.selectedId = null;
    pushHistory();
    renderAll();
    showToast('Page deleted');
  });

  document.getElementById('btnPrevPage').addEventListener('click', function () {
    if (state.currentPageIndex > 0) {
      closeInlineEditor(true);
      state.currentPageIndex--;
      state.selectedId = null;
      renderAll();
    }
  });

  document.getElementById('btnNextPage').addEventListener('click', function () {
    if (state.currentPageIndex < state.pages.length - 1) {
      closeInlineEditor(true);
      state.currentPageIndex++;
      state.selectedId = null;
      renderAll();
    }
  });

  function setZoom(z) {
    state.zoom = Math.max(0.4, Math.min(2.2, Math.round(z * 100) / 100));
    closeInlineEditor(true);
    renderCanvas();
  }
  function fitZoom() {
    const pg = currentPage();
    if (!pg) return;
    const size = getEffectivePageSize(pg);
    const availW = Math.max(280, els.canvasStage.clientWidth - 48);
    const availH = Math.max(300, els.canvasStage.clientHeight - 96);
    setZoom(Math.min(1.2, availW / size.w, availH / size.h));
  }
  document.getElementById('btnZoomOut').addEventListener('click', function () { setZoom(state.zoom - 0.15); });
  document.getElementById('btnZoomIn').addEventListener('click', function () { setZoom(state.zoom + 0.15); });
  document.getElementById('btnZoomFit').addEventListener('click', fitZoom);

  els.btnToggleGrid.addEventListener('click', function () {
    state.showGrid = !state.showGrid;
    els.btnToggleGrid.classList.toggle('btn-active', state.showGrid);
    renderCanvas();
  });

  els.btnUndo.addEventListener('click', undo);
  els.btnRedo.addEventListener('click', redo);

  document.getElementById('btnTheme').addEventListener('click', function () {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.body.classList.toggle('theme-light', state.theme === 'light');
    savePrefs();
  });

  document.getElementById('btnTogglePages').addEventListener('click', function () {
    if (window.innerWidth > 960) {
      els.sidebarLeft.classList.toggle('collapsed');
      setTimeout(renderCanvas, 30);
    } else {
      els.sidebarLeft.classList.toggle('open');
      els.sidebarRight.classList.remove('open');
    }
  });

  document.getElementById('btnToggleInspector').addEventListener('click', function () {
    if (window.innerWidth > 960) {
      els.sidebarRight.classList.toggle('collapsed');
      setTimeout(renderCanvas, 30);
    } else {
      els.sidebarRight.classList.toggle('open');
      els.sidebarLeft.classList.remove('open');
    }
  });

  els.docTitleInput.addEventListener('change', function () {
    const clean = els.docTitleInput.value.trim().replace(/[^\w\-. ]+/g, '_') || 'Document';
    state.docTitle = clean;
    els.docTitleInput.value = clean;
  });

  /* ==================== NEW PAGE MODAL ==================== */
  document.getElementById('btnAddPageModal').addEventListener('click', function () {
    els.newPageModal.classList.add('open');
  });
  function closeNewPageModal() { els.newPageModal.classList.remove('open'); }
  document.getElementById('btnCloseNewPage').addEventListener('click', closeNewPageModal);
  document.getElementById('btnCancelNewPage').addEventListener('click', closeNewPageModal);
  document.getElementById('btnConfirmNewPage').addEventListener('click', function () {
    const dims = els.newPageSize.value.split('x').map(Number);
    const pg = {
      id: nextId('pg'),
      width: dims[0] || 612,
      height: dims[1] || 792,
      rotation: 0,
      bgType: els.newPageTemplate.value,
      bgColor: '#ffffff',
      bgImageDataUrl: null,
      sourcePdfId: null,
      sourcePageIndex: null,
      elements: []
    };
    state.pages.splice(state.currentPageIndex + 1, 0, pg);
    state.currentPageIndex += 1;
    state.selectedId = null;
    closeNewPageModal();
    pushHistory();
    renderAll();
    showToast('Added new page', 'success');
  });

  /* ==================== SIGNATURE MODAL ==================== */
  let sigMode = 'draw';
  let sigColor = '#111827';
  let sigDrawing = false;
  let sigHasInk = false;
  const sigCtx = els.sigCanvas.getContext('2d');

  function initSigPad() {
    const rect = els.sigCanvas.parentElement.getBoundingClientRect();
    els.sigCanvas.width = Math.max(360, Math.round(rect.width * 2));
    els.sigCanvas.height = Math.max(170, Math.round(rect.height * 2));
    sigCtx.setTransform(2, 0, 0, 2, 0, 0);
    sigCtx.clearRect(0, 0, rect.width, rect.height);
    sigHasInk = false;
  }

  function renderSavedSigs() {
    if (!state.savedSignatures.length) {
      els.savedSigsWrap.style.display = 'none';
      return;
    }
    els.savedSigsWrap.style.display = 'block';
    els.savedSigList.innerHTML = '';
    state.savedSignatures.forEach(function (sig) {
      const item = document.createElement('button');
      item.className = 'saved-sig-item';
      const img = document.createElement('img');
      img.src = sig.dataUrl;
      img.alt = 'Saved signature';
      item.appendChild(img);
      item.addEventListener('click', function () {
        placeImageOnPage(sig.dataUrl, 190, 68);
        els.sigModal.classList.remove('open');
      });
      els.savedSigList.appendChild(item);
    });
  }

  document.getElementById('btnOpenSigModal').addEventListener('click', function () {
    els.sigModal.classList.add('open');
    setTimeout(initSigPad, 20);
    renderSavedSigs();
  });

  function closeSigModal() { els.sigModal.classList.remove('open'); }
  document.getElementById('btnCloseSigModal').addEventListener('click', closeSigModal);
  document.getElementById('btnCancelSig').addEventListener('click', closeSigModal);

  const sigCertPanel = document.getElementById('sigCertPanel');
  const certSigPreview = document.getElementById('certSigPreview');
  const inputCertName = document.getElementById('inputCertName');
  const inputCertOrg = document.getElementById('inputCertOrg');
  const inputCertReason = document.getElementById('inputCertReason');

  function updateCertPreview() {
    if (!certSigPreview) return;
    const name = (inputCertName && inputCertName.value.trim()) || 'Authorized Signer';
    const org = (inputCertOrg && inputCertOrg.value.trim()) || 'PDF Studio Desktop';
    const reason = (inputCertReason && inputCertReason.value.trim()) || 'Approved';
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const fp = window.PDFStudioSecurity
      ? window.PDFStudioSecurity.computeShortFingerprint(state.docTitle + '|' + state.pages.length + '|' + name)
      : 'VERIFIED-LOCAL';
    certSigPreview.innerHTML =
      '<div style="font-weight:700;color:#1d4ed8;">✓ Digitally Signed by ' + name.replace(/</g, '&lt;') + '</div>' +
      '<div>' + org.replace(/</g, '&lt;') + ' — ' + reason.replace(/</g, '&lt;') + '</div>' +
      '<div style="font-family:monospace;font-size:10px;color:#475569;margin-top:2px;">Date: ' + nowStr + ' | ID: ' + fp + '</div>';
  }
  [inputCertName, inputCertOrg, inputCertReason].forEach(function (inp) {
    if (inp) inp.addEventListener('input', updateCertPreview);
  });

  function setSigTab(mode) {
    sigMode = mode;
    document.getElementById('tabSigDraw').classList.toggle('btn-active', mode === 'draw');
    document.getElementById('tabSigType').classList.toggle('btn-active', mode === 'type');
    document.getElementById('tabSigCert').classList.toggle('btn-active', mode === 'cert');
    els.sigDrawPanel.style.display = mode === 'draw' ? 'block' : 'none';
    els.sigTypePanel.style.display = mode === 'type' ? 'block' : 'none';
    if (sigCertPanel) sigCertPanel.style.display = mode === 'cert' ? 'block' : 'none';
    if (mode === 'cert') updateCertPreview();
  }

  document.getElementById('tabSigDraw').addEventListener('click', function () { setSigTab('draw'); });
  document.getElementById('tabSigType').addEventListener('click', function () { setSigTab('type'); });
  document.getElementById('tabSigCert').addEventListener('click', function () { setSigTab('cert'); });

  document.querySelectorAll('[data-sigcolor]').forEach(function (sw) {
    sw.addEventListener('click', function () {
      sigColor = sw.dataset.sigcolor;
      document.querySelectorAll('[data-sigcolor]').forEach(function (s) { s.classList.remove('active'); });
      sw.classList.add('active');
      els.typedSigPreview.style.color = sigColor;
    });
  });

  els.inputTypedSig.addEventListener('input', function () {
    els.typedSigPreview.textContent = els.inputTypedSig.value || 'Signature';
  });

  document.getElementById('btnClearSig').addEventListener('click', initSigPad);

  els.sigCanvas.addEventListener('pointerdown', function (ev) {
    sigDrawing = true;
    sigHasInk = true;
    const r = els.sigCanvas.getBoundingClientRect();
    sigCtx.strokeStyle = sigColor;
    sigCtx.lineWidth = 2.6;
    sigCtx.lineCap = 'round';
    sigCtx.lineJoin = 'round';
    sigCtx.beginPath();
    sigCtx.moveTo(ev.clientX - r.left, ev.clientY - r.top);
  });

  els.sigCanvas.addEventListener('pointermove', function (ev) {
    if (!sigDrawing) return;
    const r = els.sigCanvas.getBoundingClientRect();
    sigCtx.lineTo(ev.clientX - r.left, ev.clientY - r.top);
    sigCtx.stroke();
  });

  els.sigCanvas.addEventListener('pointerup', function () { sigDrawing = false; });
  els.sigCanvas.addEventListener('pointerleave', function () { sigDrawing = false; });

  document.getElementById('btnInsertSig').addEventListener('click', function () {
    let dataUrl = null;
    if (sigMode === 'draw') {
      if (!sigHasInk) {
        showToast('Draw a signature first, or switch to Type Signature', 'error');
        return;
      }
      dataUrl = els.sigCanvas.toDataURL('image/png');
    } else if (sigMode === 'cert') {
      const name = (inputCertName && inputCertName.value.trim()) || 'Authorized Signer';
      const org = (inputCertOrg && inputCertOrg.value.trim()) || 'PDF Studio Desktop';
      const reason = (inputCertReason && inputCertReason.value.trim()) || 'Approved';
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      const fp = window.PDFStudioSecurity
        ? window.PDFStudioSecurity.computeShortFingerprint(state.docTitle + '|' + state.pages.length + '|' + name)
        : 'VERIFIED-LOCAL';
      const c = document.createElement('canvas');
      c.width = 620;
      c.height = 180;
      const sc = c.getContext('2d');
      sc.fillStyle = '#f8fafc';
      sc.fillRect(2, 2, 616, 176);
      sc.strokeStyle = '#2563eb';
      sc.lineWidth = 4;
      sc.strokeRect(4, 4, 612, 172);
      sc.fillStyle = '#1d4ed8';
      sc.font = '700 28px "Segoe UI", Arial, sans-serif';
      sc.fillText('✓ Digitally Signed by ' + name, 24, 52);
      sc.fillStyle = '#0f172a';
      sc.font = '500 20px "Segoe UI", Arial, sans-serif';
      sc.fillText(org + ' — ' + reason, 24, 96);
      sc.fillStyle = '#475569';
      sc.font = '16px Consolas, monospace';
      sc.fillText('Date: ' + nowStr + '   |   Fingerprint: ' + fp, 24, 142);
      dataUrl = c.toDataURL('image/png');
    } else {
      const text = els.inputTypedSig.value.trim();
      if (!text) {
        showToast('Type a name for your signature', 'error');
        return;
      }
      const c = document.createElement('canvas');
      c.width = 520;
      c.height = 160;
      const sc = c.getContext('2d');
      sc.font = 'italic 58px Georgia, "Times New Roman", serif';
      sc.fillStyle = sigColor;
      sc.textAlign = 'center';
      sc.textBaseline = 'middle';
      sc.fillText(text, 260, 82);
      dataUrl = c.toDataURL('image/png');
    }
    state.savedSignatures.unshift({ id: nextId('sig'), dataUrl: dataUrl });
    savePrefs();
    placeImageOnPage(dataUrl, 190, 66);
    closeSigModal();
    showToast('Signature placed — drag to position', 'success');
  });

  function placeImageOnPage(dataUrl, targetW, targetH) {
    const pg = currentPage();
    if (!pg) return;
    const size = getEffectivePageSize(pg);
    const el = {
      id: nextId('el'),
      type: 'image',
      x: Math.round(size.w / 2 - targetW / 2),
      y: Math.round(size.h * 0.68),
      w: targetW,
      h: targetH,
      dataUrl: dataUrl,
      opacity: 1
    };
    pg.elements.push(el);
    state.selectedId = el.id;
    setTool('select');
    pushHistory();
    renderAll();
  }

  /* ==================== IMAGE STAMP INSERT ==================== */
  document.getElementById('btnInsertImage').addEventListener('click', function () {
    els.fileInputStampImg.value = '';
    els.fileInputStampImg.click();
  });

  els.fileInputStampImg.addEventListener('change', function () {
    const file = els.fileInputStampImg.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = function () {
        const maxW = 240;
        const scale = Math.min(1, maxW / img.width);
        placeImageOnPage(dataUrl, Math.round(img.width * scale), Math.round(img.height * scale));
        showToast('Image inserted onto page', 'success');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });

  /* ==================== DRAG & DROP + OPEN / MERGE ==================== */
  let dragCounter = 0;
  window.addEventListener('dragenter', function (ev) {
    ev.preventDefault();
    dragCounter++;
    els.dropOverlay.classList.add('visible');
  });
  window.addEventListener('dragover', function (ev) {
    ev.preventDefault();
  });
  window.addEventListener('dragleave', function (ev) {
    ev.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) els.dropOverlay.classList.remove('visible');
  });
  window.addEventListener('drop', function (ev) {
    ev.preventDefault();
    dragCounter = 0;
    els.dropOverlay.classList.remove('visible');
    const files = ev.dataTransfer && ev.dataTransfer.files;
    if (files && files.length > 0) {
      handleFileImport(files[0], false);
    }
  });

  async function openViaDesktopOrInput(append) {
    if (window.desktopAPI && window.desktopAPI.isDesktop) {
      const picked = await window.desktopAPI.openFile({
        title: append ? 'Merge PDF, Word, or Image' : 'Open PDF, Word (.docx/.doc), Image, or Project'
      });
      if (!picked) return;
      const lower = picked.name.toLowerCase();
      const mime = lower.endsWith('.pdf') ? 'application/pdf'
        : lower.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : lower.endsWith('.doc') ? 'application/msword'
        : lower.endsWith('.png') ? 'image/png'
        : (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) ? 'image/jpeg'
        : lower.endsWith('.webp') ? 'image/webp'
        : 'application/json';
      const fileObj = new File([picked.bytes], picked.name, { type: mime });
      handleFileImport(fileObj, append);
      return;
    }
    const inp = append ? els.fileInputMerge : els.fileInputPdf;
    inp.value = '';
    inp.click();
  }

  document.getElementById('btnOpenFile').addEventListener('click', function () {
    openViaDesktopOrInput(false);
  });

  document.getElementById('btnMergeFile').addEventListener('click', function () {
    openViaDesktopOrInput(true);
  });

  els.fileInputPdf.addEventListener('change', function () {
    const file = els.fileInputPdf.files[0];
    if (file) handleFileImport(file, false);
  });

  els.fileInputMerge.addEventListener('change', function () {
    const file = els.fileInputMerge.files[0];
    if (file) handleFileImport(file, true);
  });

  async function handleFileImport(file, append) {
    const name = file.name || 'Imported';
    const lower = name.toLowerCase();
    try {
      if (lower.endsWith('.docx') || lower.endsWith('.doc')) {
        if (!window.desktopAPI || typeof window.desktopAPI.convertWordToPdf !== 'function') {
          showToast('Opening Word (.docx/.doc) files requires the Windows Desktop app.', 'error');
          return;
        }
        setLoading(true, 'Opening Word document ' + name + '...');
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const res = await window.desktopAPI.convertWordToPdf({ name: name, bytes: rawBytes });
        const title = name.replace(/\.(docx|doc)$/i, '');
        if (res && res.mode === 'pdf' && res.bytes) {
          const pdfFile = new File([res.bytes], title + '.pdf', { type: 'application/pdf' });
          await handleFileImport(pdfFile, append);
          return;
        }
        if (res && res.mode === 'text') {
          const textPages = window.PDFStudioProTools.buildTextPagesFromString(res.text || '', nextId);
          if (append) {
            state.pages = state.pages.concat(textPages);
            state.currentPageIndex = state.pages.length - textPages.length;
          } else {
            state.pages = textPages;
            state.currentPageIndex = 0;
            state.docTitle = title;
            els.docTitleInput.value = title;
            saveActiveTabSnapshot();
            renderDocTabs();
          }
          state.selectedId = null;
          setLoading(false);
          pushHistory();
          renderAll();
          fitZoom();
          showToast((append ? 'Merged ' : 'Opened ') + name + ' (' + textPages.length + ' editable page' + (textPages.length > 1 ? 's' : '') + ')!', 'success');
          return;
        }
        setLoading(false);
        showToast('Could not convert Word document.', 'error');
        return;
      }

      if (lower.endsWith('.json')) {
        const txt = await file.text();
        const parsed = JSON.parse(txt);
        if (!Array.isArray(parsed.pages) || !parsed.pages.length) {
          throw new Error('Invalid project file');
        }
        if (append) state.pages = state.pages.concat(parsed.pages);
        else {
          state.pages = parsed.pages;
          state.currentPageIndex = 0;
          state.docTitle = parsed.docTitle || name.replace(/\.json$/i, '');
          els.docTitleInput.value = state.docTitle;
        }
        state.selectedId = null;
        pushHistory();
        renderAll();
        fitZoom();
        showToast('Loaded editable project (' + parsed.pages.length + ' page' + (parsed.pages.length > 1 ? 's' : '') + ')', 'success');
        return;
      }

      if (file.type && file.type.startsWith('image/')) {
        const dataUrl = await readAsDataUrl(file);
        const img = await loadImageAsync(dataUrl);
        const maxPt = 612;
        const scale = maxPt / img.width;
        const pg = {
          id: nextId('pg'),
          width: maxPt,
          height: Math.round(img.height * scale),
          rotation: 0,
          bgType: 'image',
          bgColor: '#ffffff',
          bgImageDataUrl: dataUrl,
          sourcePdfId: null,
          sourcePageIndex: null,
          elements: []
        };
        if (append) {
          state.pages.push(pg);
          state.currentPageIndex = state.pages.length - 1;
        } else {
          state.pages = [pg];
          state.currentPageIndex = 0;
          state.docTitle = name.replace(/\.[^.]+$/, '');
          els.docTitleInput.value = state.docTitle;
        }
        state.selectedId = null;
        pushHistory();
        renderAll();
        fitZoom();
        showToast((append ? 'Merged' : 'Opened') + ' image as PDF page', 'success');
        return;
      }

      if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        if (!window.pdfjsLib) {
          throw new Error('PDF rendering engine is still loading — check your connection and try again.');
        }
        setLoading(true, 'Loading PDF...');
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const sourcePdfId = nextId('srcpdf');
        sourcePdfStore.set(sourcePdfId, bytes.slice());

        const loadingTask = window.pdfjsLib.getDocument({ data: bytes.slice() });
        const pdfDoc = await loadingTask.promise;
        const total = pdfDoc.numPages;
        const importedPages = [];

        for (let pageNum = 1; pageNum <= total; pageNum++) {
          setLoading(true, 'Rendering page ' + pageNum + ' of ' + total + '...');
          const pdfPage = await pdfDoc.getPage(pageNum);
          const vp1 = pdfPage.getViewport({ scale: 1 });
          const renderScale = 2; // Crisp 144 DPI preview
          const vp2 = pdfPage.getViewport({ scale: renderScale });

          const off = document.createElement('canvas');
          off.width = Math.round(vp2.width);
          off.height = Math.round(vp2.height);
          const octx = off.getContext('2d');
          octx.fillStyle = '#ffffff';
          octx.fillRect(0, 0, off.width, off.height);

          await pdfPage.render({ canvasContext: octx, viewport: vp2 }).promise;
          const pageImgUrl = off.toDataURL('image/jpeg', 0.92);
          const pdfTextBlocks = await extractPdfTextBlocks(pdfPage, vp1, octx, off.width, off.height, renderScale);

          importedPages.push({
            id: nextId('pg'),
            width: Math.round(vp1.width),
            height: Math.round(vp1.height),
            rotation: 0,
            bgType: 'image',
            bgColor: '#ffffff',
            bgImageDataUrl: pageImgUrl,
            sourcePdfId: sourcePdfId,
            sourcePageIndex: pageNum - 1,
            pdfTextBlocks: pdfTextBlocks,
            elements: []
          });
        }

        if (append) {
          state.pages = state.pages.concat(importedPages);
          state.currentPageIndex = state.pages.length - importedPages.length;
        } else {
          state.pages = importedPages;
          state.currentPageIndex = 0;
          state.docTitle = name.replace(/\.pdf$/i, '');
          els.docTitleInput.value = state.docTitle;
          saveActiveTabSnapshot();
          renderDocTabs();
        }
        state.selectedId = null;
        setLoading(false);
        pushHistory();
        renderAll();
        fitZoom();
        setTool('edit-text');
        showToast((append ? 'Merged ' : 'Opened ') + total + ' PDF page' + (total > 1 ? 's' : '') + ' — click any text to edit it!', 'success');
        return;
      }

      showToast('Unsupported file type. Drop or pick a .pdf, .docx, .doc, .png, .jpg, or .json file.', 'error');
    } catch (err) {
      setLoading(false);
      showToast('Could not open file: ' + (err && err.message ? err.message : 'Invalid format'), 'error');
    }
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (v) {
      return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    }).join('');
  }

  function sampleRegionColors(octx, imgW, imgH, x, y, w, h, scale) {
    try {
      const sx = Math.max(0, Math.floor((x - 2) * scale));
      const sy = Math.max(0, Math.floor((y - 2) * scale));
      const sw = Math.min(imgW - sx, Math.max(4, Math.ceil((w + 4) * scale)));
      const sh = Math.min(imgH - sy, Math.max(4, Math.ceil((h + 4) * scale)));
      const data = octx.getImageData(sx, sy, sw, sh).data;

      // Sample perimeter pixels for background color
      const bgSamples = [];
      for (let px = 0; px < sw; px += Math.max(1, Math.floor(sw / 12))) {
        const topI = px * 4;
        const botI = ((sh - 1) * sw + px) * 4;
        bgSamples.push([data[topI], data[topI + 1], data[topI + 2]]);
        bgSamples.push([data[botI], data[botI + 1], data[botI + 2]]);
      }
      // Pick median-luminance perimeter pixel as background
      bgSamples.sort(function (a, b) { return (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]); });
      const bg = bgSamples[Math.floor(bgSamples.length * 0.65)] || [255, 255, 255];

      // Find highest-contrast ink pixel inside box for text color
      let bestDist = -1;
      let ink = [17, 24, 39];
      const step = Math.max(1, Math.floor((sw * sh) / 250));
      for (let idx = 0; idx < sw * sh; idx += step) {
        const o = idx * 4;
        const dr = data[o] - bg[0];
        const dg = data[o + 1] - bg[1];
        const db = data[o + 2] - bg[2];
        const dist = dr * dr + dg * dg + db * db;
        if (dist > bestDist) {
          bestDist = dist;
          ink = [data[o], data[o + 1], data[o + 2]];
        }
      }
      return {
        maskColor: rgbToHex(bg[0], bg[1], bg[2]),
        textColor: bestDist > 1600 ? rgbToHex(ink[0], ink[1], ink[2]) : '#111827'
      };
    } catch (e) {
      return { maskColor: '#ffffff', textColor: '#111827' };
    }
  }

  async function extractPdfTextBlocks(pdfPage, vp1, octx, imgW, imgH, scale) {
    try {
      const tc = await pdfPage.getTextContent();
      const styles = tc.styles || {};
      const rawItems = [];

      for (let i = 0; i < tc.items.length; i++) {
        const item = tc.items[i];
        if (!item || !item.str || !item.str.trim()) continue;
        const tx = window.pdfjsLib.Util.transform(vp1.transform, item.transform);
        const fontSize = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || item.height || 12);
        const x = tx[4];
        const baselineY = tx[5];
        const y = baselineY - fontSize * 0.86;
        const w = Math.max(item.width || 0, item.str.length * fontSize * 0.45);
        const h = fontSize * 1.24;
        const styleInfo = styles[item.fontName] || {};
        let realFontName = item.fontName || '';
        let loadedName = null;
        try {
          if (pdfPage.commonObjs && item.fontName) {
            const fontObj = pdfPage.commonObjs.get(item.fontName);
            if (fontObj) {
              if (fontObj.name) realFontName = fontObj.name;
              if (fontObj.loadedName) loadedName = fontObj.loadedName;
            }
          }
        } catch (_e) { /* ignore if font not in commonObjs */ }
        const parsedFont = window.PDFStudioFonts
          ? window.PDFStudioFonts.parsePdfFontName(realFontName, styleInfo.fontFamily, loadedName || item.fontName)
          : {
              familyName: 'Arial',
              cssFontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
              bold: /bold|black|heavy|demi/i.test(realFontName),
              italic: /italic|oblique/i.test(realFontName)
            };
        registerDocumentFont(parsedFont.cssFontFamily, parsedFont.familyName);
        rawItems.push({
          x, y, w, h, baselineY, fontSize,
          fontFamily: parsedFont.cssFontFamily,
          fontLabel: parsedFont.familyName,
          bold: parsedFont.bold,
          italic: parsedFont.italic,
          str: item.str
        });
      }

      // Sort top-to-bottom, left-to-right
      rawItems.sort(function (a, b) {
        if (Math.abs(a.baselineY - b.baselineY) > Math.max(3, Math.min(a.fontSize, b.fontSize) * 0.35)) {
          return a.baselineY - b.baselineY;
        }
        return a.x - b.x;
      });

      // Merge adjacent runs on the same line into editable text blocks
      const blocks = [];
      for (let i = 0; i < rawItems.length; i++) {
        const it = rawItems[i];
        const prev = blocks[blocks.length - 1];
        const sameLine = prev &&
          Math.abs(it.baselineY - prev.baselineY) <= Math.max(3, prev.fontSize * 0.35) &&
          Math.abs(it.fontSize - prev.fontSize) <= Math.max(2, prev.fontSize * 0.25) &&
          (it.x - (prev.x + prev.w)) <= prev.fontSize * 1.8 &&
          (it.x - (prev.x + prev.w)) >= -prev.fontSize * 0.6;

        if (sameLine) {
          const gap = it.x - (prev.x + prev.w);
          const needsSpace = gap > prev.fontSize * 0.22 && !prev.text.endsWith(' ') && !it.str.startsWith(' ');
          prev.text += (needsSpace ? ' ' : '') + it.str;
          prev.w = Math.max(prev.w, (it.x + it.w) - prev.x);
          prev.h = Math.max(prev.h, it.h);
        } else {
          blocks.push({
            id: nextId('pdfblk'),
            x: it.x,
            y: it.y,
            w: it.w,
            h: it.h,
            baselineY: it.baselineY,
            fontSize: it.fontSize,
            fontFamily: it.fontFamily,
            fontLabel: it.fontLabel,
            bold: it.bold,
            italic: it.italic,
            text: it.str,
            edited: false
          });
        }
      }

      // Sample exact background & ink colors for each block
      for (let j = 0; j < blocks.length; j++) {
        const b = blocks[j];
        const colors = sampleRegionColors(octx, imgW, imgH, b.x, b.y, b.w, b.h, scale);
        b.maskColor = colors.maskColor;
        b.color = colors.textColor;
      }
      return blocks;
    } catch (e) {
      return [];
    }
  }

  function readAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  function loadImageAsync(src) {
    return new Promise(function (resolve, reject) {
      const i = new Image();
      i.onload = function () { resolve(i); };
      i.onerror = reject;
      i.src = src;
    });
  }

  function base64ToUint8(b64) {
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  /* ==================== REAL VECTOR-PRESERVING PDF EXPORTER (pdf-lib) ==================== */
  document.getElementById('btnExportPdf').addEventListener('click', exportToPDF);

  async function exportToPDF(customPageIndices, customFilename, compressionOpts) {
    closeInlineEditor(true);
    if (!state.pages.length) return;

    setLoading(true, compressionOpts && compressionOpts.enabled ? 'Compressing PDF...' : 'Building PDF...');
    try {
      if (window.PDFLib && window.PDFStudioExporter) {
        const meta = Object.assign({}, state.metadata, {
          title: (state.metadata && state.metadata.title) || state.docTitle || 'document'
        });
        const result = await window.PDFStudioExporter.exportDocumentToPdfBytes({
          pages: state.pages,
          pageIndices: Array.isArray(customPageIndices) ? customPageIndices : null,
          sourcePdfStore: sourcePdfStore,
          formValuesBySource: formValuesBySource,
          applyFormValues: window.PDFStudioProTools && window.PDFStudioProTools.applyAcroFormValues,
          metadata: meta,
          compression: compressionOpts || null,
          encryption: state.security || null,
          securityModule: window.PDFStudioSecurity || null,
          PDFLib: window.PDFLib,
          trueRedaction: true,
          onProgress: function (idx, total) {
            setLoading(true, (compressionOpts && compressionOpts.enabled ? 'Compressing' : 'Exporting') + ' page ' + (idx + 1) + ' of ' + total + '...');
          },
          renderLayerToBytes: function (pg, opts) {
            const size = getEffectivePageSize(pg);
            const scale = (opts && opts.scale) || 2;
            const off = document.createElement('canvas');
            off.width = Math.round(size.w * scale);
            off.height = Math.round(size.h * scale);
            drawPageToContext(
              off.getContext('2d'),
              pg,
              scale,
              false,
              !(opts && opts.includeBackground),
              opts && opts.elements
            );
            const isJpeg = opts && opts.format === 'jpeg';
            const jpegQuality = opts && opts.quality != null ? Number(opts.quality) : 0.92;
            const dataUrl = isJpeg ? off.toDataURL('image/jpeg', jpegQuality) : off.toDataURL('image/png');
            return {
              bytes: base64ToUint8(dataUrl.split(',')[1]),
              format: isJpeg ? 'jpeg' : 'png'
            };
          }
        });

        const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
        const outName = customFilename || ((state.docTitle || 'document') + '.pdf');
        triggerDownload(blob, outName);
        setLoading(false);
        const notes = [];
        if (result.stats.compressed) {
          const kb = Math.max(1, Math.round(result.pdfBytes.length / 1024));
          notes.push(kb >= 1024 ? ((kb / 1024).toFixed(2) + ' MB') : (kb + ' KB'));
        }
        if (result.stats.vectorTextCount > 0) notes.push(result.stats.vectorTextCount + ' vector text');
        if (result.stats.redactedPages > 0) notes.push(result.stats.redactedPages + ' truly redacted');
        if (result.stats.croppedPages > 0) notes.push(result.stats.croppedPages + ' cropped');
        if (result.stats.encrypted) notes.push('RC4-128 encrypted');
        const detail = notes.length ? ' (' + notes.join(', ') + ')' : '';
        showToast('Exported ' + result.stats.pageCount + '-page PDF' + detail + '!', 'success');
        return;
      }

      // Pure-JS fallback exporter if pdf-lib is unavailable
      exportPureJsFallback();
      setLoading(false);
    } catch (err) {
      setLoading(false);
      showToast('Export failed: ' + (err && err.message ? err.message : 'Unknown error'), 'error');
    }
  }

  function exportPureJsFallback() {
    const scale = 2;
    const encoder = new TextEncoder();
    const chunks = [];
    let byteOffset = 0;
    const offsets = [0];
    function pushBytes(u8) { chunks.push(u8); byteOffset += u8.length; }
    function pushStr(str) { pushBytes(encoder.encode(str)); }

    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    const pageCount = state.pages.length;
    offsets[1] = byteOffset;
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    const kids = [];
    for (let i = 0; i < pageCount; i++) kids.push((3 + i * 3) + ' 0 R');
    offsets[2] = byteOffset;
    pushStr('2 0 obj\n<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pageCount + ' >>\nendobj\n');

    for (let i = 0; i < pageCount; i++) {
      const pg = state.pages[i];
      const size = getEffectivePageSize(pg);
      const off = document.createElement('canvas');
      off.width = Math.round(size.w * scale);
      off.height = Math.round(size.h * scale);
      drawPageToContext(off.getContext('2d'), pg, scale, false, false);
      const jpegBytes = base64ToUint8(off.toDataURL('image/jpeg', 0.92).split(',')[1]);
      const pageObjId = 3 + i * 3;
      const imgObjId = pageObjId + 1;
      const contentObjId = pageObjId + 2;

      offsets[pageObjId] = byteOffset;
      pushStr(pageObjId + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + size.w + ' ' + size.h + '] /Resources << /XObject << /Im0 ' + imgObjId + ' 0 R >> >> /Contents ' + contentObjId + ' 0 R >>\nendobj\n');
      offsets[imgObjId] = byteOffset;
      pushStr(imgObjId + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + off.width + ' /Height ' + off.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\nstream\n');
      pushBytes(jpegBytes);
      pushStr('\nendstream\nendobj\n');
      const contentStr = 'q ' + size.w + ' 0 0 ' + size.h + ' 0 0 cm /Im0 Do Q\n';
      offsets[contentObjId] = byteOffset;
      pushStr(contentObjId + ' 0 obj\n<< /Length ' + contentStr.length + ' >>\nstream\n' + contentStr + 'endstream\nendobj\n');
    }

    const totalObjs = 3 + pageCount * 3;
    const xrefOffset = byteOffset;
    pushStr('xref\n0 ' + totalObjs + '\n0000000000 65535 f \n');
    for (let id = 1; id < totalObjs; id++) {
      pushStr(String(offsets[id]).padStart(10, '0') + ' 00000 n \n');
    }
    pushStr('trailer\n<< /Size ' + totalObjs + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n');
    const blob = new Blob(chunks, { type: 'application/pdf' });
    triggerDownload(blob, (state.docTitle || 'document') + '.pdf');
    showToast('Exported ' + pageCount + '-page PDF!', 'success');
  }

  /* ==================== OTHER EXPORTS & PRINT ==================== */
  document.getElementById('btnExportPng').addEventListener('click', function () {
    closeInlineEditor(true);
    const pg = currentPage();
    if (!pg) return;
    const size = getEffectivePageSize(pg);
    const off = document.createElement('canvas');
    off.width = Math.round(size.w * 2);
    off.height = Math.round(size.h * 2);
    drawPageToContext(off.getContext('2d'), pg, 2, false, false);
    off.toBlob(function (blob) {
      if (blob) {
        triggerDownload(blob, (state.docTitle || 'page') + '_p' + (state.currentPageIndex + 1) + '.png');
        showToast('Exported current page as PNG', 'success');
      }
    }, 'image/png');
  });

  document.getElementById('btnSaveJson').addEventListener('click', function () {
    closeInlineEditor(true);
    const payload = JSON.stringify({ docTitle: state.docTitle, pages: state.pages }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    triggerDownload(blob, (state.docTitle || 'document') + '.pdfedit.json');
    showToast('Saved editable project (.json)', 'success');
  });

  document.getElementById('btnPrint').addEventListener('click', function () {
    closeInlineEditor(true);
    els.printContainer.innerHTML = '';
    state.pages.forEach(function (pg) {
      const size = getEffectivePageSize(pg);
      const off = document.createElement('canvas');
      off.width = Math.round(size.w * 2);
      off.height = Math.round(size.h * 2);
      drawPageToContext(off.getContext('2d'), pg, 2, false, false);
      const img = document.createElement('img');
      img.src = off.toDataURL('image/png');
      els.printContainer.appendChild(img);
    });
    window.print();
  });

  async function triggerDownload(blob, filename) {
    if (window.desktopAPI && window.desktopAPI.isDesktop) {
      try {
        const buf = await blob.arrayBuffer();
        const lower = filename.toLowerCase();
        const filters = lower.endsWith('.pdf')
          ? [{ name: 'PDF Document', extensions: ['pdf'] }]
          : lower.endsWith('.png')
            ? [{ name: 'PNG Image', extensions: ['png'] }]
            : [{ name: 'PDF Studio Project', extensions: ['json'] }];
        const res = await window.desktopAPI.saveFile({
          title: 'Save ' + filename,
          defaultName: filename,
          filters: filters,
          bytes: new Uint8Array(buf)
        });
        if (res && res.saved) showToast('Saved to ' + res.filePath, 'success');
        return;
      } catch (e) {
        showToast('Save failed: ' + (e.message || 'Unknown error'), 'error');
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  if (window.desktopAPI && window.desktopAPI.isDesktop) {
    window.desktopAPI.onMenuAction(function (action) {
      if (action === 'open') openViaDesktopOrInput(false);
      else if (action === 'merge') openViaDesktopOrInput(true);
      else if (action === 'save-json') document.getElementById('btnSaveJson').click();
      else if (action === 'export-pdf') exportToPDF();
      else if (action === 'export-png') document.getElementById('btnExportPng').click();
      else if (action === 'print') document.getElementById('btnPrint').click();
      else if (action === 'undo') undo();
      else if (action === 'redo') redo();
      else if (action === 'zoom-in') setZoom(state.zoom + 0.15);
      else if (action === 'zoom-out') setZoom(state.zoom - 0.15);
      else if (action === 'zoom-fit') fitZoom();
      else if (action === 'toggle-theme') document.getElementById('btnTheme').click();
      else if (action === 'find') openSearchBar();
      else if (action === 'extract-pages') openExtractModal();
      else if (action === 'convert') openConvertModal();
      else if (action === 'crop') openCropModal();
      else if (action === 'watermark') openWatermarkModal();
      else if (action === 'forms') openFormsModal();
      else if (action === 'bates') openBatesModal();
      else if (action === 'security') openSecurityModal();
      else if (action === 'batch') openBatchModal();
      else if (action === 'ocr') runOfflineOcrOnCurrentPage();
      else if (action === 'compress') openCompressModal();
      else if (action === 'metadata') openMetadataModal();
    });
    window.desktopAPI.onInitialFile(function (payload) {
      if (!payload || !payload.bytes) return;
      const low = payload.name.toLowerCase();
      const mime = low.endsWith('.pdf') ? 'application/pdf'
        : low.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : low.endsWith('.doc') ? 'application/msword'
        : 'application/json';
      const fileObj = new File([payload.bytes], payload.name, { type: mime });
      handleFileImport(fileObj, false);
    });
  }

  /* ==================== KEYBOARD SHORTCUTS ==================== */
  window.addEventListener('keydown', function (ev) {
    const tag = (ev.target && ev.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const mod = ev.metaKey || ev.ctrlKey;
    if (mod && ev.key.toLowerCase() === 't') {
      ev.preventDefault();
      createNewDocumentTab('Untitled_Document', false);
      return;
    }
    if (mod && ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      openSearchBar();
      return;
    }
    if (mod && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) redo(); else undo();
      return;
    }
    if (mod && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      redo();
      return;
    }
    if (mod && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      duplicateSelected();
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (state.selectedId) {
        ev.preventDefault();
        deleteSelected();
      }
      return;
    }
    const k = ev.key.toLowerCase();
    if (k === 'v') setTool('select');
    else if (k === 'e') setTool('edit-text');
    else if (k === 't') setTool('text');
    else if (k === 'p') setTool('pen');
    else if (k === 'h') setTool('highlight');
    else if (k === 'r') setTool('redact');
    else if (k === 'g') document.getElementById('btnOpenSigModal').click();
  });

  /* ==================== FONT LIBRARY & DOCUMENT FONTS ==================== */
  const documentFontsMap = new Map(); // cssFontFamily -> display label
  let installedSystemFonts = [];

  function registerDocumentFont(cssValue, label) {
    if (!cssValue) return;
    const cleanLabel = (label || cssValue.split(',')[0].replace(/['"]/g, '').trim()) + ' (PDF Original)';
    if (!documentFontsMap.has(cssValue)) {
      documentFontsMap.set(cssValue, cleanLabel);
      rebuildFontDropdown(els.inputFontFilter ? els.inputFontFilter.value : '');
    }
  }

  function rebuildFontDropdown(filterText) {
    const sel = els.selectFontFamily;
    if (!sel) return;
    const currentVal = sel.value;
    const q = String(filterText || '').trim().toLowerCase();
    sel.innerHTML = '';

    function appendGroup(groupLabel, items) {
      const filtered = q
        ? items.filter(function (it) { return it.label.toLowerCase().includes(q) || it.value.toLowerCase().includes(q); })
        : items;
      if (!filtered.length) return;
      const og = document.createElement('optgroup');
      og.label = groupLabel;
      for (let i = 0; i < filtered.length; i++) {
        const opt = document.createElement('option');
        opt.value = filtered[i].value;
        opt.textContent = filtered[i].label;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    }

    // 1. Document Fonts (exact original fonts from opened PDFs)
    if (documentFontsMap.size > 0) {
      const docItems = [];
      documentFontsMap.forEach(function (label, val) {
        docItems.push({ value: val, label: label });
      });
      appendGroup('Document Fonts (Original PDF)', docItems);
    }

    // 2. Installed System Fonts (all Windows/OS fonts)
    if (installedSystemFonts.length > 0) {
      const sysItems = installedSystemFonts.map(function (fam) {
        const fb = window.PDFStudioFonts ? window.PDFStudioFonts.inferGenericFallback(fam, '') : 'sans-serif';
        return { value: '"' + fam.replace(/"/g, '') + '", ' + fb, label: fam };
      });
      appendGroup('Installed System Fonts (' + installedSystemFonts.length + ')', sysItems);
    }

    // 3. Curated Font Library
    const curated = window.PDFStudioFonts && window.PDFStudioFonts.CURATED_FONT_LIBRARY;
    if (curated) {
      Object.keys(curated).forEach(function (cat) {
        const items = curated[cat].map(function (fam) {
          const fb = window.PDFStudioFonts.inferGenericFallback(fam, '');
          return { value: '"' + fam + '", ' + fb, label: fam };
        });
        appendGroup(cat, items);
      });
    }

    // 4. Generic defaults
    appendGroup('Standard Defaults', [
      { value: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', label: 'Sans-Serif (Clean)' },
      { value: 'Georgia, Times New Roman, serif', label: 'Serif (Classic)' },
      { value: 'ui-monospace, Menlo, Consolas, monospace', label: 'Monospace (Code)' }
    ]);

    if (currentVal) {
      ensureFontOptionSelected(currentVal);
    }
  }

  function ensureFontOptionSelected(fontFamily, fontLabel) {
    const sel = els.selectFontFamily;
    if (!sel || !fontFamily) return;
    for (let i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === fontFamily) {
        sel.value = fontFamily;
        return;
      }
    }
    // Preserve exact custom/PDF font by adding it dynamically instead of snapping to default!
    const opt = document.createElement('option');
    opt.value = fontFamily;
    const inferred = fontLabel || fontFamily.split(',')[0].replace(/['"]/g, '').trim() || 'Original Font';
    opt.textContent = inferred;
    let docGroup = sel.querySelector('optgroup[label^="Document Fonts"]');
    if (!docGroup) {
      docGroup = document.createElement('optgroup');
      docGroup.label = 'Document Fonts (Original PDF)';
      sel.insertBefore(docGroup, sel.firstChild);
    }
    docGroup.appendChild(opt);
    sel.value = fontFamily;
  }

  if (els.inputFontFilter) {
    els.inputFontFilter.addEventListener('input', function () {
      const selected = getSelectedElement();
      rebuildFontDropdown(els.inputFontFilter.value);
      if (selected && selected.fontFamily) {
        ensureFontOptionSelected(selected.fontFamily, selected.fontLabel);
      }
    });
  }

  async function initFontLibrary() {
    rebuildFontDropdown('');
    if (window.desktopAPI && typeof window.desktopAPI.listSystemFonts === 'function') {
      try {
        const sysFonts = await window.desktopAPI.listSystemFonts();
        if (Array.isArray(sysFonts) && sysFonts.length > 0) {
          installedSystemFonts = sysFonts;
          rebuildFontDropdown(els.inputFontFilter ? els.inputFontFilter.value : '');
          syncInspector();
        }
      } catch (_e) { /* keep curated library */ }
    }
  }

  /* ==================== ACROBAT PRO TOOLS (SEARCH, SPLIT, WATERMARK, FORMS, METADATA) ==================== */
  const searchBarEl = document.getElementById('searchBar');
  const inputSearchQuery = document.getElementById('inputSearchQuery');
  const searchCountLabel = document.getElementById('searchCountLabel');

  function runSearch(query) {
    searchState.query = query;
    searchState.matches = window.PDFStudioProTools
      ? window.PDFStudioProTools.findTextMatches(state.pages, query)
      : [];
    if (searchState.matches.length > 0) {
      searchState.activeIndex = 0;
      jumpToSearchMatch(0);
    } else {
      searchState.activeIndex = -1;
      if (searchCountLabel) searchCountLabel.textContent = '0 / 0';
      renderCanvas();
    }
  }

  function jumpToSearchMatch(idx) {
    if (!searchState.matches.length) return;
    const total = searchState.matches.length;
    searchState.activeIndex = ((idx % total) + total) % total;
    const match = searchState.matches[searchState.activeIndex];
    if (searchCountLabel) searchCountLabel.textContent = (searchState.activeIndex + 1) + ' / ' + total;
    if (match.pageIndex !== state.currentPageIndex) {
      state.currentPageIndex = match.pageIndex;
      state.selectedId = null;
      renderAll();
    } else {
      renderCanvas();
    }
  }

  function openSearchBar() {
    searchState.open = true;
    if (searchBarEl) searchBarEl.classList.add('open');
    if (inputSearchQuery) {
      inputSearchQuery.focus();
      inputSearchQuery.select();
      if (inputSearchQuery.value) runSearch(inputSearchQuery.value);
    }
  }

  function closeSearchBar() {
    searchState.open = false;
    searchState.matches = [];
    searchState.activeIndex = -1;
    if (searchBarEl) searchBarEl.classList.remove('open');
    renderCanvas();
  }

  document.getElementById('btnOpenSearch').addEventListener('click', openSearchBar);
  document.getElementById('btnSearchClose').addEventListener('click', closeSearchBar);
  document.getElementById('btnSearchNext').addEventListener('click', function () {
    jumpToSearchMatch(searchState.activeIndex + 1);
  });
  document.getElementById('btnSearchPrev').addEventListener('click', function () {
    jumpToSearchMatch(searchState.activeIndex - 1);
  });
  if (inputSearchQuery) {
    inputSearchQuery.addEventListener('input', function () { runSearch(inputSearchQuery.value); });
    inputSearchQuery.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        jumpToSearchMatch(searchState.activeIndex + (ev.shiftKey ? -1 : 1));
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        closeSearchBar();
      }
    });
  }

  // --- Extract / Split Pages Modal ---
  const extractModal = document.getElementById('extractModal');
  function openExtractModal() {
    document.getElementById('extractTotalPages').textContent = String(state.pages.length);
    document.getElementById('inputExtractRange').value = state.pages.length > 1 ? ('1-' + state.pages.length) : '1';
    document.getElementById('inputExtractFilename').value = (state.docTitle || 'document') + '_extracted.pdf';
    extractModal.classList.add('open');
  }
  function closeExtractModal() { extractModal.classList.remove('open'); }
  document.getElementById('btnOpenExtractModal').addEventListener('click', openExtractModal);
  document.getElementById('btnCloseExtract').addEventListener('click', closeExtractModal);
  document.getElementById('btnCancelExtract').addEventListener('click', closeExtractModal);
  document.getElementById('btnConfirmExtract').addEventListener('click', function () {
    const rangeStr = document.getElementById('inputExtractRange').value;
    const indices = window.PDFStudioProTools.parsePageRange(rangeStr, state.pages.length);
    if (!indices.length) {
      showToast('Enter a valid page range (e.g. 1-3, 5).', 'error');
      return;
    }
    let fname = document.getElementById('inputExtractFilename').value.trim() || ((state.docTitle || 'document') + '_extracted.pdf');
    if (!fname.toLowerCase().endsWith('.pdf')) fname += '.pdf';
    closeExtractModal();
    exportToPDF(indices, fname);
  });

  // --- Watermark & Page Numbers Modal ---
  const watermarkModal = document.getElementById('watermarkModal');
  const rangeWmOpacity = document.getElementById('rangeWmOpacity');
  const rangeWmSize = document.getElementById('rangeWmSize');
  function openWatermarkModal() { watermarkModal.classList.add('open'); }
  function closeWatermarkModal() { watermarkModal.classList.remove('open'); }
  document.getElementById('btnOpenWatermarkModal').addEventListener('click', openWatermarkModal);
  document.getElementById('btnCloseWatermark').addEventListener('click', closeWatermarkModal);
  document.getElementById('btnCancelWatermark').addEventListener('click', closeWatermarkModal);
  rangeWmOpacity.addEventListener('input', function () {
    document.getElementById('wmOpacityVal').textContent = rangeWmOpacity.value + '%';
  });
  rangeWmSize.addEventListener('input', function () {
    document.getElementById('wmSizeVal').textContent = rangeWmSize.value;
  });
  document.getElementById('btnClearWmHf').addEventListener('click', function () {
    state.pages.forEach(function (pg) {
      pg.elements = (pg.elements || []).filter(function (el) { return !el.isWatermark && !el.isHeaderFooter; });
    });
    pushHistory();
    renderAll();
    closeWatermarkModal();
    showToast('Cleared watermarks and headers/footers', 'success');
  });
  document.getElementById('btnApplyWatermark').addEventListener('click', function () {
    const wmText = document.getElementById('inputWmText').value.trim();
    const wmColor = document.getElementById('inputWmColor').value;
    const wmOpacity = Number(rangeWmOpacity.value) / 100;
    const wmSize = Number(rangeWmSize.value);
    const hfTpl = document.getElementById('inputHfTemplate').value.trim();
    const hfPos = document.getElementById('selectHfPosition').value;
    const rangeStr = document.getElementById('inputWmRange').value;
    const indices = window.PDFStudioProTools.parsePageRange(rangeStr, state.pages.length);

    if (!indices.length) {
      showToast('Enter a valid page range (e.g. all or 1-3).', 'error');
      return;
    }
    if (!wmText && !hfTpl) {
      showToast('Enter a watermark text or header/footer template.', 'error');
      return;
    }

    indices.forEach(function (idx) {
      const pg = state.pages[idx];
      const size = getEffectivePageSize(pg);
      if (wmText) {
        pg.elements = pg.elements.filter(function (el) { return !el.isWatermark; });
        pg.elements.unshift(window.PDFStudioProTools.buildWatermarkElement(size, {
          text: wmText,
          color: wmColor,
          opacity: wmOpacity,
          fontSize: wmSize
        }, nextId('wm')));
      }
      if (hfTpl) {
        pg.elements = pg.elements.filter(function (el) { return !el.isHeaderFooter; });
        pg.elements.push(window.PDFStudioProTools.buildHeaderFooterElement(size, idx, state.pages.length, {
          template: hfTpl,
          position: hfPos
        }, nextId('hf')));
      }
    });
    pushHistory();
    renderAll();
    closeWatermarkModal();
    showToast('Applied to ' + indices.length + ' page' + (indices.length > 1 ? 's' : ''), 'success');
  });

  // --- Interactive PDF Form Filling Modal (AcroForms) ---
  const formsModal = document.getElementById('formsModal');
  const formsFieldList = document.getElementById('formsFieldList');
  const formsModalStatus = document.getElementById('formsModalStatus');
  let activeFormsSourceId = null;
  let activeFormFields = [];

  async function openFormsModal() {
    formsFieldList.innerHTML = '';
    const pg = currentPage();
    activeFormsSourceId = pg && pg.sourcePdfId ? pg.sourcePdfId : null;
    if (!activeFormsSourceId || !sourcePdfStore.has(activeFormsSourceId)) {
      formsModalStatus.textContent = 'Open a PDF with interactive form fields (AcroForms) to fill them natively.';
      activeFormFields = [];
      formsModal.classList.add('open');
      return;
    }
    formsModalStatus.textContent = 'Inspecting PDF form fields...';
    formsModal.classList.add('open');
    const fields = await window.PDFStudioProTools.extractAcroFormFields(
      sourcePdfStore.get(activeFormsSourceId),
      window.PDFLib
    );
    activeFormFields = fields;
    if (!fields.length) {
      formsModalStatus.textContent = 'This PDF does not contain native AcroForm fields. You can still use Add Text or Checkmarks anywhere on the page.';
      return;
    }
    const existing = formValuesBySource.get(activeFormsSourceId) || {};
    formsModalStatus.textContent = 'Found ' + fields.length + ' native form field' + (fields.length > 1 ? 's' : '') + '. Filled values will be saved directly into the exported PDF.';
    fields.forEach(function (f) {
      const wrap = document.createElement('div');
      wrap.className = 'form-field-item';
      const curVal = Object.prototype.hasOwnProperty.call(existing, f.name) ? existing[f.name] : f.value;

      if (f.type === 'checkbox') {
        const row = document.createElement('label');
        row.className = 'checkbox-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!curVal;
        cb.dataset.fieldName = f.name;
        cb.dataset.fieldType = 'checkbox';
        row.appendChild(cb);
        row.appendChild(document.createTextNode(f.name));
        wrap.appendChild(row);
      } else if (f.type === 'dropdown' || f.type === 'radio') {
        const lbl = document.createElement('label');
        lbl.textContent = f.name;
        const sel = document.createElement('select');
        sel.className = 'select';
        sel.dataset.fieldName = f.name;
        sel.dataset.fieldType = f.type;
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = '— Select —';
        sel.appendChild(emptyOpt);
        (f.options || []).forEach(function (optVal) {
          const o = document.createElement('option');
          o.value = optVal;
          o.textContent = optVal;
          if (optVal === curVal) o.selected = true;
          sel.appendChild(o);
        });
        wrap.appendChild(lbl);
        wrap.appendChild(sel);
      } else {
        const lbl = document.createElement('label');
        lbl.textContent = f.name;
        const inp = f.multiline ? document.createElement('textarea') : document.createElement('input');
        if (!f.multiline) inp.type = 'text';
        inp.className = 'input';
        inp.value = curVal || '';
        inp.dataset.fieldName = f.name;
        inp.dataset.fieldType = 'text';
        wrap.appendChild(lbl);
        wrap.appendChild(inp);
      }
      formsFieldList.appendChild(wrap);
    });
  }

  function closeFormsModal() { formsModal.classList.remove('open'); }
  document.getElementById('btnOpenFormsModal').addEventListener('click', openFormsModal);
  document.getElementById('btnCloseForms').addEventListener('click', closeFormsModal);
  document.getElementById('btnCancelForms').addEventListener('click', closeFormsModal);
  document.getElementById('btnApplyForms').addEventListener('click', function () {
    if (!activeFormsSourceId || !activeFormFields.length) {
      closeFormsModal();
      return;
    }
    const vals = Object.assign({}, formValuesBySource.get(activeFormsSourceId) || {});
    formsFieldList.querySelectorAll('[data-field-name]').forEach(function (ctrl) {
      const name = ctrl.dataset.fieldName;
      const type = ctrl.dataset.fieldType;
      vals[name] = type === 'checkbox' ? ctrl.checked : ctrl.value;
    });
    formValuesBySource.set(activeFormsSourceId, vals);
    closeFormsModal();
    showToast('Saved ' + Object.keys(vals).length + ' form field value(s) — included on Export PDF!', 'success');
  });

  // --- Document Properties & Metadata Modal ---
  const metadataModal = document.getElementById('metadataModal');
  function openMetadataModal() {
    document.getElementById('inputMetaTitle').value = state.metadata.title || state.docTitle || '';
    document.getElementById('inputMetaAuthor').value = state.metadata.author || '';
    document.getElementById('inputMetaSubject').value = state.metadata.subject || '';
    document.getElementById('inputMetaKeywords').value = state.metadata.keywords || '';
    let totalEls = 0;
    let redactedPages = 0;
    state.pages.forEach(function (pg) {
      totalEls += (pg.elements || []).length;
      if (window.PDFStudioExporter && window.PDFStudioExporter.hasRedactions(pg)) redactedPages++;
    });
    document.getElementById('metaStatsLabel').textContent =
      'Pages: ' + state.pages.length + '  |  Annotations: ' + totalEls + '  |  Redacted pages: ' + redactedPages;
    metadataModal.classList.add('open');
  }
  function closeMetadataModal() { metadataModal.classList.remove('open'); }
  document.getElementById('btnOpenMetadataModal').addEventListener('click', openMetadataModal);
  document.getElementById('btnCloseMetadata').addEventListener('click', closeMetadataModal);
  document.getElementById('btnCancelMetadata').addEventListener('click', closeMetadataModal);
  document.getElementById('btnSaveMetadata').addEventListener('click', function () {
    state.metadata.title = document.getElementById('inputMetaTitle').value.trim();
    state.metadata.author = document.getElementById('inputMetaAuthor').value.trim();
    state.metadata.subject = document.getElementById('inputMetaSubject').value.trim();
    state.metadata.keywords = document.getElementById('inputMetaKeywords').value.trim();
    closeMetadataModal();
    showToast('Document metadata saved (will embed on Export PDF)', 'success');
  });

  /* ==================== PHASE 2 PRO TOOLS: CROP, COMPRESS, OCR, MULTI-TAB ==================== */
  // --- Crop Pages Modal ---
  const cropModal = document.getElementById('cropModal');
  function openCropModal() {
    const pg = currentPage();
    if (!pg) return;
    const c = pg.crop || { top: 0, right: 0, bottom: 0, left: 0 };
    document.getElementById('inputCropTop').value = c.top || 0;
    document.getElementById('inputCropBottom').value = c.bottom || 0;
    document.getElementById('inputCropLeft').value = c.left || 0;
    document.getElementById('inputCropRight').value = c.right || 0;
    document.getElementById('chkCropAllPages').checked = false;
    cropModal.classList.add('open');
  }
  function closeCropModal() { cropModal.classList.remove('open'); }
  document.getElementById('btnOpenCropModal').addEventListener('click', openCropModal);
  document.getElementById('btnCloseCrop').addEventListener('click', closeCropModal);
  document.getElementById('btnCancelCrop').addEventListener('click', closeCropModal);
  document.getElementById('btnResetCrop').addEventListener('click', function () {
    const applyAll = document.getElementById('chkCropAllPages').checked;
    const targets = applyAll ? state.pages : [currentPage()].filter(Boolean);
    targets.forEach(function (pg) { pg.crop = null; });
    pushHistory();
    renderAll();
    closeCropModal();
    showToast('Reset crop margins', 'success');
  });
  document.getElementById('btnApplyCrop').addEventListener('click', function () {
    const rawCrop = {
      top: Number(document.getElementById('inputCropTop').value) || 0,
      bottom: Number(document.getElementById('inputCropBottom').value) || 0,
      left: Number(document.getElementById('inputCropLeft').value) || 0,
      right: Number(document.getElementById('inputCropRight').value) || 0
    };
    const applyAll = document.getElementById('chkCropAllPages').checked;
    const targets = applyAll ? state.pages : [currentPage()].filter(Boolean);
    targets.forEach(function (pg) {
      const norm = window.PDFStudioProTools.normalizeCropMargins(getEffectivePageSize(pg), rawCrop);
      pg.crop = window.PDFStudioProTools.hasActiveCrop(norm) ? norm : null;
    });
    pushHistory();
    renderAll();
    closeCropModal();
    showToast('Applied crop to ' + targets.length + ' page' + (targets.length > 1 ? 's' : ''), 'success');
  });

  // --- Compress PDF Modal ---
  const compressModal = document.getElementById('compressModal');
  function openCompressModal() {
    document.getElementById('inputCompressFilename').value = (state.docTitle || 'document') + '_compressed.pdf';
    compressModal.classList.add('open');
  }
  function closeCompressModal() { compressModal.classList.remove('open'); }
  document.getElementById('btnOpenCompressModal').addEventListener('click', openCompressModal);
  document.getElementById('btnCloseCompress').addEventListener('click', closeCompressModal);
  document.getElementById('btnCancelCompress').addEventListener('click', closeCompressModal);
  document.getElementById('btnConfirmCompress').addEventListener('click', function () {
    const presetKey = document.getElementById('selectCompressPreset').value || 'balanced';
    const preset = (window.PDFStudioProTools && window.PDFStudioProTools.COMPRESSION_PRESETS[presetKey]) || { scale: 1.35, quality: 0.68 };
    let fname = document.getElementById('inputCompressFilename').value.trim() || ((state.docTitle || 'document') + '_compressed.pdf');
    if (!fname.toLowerCase().endsWith('.pdf')) fname += '.pdf';
    closeCompressModal();
    exportToPDF(null, fname, { enabled: true, scale: preset.scale, quality: preset.quality });
  });

  // --- Offline Windows Native OCR ---
  async function runOfflineOcrOnCurrentPage() {
    const pg = currentPage();
    if (!pg) return;
    if (!window.desktopAPI || typeof window.desktopAPI.ocrRecognizePage !== 'function') {
      showToast('Offline OCR requires the Windows Desktop app.', 'error');
      return;
    }
    setLoading(true, 'Running offline Windows OCR on current page...');
    try {
      const size = getEffectivePageSize(pg);
      const ocrScale = 2;
      const off = document.createElement('canvas');
      off.width = Math.round(size.w * ocrScale);
      off.height = Math.round(size.h * ocrScale);
      const octx = off.getContext('2d');
      drawPageToContext(octx, pg, ocrScale, false, false, []);
      const pngBytes = base64ToUint8(off.toDataURL('image/png').split(',')[1]);
      const lines = await window.desktopAPI.ocrRecognizePage(pngBytes);
      if (!lines || !lines.length) {
        setLoading(false);
        showToast('No text detected on this page.', 'error');
        return;
      }
      const blocks = lines.map(function (ln) {
        const x = ln.x / ocrScale;
        const y = ln.y / ocrScale;
        const w = Math.max(12, ln.w / ocrScale);
        const h = Math.max(10, ln.h / ocrScale);
        const colors = sampleRegionColors(octx, off.width, off.height, x, y, w, h, ocrScale);
        return {
          id: nextId('ocrblk'),
          x: x,
          y: y,
          w: w,
          h: h,
          baselineY: y + h * 0.85,
          fontSize: Math.max(8, Math.round(h * 0.82)),
          fontFamily: '"Segoe UI", Arial, sans-serif',
          fontLabel: 'Segoe UI (OCR)',
          bold: false,
          italic: false,
          text: ln.text,
          maskColor: colors.maskColor,
          color: colors.textColor,
          edited: false
        };
      });
      pg.pdfTextBlocks = blocks;
      setLoading(false);
      setTool('edit-text');
      renderAll();
      showToast('OCR complete: found ' + blocks.length + ' text line(s) — now searchable (Ctrl+F) & editable!', 'success');
    } catch (err) {
      setLoading(false);
      showToast('OCR failed: ' + (err && err.message ? err.message : 'Unknown error'), 'error');
    }
  }
  document.getElementById('btnRunOcr').addEventListener('click', runOfflineOcrOnCurrentPage);

  // --- Multi-Tab Document Manager ---
  const docTabsListEl = document.getElementById('docTabsList');
  const docTabs = [];
  let activeTabId = null;

  function saveActiveTabSnapshot() {
    if (!activeTabId) return;
    const tab = docTabs.find(function (t) { return t.id === activeTabId; });
    if (!tab) return;
    tab.docTitle = state.docTitle;
    tab.pages = state.pages;
    tab.currentPageIndex = state.currentPageIndex;
    tab.selectedId = state.selectedId;
    tab.zoom = state.zoom;
    tab.metadata = Object.assign({}, state.metadata);
    tab.history = state.history;
  }

  function renderDocTabs() {
    if (!docTabsListEl) return;
    docTabsListEl.innerHTML = '';
    docTabs.forEach(function (tab) {
      const isActive = tab.id === activeTabId;
      const btn = document.createElement('div');
      btn.className = 'doc-tab' + (isActive ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.title = tab.docTitle || 'Untitled';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'doc-tab-title';
      titleSpan.textContent = (isActive ? state.docTitle : tab.docTitle) || 'Untitled';
      btn.appendChild(titleSpan);

      const closeBtn = document.createElement('button');
      closeBtn.className = 'doc-tab-close';
      closeBtn.textContent = '✕';
      closeBtn.title = 'Close tab';
      closeBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        closeDocumentTab(tab.id);
      });
      btn.appendChild(closeBtn);

      btn.addEventListener('click', function () {
        if (tab.id !== activeTabId) switchDocumentTab(tab.id);
      });
      docTabsListEl.appendChild(btn);
    });
  }

  function switchDocumentTab(tabId) {
    closeInlineEditor(true);
    saveActiveTabSnapshot();
    const target = docTabs.find(function (t) { return t.id === tabId; });
    if (!target) return;
    activeTabId = target.id;
    state.docTitle = target.docTitle;
    state.pages = target.pages;
    state.currentPageIndex = Math.min(target.currentPageIndex || 0, Math.max(0, state.pages.length - 1));
    state.selectedId = null;
    state.zoom = target.zoom || 0.9;
    state.metadata = Object.assign({ title: '', author: '', subject: '', keywords: '', creator: 'PDF Studio Desktop' }, target.metadata || {});
    state.history = target.history || { past: [], future: [] };
    if (els.docTitleInput) els.docTitleInput.value = state.docTitle;
    updateUndoButtons();
    renderDocTabs();
    renderAll();
  }

  function createNewDocumentTab(title, useCurrentState) {
    closeInlineEditor(true);
    if (!useCurrentState) saveActiveTabSnapshot();
    const tabId = nextId('tab');
    const newTab = useCurrentState
      ? {
          id: tabId,
          docTitle: state.docTitle,
          pages: state.pages,
          currentPageIndex: state.currentPageIndex,
          selectedId: state.selectedId,
          zoom: state.zoom,
          metadata: Object.assign({}, state.metadata),
          history: state.history
        }
      : {
          id: tabId,
          docTitle: title || ('Untitled_' + (docTabs.length + 1)),
          pages: [{
            id: nextId('pg'),
            width: 612,
            height: 792,
            rotation: 0,
            bgType: 'blank',
            bgColor: '#ffffff',
            bgImageDataUrl: null,
            sourcePdfId: null,
            sourcePageIndex: null,
            pdfTextBlocks: [],
            elements: []
          }],
          currentPageIndex: 0,
          selectedId: null,
          zoom: 0.9,
          metadata: { title: '', author: '', subject: '', keywords: '', creator: 'PDF Studio Desktop' },
          history: { past: [], future: [] }
        };
    docTabs.push(newTab);
    if (useCurrentState) {
      activeTabId = tabId;
      renderDocTabs();
    } else {
      activeTabId = tabId;
      state.docTitle = newTab.docTitle;
      state.pages = newTab.pages;
      state.currentPageIndex = 0;
      state.selectedId = null;
      state.zoom = newTab.zoom;
      state.metadata = Object.assign({}, newTab.metadata);
      state.history = newTab.history;
      if (els.docTitleInput) els.docTitleInput.value = state.docTitle;
      pushHistory();
      renderDocTabs();
      renderAll();
      setTimeout(fitZoom, 20);
    }
  }

  function closeDocumentTab(tabId) {
    const idx = docTabs.findIndex(function (t) { return t.id === tabId; });
    if (idx === -1) return;
    if (docTabs.length === 1) {
      // Replace the last tab with a clean blank tab
      docTabs.splice(0, 1);
      activeTabId = null;
      createNewDocumentTab('Untitled_1', false);
      return;
    }
    const wasActive = tabId === activeTabId;
    docTabs.splice(idx, 1);
    if (wasActive) {
      const nextTab = docTabs[Math.max(0, idx - 1)];
      activeTabId = null;
      switchDocumentTab(nextTab.id);
    } else {
      renderDocTabs();
    }
  }

  document.getElementById('btnNewTab').addEventListener('click', function () {
    createNewDocumentTab(null, false);
  });
  if (els.docTitleInput) {
    els.docTitleInput.addEventListener('input', function () {
      const active = docTabs.find(function (t) { return t.id === activeTabId; });
      if (active) active.docTitle = state.docTitle;
      renderDocTabs();
    });
  }

  const btnToggleSnap = document.getElementById('btnToggleSnap');
  if (btnToggleSnap) {
    btnToggleSnap.addEventListener('click', function () {
      state.snapGuides = !state.snapGuides;
      btnToggleSnap.classList.toggle('btn-active', state.snapGuides);
      showToast('Smart Alignment & Margin Guides: ' + (state.snapGuides ? 'ON' : 'OFF'), 'success');
    });
  }

  // --- Universal Offline File Converter Modal ---
  const convertModal = document.getElementById('convertModal');
  const selectConvertExportFormat = document.getElementById('selectConvertExportFormat');
  const convertPageScopeRow = document.getElementById('convertPageScopeRow');

  function syncConvertScopeVisibility() {
    const fmt = selectConvertExportFormat ? selectConvertExportFormat.value : 'jpg';
    const isImage = fmt === 'jpg' || fmt === 'png' || fmt === 'webp';
    if (convertPageScopeRow) convertPageScopeRow.style.display = isImage ? 'flex' : 'none';
  }
  function openConvertModal() {
    syncConvertScopeVisibility();
    convertModal.classList.add('open');
  }
  function closeConvertModal() { convertModal.classList.remove('open'); }
  document.getElementById('btnOpenConvertModal').addEventListener('click', openConvertModal);
  document.getElementById('btnCloseConvert').addEventListener('click', closeConvertModal);
  document.getElementById('btnCancelConvert').addEventListener('click', closeConvertModal);
  if (selectConvertExportFormat) {
    selectConvertExportFormat.addEventListener('change', syncConvertScopeVisibility);
  }

  document.getElementById('btnRunConvertExport').addEventListener('click', async function () {
    closeInlineEditor(true);
    const fmt = selectConvertExportFormat.value;
    const scope = document.getElementById('selectConvertScope').value;
    const baseName = (state.docTitle || 'document').replace(/[^\w\-. ]+/g, '_');

    if (fmt === 'word' || fmt === 'txt' || fmt === 'html') {
      let content = '';
      let mime = 'text/plain;charset=utf-8';
      let ext = '.txt';
      if (fmt === 'word') {
        content = window.PDFStudioProTools.exportPagesToWordDoc(state.pages, state.docTitle);
        mime = 'application/msword;charset=utf-8';
        ext = '.doc';
      } else if (fmt === 'html') {
        content = window.PDFStudioProTools.exportPagesToHtml(state.pages, state.docTitle);
        mime = 'text/html;charset=utf-8';
        ext = '.html';
      } else {
        content = window.PDFStudioProTools.exportPagesToPlainText(state.pages);
      }
      closeConvertModal();
      const blob = new Blob([content], { type: mime });
      if (window.desktopAPI && window.desktopAPI.isDesktop) {
        const buf = await blob.arrayBuffer();
        const res = await window.desktopAPI.saveFile({
          title: 'Save Converted File',
          defaultName: baseName + ext,
          filters: [{ name: fmt.toUpperCase() + ' File', extensions: [ext.slice(1)] }],
          bytes: new Uint8Array(buf)
        });
        if (res && res.saved) showToast('Converted & saved to ' + res.filePath, 'success');
      } else {
        triggerDownload(blob, baseName + ext);
      }
      return;
    }

    // Image export (JPG / PNG / WebP)
    const mimeMap = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
    const extMap = { jpg: '.jpg', png: '.png', webp: '.webp' };
    const mime = mimeMap[fmt] || 'image/jpeg';
    const ext = extMap[fmt] || '.jpg';
    const indices = scope === 'current'
      ? [state.currentPageIndex]
      : state.pages.map(function (_p, idx) { return idx; });

    closeConvertModal();
    setLoading(true, 'Converting ' + indices.length + ' page(s) to ' + fmt.toUpperCase() + '...');
    try {
      const renderedFiles = [];
      for (let i = 0; i < indices.length; i++) {
        const pg = state.pages[indices[i]];
        const size = getEffectivePageSize(pg);
        const off = document.createElement('canvas');
        off.width = Math.round(size.w * 2);
        off.height = Math.round(size.h * 2);
        drawPageToContext(off.getContext('2d'), pg, 2, false, false);
        const dataUrl = fmt === 'png' ? off.toDataURL(mime) : off.toDataURL(mime, 0.92);
        renderedFiles.push({
          name: baseName + '_page_' + (indices[i] + 1) + ext,
          bytes: base64ToUint8(dataUrl.split(',')[1])
        });
      }
      setLoading(false);

      if (renderedFiles.length === 1) {
        const blob = new Blob([renderedFiles[0].bytes], { type: mime });
        if (window.desktopAPI && window.desktopAPI.isDesktop) {
          const res = await window.desktopAPI.saveFile({
            title: 'Save Converted Image',
            defaultName: renderedFiles[0].name,
            filters: [{ name: fmt.toUpperCase() + ' Image', extensions: [ext.slice(1)] }],
            bytes: renderedFiles[0].bytes
          });
          if (res && res.saved) showToast('Saved ' + res.filePath, 'success');
        } else {
          triggerDownload(blob, renderedFiles[0].name);
        }
      } else if (window.desktopAPI && typeof window.desktopAPI.saveMultipleToFolder === 'function') {
        const res = await window.desktopAPI.saveMultipleToFolder({
          title: 'Choose Folder for ' + renderedFiles.length + ' ' + fmt.toUpperCase() + ' Images',
          files: renderedFiles
        });
        if (res && res.saved) {
          showToast('Exported ' + res.count + ' ' + fmt.toUpperCase() + ' images to ' + res.dir, 'success');
        }
      }
    } catch (err) {
      setLoading(false);
      showToast('Conversion failed: ' + (err && err.message ? err.message : 'Unknown error'), 'error');
    }
  });

  // Convert Images (JPG / PNG / WebP) -> PDF
  document.getElementById('btnConvertImagesToPdf').addEventListener('click', async function () {
    if (!window.desktopAPI || typeof window.desktopAPI.openMultipleFiles !== 'function') {
      showToast('Batch Image-to-PDF requires the Windows Desktop app.', 'error');
      return;
    }
    const files = await window.desktopAPI.openMultipleFiles({
      title: 'Select Images to Convert to PDF (Multi-Select Supported)',
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }]
    });
    if (!files || !files.length) return;
    closeConvertModal();
    setLoading(true, 'Converting ' + files.length + ' image(s) to PDF...');
    try {
      const pages = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const ext = f.name.toLowerCase().endsWith('.png') ? 'image/png' : (f.name.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg');
        const blob = new Blob([f.bytes], { type: ext });
        const dataUrl = await new Promise(function (resolve, reject) {
          const r = new FileReader();
          r.onload = function () { resolve(r.result); };
          r.onerror = reject;
          r.readAsDataURL(blob);
        });
        const img = await new Promise(function (resolve, reject) {
          const im = new Image();
          im.onload = function () { resolve(im); };
          im.onerror = reject;
          im.src = dataUrl;
        });
        const maxW = 612;
        const scale = img.width > maxW ? (maxW / img.width) : 1;
        pages.push({
          id: nextId('pg'),
          width: Math.round(img.width * scale),
          height: Math.round(img.height * scale),
          rotation: 0,
          bgType: 'blank',
          bgColor: '#ffffff',
          bgImageDataUrl: dataUrl,
          sourcePdfId: null,
          sourcePageIndex: null,
          pdfTextBlocks: [],
          elements: []
        });
      }
      const title = files[0].name.replace(/\.[^.]+$/, '') + (files.length > 1 ? '_converted' : '');
      createNewDocumentTab(title, false);
      state.pages = pages;
      state.currentPageIndex = 0;
      state.docTitle = title;
      if (els.docTitleInput) els.docTitleInput.value = title;
      saveActiveTabSnapshot();
      pushHistory();
      renderDocTabs();
      renderAll();
      setTimeout(fitZoom, 30);
      setLoading(false);
      showToast('Converted ' + files.length + ' image(s) into a ' + pages.length + '-page PDF! Click Export PDF to save.', 'success');
    } catch (err) {
      setLoading(false);
      showToast('Image-to-PDF failed: ' + (err && err.message ? err.message : 'Unknown error'), 'error');
    }
  });

  // Convert Word (.docx / .doc) -> PDF
  document.getElementById('btnConvertWordToPdf').addEventListener('click', async function () {
    if (!window.desktopAPI || typeof window.desktopAPI.convertWordToPdf !== 'function') {
      showToast('Word-to-PDF requires the Windows Desktop app.', 'error');
      return;
    }
    const picked = await window.desktopAPI.openFile({
      title: 'Select Word Document (.docx / .doc) to Convert to PDF',
      filters: [{ name: 'Word Documents', extensions: ['docx', 'doc'] }]
    });
    if (!picked || !picked.bytes) return;
    closeConvertModal();
    setLoading(true, 'Converting Word document to PDF...');
    try {
      const res = await window.desktopAPI.convertWordToPdf({ name: picked.name, bytes: picked.bytes });
      const title = picked.name.replace(/\.(docx|doc)$/i, '');
      if (res && res.mode === 'pdf' && res.bytes) {
        createNewDocumentTab(title, false);
        const fileObj = new File([res.bytes], title + '.pdf', { type: 'application/pdf' });
        await handleFileImport(fileObj, false);
        showToast('Converted Word document to PDF!', 'success');
      } else if (res && res.mode === 'text') {
        const textPages = window.PDFStudioProTools.buildTextPagesFromString(res.text || '', nextId);
        createNewDocumentTab(title, false);
        state.pages = textPages;
        state.currentPageIndex = 0;
        state.docTitle = title;
        if (els.docTitleInput) els.docTitleInput.value = title;
        saveActiveTabSnapshot();
        pushHistory();
        renderDocTabs();
        renderAll();
        setTimeout(fitZoom, 30);
        setLoading(false);
        showToast('Converted .docx to ' + textPages.length + '-page editable PDF!', 'success');
      }
    } catch (err) {
      setLoading(false);
      showToast('Word-to-PDF failed: ' + (err && err.message ? err.message : 'Unknown error'), 'error');
    }
  });

  // Convert Text / Markdown (.txt / .md) -> PDF
  document.getElementById('btnConvertTextToPdf').addEventListener('click', async function () {
    if (!window.desktopAPI || typeof window.desktopAPI.openFile !== 'function') {
      showToast('Text-to-PDF requires the Windows Desktop app.', 'error');
      return;
    }
    const picked = await window.desktopAPI.openFile({
      title: 'Select Text or Markdown File to Convert to PDF',
      filters: [{ name: 'Text & Markdown', extensions: ['txt', 'md'] }]
    });
    if (!picked || !picked.bytes) return;
    closeConvertModal();
    const text = new TextDecoder('utf-8').decode(picked.bytes);
    const title = picked.name.replace(/\.(txt|md)$/i, '');
    const textPages = window.PDFStudioProTools.buildTextPagesFromString(text, nextId);
    createNewDocumentTab(title, false);
    state.pages = textPages;
    state.currentPageIndex = 0;
    state.docTitle = title;
    if (els.docTitleInput) els.docTitleInput.value = title;
    saveActiveTabSnapshot();
    pushHistory();
    renderDocTabs();
    renderAll();
    setTimeout(fitZoom, 30);
    showToast('Converted ' + picked.name + ' to ' + textPages.length + '-page vector PDF!', 'success');
  });

  // --- Password Protection / Encryption Modal ---
  const securityModal = document.getElementById('securityModal');
  const securityStatusLabel = document.getElementById('securityStatusLabel');
  const btnOpenSecurityModal = document.getElementById('btnOpenSecurityModal');

  function openSecurityModal() {
    const sec = state.security || {};
    document.getElementById('inputUserPassword').value = sec.userPassword || '';
    document.getElementById('inputOwnerPassword').value = sec.ownerPassword || '';
    document.getElementById('chkAllowPrint').checked = !sec.permissions || sec.permissions.printing !== false;
    document.getElementById('chkAllowCopy').checked = !sec.permissions || sec.permissions.copying !== false;
    securityStatusLabel.textContent = sec.userPassword
      ? 'Encryption is ACTIVE — exported PDFs will require this password.'
      : 'No password set (PDF exports unencrypted).';
    securityModal.classList.add('open');
  }
  function closeSecurityModal() { securityModal.classList.remove('open'); }
  btnOpenSecurityModal.addEventListener('click', openSecurityModal);
  document.getElementById('btnCloseSecurity').addEventListener('click', closeSecurityModal);
  document.getElementById('btnCancelSecurity').addEventListener('click', closeSecurityModal);
  document.getElementById('btnClearSecurity').addEventListener('click', function () {
    state.security = null;
    btnOpenSecurityModal.classList.remove('active');
    closeSecurityModal();
    showToast('Password protection removed', 'success');
  });
  document.getElementById('btnSaveSecurity').addEventListener('click', function () {
    const userPassword = document.getElementById('inputUserPassword').value;
    const ownerPassword = document.getElementById('inputOwnerPassword').value;
    if (!userPassword && !ownerPassword) {
      showToast('Enter at least an Open Password to encrypt the PDF.', 'error');
      return;
    }
    state.security = {
      userPassword: userPassword,
      ownerPassword: ownerPassword || userPassword,
      permissions: {
        printing: document.getElementById('chkAllowPrint').checked,
        copying: document.getElementById('chkAllowCopy').checked,
        modifying: true
      }
    };
    btnOpenSecurityModal.classList.add('active');
    closeSecurityModal();
    showToast('RC4-128 password encryption enabled — applied on Export PDF!', 'success');
  });

  // --- Legal Bates Numbering Modal ---
  const batesModal = document.getElementById('batesModal');
  const batesPreviewLabel = document.getElementById('batesPreviewLabel');
  function updateBatesPreview() {
    if (!batesPreviewLabel || !window.PDFStudioProTools) return;
    batesPreviewLabel.textContent = window.PDFStudioProTools.formatBatesNumber(0, {
      prefix: document.getElementById('inputBatesPrefix').value,
      startNumber: document.getElementById('inputBatesStart').value,
      digits: document.getElementById('inputBatesDigits').value,
      suffix: document.getElementById('inputBatesSuffix').value
    });
  }
  ['inputBatesPrefix', 'inputBatesStart', 'inputBatesDigits', 'inputBatesSuffix'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateBatesPreview);
  });
  function openBatesModal() { updateBatesPreview(); batesModal.classList.add('open'); }
  function closeBatesModal() { batesModal.classList.remove('open'); }
  document.getElementById('btnOpenBatesModal').addEventListener('click', openBatesModal);
  document.getElementById('btnCloseBates').addEventListener('click', closeBatesModal);
  document.getElementById('btnCancelBates').addEventListener('click', closeBatesModal);
  document.getElementById('btnClearBates').addEventListener('click', function () {
    state.pages.forEach(function (pg) {
      pg.elements = (pg.elements || []).filter(function (el) { return !el.isBates; });
    });
    pushHistory();
    renderAll();
    closeBatesModal();
    showToast('Cleared Bates numbering', 'success');
  });
  document.getElementById('btnApplyBates').addEventListener('click', function () {
    const opts = {
      prefix: document.getElementById('inputBatesPrefix').value,
      startNumber: document.getElementById('inputBatesStart').value,
      digits: document.getElementById('inputBatesDigits').value,
      suffix: document.getElementById('inputBatesSuffix').value,
      position: document.getElementById('selectBatesPosition').value,
      color: document.getElementById('inputBatesColor').value
    };
    state.pages.forEach(function (pg, idx) {
      pg.elements = (pg.elements || []).filter(function (el) { return !el.isBates; });
      pg.elements.push(window.PDFStudioProTools.buildBatesElement(getEffectivePageSize(pg), idx, opts, nextId('bates')));
    });
    pushHistory();
    renderAll();
    closeBatesModal();
    showToast('Applied Bates numbering to ' + state.pages.length + ' page(s)', 'success');
  });

  // --- Batch Processing Multiple PDFs Modal ---
  const batchModal = document.getElementById('batchModal');
  const selectBatchAction = document.getElementById('selectBatchAction');
  const batchParamLabel = document.getElementById('batchParamLabel');
  const inputBatchParam = document.getElementById('inputBatchParam');
  function syncBatchParamUI() {
    const act = selectBatchAction.value;
    if (act === 'bates') {
      batchParamLabel.textContent = 'Bates Prefix';
      inputBatchParam.type = 'text';
      inputBatchParam.value = 'BATCH-';
    } else if (act === 'watermark') {
      batchParamLabel.textContent = 'Watermark Text';
      inputBatchParam.type = 'text';
      inputBatchParam.value = 'CONFIDENTIAL';
    } else {
      batchParamLabel.textContent = 'Open Password';
      inputBatchParam.type = 'password';
      inputBatchParam.value = '';
    }
  }
  selectBatchAction.addEventListener('change', syncBatchParamUI);
  function openBatchModal() { syncBatchParamUI(); batchModal.classList.add('open'); }
  function closeBatchModal() { batchModal.classList.remove('open'); }
  document.getElementById('btnOpenBatchModal').addEventListener('click', openBatchModal);
  document.getElementById('btnCloseBatch').addEventListener('click', closeBatchModal);
  document.getElementById('btnCancelBatch').addEventListener('click', closeBatchModal);
  document.getElementById('btnRunBatch').addEventListener('click', async function () {
    if (!window.desktopAPI || typeof window.desktopAPI.openMultipleFiles !== 'function') {
      showToast('Batch processing requires the Windows Desktop app.', 'error');
      return;
    }
    const action = selectBatchAction.value;
    const paramVal = inputBatchParam.value.trim();
    if (!paramVal) {
      showToast('Enter a value for ' + batchParamLabel.textContent, 'error');
      return;
    }
    const files = await window.desktopAPI.openMultipleFiles({
      title: 'Select PDFs to Batch Process',
      filters: [{ name: 'PDF Documents', extensions: ['pdf'] }]
    });
    if (!files || !files.length) return;
    closeBatchModal();
    setLoading(true, 'Batch processing ' + files.length + ' PDF(s)...');
    try {
      const outFiles = [];
      let batesCounter = 0;
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi];
        setLoading(true, 'Batch processing ' + (fi + 1) + ' of ' + files.length + ': ' + f.name);
        const srcDoc = await window.PDFLib.PDFDocument.load(f.bytes, { ignoreEncryption: true });
        const pageCount = srcDoc.getPageCount();
        const batchStore = new Map([['batch_src', f.bytes]]);
        const pages = [];
        for (let pi = 0; pi < pageCount; pi++) {
          const pSize = srcDoc.getPage(pi).getSize();
          const elsList = [];
          if (action === 'bates') {
            elsList.push(window.PDFStudioProTools.buildBatesElement({ w: pSize.width, h: pSize.height }, batesCounter++, { prefix: paramVal, startNumber: 1, digits: 6 }));
          } else if (action === 'watermark') {
            elsList.push(window.PDFStudioProTools.buildWatermarkElement({ w: pSize.width, h: pSize.height }, { text: paramVal }));
          }
          pages.push({
            id: 'bp_' + pi,
            width: pSize.width,
            height: pSize.height,
            rotation: 0,
            sourcePdfId: 'batch_src',
            sourcePageIndex: pi,
            elements: elsList
          });
        }
        const res = await window.PDFStudioExporter.exportDocumentToPdfBytes({
          pages: pages,
          sourcePdfStore: batchStore,
          PDFLib: window.PDFLib,
          encryption: action === 'encrypt' ? { userPassword: paramVal, ownerPassword: paramVal } : null,
          securityModule: window.PDFStudioSecurity
        });
        outFiles.push({
          name: f.name.replace(/\.pdf$/i, '') + '_' + action + '.pdf',
          bytes: res.pdfBytes
        });
      }
      setLoading(false);
      const saved = await window.desktopAPI.saveMultipleToFolder({
        title: 'Choose Output Folder for ' + outFiles.length + ' Processed PDFs',
        files: outFiles
      });
      if (saved && saved.saved) {
        showToast('Batch processed ' + saved.count + ' PDF(s) into ' + saved.dir, 'success');
      }
    } catch (err) {
      setLoading(false);
      showToast('Batch processing failed: ' + (err && err.message ? err.message : 'Unknown error'), 'error');
    }
  });

  /* ==================== INIT ==================== */
  loadPrefs();
  initFontLibrary();
  createSampleDocument();
  pushHistory();
  createNewDocumentTab(state.docTitle, true);
  renderAll();
  setTimeout(fitZoom, 30);
  window.addEventListener('resize', function () { renderCanvas(); });
})();
