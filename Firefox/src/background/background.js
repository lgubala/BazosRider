/* Bazoš Rider — background/background.js
 *
 * The background page. Two jobs:
 *
 *   1. The number of good deals on the current Bazoš page, on the toolbar
 *      icon for that tab only. The content script sends it after every
 *      redraw; Firefox clears a tab's number by itself when it navigates.
 *   2. Background reading (background/reader.js): its alarms, and the
 *      popup's "Prečítať teraz" / "Zastaviť" buttons.
 *   3. Settings from your other computers (core/storage.js): pulled at
 *      start and whenever Firefox Sync brings a change.
 *   4. The popup's "Vyskúšať" notification (background/notify.js).
 *
 * Messages: { type: "br-deals", count }, { type: "br-reader-now" },
 * { type: "br-reader-want", enable, now },
 * { type: "br-reader-stop" }, { type: "br-notify-want", notify, test }.
 */
(function (BR) {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;

  function showCount(tabId, count) {
    const action = api.action;
    /* Firefox for Android has no badge on its menu entry. */
    if (!action || !action.setBadgeText) return;
    const text = count > 0 ? String(count) : "";
    Promise.resolve(action.setBadgeText({ tabId, text })).catch(() => {});
    if (action.setBadgeBackgroundColor) {
      Promise.resolve(action.setBadgeBackgroundColor({ tabId, color: "#1a7f37" })).catch(() => {});
    }
    if (action.setBadgeTextColor) {
      Promise.resolve(action.setBadgeTextColor({ tabId, color: "#ffffff" })).catch(() => {});
    }
  }

  api.runtime.onMessage.addListener((msg, sender) => {
    if (!msg) return undefined;
    if (msg.type === "br-deals" && sender.tab) { showCount(sender.tab.id, msg.count); return undefined; }
    if (msg.type === "br-reader-now") return BR.reader.start("manual");
    if (msg.type === "br-reader-stop") return BR.reader.stop();
    if (msg.type === "br-reader-want") return BR.reader.want(msg);
    if (msg.type === "br-notify-want") return BR.notify.want(msg);
    return undefined;
  });

  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "br-reader") BR.reader.start("alarm");
    if (alarm.name === BR.reader.TICK) BR.reader.tick();
  });

  /* Re-plan whenever the reading settings change (the popup saved them). */
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "sync") { if (changes.sync) BR.store.pull(); return; }
    if (area !== "local" || !changes.settings) return;
    const before = JSON.stringify((changes.settings.oldValue || {}).reader || null);
    const after = JSON.stringify((changes.settings.newValue || {}).reader || null);
    if (before !== after) BR.reader.schedule();
  });

  const start = () => BR.store.pull().then(() => BR.reader.schedule()).then(() => BR.reader.resume());
  api.runtime.onStartup.addListener(start);
  api.runtime.onInstalled.addListener(start);
  /* Every wake of this page, whatever woke it: reading's alarm is in place. */
  BR.reader.ensure().catch((e) => console.error("[bazos-rider] reader", e));
})(globalThis.BR);
