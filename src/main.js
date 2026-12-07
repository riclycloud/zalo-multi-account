// Zalo Multi — mỗi tài khoản Zalo chạy trong một WebContentsView với session (partition)
// riêng, nên cookie / localStorage / IndexedDB hoàn toàn tách biệt giữa các tài khoản.
const path = require('path');
const crypto = require('crypto');
const {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  Tray,
  ipcMain,
  session,
  shell,
  dialog,
  nativeImage,
  systemPreferences,
  clipboard,
} = require('electron');
const Store = require('./store');

const ZALO_URL = 'https://chat.zalo.me/';
const ZALO_HOSTS = ['zalo.me', 'zaloapp.com', 'zadn.vn', 'zdn.vn', 'zalo.vn'];
const SIDEBAR_W = 72;
const COLORS = ['#0068ff', '#00a86b', '#ff6b00', '#9b59b6', '#e91e63', '#00bcd4', '#795548', '#607d8b'];
const ICON_PATH = path.join(__dirname, '..', 'build', 'icon.png');
const isMac = process.platform === 'darwin';

// Zalo Web có thể chặn trình duyệt lạ → giả lập UA của Chrome tương ứng với bản Electron.
const CHROME_UA = isMac
  ? `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`
  : `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
app.userAgentFallback = CHROME_UA;

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let store;
let win = null;
let tray = null;
let modalOpen = false;
let isQuitting = false;
const views = new Map(); // id -> { view, unread }
const configuredSessions = new Set();

const isZaloUrl = (url) => {
  try {
    const { hostname, protocol } = new URL(url);
    if (protocol === 'about:') return true;
    return ZALO_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h));
  } catch {
    return false;
  }
};

const accounts = () => store.get('accounts');
const findAccount = (id) => accounts().find((a) => a.id === id);
const partitionOf = (id) => `persist:zalo-${id}`;

// ---------------------------------------------------------------- session ---

function configureSession(ses) {
  if (configuredSessions.has(ses)) return;
  configuredSessions.add(ses);
  ses.setUserAgent(CHROME_UA);

  const allowed = new Set([
    'notifications',
    'media',
    'clipboard-read',
    'clipboard-sanitized-write',
    'fullscreen',
    'pointerLock',
  ]);

  ses.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
    if (!allowed.has(permission)) return callback(false);
    if (permission === 'media' && isMac) {
      // macOS cần xin quyền ở cấp hệ điều hành cho camera/micro.
      const types = details.mediaTypes || [];
      try {
        if (types.includes('audio')) await systemPreferences.askForMediaAccess('microphone');
        if (types.includes('video')) await systemPreferences.askForMediaAccess('camera');
      } catch {
        /* bỏ qua */
      }
    }
    callback(true);
  });
  ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
}

// ------------------------------------------------------------------- views ---

function createView(account) {
  const ses = session.fromPartition(partitionOf(account.id));
  configureSession(ses);

  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'zalo-preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  view.setBackgroundColor('#ffffff');
  view.setVisible(false);
  const wc = view.webContents;
  const entry = { view, unread: 0 };
  views.set(account.id, entry);

  wc.on('page-title-updated', (_e, title) => {
    const m = /\((\d+)\+?\)/.exec(title);
    const unread = m ? parseInt(m[1], 10) : 0;
    if (unread !== entry.unread) {
      const increased = unread > entry.unread;
      entry.unread = unread;
      pushState();
      if (increased && win && !win.isFocused() && !findAccount(account.id)?.muted) {
        win.flashFrame(true);
      }
    }
  });

  wc.setWindowOpenHandler(({ url }) => {
    if (isZaloUrl(url) && !url.startsWith(ZALO_URL)) {
      // Popup thuộc Zalo (xem ảnh, tải file...) mở trong cửa sổ con dùng chung session.
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          icon: ICON_PATH,
          webPreferences: { session: ses, sandbox: true, contextIsolation: true },
        },
      };
    }
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('will-navigate', (e, url) => {
    if (!isZaloUrl(url)) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  wc.on('render-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit') setTimeout(() => !wc.isDestroyed() && wc.reload(), 1500);
  });

  wc.on('did-finish-load', () => wc.send('zalo:muted', !!findAccount(account.id)?.muted));
  wc.on('context-menu', (_e, params) => showWebContextMenu(wc, params));
  wc.on('before-input-event', (e, input) => {
    // F5 tải lại tài khoản hiện tại (Ctrl/Cmd+R đã có trong menu Xem)
    if (input.type === 'keyDown' && input.key === 'F5') {
      e.preventDefault();
      wc.reload();
    }
  });

  win.contentView.addChildView(view);
  wc.setAudioMuted(!!account.muted);
  wc.loadURL(ZALO_URL);
  return entry;
}

function destroyView(id) {
  const entry = views.get(id);
  if (!entry) return;
  views.delete(id);
  try {
    win.contentView.removeChildView(entry.view);
  } catch {
    /* đã gỡ */
  }
  if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close();
}

function layout() {
  if (!win) return;
  const [width, height] = win.getContentSize();
  const activeId = store.get('activeId');
  for (const [id, { view }] of views) {
    const show = id === activeId && !modalOpen;
    if (show) view.setBounds({ x: SIDEBAR_W, y: 0, width: Math.max(0, width - SIDEBAR_W), height });
    view.setVisible(show);
  }
}

function activate(id) {
  if (!findAccount(id)) return;
  store.set('activeId', id);
  layout();
  const entry = views.get(id);
  if (entry && win.isFocused()) entry.view.webContents.focus();
  updateTitle();
  pushState();
}

function activeWebContents() {
  const entry = views.get(store.get('activeId'));
  return entry && !entry.view.webContents.isDestroyed() ? entry.view.webContents : null;
}

function updateTitle() {
  const acc = findAccount(store.get('activeId'));
  win?.setTitle(acc ? `${acc.name} — Zalo Multi` : 'Zalo Multi');
}

// ---------------------------------------------------------------- accounts ---

function addAccount(name) {
  const list = accounts();
  const account = {
    id: crypto.randomUUID(),
    name: (name || '').trim() || `Tài khoản ${list.length + 1}`,
    color: COLORS[list.length % COLORS.length],
    muted: false,
  };
  store.set('accounts', [...list, account]);
  createView(account);
  activate(account.id);
  rebuildMenus();
  return account;
}

function renameAccount(id, name) {
  name = (name || '').trim();
  if (!name) return;
  store.set('accounts', accounts().map((a) => (a.id === id ? { ...a, name } : a)));
  updateTitle();
  pushState();
  rebuildMenus();
}

async function confirm(message, detail, okLabel) {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: [okLabel, 'Huỷ'],
    defaultId: 1,
    cancelId: 1,
    message,
    detail,
  });
  return response === 0;
}

async function removeAccount(id) {
  const acc = findAccount(id);
  if (!acc) return;
  const ok = await confirm(
    `Xoá tài khoản "${acc.name}"?`,
    'Phiên đăng nhập và dữ liệu lưu trên máy của tài khoản này sẽ bị xoá.',
    'Xoá'
  );
  if (!ok) return;
  destroyView(id);
  const ses = session.fromPartition(partitionOf(id));
  await ses.clearStorageData().catch(() => {});
  await ses.clearCache().catch(() => {});
  const rest = accounts().filter((a) => a.id !== id);
  store.set('accounts', rest);
  if (store.get('activeId') === id) store.set('activeId', rest[0]?.id ?? null);
  layout();
  updateTitle();
  pushState();
  rebuildMenus();
}

async function logoutAccount(id) {
  const acc = findAccount(id);
  if (!acc) return;
  const ok = await confirm(
    `Đăng xuất "${acc.name}"?`,
    'Phiên đăng nhập trên ứng dụng này sẽ bị xoá, bạn sẽ cần quét mã QR lại.',
    'Đăng xuất'
  );
  if (!ok) return;
  const ses = session.fromPartition(partitionOf(id));
  await ses.clearStorageData().catch(() => {});
  views.get(id)?.view.webContents.loadURL(ZALO_URL);
}

function toggleMute(id) {
  let muted = false;
  store.set('accounts', accounts().map((a) => (a.id === id ? { ...a, muted: (muted = !a.muted) } : a)));
  const wc = views.get(id)?.view.webContents;
  if (wc && !wc.isDestroyed()) {
    wc.setAudioMuted(muted);
    wc.send('zalo:muted', muted);
  }
  pushState();
}

function reorderAccounts(ids) {
  const map = new Map(accounts().map((a) => [a.id, a]));
  const next = ids.map((id) => map.get(id)).filter(Boolean);
  if (next.length !== map.size) return;
  store.set('accounts', next);
  pushState();
  rebuildMenus();
}

function switchByOffset(delta) {
  const list = accounts();
  if (!list.length) return;
  const i = list.findIndex((a) => a.id === store.get('activeId'));
  activate(list[(i + delta + list.length) % list.length].id);
}

function showAccountMenu(id) {
  const acc = findAccount(id);
  if (!acc) return;
  const wc = () => views.get(id)?.view.webContents;
  Menu.buildFromTemplate([
    { label: acc.name, enabled: false },
    { type: 'separator' },
    { label: 'Đổi tên…', click: () => win.webContents.send('ui:rename', id) },
    { label: acc.muted ? 'Bật thông báo & âm thanh' : 'Tắt thông báo & âm thanh', click: () => toggleMute(id) },
    { label: 'Tải lại', click: () => wc()?.reload() },
    { label: 'Công cụ nhà phát triển', click: () => wc()?.openDevTools({ mode: 'detach' }) },
    { type: 'separator' },
    { label: 'Đăng xuất (xoá phiên)…', click: () => logoutAccount(id) },
    { label: 'Xoá tài khoản…', click: () => removeAccount(id) },
  ]).popup({ window: win });
}

// ------------------------------------------------------------------- state ---

function getState() {
  return {
    platform: process.platform,
    activeId: store.get('activeId'),
    accounts: accounts().map((a) => ({ ...a, unread: views.get(a.id)?.unread || 0 })),
  };
}

function pushState() {
  if (!win || win.webContents.isDestroyed()) return;
  const state = getState();
  win.webContents.send('state:update', state);
  const total = state.accounts.filter((a) => !a.muted).reduce((s, a) => s + a.unread, 0);
  if (isMac) app.dock?.setBadge(total ? String(total) : '');
  else app.setBadgeCount(total); // Linux; Windows dùng overlay do renderer vẽ (badge:set)
  tray?.setToolTip(total ? `Zalo Multi — ${total} tin chưa đọc` : 'Zalo Multi');
}

// ------------------------------------------------------------------- menus ---

function showWebContextMenu(wc, params) {
  const t = [];
  if (params.linkURL && /^https?:/.test(params.linkURL)) {
    t.push(
      { label: 'Mở liên kết trong trình duyệt', click: () => shell.openExternal(params.linkURL) },
      { label: 'Sao chép liên kết', click: () => clipboard.writeText(params.linkURL) },
      { type: 'separator' }
    );
  }
  if (params.mediaType === 'image' && params.srcURL) {
    t.push(
      { label: 'Sao chép ảnh', click: () => wc.copyImageAt(params.x, params.y) },
      { label: 'Lưu ảnh…', click: () => wc.downloadURL(params.srcURL) },
      { type: 'separator' }
    );
  }
  if (params.isEditable) {
    t.push(
      { label: 'Hoàn tác', role: 'undo', enabled: params.editFlags.canUndo },
      { label: 'Làm lại', role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { label: 'Cắt', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Sao chép', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Dán', role: 'paste', enabled: params.editFlags.canPaste },
      { label: 'Chọn tất cả', role: 'selectAll' }
    );
  } else if (params.selectionText) {
    t.push({ label: 'Sao chép', role: 'copy' });
  }
  while (t.length && t[t.length - 1].type === 'separator') t.pop();
  if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
}

function rebuildMenus() {
  const list = accounts();
  const accountItems = list.slice(0, 9).map((a, i) => ({
    label: a.name,
    accelerator: `CmdOrCtrl+${i + 1}`,
    click: () => activate(a.id),
  }));

  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Tài khoản',
      submenu: [
        { label: 'Thêm tài khoản…', accelerator: 'CmdOrCtrl+N', click: () => win.webContents.send('ui:add') },
        { type: 'separator' },
        ...accountItems,
        { type: 'separator' },
        { label: 'Tài khoản tiếp theo', accelerator: 'Ctrl+Tab', click: () => switchByOffset(1) },
        { label: 'Tài khoản trước', accelerator: 'Ctrl+Shift+Tab', click: () => switchByOffset(-1) },
        { type: 'separator' },
        {
          label: 'Đóng cửa sổ thì chạy ngầm',
          type: 'checkbox',
          checked: store.get('closeToTray'),
          click: (item) => store.set('closeToTray', item.checked),
        },
        ...(isMac ? [] : [{ type: 'separator' }, { label: 'Thoát', accelerator: 'Ctrl+Q', click: quit }]),
      ],
    },
    { role: 'editMenu', label: 'Sửa' },
    {
      label: 'Xem',
      submenu: [
        { label: 'Tải lại', accelerator: 'CmdOrCtrl+R', click: () => activeWebContents()?.reload() },
        { label: 'Phóng to', accelerator: 'CmdOrCtrl+=', click: () => zoom(0.5) },
        { label: 'Thu nhỏ', accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.5) },
        { label: 'Cỡ mặc định', accelerator: 'CmdOrCtrl+0', click: () => zoom(0) },
        { type: 'separator' },
        { label: 'Công cụ nhà phát triển', accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', click: () => activeWebContents()?.openDevTools({ mode: 'detach' }) },
        { role: 'togglefullscreen', label: 'Toàn màn hình' },
      ],
    },
    { role: 'windowMenu', label: 'Cửa sổ' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  if (tray) {
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Mở Zalo Multi', click: showWindow },
        { type: 'separator' },
        ...list.map((a) => ({ label: a.name, click: () => (showWindow(), activate(a.id)) })),
        ...(list.length ? [{ type: 'separator' }] : []),
        { label: 'Thoát', click: quit },
      ])
    );
  }
}

function zoom(delta) {
  const wc = activeWebContents();
  if (!wc) return;
  wc.setZoomLevel(delta === 0 ? 0 : wc.getZoomLevel() + delta);
}

// ------------------------------------------------------------------ window ---

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quit() {
  isQuitting = true;
  app.quit();
}

function createTray() {
  let img = nativeImage.createFromPath(ICON_PATH);
  if (img.isEmpty()) return;
  img = img.resize({ width: isMac ? 18 : 16, height: isMac ? 18 : 16 });
  tray = new Tray(img);
  tray.setToolTip('Zalo Multi');
  tray.on('click', () => (isMac ? tray.popUpContextMenu() : showWindow()));
}

function createWindow() {
  const bounds = store.get('bounds');
  win = new BrowserWindow({
    ...bounds,
    minWidth: 720,
    minHeight: 500,
    title: 'Zalo Multi',
    icon: ICON_PATH,
    show: false,
    backgroundColor: '#1f2633',
    autoHideMenuBar: true,
    ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 26, y: 14 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  if (store.get('maximized')) win.maximize();

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  const saveBounds = () => {
    if (win.isMaximized() || win.isMinimized() || win.isFullScreen()) return;
    store.set('bounds', win.getBounds());
  };
  win.on('resize', () => (layout(), saveBounds()));
  win.on('move', saveBounds);
  win.on('maximize', () => (store.set('maximized', true), layout()));
  win.on('unmaximize', () => (store.set('maximized', false), layout()));
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  win.on('focus', () => {
    win.flashFrame(false);
    activeWebContents()?.focus();
  });
  win.on('close', (e) => {
    if (!isQuitting && (isMac || store.get('closeToTray'))) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => (win = null));

  for (const acc of accounts()) createView(acc);
  if (!findAccount(store.get('activeId'))) store.set('activeId', accounts()[0]?.id ?? null);
  layout();
  updateTitle();
}

// --------------------------------------------------------------------- ipc ---

ipcMain.handle('state:get', () => getState());
ipcMain.handle('account:add', (_e, name) => addAccount(name).id);
ipcMain.on('account:activate', (_e, id) => activate(id));
ipcMain.on('account:rename', (_e, id, name) => renameAccount(id, name));
ipcMain.on('account:menu', (_e, id) => showAccountMenu(id));
ipcMain.on('account:reorder', (_e, ids) => Array.isArray(ids) && reorderAccounts(ids));
ipcMain.on('ui:modal', (_e, open) => {
  modalOpen = !!open;
  layout();
  if (modalOpen) win?.webContents.focus();
  else activeWebContents()?.focus();
});
ipcMain.on('badge:set', (_e, dataUrl, count) => {
  if (isMac || !win) return;
  const img = dataUrl ? nativeImage.createFromDataURL(dataUrl) : null;
  win.setOverlayIcon(img, count ? `${count} tin chưa đọc` : '');
});

// Người dùng bấm vào thông báo của một tài khoản → mở đúng tài khoản đó.
ipcMain.on('zalo:notification-click', (e) => {
  for (const [id, { view }] of views) {
    if (view.webContents === e.sender) {
      showWindow();
      activate(id);
      return;
    }
  }
});

// --------------------------------------------------------------- lifecycle ---

app.on('second-instance', showWindow);
app.on('before-quit', () => {
  isQuitting = true;
  store?.flush();
});
app.on('activate', showWindow);
app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.zalomulti.app');
  store = new Store();
  createWindow();
  createTray();
  rebuildMenus();
});
