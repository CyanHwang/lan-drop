(function () {
  "use strict";

  /* ---------------- i18n ---------------- */

  var T = window.__T || {};

  function t(key, args) {
    var s = T[key];
    if (s === undefined) return key;
    if (!args) return s;
    var i = 0;
    return s.replace(/%[sd]/g, function () {
      return i < args.length ? String(args[i++]) : "";
    });
  }

  var body = document.body;
  var shareId = body.getAttribute("data-share") || "";
  var cwd = body.getAttribute("data-dir") || "";
  var readOnly = body.getAttribute("data-readonly") === "1";
  var PAGE_BUILD = body.getAttribute("data-build") || "";
  var HAS_FFMPEG = body.getAttribute("data-ffmpeg") === "1";

  var picked = {};
  var entries = [];
  var MAX_PICK = 20000;

  var $chromeTop = document.getElementById("chromeTop");
  var $main = document.getElementById("main");
  var $toast = document.getElementById("toast");
  var $selBar = document.getElementById("selBar");
  var $selCount = document.getElementById("selCount");
  var $selAll = document.getElementById("selAll");
  var $zipForm = document.getElementById("zipForm");

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtSize(n) {
    if (!n) return "0 B";
    if (n < 1024) return n + " B";
    var u = ["KB", "MB", "GB", "TB"];
    var i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return n.toFixed(n < 10 ? 1 : 0) + " " + u[i];
  }

  var toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $toast.classList.remove("show"); }, 2200);
  }

  function reloadWithToast(msg) {
    try { sessionStorage.setItem("landrop.toast", msg); } catch (e) { /* private mode */ }
    location.reload();
  }

  function fileURL(rel, inline) {
    return "/api/download?share=" + encodeURIComponent(shareId) +
      "&path=" + encodeURIComponent(rel) + (inline ? "&inline=1" : "");
  }

  var scriptCache = {};
  function vendorURL(file) {
    return "/static/vendor/" + file + "?v=" + encodeURIComponent(PAGE_BUILD);
  }

  function loadScript(url) {
    if (scriptCache[url]) return scriptCache[url];
    scriptCache[url] = new Promise(function (resolve, reject) {
      var el = document.createElement("script");
      el.src = url;
      el.onload = resolve;
      el.onerror = reject;
      document.head.appendChild(el);
    });
    return scriptCache[url];
  }

  function decodeText(buf) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch (_) {
      try {
        return new TextDecoder("gbk").decode(buf);
      } catch (_) { /* no GBK support: fall through */ }
    }
    return new TextDecoder("utf-8").decode(buf);
  }

  function api(path, timeoutMs) {
    var opts = { headers: { Accept: "application/json" } };
    var timer = 0;
    if (timeoutMs) {
      var ctl = new AbortController();
      opts.signal = ctl.signal;
      timer = setTimeout(function () { ctl.abort(); }, timeoutMs);
    }
    function done() { if (timer) { clearTimeout(timer); timer = 0; } }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (data) {
        done();
        if (!r.ok) throw new Error(data && data.error ? data.error : ("HTTP " + r.status));
        return data;
      }, function (e) { done(); throw e; });
    }, function (e) { done(); throw e; });
  }

  /* ---------------- Apple frosted modal (replaces confirm / prompt) ---------------- */

  var $modal = document.getElementById("modal");
  var $modalTitle = document.getElementById("modalTitle");
  var $modalMsg = document.getElementById("modalMsg");
  var $modalInput = document.getElementById("modalInput");
  var $modalCancel = document.getElementById("modalCancel");
  var $modalOk = document.getElementById("modalOk");
  var modalResolve = null;
  var modalMode = "";
  var modalHideTimer = 0;

  function closeModal(result) {
    if (!modalResolve) return;
    var resolve = modalResolve;
    modalResolve = null;
    $modal.classList.remove("open");
    clearTimeout(modalHideTimer);
    modalHideTimer = setTimeout(function () {
      if (!modalResolve) $modal.hidden = true;
    }, 240);
    resolve(result);
  }

  function openModal(opts) {
    if (modalResolve) closeModal(modalMode === "prompt" ? null : false);
    clearTimeout(modalHideTimer);
    modalMode = opts.mode || "confirm";
    $modalTitle.textContent = opts.title || "";
    if (opts.message) {
      $modalMsg.textContent = opts.message;
      $modalMsg.hidden = false;
    } else {
      $modalMsg.hidden = true;
    }
    if (modalMode === "prompt") {
      $modalInput.hidden = false;
      $modalInput.value = opts.defaultValue || "";
      $modalInput.placeholder = opts.placeholder || "";
    } else {
      $modalInput.hidden = true;
    }
    $modalCancel.textContent = opts.cancelText || t("cancel");
    $modalOk.textContent = opts.confirmText || t("confirm");
    $modalOk.className = "modal-btn " + (opts.danger ? "danger" : "primary");

    $modal.hidden = false;
    void $modal.offsetWidth;
    $modal.classList.add("open");

    setTimeout(function () {
      if (modalMode === "prompt") {
        $modalInput.focus();
        $modalInput.select();
      } else {
        $modalOk.focus();
      }
    }, 40);

    return new Promise(function (resolve) {
      modalResolve = resolve;
    });
  }

  function modalConfirm(message, opts) {
    opts = opts || {};
    return openModal({
      mode: "confirm",
      title: opts.title || message,
      message: opts.title ? message : "",
      confirmText: opts.confirmText || t("confirm"),
      cancelText: opts.cancelText || t("cancel"),
      danger: !!opts.danger,
    });
  }

  function modalPrompt(title, opts) {
    opts = opts || {};
    return openModal({
      mode: "prompt",
      title: title,
      placeholder: opts.placeholder || "",
      defaultValue: opts.defaultValue || "",
      confirmText: opts.confirmText || t("confirm"),
      cancelText: opts.cancelText || t("cancel"),
    });
  }

  if ($modal) {
    $modalCancel.addEventListener("click", function () {
      closeModal(modalMode === "prompt" ? null : false);
    });
    $modalOk.addEventListener("click", function () {
      if (modalMode === "prompt") {
        var val = $modalInput.value.trim();
        closeModal(val || null);
      } else {
        closeModal(true);
      }
    });
    $modal.addEventListener("pointerdown", function (e) {
      if (e.target === $modal) closeModal(modalMode === "prompt" ? null : false);
    });
    $modalInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        $modalOk.click();
      }
    });
  }

  function isModalOpen() {
    return !!modalResolve;
  }

  var LD = window.__LD = {
    shareId: shareId,
    cwd: cwd,
    readOnly: readOnly,
    PAGE_BUILD: PAGE_BUILD,
    HAS_FFMPEG: HAS_FFMPEG,
    $main: $main,
    t: t,
    esc: esc,
    fmtSize: fmtSize,
    toast: toast,
    reloadWithToast: reloadWithToast,
    api: api,
    fileURL: fileURL,
    vendorURL: vendorURL,
    loadScript: loadScript,
    decodeText: decodeText,
    confirm: modalConfirm,
    prompt: modalPrompt,
    isModalOpen: isModalOpen,
    openViewer: function () {},
    isViewerOpen: function () { return false; },
    isUploading: function () { return false; },
    sheet: null,
    player: null,
  };

  /* ---------------- scroll chrome & cached thumbnails ---------------- */

  if ($chromeTop && $main) {
    var syncScrolled = function () {
      $chromeTop.classList.toggle("scrolled", $main.scrollTop > 4);
    };
    $main.addEventListener("scroll", syncScrolled, { passive: true });
    syncScrolled();
  }

  // Browser cache can satisfy an image before its inline onload attaches.
  var thumbs = document.querySelectorAll(".ico .thumb");
  for (var ti = 0; ti < thumbs.length; ti++) {
    if (thumbs[ti].complete && thumbs[ti].naturalWidth > 0) {
      thumbs[ti].classList.add("loaded");
    }
  }

  /* ---------------- selection ---------------- */

  entries = Array.prototype.map.call(
    document.querySelectorAll("li[data-rel]"),
    function (li) { return li.getAttribute("data-rel"); }
  );

  function pickedList() {
    var out = [];
    for (var k in picked) {
      if (Object.prototype.hasOwnProperty.call(picked, k)) out.push(k);
    }
    return out;
  }

  function clearPicked() {
    picked = {};
    updateSelBar();
  }

  function applyPick(li, on) {
    if (!li) return;
    li.classList.toggle("sel", on);
    var box = li.querySelector("button.pick");
    if (!box) return;
    box.classList.toggle("on", on);
    box.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function togglePick(li, rel) {
    if (picked[rel]) delete picked[rel];
    else picked[rel] = true;
    applyPick(li, !!picked[rel]);
    updateSelBar();
  }

  function syncPicks() {
    var lis = $main.querySelectorAll("li[data-rel]");
    for (var i = 0; i < lis.length; i++) {
      applyPick(lis[i], !!picked[lis[i].getAttribute("data-rel")]);
    }
  }

  var lastCount = 0;
  function updateSelBar() {
    var n = pickedList().length;
    if (!n) {
      lastCount = 0;
      $selBar.classList.remove("on");
      return;
    }
    $selBar.classList.add("on");
    $selCount.textContent = t("selectedCount", [n]);
    if (n !== lastCount) {
      lastCount = n;
      $selCount.classList.remove("bump");
      void $selCount.offsetWidth;
      $selCount.classList.add("bump");
    }
    $selAll.textContent = (entries.length > 0 && n >= entries.length) ? t("clearAll") : t("selectAll");
  }

  function toggleSelectAll() {
    var all = entries.length > 0 && pickedList().length >= entries.length;
    picked = {};
    if (!all) {
      for (var i = 0; i < entries.length; i++) picked[entries[i]] = true;
    }
    syncPicks();
    updateSelBar();
  }

  function appendHidden(form, name, value) {
    var el = document.createElement("input");
    el.type = "hidden";
    el.name = name;
    el.value = value;
    form.appendChild(el);
  }

  function downloadZip() {
    var paths = pickedList();
    if (!paths.length) {
      toast(t("selectNothing"));
      return;
    }
    if (paths.length > MAX_PICK) {
      toast(t("tooManyPicked", [MAX_PICK]));
      return;
    }
    var form = $zipForm;
    form.innerHTML = "";
    appendHidden(form, "share", shareId);
    appendHidden(form, "dir", cwd);
    for (var i = 0; i < paths.length; i++) appendHidden(form, "paths", paths[i]);
    form.submit();
    toast(t("zipStarted", [paths.length]));
  }

  $main.addEventListener("click", function (ev) {
    var viewOpen = ev.target.closest("button[data-view-open]");
    if (viewOpen) {
      ev.stopPropagation();
      closeRowMenu();
      LD.openViewer(viewOpen.getAttribute("data-view-open"));
      return;
    }

    var more = ev.target.closest("button[data-more]");
    if (more) {
      ev.stopPropagation();
      openRowMenu(more);
      return;
    }

    var pk = ev.target.closest("[data-pick]");
    if (pk) {
      ev.stopPropagation();
      ev.preventDefault();
      togglePick(pk.closest("li"), pk.getAttribute("data-pick"));
      return;
    }

    var del = ev.target.closest("button[data-del]");
    if (del) {
      ev.stopPropagation();
      deleteRow(del.getAttribute("data-del"), del.closest("li"));
    }
  });

  async function deleteRow(rel, li) {
    if (!rel) return;
    var ok = await modalConfirm(t("confirmDelete", [rel.split("/").pop()]), {
      confirmText: t("delete"),
      danger: true,
    });
    if (!ok) return;
    fetch("/api/file?share=" + encodeURIComponent(shareId) + "&path=" + encodeURIComponent(rel), {
      method: "DELETE"
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.error) throw new Error(d.error);
        delete picked[rel];
        entries = entries.filter(function (x) { return x !== rel; });
        updateSelBar();
        var finalizeRemove = function () {
          if (li && li.parentNode) li.remove();
          var list = document.getElementById("fileList");
          var empty = document.getElementById("emptyState");
          if (list && empty && !list.querySelector("li[data-rel]")) {
            list.hidden = true;
            empty.hidden = false;
          }
        };
        if (li) {
          li.classList.add("removing");
          setTimeout(finalizeRemove, 220);
        } else {
          finalizeRemove();
        }
        toast(t("deleted"));
      })
      .catch(function (e) { toast(t("deleteFailed", [e.message])); });
  }

  /* ---------------- row menu & local external video players ---------------- */

  var EXT_PLAYERS = Array.isArray(window.__EXT_PLAYERS) ? window.__EXT_PLAYERS : [];
  var PLAT_LABELS = { windows: "Windows", macos: "macOS", linux: "Linux", ios: "iOS", android: "Android" };
  var IS_ZH = /^zh/i.test(document.documentElement.lang || "");

  function playerName(player) {
    if (!player) return "";
    return (IS_ZH && player.nameZh) ? player.nameZh : player.name;
  }

  function playerIconURL(player) {
    if (!player || !player.id) return "";
    return "/static/players/" + encodeURIComponent(player.id) + ".png?v=" + encodeURIComponent(PAGE_BUILD);
  }

  var $rowMenu = document.getElementById("rowMenu");
  var $rowSubmenu = document.getElementById("rowSubmenu");
  var $menuView = document.getElementById("menuView");
  var $menuExtPlay = document.getElementById("menuExtPlay");
  var $menuExtSvg = document.getElementById("menuExtSvg");
  var $menuExtImg = document.getElementById("menuExtImg");
  var $menuExtHint = document.getElementById("menuExtHint");
  var $menuExtChev = document.getElementById("menuExtChev");
  var $menuDownload = document.getElementById("menuDownload");
  var $menuDelete = document.getElementById("menuDelete");

  var $extOverlay = document.getElementById("extOverlay");
  var $extOverlayFile = document.getElementById("extOverlayFile");
  var $extOverlayList = document.getElementById("extOverlayList");
  var $extOverlayClose = document.getElementById("extOverlayClose");

  var menuRow = null;
  var menuHideTimer = 0;
  var subHideTimer = 0;
  var subHoverTimer = 0;
  var extOverlayRel = "";
  var extOverlayOnLaunch = null;
  var extOverlayTimer = 0;

  function isDesktopMenuMode() {
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    return window.innerWidth > 680 && !coarse;
  }

  function toBase64Url(str) {
    try {
      var bytes = new TextEncoder().encode(str);
      var bin = "";
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    } catch (_) {
      return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
  }

  function buildExternalURL(player, rel) {
    var absUrl = window.location.origin + fileURL(rel, true);
    var name = rel.split("/").pop() || "video";
    var ua = navigator.userAgent || "";
    var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var isAndroid = /Android/i.test(ua);
    var tmpl = (isIOS && player.iosScheme) || (isAndroid && player.androidScheme) || player.scheme || "";
    var scheme = (window.location.protocol || "http:").replace(/:$/, "");
    var noScheme = absUrl.replace(/^https?:\/\//i, "");
    var map = {
      "{url}": absUrl,
      "{e_url}": encodeURIComponent(absUrl),
      "{scheme}": scheme,
      "{no_scheme}": noScheme,
      "{e_name}": encodeURIComponent(name),
      "{b64_url}": toBase64Url(absUrl),
    };
    return tmpl.replace(/\{(?:url|e_url|scheme|no_scheme|e_name|b64_url)\}/g, function (tok) {
      return Object.prototype.hasOwnProperty.call(map, tok) ? map[tok] : tok;
    });
  }

  function launchExternalPlayer(player, rel) {
    if (!player || !rel) return;
    var href = buildExternalURL(player, rel);
    if (!href) return;
    var a = document.createElement("a");
    a.href = href;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast(t("openingIn", [playerName(player)]));
  }

  function playerPlatformsText(player) {
    if (!player || !Array.isArray(player.platforms) || !player.platforms.length) return "";
    return player.platforms.map(function (p) { return PLAT_LABELS[p] || p; }).join(" · ");
  }

  function renderPlayersList(container) {
    if (!container) return;
    var html = "";
    for (var i = 0; i < EXT_PLAYERS.length; i++) {
      var p = EXT_PLAYERS[i];
      var label = playerName(p);
      var sub = playerPlatformsText(p);
      html += '<button type="button" role="menuitem" data-ext-idx="' + i + '">' +
        '<img class="ext-opt-icon" src="' + esc(playerIconURL(p)) + '" alt="" width="24" height="24" loading="lazy" decoding="async">' +
        '<span class="ext-opt-text">' +
          '<span class="ext-opt-name">' + esc(label) + "</span>" +
          (sub ? '<span class="ext-opt-sub">' + esc(sub) + "</span>" : "") +
        "</span>" +
        "</button>";
    }
    container.innerHTML = html;
  }

  if (EXT_PLAYERS.length > 0) {
    renderPlayersList($rowSubmenu);
    renderPlayersList($extOverlayList);
  }

  function openSubmenu() {
    if (!$rowSubmenu || !$menuExtPlay || EXT_PLAYERS.length <= 1 || !menuRow) return;
    clearTimeout(subHideTimer);
    clearTimeout(subHoverTimer);
    $rowSubmenu.classList.remove("open", "from-left");
    $rowSubmenu.hidden = false;
    $menuExtPlay.setAttribute("aria-expanded", "true");
    $menuExtPlay.classList.add("sub-open");

    var mr = $rowMenu.getBoundingClientRect();
    var br = $menuExtPlay.getBoundingClientRect();
    var sw = $rowSubmenu.offsetWidth;
    var sh = $rowSubmenu.offsetHeight;
    var left = mr.right + 6;
    var flippedLeft = false;
    if (left + sw > window.innerWidth - 10) {
      left = mr.left - sw - 6;
      flippedLeft = true;
    }
    var top = br.top - 6;
    if (top + sh > window.innerHeight - 10) {
      top = window.innerHeight - sh - 10;
    }
    $rowSubmenu.style.left = Math.max(10, left) + "px";
    $rowSubmenu.style.top = Math.max(10, top) + "px";
    if (flippedLeft) $rowSubmenu.classList.add("from-left");
    void $rowSubmenu.offsetWidth;
    $rowSubmenu.classList.add("open");
  }

  function closeSubmenu(immediate) {
    if (!$rowSubmenu) return;
    clearTimeout(subHideTimer);
    clearTimeout(subHoverTimer);
    $rowSubmenu.classList.remove("open");
    if ($menuExtPlay) {
      $menuExtPlay.setAttribute("aria-expanded", "false");
      $menuExtPlay.classList.remove("sub-open");
    }
    if (immediate) {
      $rowSubmenu.hidden = true;
    } else {
      subHideTimer = setTimeout(function () {
        if (!$rowSubmenu.classList.contains("open")) $rowSubmenu.hidden = true;
      }, 150);
    }
  }

  function scheduleSubmenuClose() {
    clearTimeout(subHoverTimer);
    subHoverTimer = setTimeout(function () { closeSubmenu(); }, 160);
  }

  function openExtOverlay(rel, onLaunch) {
    if (!$extOverlay || !rel || !EXT_PLAYERS.length) return;
    clearTimeout(extOverlayTimer);
    extOverlayRel = rel;
    extOverlayOnLaunch = typeof onLaunch === "function" ? onLaunch : null;
    if ($extOverlayFile) $extOverlayFile.textContent = rel.split("/").pop();
    $extOverlay.hidden = false;
    void $extOverlay.offsetWidth;
    $extOverlay.classList.add("open");
  }

  function closeExtOverlay(immediate) {
    if (!$extOverlay || $extOverlay.hidden) return;
    clearTimeout(extOverlayTimer);
    extOverlayRel = "";
    extOverlayOnLaunch = null;
    $extOverlay.classList.remove("open");
    if (immediate) {
      $extOverlay.hidden = true;
    } else {
      extOverlayTimer = setTimeout(function () {
        if (!extOverlayRel) $extOverlay.hidden = true;
      }, 240);
    }
  }

  function isExtOverlayOpen() {
    return !!($extOverlay && !$extOverlay.hidden && extOverlayRel);
  }

  function openRowMenu(btn) {
    closeRowMenu(true);
    clearTimeout(menuHideTimer);
    menuRow = btn.closest("li");
    if (!menuRow) return;
    var isDir = menuRow.getAttribute("data-dir") === "1";
    var isVideo = !isDir && menuRow.getAttribute("data-icon") === "video";
    $menuView.hidden = isDir || menuRow.getAttribute("data-view") !== "1";
    $menuDownload.hidden = isDir;
    if ($menuDelete) $menuDelete.hidden = readOnly;

    if ($menuExtPlay) {
      var showExt = isVideo && EXT_PLAYERS.length > 0;
      $menuExtPlay.hidden = !showExt;
      if (showExt) {
        var single = EXT_PLAYERS.length === 1;
        $menuExtPlay.classList.toggle("has-sub", !single);
        if ($menuExtSvg) $menuExtSvg.hidden = single;
        if ($menuExtImg) {
          if (single) {
            $menuExtImg.src = playerIconURL(EXT_PLAYERS[0]);
            $menuExtImg.hidden = false;
          } else {
            $menuExtImg.hidden = true;
          }
        }
        if ($menuExtHint) {
          $menuExtHint.textContent = single ? playerName(EXT_PLAYERS[0]) : "";
          $menuExtHint.hidden = !single;
        }
        if ($menuExtChev) $menuExtChev.hidden = single;
        if (single) $menuExtPlay.removeAttribute("aria-haspopup");
        else $menuExtPlay.setAttribute("aria-haspopup", "menu");
      }
    }

    $rowMenu.classList.remove("open", "from-bottom");
    $rowMenu.hidden = false;
    btn.setAttribute("aria-expanded", "true");

    var r = btn.getBoundingClientRect();
    var mw = $rowMenu.offsetWidth;
    var mh = $rowMenu.offsetHeight;
    var left = Math.min(r.right - mw, window.innerWidth - mw - 10);
    var top = r.bottom + 6;
    var flipped = false;
    if (top + mh > window.innerHeight - 10) {
      top = r.top - mh - 6;
      flipped = true;
    }
    $rowMenu.style.left = Math.max(10, left) + "px";
    $rowMenu.style.top = Math.max(10, top) + "px";
    if (flipped) $rowMenu.classList.add("from-bottom");
    void $rowMenu.offsetWidth;
    $rowMenu.classList.add("open");
  }

  function closeRowMenu(immediate) {
    closeSubmenu(immediate);
    if ($rowMenu.hidden && !menuRow) return;
    clearTimeout(menuHideTimer);
    $rowMenu.classList.remove("open");
    var triggers = $main.querySelectorAll("button[data-more]");
    for (var i = 0; i < triggers.length; i++) triggers[i].setAttribute("aria-expanded", "false");
    menuRow = null;
    if (immediate) {
      $rowMenu.hidden = true;
    } else {
      menuHideTimer = setTimeout(function () {
        if (!menuRow) $rowMenu.hidden = true;
      }, 170);
    }
  }

  document.addEventListener("pointerdown", function (ev) {
    if ($rowMenu.hidden) return;
    if ($rowMenu.contains(ev.target)) return;
    if ($rowSubmenu && $rowSubmenu.contains(ev.target)) return;
    if (ev.target.closest("button[data-more]")) return;
    closeRowMenu();
  });
  window.addEventListener("scroll", function (ev) {
    if ($rowSubmenu && ($rowSubmenu === ev.target || $rowSubmenu.contains(ev.target))) return;
    if ($extOverlay && ($extOverlay === ev.target || $extOverlay.contains(ev.target))) return;
    closeRowMenu();
  }, true);
  window.addEventListener("resize", function () { closeRowMenu(true); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (isExtOverlayOpen()) {
      e.preventDefault();
      closeExtOverlay();
      return;
    }
    if (isModalOpen()) {
      e.preventDefault();
      closeModal(modalMode === "prompt" ? null : false);
      return;
    }
    if (!LD.isViewerOpen()) closeRowMenu();
  });

  function currentRel() {
    return menuRow ? menuRow.getAttribute("data-rel") : "";
  }

  if ($menuExtPlay) {
    $menuExtPlay.addEventListener("pointerenter", function (e) {
      if (e.pointerType === "touch") return;
      if (EXT_PLAYERS.length > 1 && isDesktopMenuMode()) openSubmenu();
    });
    $menuExtPlay.addEventListener("pointerleave", function (e) {
      if (e.pointerType === "touch") return;
      if (EXT_PLAYERS.length > 1 && isDesktopMenuMode()) scheduleSubmenuClose();
    });
    $menuExtPlay.addEventListener("click", function (e) {
      e.stopPropagation();
      var rel = currentRel();
      if (!rel || !EXT_PLAYERS.length) return;
      if (EXT_PLAYERS.length === 1) {
        closeRowMenu(true);
        launchExternalPlayer(EXT_PLAYERS[0], rel);
        return;
      }
      if (isDesktopMenuMode()) {
        if ($rowSubmenu.hidden || !$rowSubmenu.classList.contains("open")) openSubmenu();
        else closeSubmenu();
      } else {
        closeRowMenu(true);
        openExtOverlay(rel);
      }
    });
  }

  // Hovering another row menu item closes the cascading desktop submenu.
  var otherMenuBtns = [$menuView, $menuDownload, $menuDelete];
  for (var om = 0; om < otherMenuBtns.length; om++) {
    if (!otherMenuBtns[om]) continue;
    otherMenuBtns[om].addEventListener("pointerenter", function (e) {
      if (e.pointerType !== "touch") closeSubmenu();
    });
  }

  if ($rowSubmenu) {
    $rowSubmenu.addEventListener("pointerenter", function () {
      clearTimeout(subHoverTimer);
      clearTimeout(subHideTimer);
    });
    $rowSubmenu.addEventListener("pointerleave", function (e) {
      if (e.pointerType !== "touch") scheduleSubmenuClose();
    });
    $rowSubmenu.addEventListener("click", function (e) {
      var item = e.target.closest("button[data-ext-idx]");
      if (!item) return;
      var idx = Number(item.getAttribute("data-ext-idx"));
      var rel = currentRel();
      closeRowMenu(true);
      if (rel && EXT_PLAYERS[idx]) launchExternalPlayer(EXT_PLAYERS[idx], rel);
    });
  }

  if ($extOverlay) {
    $extOverlay.addEventListener("pointerdown", function (e) {
      if (e.target === $extOverlay) closeExtOverlay();
    });
    if ($extOverlayClose) {
      $extOverlayClose.addEventListener("click", function () { closeExtOverlay(); });
    }
    if ($extOverlayList) {
      $extOverlayList.addEventListener("click", function (e) {
        var item = e.target.closest("button[data-ext-idx]");
        if (!item) return;
        var idx = Number(item.getAttribute("data-ext-idx"));
        var rel = extOverlayRel;
        var cb = extOverlayOnLaunch;
        closeExtOverlay(true);
        if (cb) cb();
        if (rel && EXT_PLAYERS[idx]) launchExternalPlayer(EXT_PLAYERS[idx], rel);
      });
    }
  }

  LD.extPlayers = {
    list: EXT_PLAYERS,
    name: playerName,
    iconURL: playerIconURL,
    isDesktop: isDesktopMenuMode,
    launch: launchExternalPlayer,
    openOverlay: openExtOverlay,
    isOverlayOpen: isExtOverlayOpen,
    renderList: renderPlayersList,
  };

  $menuView.addEventListener("click", function () {
    var rel = currentRel();
    closeRowMenu(true);
    if (rel) LD.openViewer(rel);
  });

  $menuDownload.addEventListener("click", function () {
    var rel = currentRel();
    closeRowMenu();
    if (!rel) return;
    var a = document.createElement("a");
    a.href = fileURL(rel, false);
    a.download = rel.split("/").pop();
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast(t("downloadStarted", [rel.split("/").pop()]));
  });

  if ($menuDelete) {
    $menuDelete.addEventListener("click", function () {
      var rel = currentRel();
      var row = menuRow;
      closeRowMenu();
      if (rel) deleteRow(rel, row);
    });
  }

  $selAll.addEventListener("click", toggleSelectAll);
  document.getElementById("selDownload").addEventListener("click", downloadZip);
  document.getElementById("selClear").addEventListener("click", function () {
    clearPicked();
    syncPicks();
  });

  if (document.getElementById("mkdirBtn")) {
    document.getElementById("mkdirBtn").addEventListener("click", async function () {
      var name = await modalPrompt(t("newFolderName"), {
        confirmText: t("create"),
      });
      if (!name) return;
      fetch("/api/mkdir?share=" + encodeURIComponent(shareId) +
        "&dir=" + encodeURIComponent(cwd) + "&name=" + encodeURIComponent(name), { method: "POST" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d.error) throw new Error(d.error);
          reloadWithToast(t("created"));
        })
        .catch(function (e) { toast(t("createFailed", [e.message])); });
    });
  }

  /* ---------------- build refresh & bootstrap ---------------- */

  function checkBuild(d) {
    if (!d || !d.build || !PAGE_BUILD) return;
    if (d.build === PAGE_BUILD) return;
    if (LD.isUploading()) return;
    location.reload();
  }

  setInterval(function () {
    if (LD.isUploading() || document.hidden) return;
    api("/api/info", 5000).then(checkBuild).catch(function () { /* offline */ });
  }, 60000);

  try {
    var pendingToast = sessionStorage.getItem("landrop.toast");
    if (pendingToast) {
      sessionStorage.removeItem("landrop.toast");
      toast(pendingToast);
    }
  } catch (e) { /* private mode */ }
})();
