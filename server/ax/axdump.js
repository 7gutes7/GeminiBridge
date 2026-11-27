// server/ax/axdump.js
// Script JXA ejecutado mediante: /usr/bin/osascript -l JavaScript server/ax/axdump.js

const ALLOWED_ROLES = {
  AXButton: true,
  AXTextField: true,
  AXTextArea: true,
  AXSecureTextField: true,
  AXCheckBox: true,
  AXRadioButton: true,
  AXPopUpButton: true,
  AXMenuItem: true,
  AXMenuButton: true,
  AXLink: true,
  AXTab: true,
  AXCell: true,
  AXStaticText: true,
  AXComboBox: true,
  AXSlider: true
};

const MAX_DEPTH = 8;
const MAX_NODES = 400;
const INTERNAL_TIMEOUT_MS = 2500;

function safeGet(fn, fallback) {
  try {
    const val = fn();
    return val === undefined ? fallback : val;
  } catch (e) {
    return fallback;
  }
}

function readFrame(node) {
  const pos = safeGet(function () { return node.position(); }, null);
  const sz = safeGet(function () { return node.size(); }, null);
  if (!pos || !sz || pos.length < 2 || sz.length < 2) {
    return null;
  }
  const x = Number(pos[0]);
  const y = Number(pos[1]);
  const w = Number(sz[0]);
  const h = Number(sz[1]);
  if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) {
    return null;
  }
  return { x: x, y: y, w: w, h: h };
}

function toTextValue(val) {
  if (val === null || val === undefined) return null;
  const t = typeof val;
  if (t === 'string') return val;
  if (t === 'number' || t === 'boolean') return String(val);
  return null;
}

function run() {
  const startedAt = Date.now();
  const se = Application('System Events');
  const procs = safeGet(function () {
    return se.processes.whose({ frontmost: true });
  }, null);

  if (!procs || procs.length === 0) {
    return JSON.stringify({
      app: { name: '', bundleId: '' },
      windows: [],
      elements: []
    });
  }

  const proc = procs[0];
  const app = {
    name: String(safeGet(function () { return proc.name(); }, '') || ''),
    bundleId: String(safeGet(function () { return proc.bundleIdentifier(); }, '') || '')
  };

  const windows = [];
  const elements = [];
  const queue = [];

  const winList = safeGet(function () { return proc.windows; }, null);
  const winCount = winList ? safeGet(function () { return winList.length; }, 0) : 0;

  for (let wi = 0; wi < winCount; wi++) {
    if (Date.now() - startedAt > INTERNAL_TIMEOUT_MS) break;
    const win = winList[wi];
    const wTitle = String(safeGet(function () { return win.title(); }, '') || '');
    const wFrame = readFrame(win);
    windows.push({ title: wTitle, frame: wFrame });

    const children = safeGet(function () { return win.uiElements; }, null);
    const childCount = children ? safeGet(function () { return children.length; }, 0) : 0;
    for (let ci = 0; ci < childCount; ci++) {
      queue.push({ node: children[ci], path: [wi, ci], depth: 1 });
    }
  }

  let visited = 0;
  let head = 0;

  while (head < queue.length && visited < MAX_NODES) {
    if (Date.now() - startedAt > INTERNAL_TIMEOUT_MS) break;
    const item = queue[head++];
    visited++;

    const node = item.node;
    const rawRole = String(safeGet(function () { return node.role(); }, '') || '');
    // Leer subrole de forma segura aunque no sea necesario en todos los nodos
    safeGet(function () { return node.subrole(); }, null);

    if (ALLOWED_ROLES[rawRole]) {
      const frame = readFrame(node);
      if (frame && frame.w > 0 && frame.h > 0) {
        const isSecure = rawRole === 'AXSecureTextField';
        const titleRaw =
          safeGet(function () { return node.title(); }, null) ||
          safeGet(function () { return node.name(); }, null) ||
          safeGet(function () { return node.description(); }, null);
        const title = titleRaw ? String(titleRaw).trim() : '';

        // Para AXSecureTextField NUNCA leer value
        const value = isSecure
          ? null
          : toTextValue(safeGet(function () { return node.value(); }, null));

        const keepStatic = rawRole !== 'AXStaticText' || title.length > 0 || (value !== null && value.trim().length > 0);
        if (keepStatic) {
          const enabledVal = safeGet(function () { return node.enabled(); }, true);
          const focusedVal = safeGet(function () { return node.focused(); }, false);

          elements.push({
            path: item.path,
            role: isSecure ? 'secure_field' : rawRole,
            title: title,
            value: value,
            enabled: enabledVal === null ? true : Boolean(enabledVal),
            focused: Boolean(focusedVal),
            frame: frame
          });
        }
      }
    }

    if (item.depth < MAX_DEPTH && visited < MAX_NODES) {
      const children = safeGet(function () { return node.uiElements; }, null);
      const childCount = children ? safeGet(function () { return children.length; }, 0) : 0;
      for (let ci = 0; ci < childCount; ci++) {
        if (queue.length >= MAX_NODES * 2) break;
        queue.push({
          node: children[ci],
          path: item.path.concat([ci]),
          depth: item.depth + 1
        });
      }
    }
  }

  return JSON.stringify({
    app: app,
    windows: windows,
    elements: elements
  });
}
