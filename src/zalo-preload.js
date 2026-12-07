// Preload chạy trong mỗi trang chat.zalo.me.
// Bọc window.Notification để: (1) bấm thông báo thì mở đúng tài khoản, (2) tắt thông báo khi tài khoản bị "mute".
const { contextBridge, ipcRenderer, webFrame } = require('electron');

function inject() {
  const Native = window.Notification;
  if (!Native || Native.__zaloMulti) return;
  let muted = false;

  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.__zaloMultiCmd === 'muted') muted = !!e.data.muted;
  });

  class ZaloMultiNotification extends Native {
    constructor(title, options) {
      if (muted) {
        // Trả về đối tượng giả để code của Zalo không lỗi, nhưng không hiện thông báo.
        const fake = new EventTarget();
        return Object.assign(fake, {
          title,
          body: (options && options.body) || '',
          close() {},
          onclick: null,
          onclose: null,
          onerror: null,
          onshow: null,
        });
      }
      super(title, options);
      this.addEventListener('click', () => {
        window.postMessage({ __zaloMultiEvt: 'notification-click' }, '*');
      });
    }
  }
  ZaloMultiNotification.__zaloMulti = true;
  window.Notification = ZaloMultiNotification;
}

const source = `(${inject.toString()})();`;
if (typeof contextBridge.executeInMainWorld === 'function') {
  contextBridge.executeInMainWorld({ func: inject });
} else {
  webFrame.executeJavaScript(source);
}

window.addEventListener('message', (e) => {
  if (e.source === window && e.data && e.data.__zaloMultiEvt === 'notification-click') {
    ipcRenderer.send('zalo:notification-click');
  }
});

ipcRenderer.on('zalo:muted', (_e, muted) => {
  window.postMessage({ __zaloMultiCmd: 'muted', muted: !!muted }, '*');
});
