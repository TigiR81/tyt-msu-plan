/**
 * TYT / MSÜ Planlayıcı — Veritabanı Katmanı (db.js)
 * 1) Tarayıcı içi kalıcı IndexedDB veritabanı (kv + otomatik zaman damgalı snapshot yedekleri)
 * 2) Bulut Veritabanı Senkronizasyonu:
 *    - GitHub Gizli Gist Veritabanı (PC <-> Mobil ortak senkronizasyon)
 *    - Supabase PostgreSQL Veritabanı (REST API ile canlı kayıt)
 * Mevcut localStorage verilerini asla silmez; koruyarak IndexedDB ve Bulut DB'ye aktarır.
 */
window.PlannerDB = (function () {
  const IDB_NAME = "tyt_msu_planner_db";
  const IDB_VERSION = 1;
  const CLOUD_CFG_KEY = "tyt_msu_cloud_db_cfg_v1";
  const SNAPSHOT_MIN_INTERVAL_MS = 5 * 60 * 1000; // 5 dakikada bir otomatik snapshot
  const MAX_SNAPSHOTS = 10;

  let dbPromise = null;
  let lastSnapshotTime = 0;

  function openIDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("kv")) {
          db.createObjectStore("kv", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("snapshots")) {
          db.createObjectStore("snapshots", { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function idbGet(storeName, key) {
    const db = await openIDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function idbPut(storeName, record) {
    const db = await openIDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function idbGetAll(storeName) {
    const db = await openIDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openIDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function loadLocalState() {
    const rec = await idbGet("kv", "planner_state");
    return rec && rec.value ? rec.value : null;
  }

  async function saveLocalState(stateObj, forceSnapshot) {
    const now = Date.now();
    await idbPut("kv", {
      key: "planner_state",
      value: stateObj,
      updatedAt: now
    });

    if (forceSnapshot || now - lastSnapshotTime >= SNAPSHOT_MIN_INTERVAL_MS) {
      lastSnapshotTime = now;
      await createSnapshot(stateObj, forceSnapshot ? "Manuel / İlk Yedek" : "Otomatik Kayıt");
    }
  }

  async function createSnapshot(stateObj, label) {
    const id = `snap_${Date.now()}`;
    await idbPut("snapshots", {
      id,
      createdAt: Date.now(),
      label: label || "Otomatik Kayıt",
      value: JSON.parse(JSON.stringify(stateObj))
    });

    // Son MAX_SNAPSHOTS kaydı tut
    const all = await idbGetAll("snapshots");
    if (all.length > MAX_SNAPSHOTS) {
      all.sort((a, b) => b.createdAt - a.createdAt);
      for (const old of all.slice(MAX_SNAPSHOTS)) {
        await idbDelete("snapshots", old.id);
      }
    }
    return id;
  }

  async function listSnapshots() {
    const all = await idbGetAll("snapshots");
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  async function getSnapshot(id) {
    return idbGet("snapshots", id);
  }

  /* =========================================================
     BULUT VERİTABANI YAPILANDIRMASI (GitHub Gist / Supabase)
     ========================================================= */
  function getCloudConfig() {
    try {
      const raw = localStorage.getItem(CLOUD_CFG_KEY);
      if (!raw) return { provider: "none" };
      return JSON.parse(raw);
    } catch {
      return { provider: "none" };
    }
  }

  function saveCloudConfig(cfg) {
    localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(cfg));
  }

  function isCloudConfigured() {
    const cfg = getCloudConfig();
    if (cfg.provider === "gist") return Boolean(cfg.gistToken);
    if (cfg.provider === "supabase") return Boolean(cfg.supabaseUrl && cfg.supabaseKey);
    return false;
  }

  async function pushToGist(cfg, stateObj) {
    const headers = {
      Authorization: `Bearer ${cfg.gistToken}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    };
    const payload = {
      description: "TYT/MSU Planlayici Veritabani (Gizli)",
      public: false,
      files: {
        "tyt-msu-db.json": {
          content: JSON.stringify({ updatedAt: Date.now(), state: stateObj }, null, 2)
        }
      }
    };

    if (!cfg.gistId) {
      const res = await fetch("https://api.github.com/gists", {
        method: "POST",
        headers,
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`GitHub Gist oluşturulamadı (${res.status})`);
      const data = await res.json();
      cfg.gistId = data.id;
      saveCloudConfig(cfg);
      return { ok: true, gistId: data.id };
    }

    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ files: payload.files })
    });
    if (!res.ok) throw new Error(`GitHub Gist güncellenemedi (${res.status})`);
    return { ok: true, gistId: cfg.gistId };
  }

  async function pullFromGist(cfg) {
    if (!cfg.gistId || !cfg.gistToken) return null;
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
      headers: {
        Authorization: `Bearer ${cfg.gistToken}`,
        Accept: "application/vnd.github+json"
      }
    });
    if (!res.ok) throw new Error(`GitHub Gist okunamadı (${res.status})`);
    const data = await res.json();
    const file = data.files && data.files["tyt-msu-db.json"];
    if (!file || !file.content) return null;
    const parsed = JSON.parse(file.content);
    return parsed.state || parsed;
  }

  async function pushToSupabase(cfg, stateObj) {
    const baseUrl = cfg.supabaseUrl.replace(/\/+$/, "");
    const res = await fetch(`${baseUrl}/rest/v1/planner_state?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: cfg.supabaseKey,
        Authorization: `Bearer ${cfg.supabaseKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates"
      },
      body: JSON.stringify({
        id: 1,
        state_json: stateObj,
        updated_at: new Date().toISOString()
      })
    });
    if (!res.ok) throw new Error(`Supabase kayıt hatası (${res.status})`);
    return { ok: true };
  }

  async function pullFromSupabase(cfg) {
    const baseUrl = cfg.supabaseUrl.replace(/\/+$/, "");
    const res = await fetch(`${baseUrl}/rest/v1/planner_state?id=eq.1&select=state_json,updated_at`, {
      headers: {
        apikey: cfg.supabaseKey,
        Authorization: `Bearer ${cfg.supabaseKey}`
      }
    });
    if (!res.ok) throw new Error(`Supabase okuma hatası (${res.status})`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows[0].state_json || null;
  }

  async function pushCloud(stateObj) {
    const cfg = getCloudConfig();
    if (cfg.provider === "gist" && cfg.gistToken) {
      return pushToGist(cfg, stateObj);
    }
    if (cfg.provider === "supabase" && cfg.supabaseUrl && cfg.supabaseKey) {
      return pushToSupabase(cfg, stateObj);
    }
    return null;
  }

  async function pullCloud() {
    const cfg = getCloudConfig();
    if (cfg.provider === "gist" && cfg.gistToken && cfg.gistId) {
      return pullFromGist(cfg);
    }
    if (cfg.provider === "supabase" && cfg.supabaseUrl && cfg.supabaseKey) {
      return pullFromSupabase(cfg);
    }
    return null;
  }

  return {
    openIDB,
    loadLocalState,
    saveLocalState,
    createSnapshot,
    listSnapshots,
    getSnapshot,
    getCloudConfig,
    saveCloudConfig,
    isCloudConfigured,
    pushCloud,
    pullCloud
  };
})();
