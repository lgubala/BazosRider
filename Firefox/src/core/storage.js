/* Bazoš Rider — core/storage.js
 *
 * Three keys in browser.storage.local:
 *   settings   written by the popup: its settings view and its clear buttons
 *   history    written by the content script on every Bazoš page you open,
 *              and by background reading (background/reader.js)
 *   reader     background reading's own state, written only by reader.js
 *
 * And the settings, less what stays on each computer (BR.settings.LOCAL_ONLY),
 * in browser.storage.sync, so Firefox Sync carries them to your other
 * computers when you use it with add-ons included. storage.sync allows 8 KB
 * an item, so they go as text in pieces: "sync" { updatedAt, pieces } and
 * "sync0", "sync1" ... History is never synced: it is far too big, and each
 * computer builds its own.
 *
 * Whichever copy was saved last wins. Saving here stamps updatedAt and
 * pushes; BR.store.pull() (background start, sync changes, popup open) takes
 * the synced copy when it is newer than this computer's.
 */
(function (BR) {
  "use strict";

  const api = () => globalThis.browser || globalThis.chrome;
  const area = () => api().storage.local;
  const syncArea = () => (api().storage && api().storage.sync) || null;

  async function load() {
    const stored = await area().get(["settings", "history"]);
    return {
      settings: BR.settings.normalize(stored.settings),
      history: stored.history && typeof stored.history === "object" ? stored.history : {}
    };
  }

  async function loadSettings() {
    const stored = await area().get("settings");
    return BR.settings.normalize(stored.settings);
  }

  /** The synced part of the settings. */
  function shared(settings) {
    const out = { ...settings };
    for (const key of BR.settings.LOCAL_ONLY) delete out[key];
    return out;
  }

  async function push(settings) {
    const sync = syncArea();
    if (!sync) return;
    try {
      const text = JSON.stringify(shared(settings));
      const size = BR.config.SYNC_PIECE;
      const items = { sync: { updatedAt: settings.updatedAt, pieces: Math.ceil(text.length / size) } };
      for (let i = 0; i * size < text.length; i++) items["sync" + i] = text.slice(i * size, (i + 1) * size);
      await sync.set(items);
    } catch (e) {
      /* Not signed in to Firefox Sync is not an error; storage.sync then
       * just stays on this computer. Too big is: say it in the console. */
      console.warn("[bazos-rider] settings not synced:", e && e.message);
    }
  }

  async function saveSettings(settings) {
    settings.updatedAt = new Date().toISOString();
    await area().set({ settings });
    await push(settings);
  }

  const saveHistory = (history) => area().set({ history });

  /** Read, change, write: for small edits from pages that may be stale. */
  async function updateSettings(change) {
    const settings = await loadSettings();
    change(settings);
    await saveSettings(settings);
    return settings;
  }

  /**
   * Takes the synced settings when they are newer than this computer's, keeps
   * this computer's LOCAL_ONLY parts. When this computer's are newer (or
   * nothing is synced yet), sends them. Returns true when local changed.
   */
  async function pull() {
    const sync = syncArea();
    if (!sync) return false;
    try {
      const head = (await sync.get("sync")).sync;
      const local = (await area().get("settings")).settings;
      const localAt = (local && local.updatedAt) || "";
      if (!head || !head.pieces) {
        if (local) {
          const s = BR.settings.normalize(local);
          s.updatedAt = s.updatedAt || new Date().toISOString();
          await area().set({ settings: s });
          await push(s);
        }
        return false;
      }
      if (String(head.updatedAt || "") <= localAt) {
        if (String(head.updatedAt || "") < localAt) await push(BR.settings.normalize(local));
        return false;
      }
      const keys = Array.from({ length: head.pieces }, (_, i) => "sync" + i);
      const parts = await sync.get(keys);
      const remote = JSON.parse(keys.map((k) => parts[k] || "").join(""));
      const merged = { ...remote, updatedAt: head.updatedAt };
      for (const key of BR.settings.LOCAL_ONLY) if (local && key in local) merged[key] = local[key];
      await area().set({ settings: BR.settings.normalize(merged) });
      return true;
    } catch (e) {
      console.warn("[bazos-rider] sync pull failed:", e && e.message);
      return false;
    }
  }

  BR.store = { load, loadSettings, saveSettings, saveHistory, updateSettings, pull };
})(globalThis.BR);
