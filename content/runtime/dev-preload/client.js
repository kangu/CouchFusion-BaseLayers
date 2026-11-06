// Dev-only module preload (see utils/dev-module-preload.ts).
// Inlined at the top of <head> by `nuxt dev`. It asks the dev server which module URLs this
// kind of page loaded last time and adds a <link rel="modulepreload"> for each, so the
// browser fetches the whole graph at once instead of one import level per round trip.
// After the page has settled it reports what it loaded, so the list keeps itself current.
// The modules, their URLs, source maps and HMR are unchanged: this only changes when the
// browser starts fetching them. Add `?cf-preload=off` to a URL to skip it for one load,
// `?cf-preload=reset` to skip it and record a fresh list.
(function (opts) {
  var prefix = opts.prefix; // buildAssetsDir with baseURL, e.g. "/_nuxt/"
  var endpoint = prefix + "__cf_dev_preload";
  var params = new URLSearchParams(location.search);
  var mode = params.get("cf-preload");
  if (mode === "off") return;

  var rest = location.pathname.slice(opts.base.length);
  var key = (rest.split("/")[0] || "root").toLowerCase().replace(/[^a-z0-9_.-]/g, "_").slice(0, 64);
  if (params.has("inline-preview")) key += "~inline";
  var query = "?key=" + encodeURIComponent(key);

  try {
    performance.setResourceTimingBufferSize(10000);
  } catch (e) {}

  var notModule = /\.(woff2?|ttf|otf|eot|png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|map)$/i;

  // Loading progress for the builder (not its inline preview): a fixed overlay outside the Vue
  // app that counts module loads against last time's list, until the editor dispatches
  // `cf:builder-ready` (InlineLiveEditor, on mount).
  var progress = key === "builder" || key === "k" ? createProgress() : null;

  var ours = new Set(); // absolute URLs this script preloaded
  if (mode !== "reset") {
    fetch(endpoint + query, { cache: "no-store", credentials: "same-origin" })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (data) {
        var urls = data && Array.isArray(data.urls) ? data.urls : [];
        if (progress) progress.expect(urls.length);
        var frag = document.createDocumentFragment();
        urls.forEach(function (u) {
          if (typeof u !== "string" || u.indexOf(prefix) !== 0) return;
          var link = document.createElement("link");
          link.rel = "modulepreload";
          link.href = u;
          frag.appendChild(link);
          ours.add(link.href);
        });
        document.head.appendChild(frag);
      })
      .catch(function () {});
  }

  // Module URLs fetched by this load, in fetch order. A preloaded URL whose path was also
  // imported under another query (new `?v=` after re-optimization, `?t=` after HMR) is stale
  // and dropped.
  function collect() {
    var picked = [];
    var importedPaths = new Set();
    performance.getEntriesByType("resource").forEach(function (e) {
      var url;
      try {
        url = new URL(e.name);
      } catch (err) {
        return;
      }
      if (url.origin !== location.origin || url.pathname.indexOf(prefix) !== 0) return;
      if (url.pathname === endpoint || notModule.test(url.pathname)) return;
      if (e.responseStatus >= 400) return;
      var t = e.initiatorType;
      var preloaded = t === "link" && ours.has(e.name);
      if (!preloaded && t !== "script" && t !== "other") return;
      var rel = url.pathname + url.search;
      if (!preloaded) importedPaths.add(url.pathname);
      picked.push({ rel: rel, path: url.pathname, preloaded: preloaded });
    });
    var seen = new Set();
    var out = [];
    picked.forEach(function (p) {
      if (seen.has(p.rel) || (p.preloaded && importedPaths.has(p.path))) return;
      seen.add(p.rel);
      out.push(p.rel);
    });
    return out;
  }

  function isModuleEntry(e) {
    var url;
    try {
      url = new URL(e.name);
    } catch (err) {
      return false;
    }
    if (url.origin !== location.origin || url.pathname.indexOf(prefix) !== 0) return false;
    if (url.pathname === endpoint || notModule.test(url.pathname)) return false;
    var t = e.initiatorType;
    return t === "script" || t === "other" || t === "link";
  }

  function createProgress() {
    if (window.__cfBuilderReady) return null;
    var started = Date.now();
    var expected = 0;
    var seen = new Set();
    var lastChange = Date.now();
    var root = document.createElement("div");
    root.id = "cf-dev-loading";
    root.setAttribute("role", "status");
    root.setAttribute("aria-live", "polite");
    root.innerHTML =
      "<style>" +
      "#cf-dev-loading{position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;background:rgba(15,20,19,.72);font:14px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;color:#f1efe6;transition:opacity .25s}" +
      "#cf-dev-loading.cfdl-done{opacity:0}" +
      "#cf-dev-loading .cfdl-box{width:min(26rem,calc(100vw - 2rem));padding:1.1rem 1.2rem;background:#18201e;border:1px solid rgba(241,239,230,.16)}" +
      "#cf-dev-loading p{margin:0}" +
      "#cf-dev-loading .cfdl-title{font-weight:700;letter-spacing:.04em;text-transform:uppercase}" +
      "#cf-dev-loading .cfdl-bar{position:relative;height:6px;margin:.8rem 0 .55rem;background:rgba(241,239,230,.12);overflow:hidden}" +
      "#cf-dev-loading .cfdl-bar span{position:absolute;inset:0 auto 0 0;width:0;background:#6fe4e0;transition:width .3s}" +
      "#cf-dev-loading.cfdl-unknown .cfdl-bar span{width:30%;animation:cfdl-slide 1.2s ease-in-out infinite}" +
      "#cf-dev-loading .cfdl-count{color:#c9cdc6}" +
      "#cf-dev-loading .cfdl-hint{margin-top:.6rem;font-size:12px;color:#9aa39e}" +
      "#cf-dev-loading button{margin-top:.8rem;padding:.35rem .7rem;border:1px solid rgba(241,239,230,.3);background:none;color:inherit;font:inherit;font-size:12px;cursor:pointer}" +
      "@keyframes cfdl-slide{0%{left:-30%}100%{left:100%}}" +
      "@media (prefers-reduced-motion:reduce){#cf-dev-loading .cfdl-bar span{animation:none!important;transition:none}}" +
      "</style>" +
      '<div class="cfdl-box"><p class="cfdl-title">Loading the editor…</p>' +
      '<div class="cfdl-bar"><span></span></div>' +
      '<p class="cfdl-count"></p>' +
      '<p class="cfdl-hint">The first open after the dev server starts compiles every file, so it can take a minute.</p>' +
      '<button type="button">Hide</button></div>';
    (document.body || document.documentElement).appendChild(root);
    var bar = root.querySelector(".cfdl-bar span");
    var count = root.querySelector(".cfdl-count");
    var title = root.querySelector(".cfdl-title");
    var hint = root.querySelector(".cfdl-hint");
    var observer = null;

    function render() {
      var secs = Math.round((Date.now() - started) / 1000);
      var loaded = seen.size;
      if (expected) {
        root.classList.remove("cfdl-unknown");
        bar.style.width = Math.min(99, Math.round((loaded / expected) * 100)) + "%";
        count.textContent = Math.min(loaded, expected) + " of ~" + expected + " files · " + secs + " s";
      } else {
        root.classList.add("cfdl-unknown");
        count.textContent = loaded + " files loaded · " + secs + " s";
      }
      if (Date.now() - lastChange > 20000) {
        title.textContent = "Still loading…";
        hint.textContent = "No new files for 20 s. If the editor does not appear, reload the page or check the dev log.";
      }
    }

    function onEntries(list) {
      list.getEntries().forEach(function (e) {
        if (isModuleEntry(e) && !seen.has(e.name)) {
          seen.add(e.name);
          lastChange = Date.now();
        }
      });
    }
    try {
      observer = new PerformanceObserver(onEntries);
      observer.observe({ type: "resource", buffered: true });
    } catch (e) {}

    var timer = setInterval(render, 500);
    function remove(delay) {
      clearInterval(timer);
      if (observer) observer.disconnect();
      window.removeEventListener("cf:builder-ready", done);
      setTimeout(function () {
        if (root.parentNode) root.parentNode.removeChild(root);
      }, delay);
    }
    function done() {
      bar.style.width = "100%";
      root.classList.add("cfdl-done");
      remove(260);
    }
    window.addEventListener("cf:builder-ready", done);
    root.querySelector("button").addEventListener("click", function () {
      remove(0);
    });
    render();
    return {
      expect: function (n) {
        expected = n > 0 ? n : 0;
        render();
      },
    };
  }

  function report(urls) {
    fetch(endpoint + query, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ urls: urls }),
    }).catch(function () {});
  }

  // Report once no new module has arrived for 3 s, and again whenever more arrive later
  // (slow requests, lazy panels), until 60 s after load.
  window.addEventListener("load", function () {
    var reported = 0;
    var lastCount = -1;
    var quiet = 0;
    var waited = 0;
    var timer = setInterval(function () {
      waited += 1000;
      var urls = collect();
      if (urls.length === lastCount) quiet += 1000;
      else {
        quiet = 0;
        lastCount = urls.length;
      }
      if (quiet >= 3000 && urls.length && urls.length !== reported) {
        reported = urls.length;
        report(urls);
      }
      if (waited >= 60000) clearInterval(timer);
    }, 1000);
  });
})(__CF_DEV_PRELOAD_OPTIONS__);
