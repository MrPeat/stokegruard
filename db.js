/* ===== StrokeGuard — IndexedDB Database Layer ===== */
class StrokeGuardDB {
  constructor() {
    this.dbName = 'StrokeGuardDB';
    this.version = 1;
    this.db = null;
  }

  async init() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, this.version);
      req.onupgradeneeded = (e) => {
        const db = e.target.result; 
        if (!db.objectStoreNames.contains('profile'))
          db.createObjectStore('profile', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('dailyChecks')) {
          const s = db.createObjectStore('dailyChecks', { keyPath: 'id', autoIncrement: true });
          s.createIndex('date', 'date', { unique: false });
        }
        if (!db.objectStoreNames.contains('baseline'))
          db.createObjectStore('baseline', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings'))
          db.createObjectStore('settings', { keyPath: 'id' });
      };
      req.onsuccess = (e) => { this.db = e.target.result; resolve(this.db); };
      req.onerror = (e) => reject(e.target.error);
    });
  }

  _tx(store, mode = 'readonly') {
    return this.db.transaction(store, mode).objectStore(store);
  }

  async put(store, data) {
    return new Promise((resolve, reject) => {
      const r = this._tx(store, 'readwrite').put(data);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async get(store, key) {
    return new Promise((resolve, reject) => {
      const r = this._tx(store).get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async getAll(store) {
    return new Promise((resolve, reject) => {
      const r = this._tx(store).getAll();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async delete(store, key) {
    return new Promise((resolve, reject) => {
      const r = this._tx(store, 'readwrite').delete(key);
      r.onsuccess = () => resolve();
      r.onerror = () => reject(r.error);
    });
  }

  async getRecentChecks(days = 30) {
    const all = await this.getAll('dailyChecks');
    const cutoff = Date.now() - days * 86400000;
    return all.filter(c => c.timestamp >= cutoff).sort((a, b) => a.timestamp - b.timestamp);
  }

  async getTodayCheck() {
    const today = new Date().toISOString().split('T')[0];
    const all = await this.getAll('dailyChecks');
    return all.find(c => c.date === today) || null;
  }

  async clearAll() {
    for (const s of ['profile', 'dailyChecks', 'baseline', 'settings']) {
      await new Promise((resolve, reject) => {
        const tx = this.db.transaction(s, 'readwrite');
        tx.objectStore(s).clear();
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    }
  }
}
