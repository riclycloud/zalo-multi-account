/* global zm */
const $ = (sel) => document.querySelector(sel);
const listEl = $('#accounts');
const emptyEl = $('#empty');
const modal = $('#modal');
const modalForm = $('#modal-form');
const modalInput = $('#modal-input');
const modalTitle = $('#modal-title');
const modalOk = $('#modal-ok');

let state = { accounts: [], activeId: null, platform: '' };
let modalMode = null; // { type: 'add' } | { type: 'rename', id }
let dragId = null;
let lastBadge = -1;

function initials(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}

function render() {
  document.body.classList.toggle('darwin', state.platform === 'darwin');
  emptyEl.classList.toggle('hidden', state.accounts.length > 0);

  listEl.replaceChildren(
    ...state.accounts.map((acc, i) => {
      const li = document.createElement('li');
      li.className = 'account';
      li.classList.toggle('active', acc.id === state.activeId);
      li.classList.toggle('muted', !!acc.muted);
      li.draggable = true;
      li.dataset.id = acc.id;
      const shortcut = i < 9 ? ` (${state.platform === 'darwin' ? '⌘' : 'Ctrl+'}${i + 1})` : '';
      li.title = `${acc.name}${shortcut}${acc.muted ? ' — đã tắt thông báo' : ''}`;

      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.style.background = acc.color;
      avatar.textContent = initials(acc.name);
      li.append(avatar);

      if (acc.unread > 0) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = acc.unread > 99 ? '99+' : String(acc.unread);
        li.append(badge);
      }
      if (acc.muted) {
        const m = document.createElement('span');
        m.className = 'mute-icon';
        m.textContent = '🔕';
        li.append(m);
      }

      li.addEventListener('click', () => zm.activate(acc.id));
      li.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        zm.openMenu(acc.id);
      });

      li.addEventListener('dragstart', (e) => {
        dragId = acc.id;
        e.dataTransfer.effectAllowed = 'move';
      });
      li.addEventListener('dragover', (e) => {
        if (!dragId || dragId === acc.id) return;
        e.preventDefault();
        li.classList.add('drag-over');
      });
      li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('drag-over');
        if (!dragId || dragId === acc.id) return;
        const ids = state.accounts.map((a) => a.id).filter((id) => id !== dragId);
        ids.splice(ids.indexOf(acc.id), 0, dragId);
        zm.reorder(ids);
      });
      li.addEventListener('dragend', () => (dragId = null));
      return li;
    })
  );

  updateBadge();
}

// Windows: vẽ số tin chưa đọc lên biểu tượng taskbar (overlay icon).
function updateBadge() {
  if (state.platform === 'darwin') return;
  const total = state.accounts.filter((a) => !a.muted).reduce((s, a) => s + (a.unread || 0), 0);
  if (total === lastBadge) return;
  lastBadge = total;
  if (!total) return zm.setBadge(null, 0);

  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f03e3e';
  ctx.beginPath();
  ctx.arc(16, 16, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  const text = total > 99 ? '99+' : String(total);
  ctx.font = `bold ${text.length > 2 ? 13 : text.length > 1 ? 17 : 20}px "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 16, 17);
  zm.setBadge(c.toDataURL('image/png'), total);
}

// ---------------------------------------------------------------- modal ---

function openModal(mode) {
  modalMode = mode;
  if (mode.type === 'add') {
    modalTitle.textContent = 'Thêm tài khoản';
    modalOk.textContent = 'Thêm';
    modalInput.value = '';
    modalInput.placeholder = `Tài khoản ${state.accounts.length + 1}`;
  } else {
    const acc = state.accounts.find((a) => a.id === mode.id);
    if (!acc) return;
    modalTitle.textContent = 'Đổi tên tài khoản';
    modalOk.textContent = 'Lưu';
    modalInput.value = acc.name;
    modalInput.placeholder = acc.name;
  }
  zm.setModal(true);
  modal.classList.remove('hidden');
  setTimeout(() => (modalInput.focus(), modalInput.select()), 0);
}

function closeModal() {
  modalMode = null;
  modal.classList.add('hidden');
  zm.setModal(false);
}

modalForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = modalMode;
  const name = modalInput.value.trim();
  closeModal();
  if (!mode) return;
  if (mode.type === 'add') await zm.addAccount(name);
  else if (name) zm.rename(mode.id, name);
});

$('#modal-cancel').addEventListener('click', closeModal);
modal.addEventListener('mousedown', (e) => e.target === modal && closeModal());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalMode) closeModal();
});

$('#add-btn').addEventListener('click', () => openModal({ type: 'add' }));
$('#empty-add').addEventListener('click', () => openModal({ type: 'add' }));

zm.onAddRequest(() => openModal({ type: 'add' }));
zm.onRenameRequest((id) => openModal({ type: 'rename', id }));
zm.onState((s) => {
  state = s;
  render();
});

zm.getState().then((s) => {
  state = s;
  render();
});
