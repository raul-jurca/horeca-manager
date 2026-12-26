/*
 * Service worker of the restaurant platform (spec 005 AC 9; spec 007 AC 29). Four jobs:
 *
 * - `push` shows the notification the server sent, and `notificationclick` brings the guest back to the queue page
 *   (spec 005);
 * - `fetch` (spec 007, ADR 0023): cache-first for static files only (`/_next/static/*`, `/icons/*`,
 *   `/offline.html`), and `/offline.html` for a navigation of the staff areas or the queue live page while the
 *   device is offline (online, such a navigation is left to the browser, untouched). It acts on nothing else: every other request, and so every public page (the menu,
 *   the booking and queue forms, the home page), passes through untouched (no `respondWith`). It never stores an HTML
 *   page, an RSC payload, a Server Action answer, a non-GET request or a `Cache-Control: no-store` answer (which
 *   includes the 503 of a closed restaurant), so nothing private outlives a sign-out on a shared tablet.
 *
 * The push payload is JSON: { title, body, url }. It is untrusted input from the push channel, so every field is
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

// ------------------------------------------------------------------------------------------------ caching (spec 007)

var CACHE_PREFIX = "hm-static-";
/** Bump the number to drop every cached file at the next activation. */
// Bump the version when a file of `public/` that is cached here changes (the offline page, the icons): cache-first never
// revalidates, and the activate step deletes the older caches.
var CACHE_NAME = CACHE_PREFIX + "v1";
var OFFLINE_URL = "/offline.html";
/** Immutable build files pile up across deploys: keep the newest entries only. */
var MAX_CACHE_ENTRIES = 300;

// The tenant prefix (`/r/<slug>`) is the path form; the subdomain form has none. A slug is lower-case letters,
// digits and hyphens.
var STAFF_PATH = /^(?:\/r\/[a-z0-9][a-z0-9-]*)?\/(?:pos|manage)(?:\/|$)/;
var QUEUE_LIVE_PATH = /^(?:\/r\/[a-z0-9][a-z0-9-]*)?\/queue\/[0-9a-f]{32}\/?$/;
var STATIC_PATH = /^\/(?:_next\/static\/[^?#]+|icons\/[A-Za-z0-9._-]+|offline\.html)$/;

/**
 * What the worker does with a request. Pure.
 * - `static`: cache-first (an immutable or static file of this origin).
 * - `navigate`: a page navigation of a staff area or the queue live page: network, `/offline.html` when the network
 *   fails. The page itself is never stored.
 * - `pass`: not ours. No `respondWith`, so the browser handles the request as if there were no worker.
 * Anything but a same-origin GET is `pass`, and so is a path with an encoded or dot segment (it could dodge the
 * patterns above), which only makes the worker stricter.
 */
function decideRequest(method, url, origin, mode) {
  if (method !== "GET") return "pass";
  var parsed;
  try {
    parsed = new URL(url);
  } catch {
    return "pass";
  }
  if (parsed.origin !== origin) return "pass";
  var path = parsed.pathname;
  if (path.indexOf("%") !== -1 || path.indexOf("..") !== -1 || path.indexOf("//") !== -1)
    return "pass";
  if (STATIC_PATH.test(path)) return "static";
  if (mode === "navigate" && (STAFF_PATH.test(path) || QUEUE_LIVE_PATH.test(path)))
    return "navigate";
  return "pass";
}

/**
 * Whether an answer may be stored: a plain 200 of this origin that is not `no-store` or `private`, and not the end of
 * a redirect (a followed redirect is a 200 of some other page). Pure.
 */
function isCacheable(status, type, cacheControl, redirected) {
  if (status !== 200 || type !== "basic" || redirected === true) return false;
  return !/no-store|private/i.test(cacheControl || "");
}

function trimCache(cache) {
  return cache.keys().then(function (keys) {
    var extra = keys.length - MAX_CACHE_ENTRIES;
    var work = [];
    // Oldest first, but never the offline page: it is the oldest entry, and the one that must outlive the others.
    for (var i = 0; i < keys.length && work.length < extra; i++) {
      if (new URL(keys[i].url).pathname !== OFFLINE_URL) work.push(cache.delete(keys[i]));
    }
    return Promise.all(work);
  });
}

function cacheFirst(request) {
  return caches.open(CACHE_NAME).then(function (cache) {
    return cache.match(request).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (response) {
        if (
          isCacheable(
            response.status,
            response.type,
            response.headers.get("cache-control"),
            response.redirected,
          )
        ) {
          return cache
            .put(request, response.clone())
            .then(function () {
              return trimCache(cache);
            })
            .then(
              function () {
                return response;
              },
              function () {
                return response;
              },
            );
        }
        return response;
      });
    });
  });
}

function offlineFallback() {
  return caches
    .open(CACHE_NAME)
    .then(function (cache) {
      return cache.match(OFFLINE_URL);
    })
    .then(function (page) {
      return page || fetch(OFFLINE_URL);
    })
    .catch(function () {
      return new Response("You're offline.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    });
}

self.addEventListener("install", function (event) {
  // A failed precache must not block the worker: the fallback then fetches the page, or answers plain text.
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return cache.add(OFFLINE_URL);
      })
      .catch(function () {})
      .then(function () {
        return self.skipWaiting();
      }),
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (names) {
        return Promise.all(
          names
            .filter(function (name) {
              return name.indexOf(CACHE_PREFIX) === 0 && name !== CACHE_NAME;
            })
            .map(function (name) {
              return caches.delete(name);
            }),
        );
      })
      .then(function () {
        return self.clients.claim();
      }),
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  var kind = decideRequest(request.method, request.url, self.location.origin, request.mode);
  if (kind === "static") {
    event.respondWith(cacheFirst(request));
  } else if (kind === "navigate" && self.navigator && self.navigator.onLine === false) {
    // Only when the browser says it is offline. While online the worker does not answer at all: a page load it
    // re-issued with `fetch(request)` loses `Sec-Fetch-Mode: navigate` and `Sec-Fetch-Dest: document`, which the proxy
    // reads to tell a full page load from a router fetch (it revokes the /manage token on one, spec 006 AC 3).
    event.respondWith(offlineFallback());
  }
});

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
