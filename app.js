(() => {
  const stage = document.getElementById('stage');
  const dropzone = document.getElementById('dropzone');
  const canvasWrap = document.getElementById('canvasWrap');
  const canvas = document.getElementById('editorCanvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const fileInput = document.getElementById('fileInput');
  const sampleBtn = document.getElementById('sampleBtn');
  const newImageBtn = document.getElementById('newImageBtn');
  const imageMeta = document.getElementById('imageMeta');
  const blurStrengthInput = document.getElementById('blurStrength');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const resetBtn = document.getElementById('resetBtn');
  const copyBtn = document.getElementById('copyBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const autoRedactBtn = document.getElementById('autoRedactBtn');
  const scanOverlay = document.getElementById('scanOverlay');
  const scanText = document.getElementById('scanText');
  const toast = document.getElementById('toast');
  const toolBtns = document.querySelectorAll('.tool-btn');

  let baseImage = null;
  let cachedSensitiveBoxes = null;
  let currentTool = 'pixelate';
  let actions = [];
  let redoStack = [];
  let isDrawing = false;
  let startX = 0;
  let startY = 0;
  let currentRect = null;
  let toastTimer = null;

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 2400);
  }

  function updateButtons() {
    const hasImg = !!baseImage;
    undoBtn.disabled = actions.length === 0;
    redoBtn.disabled = redoStack.length === 0;
    resetBtn.disabled = actions.length === 0;
    copyBtn.disabled = !hasImg;
    downloadBtn.disabled = !hasImg;
    autoRedactBtn.disabled = !hasImg;
  }

  function loadImageFromSource(img, label) {
    baseImage = img;
    cachedSensitiveBoxes = null;
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    actions = [];
    redoStack = [];
    dropzone.classList.add('hidden');
    canvasWrap.classList.remove('hidden');
    imageMeta.textContent = `${label} • ${canvas.width} × ${canvas.height}px`;
    render();
    updateButtons();
  }

  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please select a valid image file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => loadImageFromSource(img, file.name || 'Pasted screenshot');
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function createSampleScreenshot() {
    const off = document.createElement('canvas');
    off.width = 900;
    off.height = 520;
    const o = off.getContext('2d');

    o.fillStyle = '#0f172a';
    o.fillRect(0, 0, off.width, off.height);

    // Header bar
    o.fillStyle = '#1e293b';
    o.fillRect(0, 0, off.width, 54);
    o.fillStyle = '#e2e8f0';
    o.font = 'bold 18px sans-serif';
    o.fillText('Billing & API Settings — Sample Dashboard', 24, 34);

    // Cards
    const rows = [
      ['Account Email:', 'alex.founder@company-secret.io'],
      ['Live API Key:', ['sk', 'live', '51Nx92kLmP09qRt88xYz2026'].join('_')],
      ['Monthly Revenue:', '$14,820.50 USD'],
      ['Customer Phone:', '+1 (415) 555-0194'],
    ];

    rows.forEach(([k, v], i) => {
      const y = 96 + i * 86;
      o.fillStyle = '#1e293b';
      o.fillRect(28, y, 844, 66);
      o.strokeStyle = '#334155';
      o.strokeRect(28, y, 844, 66);

      o.fillStyle = '#94a3b8';
      o.font = '15px sans-serif';
      o.fillText(k, 48, y + 38);

      o.fillStyle = '#f8fafc';
      o.font = 'bold 17px monospace';
      o.fillText(v, 240, y + 38);
    });

    o.fillStyle = '#64748b';
    o.font = '14px sans-serif';
    o.fillText('Tip: Drag across any sensitive field above to blur or blackout!', 28, 476);

    const img = new Image();
    img.onload = () => loadImageFromSource(img, 'sample-dashboard.png');
    img.src = off.toDataURL('image/png');
  }

  function applyPixelate(x, y, w, h, blockSize) {
    const rx = Math.max(0, Math.floor(x));
    const ry = Math.max(0, Math.floor(y));
    const rw = Math.min(canvas.width - rx, Math.ceil(w));
    const rh = Math.min(canvas.height - ry, Math.ceil(h));
    if (rw <= 0 || rh <= 0) return;

    const imgData = ctx.getImageData(rx, ry, rw, rh);
    const data = imgData.data;

    for (let py = 0; py < rh; py += blockSize) {
      for (let px = 0; px < rw; px += blockSize) {
        let r = 0, g = 0, b = 0, count = 0;
        const maxY = Math.min(py + blockSize, rh);
        const maxX = Math.min(px + blockSize, rw);

        for (let yy = py; yy < maxY; yy++) {
          for (let xx = px; xx < maxX; xx++) {
            const idx = (yy * rw + xx) * 4;
            r += data[idx];
            g += data[idx + 1];
            b += data[idx + 2];
            count++;
          }
        }
        r = Math.round(r / count);
        g = Math.round(g / count);
        b = Math.round(b / count);

        for (let yy = py; yy < maxY; yy++) {
          for (let xx = px; xx < maxX; xx++) {
            const idx = (yy * rw + xx) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(imgData, rx, ry);
  }

  function drawAction(a) {
    if (a.tool === 'pixelate') {
      applyPixelate(a.x, a.y, a.w, a.h, a.strength);
    } else if (a.tool === 'blackout') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(a.x, a.y, a.w, a.h);
    } else if (a.tool === 'highlight') {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
      ctx.fillRect(a.x, a.y, a.w, a.h);
    } else if (a.tool === 'box') {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = Math.max(3, Math.round(canvas.width / 300));
      ctx.strokeRect(a.x, a.y, a.w, a.h);
    }
  }

  function render() {
    if (!baseImage) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(baseImage, 0, 0);
    for (const a of actions) drawAction(a);
    if (currentRect) {
      drawAction(currentRect);
      ctx.save();
      ctx.strokeStyle = '#818cf8';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeRect(currentRect.x, currentRect.y, currentRect.w, currentRect.h);
      ctx.restore();
    }
  }

  function getCanvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  // Pointer events
  canvas.addEventListener('pointerdown', (e) => {
    if (!baseImage) return;
    isDrawing = true;
    canvas.setPointerCapture(e.pointerId);
    const pos = getCanvasCoords(e);
    startX = pos.x;
    startY = pos.y;
    currentRect = null;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isDrawing) return;
    const pos = getCanvasCoords(e);
    const x = Math.min(startX, pos.x);
    const y = Math.min(startY, pos.y);
    const w = Math.abs(pos.x - startX);
    const h = Math.abs(pos.y - startY);
    currentRect = {
      tool: currentTool,
      x, y, w, h,
      strength: parseInt(blurStrengthInput.value, 10) || 14,
    };
    render();
  });

  canvas.addEventListener('pointerup', () => {
    if (!isDrawing) return;
    isDrawing = false;
    if (currentRect && currentRect.w > 4 && currentRect.h > 4) {
      actions.push(currentRect);
      redoStack = [];
    }
    currentRect = null;
    render();
    updateButtons();
  });

  // Tool selection
  toolBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      toolBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentTool = btn.dataset.tool;
    });
  });

  // Undo / Redo / Reset
  function undo() {
    if (!actions.length) return;
    redoStack.push(actions.pop());
    render();
    updateButtons();
  }

  function redo() {
    if (!redoStack.length) return;
    actions.push(redoStack.pop());
    render();
    updateButtons();
  }

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  resetBtn.addEventListener('click', () => {
    actions = [];
    redoStack = [];
    render();
    updateButtons();
    showToast('Cleared all redactions.');
  });

  // Export
  downloadBtn.addEventListener('click', () => {
    if (!baseImage) return;
    const link = document.createElement('a');
    link.download = `redactsnap-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Downloaded redacted PNG!');
  });

  copyBtn.addEventListener('click', async () => {
    if (!baseImage) return;
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Copied PNG to clipboard!');
    } catch {
      showToast('Clipboard copy failed — use Download PNG.');
    }
  });

  // Auto-Redact (100% client-side OCR via lazy-loaded Tesseract.js)
  let tesseractPromise = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (!tesseractPromise) {
      tesseractPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
        s.onload = () => resolve(window.Tesseract);
        s.onerror = () => reject(new Error('Failed to load local OCR engine'));
        document.head.appendChild(s);
      });
    }
    return tesseractPromise;
  }

  const SENSITIVE_PATTERNS = [
    /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/, // Emails
    /^(sk_live_|sk_test_|pk_live_|ghp_|gho_|AIza|xoxb-|xoxp-)[A-Za-z0-9_-]{8,}$/, // API keys
    /^(?:\d[ -]*?){13,16}$/, // Card-like numbers
    /^(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}$/, // Phone numbers
  ];

  function isSensitiveText(text) {
    const t = (text || '').trim().replace(/^[,.;:!?'"<>[\]{}]+|[,.;:!?'"<>[\]{}]+$/g, '');
    if (t.length < 5) return false;
    return SENSITIVE_PATTERNS.some((rx) => rx.test(t));
  }

  autoRedactBtn.addEventListener('click', async () => {
    if (!baseImage) return;
    const origLabel = autoRedactBtn.innerHTML;
    const pad = Math.max(4, Math.round(canvas.width * 0.004));
    const strength = parseInt(blurStrengthInput.value, 10) || 14;

    try {
      if (!cachedSensitiveBoxes) {
        autoRedactBtn.disabled = true;
        autoRedactBtn.textContent = 'Scanning...';
        scanText.textContent = 'Loading local OCR engine...';
        scanOverlay.classList.remove('hidden');

        const Tesseract = await loadTesseract();
        const result = await Tesseract.recognize(baseImage, 'eng', {
          logger: (m) => {
            if (m.status === 'recognizing text') {
              const pct = Math.round((m.progress || 0) * 100);
              scanText.textContent = `Scanning locally... ${pct}%`;
            } else if (m.status) {
              scanText.textContent = 'Preparing local OCR...';
            }
          },
        });
        const lines = result?.data?.lines || [];
        const boxes = [];
        const seen = new Set();

        const addBox = (x0, y0, x1, y1) => {
          const key = `${Math.round(x0 / 4)},${Math.round(y0 / 4)},${Math.round(x1 / 4)},${Math.round(y1 / 4)}`;
          if (seen.has(key)) return;
          seen.add(key);
          boxes.push({
            x: Math.max(0, x0 - pad),
            y: Math.max(0, y0 - pad),
            w: (x1 - x0) + pad * 2,
            h: (y1 - y0) + pad * 2,
          });
        };

        for (const line of lines) {
          const words = (line.words || []).filter((w) => w.text && w.bbox);
          for (let i = 0; i < words.length; i++) {
            // Check 1-word to 4-word windows on the same line (catches dotted emails, spaced phones & cards)
            for (let len = 4; len >= 1; len--) {
              if (i + len > words.length) continue;
              const slice = words.slice(i, i + len);
              const joinedSpace = slice.map((w) => w.text.trim()).join(' ');
              const joinedTight = slice.map((w) => w.text.trim()).join('');
              const isMatch = len === 1
                ? isSensitiveText(joinedSpace)
                : (isSensitiveText(joinedSpace) || (joinedTight.includes('@') && isSensitiveText(joinedTight)));
              if (isMatch) {
                const x0 = Math.min(...slice.map((w) => w.bbox.x0));
                const y0 = Math.min(...slice.map((w) => w.bbox.y0));
                const x1 = Math.max(...slice.map((w) => w.bbox.x1));
                const y1 = Math.max(...slice.map((w) => w.bbox.y1));
                addBox(x0, y0, x1, y1);
                i += len - 1;
                break;
              }
            }
          }
        }
        cachedSensitiveBoxes = boxes;
      }

      if (cachedSensitiveBoxes.length > 0) {
        for (const box of cachedSensitiveBoxes) {
          actions.push({ tool: currentTool, ...box, strength });
        }
        redoStack = [];
        render();
        showToast(`Auto-redacted ${cachedSensitiveBoxes.length} sensitive item${cachedSensitiveBoxes.length === 1 ? '' : 's'}!`);
      } else {
        showToast('No emails or keys auto-detected — drag to blur manually.');
      }
    } catch (err) {
      showToast('Auto-redact could not load OCR. You can still drag to blur.');
    } finally {
      scanOverlay.classList.add('hidden');
      autoRedactBtn.innerHTML = origLabel;
      updateButtons();
    }
  });

  // File input & Sample
  fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));
  sampleBtn.addEventListener('click', createSampleScreenshot);
  newImageBtn.addEventListener('click', () => fileInput.click());

  // Drag & drop
  stage.addEventListener('dragover', (e) => {
    e.preventDefault();
    stage.classList.add('drag-over');
  });
  stage.addEventListener('dragleave', () => stage.classList.remove('drag-over'));
  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    stage.classList.remove('drag-over');
    if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
  });

  // Paste & Keyboard shortcuts
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        handleFile(item.getAsFile());
        break;
      }
    }
  });

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    }
  });
})();
