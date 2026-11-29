/* Bazoš Rider — background/notify.js
 *
 * Notifications after background reading: what it found that you would want
 * to know about without opening the popup.
 *
 *   - a new listing one of your watchdogs matches
 *   - a new deal at least settings.notify.minShare under similar listings
 *     (not a suspicious one, not one a hide filter hides)
 *   - with nearOnly, only listings within your radius
 *
 * Only listings that reading found for the first time, so nothing is told
 * twice. NOTIFY_MAX single notifications, watchdog finds first, then the
 * biggest discounts; anything more is one summary that opens the dashboard.
 * Clicking a notification opens the listing.
 *
 * Needs the optional "notifications" permission, asked for in the popup when
 * you switch them on. Without it nothing happens.
 *
 *   BR.notify.afterRun(freshIds)   called by reader.js when a reading ends
 *   BR.notify.test()               the popup's "Vyskúšať" button
 *   BR.notify.want({ notify, test }) the popup's clicks: waits for the
 *                                  permission, then saves `notify` and/or
 *                                  shows the test. The popup may be gone by
 *                                  then: Firefox's prompt closes it.
 */
(function (BR) {
  "use strict";

  const C = BR.config;
  const api = globalThis.browser || globalThis.chrome;
  const KEY = "notified";          // storage.local: { notificationId: url }
  const PREFIX = "br-n-";

  const allowed = () => Promise.resolve(api.permissions.contains({ permissions: ["notifications"] }))
    .catch(() => false);

  /** What reading found that is worth a notification, best first. */
  function worth(ids, ctx) {
    const n = ctx.settings.notify;
    const out = [];
    for (const id of ids) {
      const e = ctx.history[id];
      if (!e || !(e.price > 0) || ctx.hidden(e)) continue;
      if (n.nearOnly && ctx.homeSet && !ctx.near(e)) continue;
      const watch = n.watches ? ctx.settings.watches.find((w) => BR.watches.matches(w, e)) : null;
      let share = null;
      if (n.deals) {
        const f = BR.lists.groupFields(e, ctx);
        if (f.share != null && !f.free && f.share >= n.minShare && f.share < C.SUSPICIOUS_SHARE) share = f.share;
      }
      if (watch || share != null) out.push({ entry: e, watch, share, km: ctx.km(e) });
    }
    return out.sort((a, b) => (!!b.watch - !!a.watch) || (b.share || 0) - (a.share || 0));
  }

  function text(item) {
    const e = item.entry;
    const km = item.km == null ? null
      : item.km < 1 ? BR.t("meta_km_close") : BR.t("meta_km", { km: Math.round(item.km) });
    const where = [e.place, km]
      .filter(Boolean).join(" · ");
    const title = item.watch
      ? BR.t("notify_watch", { name: item.watch.query })
      : BR.t("notify_deal", { pct: BR.text.percent(item.share) });
    const parts = [`${BR.text.money(e.price)} · ${e.title}`];
    if (item.watch && item.share != null) parts.push(`−${BR.text.percent(item.share)} %`);
    if (where) parts.push(where);
    return { title, message: parts.join("\n") };
  }

  async function show(items, rest) {
    const stored = (await api.storage.local.get(KEY))[KEY] || {};
    /* Keep the click map small: the last few dozen notifications. */
    const urls = Object.fromEntries(Object.entries(stored).slice(-30));
    const icon = api.runtime.getURL("icons/icon-96.png");
    for (const item of items) {
      const id = PREFIX + item.entry.id;
      urls[id] = item.entry.url;
      await api.notifications.create(id, { type: "basic", iconUrl: icon, ...text(item) });
    }
    if (rest > 0) {
      const id = PREFIX + "more-" + Date.now();
      urls[id] = api.runtime.getURL("src/popup/popup.html#dashboard");
      await api.notifications.create(id, {
        type: "basic", iconUrl: icon,
        title: "Bazoš Rider", message: BR.tn("notify_more", rest)
      });
    }
    await api.storage.local.set({ [KEY]: urls });
  }

  async function afterRun(freshIds) {
    try {
      if (!freshIds || !freshIds.length || !(await allowed())) return;
      const { settings, history } = await BR.store.load();
      if (!settings.notify.watches && !settings.notify.deals) return;
      const found = worth(freshIds, BR.context(history, settings, new Date()));
      await show(found.slice(0, C.NOTIFY_MAX), found.length - C.NOTIFY_MAX);
    } catch (e) {
      console.error("[bazos-rider] notify", e);
    }
  }

  /** Resolves true once the permission is granted, false after a while without. */
  async function granted(ms) {
    if (await allowed()) return true;
    return new Promise((resolve) => {
      const done = (ok) => { clearTimeout(timer); api.permissions.onAdded.removeListener(added); resolve(ok); };
      const added = (p) => { if ((p.permissions || []).includes("notifications")) done(true); };
      const timer = setTimeout(() => done(false), ms);
      api.permissions.onAdded.addListener(added);
    });
  }

  async function want({ notify, test: show }) {
    try {
      if (!(await granted(180000))) return { error: "permission" };
      listen();
      if (notify) await BR.store.updateSettings((s) => { s.notify = { ...s.notify, ...notify }; });
      if (show) await test();
      return { ok: true };
    } catch (e) {
      console.error("[bazos-rider] notify", e);
      return { error: e.message || String(e) };
    }
  }

  /** Shows the best thing already known, as reading would. */
  async function test() {
    if (!(await allowed())) return { shown: 0, why: "permission" };
    if (!api.notifications) throw new Error("notifications API missing, restart Firefox");
    const { settings, history } = await BR.store.load();
    const ctx = BR.context(history, { ...settings, notify: { ...settings.notify, watches: true, deals: true } }, new Date());
    const found = worth(Object.keys(history), ctx);
    if (!found.length) {
      await api.notifications.create(PREFIX + "test", {
        type: "basic", iconUrl: api.runtime.getURL("icons/icon-96.png"),
        title: "Bazoš Rider", message: BR.t("notify_test_none")
      });
      return { shown: 1 };
    }
    await show(found.slice(0, 1), 0);
    return { shown: 1 };
  }

  async function clicked(id) {
    if (!id.startsWith(PREFIX)) return;
    const url = ((await api.storage.local.get(KEY))[KEY] || {})[id];
    if (url) await api.tabs.create({ url });
    api.notifications.clear(id);
  }

  /* The notifications API exists only once the permission is granted. */
  function listen() {
    if (api.notifications && !listen.done) {
      api.notifications.onClicked.addListener(clicked);
      listen.done = true;
    }
  }
  listen();
  if (api.permissions && api.permissions.onAdded) api.permissions.onAdded.addListener(listen);

  BR.notify = { afterRun, test, want, worth };
})(globalThis.BR);
