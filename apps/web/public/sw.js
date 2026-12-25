/*
 * Service worker of the restaurant platform (spec 005 AC 9, plan 005 U6). It handles only two events and
 * nothing else (no fetch handler, no cache): `push` shows the notification the server sent, and
 * `notificationclick` brings the guest back to the queue page. Phase 10's PWA work extends this file.
 *
 * The payload is JSON: { title, body, url }. It is untrusted input from the push channel, so every field is
 * checked: a missing or non-string title falls back to a generic one, and `url` is only ever opened when it is on
 * this worker's own origin.
 */
"use strict";

var FALLBACK_TITLE = "Your table is ready";
var FALLBACK_BODY = "";

/** The notification to show for a push event's data (a PushMessageData or null). Pure. */
function parsePayload(data) {
  var payload = null;
  try {
    payload = data ? data.json() : null;
  } catch {
    payload = null;
  }
  if (payload === null || typeof payload !== "object") payload = {};
  var title =
    typeof payload.title === "string" && payload.title.trim() !== ""
      ? payload.title.slice(0, 200)
      : FALLBACK_TITLE;
  var body = typeof payload.body === "string" ? payload.body.slice(0, 300) : FALLBACK_BODY;
  var url = typeof payload.url === "string" ? payload.url : "";
  return { title: title, options: { body: body, data: { url: url }, tag: "queue-called" } };
}

/**
 * Where a click goes. `url` from the payload counts only when it is on `origin`. An open window of this origin
 * on the target's path or below it (the restaurant's live page) is focused first; otherwise
 * `url` is opened, or this origin's home when it is not same-origin. Pure.
 * @returns {{ focus: string|null, open: string|null }} the window url to focus, or the url to open.
 */
function chooseTarget(url, origin, windowUrls) {
  var target = null;
  var targetPath = null;
  try {
    var parsed = new URL(url, origin);
    if (parsed.origin === origin && (parsed.protocol === "https:" || parsed.protocol === "http:")) {
      target = parsed.href;
      targetPath = parsed.pathname.replace(/\/+$/, "");
    }
  } catch {
    target = null;
  }
  for (var i = 0; i < windowUrls.length; i++) {
    try {
      var w = new URL(windowUrls[i]);
      // the same restaurant's queue page: the target's path itself or anything below it (the live page)
      if (
        targetPath !== null &&
        w.origin === origin &&
        (w.pathname === targetPath || w.pathname.indexOf(targetPath + "/") === 0)
      ) {
        return { focus: windowUrls[i], open: null };
      }
    } catch {
      /* ignore an unparsable client url */
    }
  }
  // not same-origin (or unparsable): never open it; the origin's own home is the safe place to land
  return { focus: null, open: target !== null ? target : origin + "/" };
}

self.addEventListener("push", function (event) {
  var shown = parsePayload(event.data);
  event.waitUntil(self.registration.showNotification(shown.title, shown.options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = event.notification.data && event.notification.data.url;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (windows) {
      var choice = chooseTarget(
        typeof url === "string" ? url : "",
        self.location.origin,
        windows.map(function (w) {
          return w.url;
        }),
      );
      if (choice.focus !== null) {
        var match = windows.find(function (w) {
          return w.url === choice.focus;
        });
        if (match && typeof match.focus === "function") return match.focus();
      }
      if (choice.open !== null) return self.clients.openWindow(choice.open);
      return undefined;
    }),
  );
});
