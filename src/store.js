// Lưu cấu hình (danh sách tài khoản, kích thước cửa sổ) vào userData/config.json.
// Chỉ lưu metadata; cookie/phiên đăng nhập Zalo do Electron giữ trong partition riêng.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  accounts: [], // { id, name, color, muted }
  activeId: null,
  bounds: { width: 1280, height: 820 },
  closeToTray: true,
};

class Store {
  constructor() {
    this.file = path.join(app.getPath('userData'), 'config.json');
    this.data = { ...DEFAULTS };
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...DEFAULTS, ...raw };
    } catch {
      /* lần chạy đầu hoặc file hỏng → dùng mặc định */
    }
    this._timer = null;
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 200);
  }

  flush() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('Không lưu được cấu hình:', err);
    }
  }
}

module.exports = Store;
