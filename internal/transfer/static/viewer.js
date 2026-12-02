(function () {
  "use strict";

  var LD = window.__LD;
  if (!LD) return;

  var shareId = LD.shareId;
  var HAS_FFMPEG = LD.HAS_FFMPEG;
  var $main = LD.$main;
  var t = LD.t;
  var esc = LD.esc;
  var toast = LD.toast;
  var fileURL = LD.fileURL;
  var vendorURL = LD.vendorURL;
  var loadScript = LD.loadScript;
  var decodeText = LD.decodeText;

  var $viewer = document.getElementById("viewer");
  var $viewerStage = document.getElementById("viewerStage");
  var $viewerLoader = document.getElementById("viewerLoader");
  var $viewerImgWrap = document.getElementById("viewerImgWrap");
  var $viewerImg = document.getElementById("viewerImg");
  var $viewerDoc = document.getElementById("viewerDoc");
  var $viewerFrame = document.getElementById("viewerFrame");
  var $viewerName = document.getElementById("viewerName");
  var $viewerIndex = document.getElementById("viewerIndex");
  var $viewerMeta = document.getElementById("viewerMeta");
  var $viewerTools = document.getElementById("viewerTools");
  var $docTools = document.getElementById("docTools");
  var $docCopy = document.getElementById("docCopy");
  var $docWrap = document.getElementById("docWrap");
  var $docPaper = document.getElementById("docPaper");
  var $rotateImg = document.getElementById("rotateImg");
  var $imgGridToggle = document.getElementById("imgGridToggle");
  var $zoomPct = document.getElementById("zoomPct");
  var $viewerPrev = document.getElementById("viewerPrev");
  var $viewerNext = document.getElementById("viewerNext");
  var $jsonToggle = document.getElementById("jsonToggle");
  var $jsonTree = document.getElementById("jsonTree");
  var $viewerExtWrap = document.getElementById("viewerExtWrap");
  var $viewerExtBtn = document.getElementById("viewerExtBtn");
  var $viewerExtSvg = document.getElementById("viewerExtSvg");
  var $viewerExtImg = document.getElementById("viewerExtImg");
  var $viewerExtLabel = document.getElementById("viewerExtLabel");
  var $viewerExtChev = document.getElementById("viewerExtChev");
  var $viewerExtMenu = document.getElementById("viewerExtMenu");

  var jsonTree = true;
  var docWrap = false;
  var imgGrid = false;
  var currentCopyText = "";

  var viewerMode = "";
  var viewerRel = "";
  var viewSeq = 0;
  var videoStage = "";
  var currentVideoMeta = null;
  var closeTimer = 0;
  var zoom = { scale: 1, x: 0, y: 0 };
  var fitScale = 1;
  // Cumulative clockwise angle so 270deg -> 360deg animates forward 90deg.
  var imgRotation = 0;
  var drag = null;
  var didDrag = false;
  var pointers = {};
  var pinch = null;
  var docxState = null;
  var docPinch = null;
  var lastDocTap = 0;
  var lastDocTapX = 0;
  var lastDocTapY = 0;

  function isDarkOS() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }

  function viewableRels() {
    var rows = $main.querySelectorAll('li[data-view="1"][data-rel]');
    var out = [];
    for (var i = 0; i < rows.length; i++) out.push(rows[i].getAttribute("data-rel"));
    return out;
  }

  function updateNavUI() {
    var list = viewableRels();
    var idx = list.indexOf(viewerRel);
    if (list.length > 1 && idx >= 0) {
      $viewerIndex.textContent = (idx + 1) + " / " + list.length;
      $viewerIndex.hidden = false;
      $viewerPrev.hidden = idx <= 0;
      $viewerNext.hidden = idx >= list.length - 1;
    } else {
      $viewerIndex.hidden = true;
      $viewerPrev.hidden = true;
      $viewerNext.hidden = true;
    }
  }

  function stepViewer(delta) {
    var list = viewableRels();
    var idx = list.indexOf(viewerRel);
    var next = idx + delta;
    if (idx < 0 || next < 0 || next >= list.length) return;
    openViewer(list[next]);
  }

  function metaChipHTML(label, val, extraClass) {
    return '<span class="meta-chip' + (extraClass ? " " + extraClass : "") + '">' +
      "<b>" + esc(label) + "</b><span>" + esc(val) + "</span></span>";
  }

  function setLoading(on) {
    if ($viewerLoader) $viewerLoader.hidden = !on;
  }

  function resetViewer() {
    viewerMode = "";
    videoStage = "";
    currentVideoMeta = null;
    currentCopyText = "";
    $viewer.classList.remove("media-mode", "chrome-hidden");
    $viewerStage.classList.remove("panning", "doc-full");
    $viewerImgWrap.hidden = true;
    $viewerImg.classList.remove("loaded", "checker", "dragging");
    $viewerDoc.hidden = true;
    $viewerFrame.hidden = true;
    $viewerTools.hidden = true;
    if ($rotateImg) $rotateImg.hidden = false;
    if ($imgGridToggle) $imgGridToggle.hidden = false;
    $docTools.hidden = true;
    $docCopy.hidden = true;
    $docWrap.hidden = true;
    $docPaper.hidden = true;
    $jsonToggle.hidden = true;
    closeViewerExtMenu();
    if ($viewerExtWrap) $viewerExtWrap.hidden = true;
    $viewerDoc.className = "viewer-doc";
    setLoading(false);
    imgRotation = 0;
    $viewerImg.style.transform = "";
    if (LD.sheet) LD.sheet.reset();
    if (LD.player) LD.player.reset();
    $viewerImg.onload = null;
    $viewerImg.onerror = null;
    $viewerImg.removeAttribute("src");
    $viewerFrame.removeAttribute("src");
    drag = null;
    pinch = null;
    pointers = {};
    docxState = null;
    docPinch = null;
  }

  function viewerNote(msg) {
    resetViewer();
    viewerMode = "note";
    $viewerDoc.hidden = false;
    $viewerDoc.innerHTML = '<div class="viewer-note">' + esc(msg) + "</div>";
  }

  function openViewer(rel) {
    clearTimeout(closeTimer);
    var row = null;
    var lis = $main.querySelectorAll("li[data-rel]");
    for (var i = 0; i < lis.length; i++) {
      if (lis[i].getAttribute("data-rel") === rel) { row = lis[i]; break; }
    }
    var nameEl = row && row.querySelector(".name");
    var name = nameEl ? nameEl.textContent : rel.split("/").pop();
    $viewerName.textContent = name;
    viewerRel = rel;

    var bits = [];
    var created = (row && row.getAttribute("data-created")) || "";
    if (created) bits.push(metaChipHTML(t("createdAt"), created));
    bits.push(metaChipHTML(t("modified"), (row && row.getAttribute("data-modified")) || "—"));
    bits.push(metaChipHTML(t("size"), (row && row.getAttribute("data-size")) || "—"));
    $viewerMeta.innerHTML = bits.join("");

    var seq = ++viewSeq;
    resetViewer();
    updateNavUI();

    $viewer.classList.remove("closing");
    if ($viewer.hidden) {
      $viewer.hidden = false;
      void $viewer.offsetWidth;
    }
    $viewer.classList.add("open");

    loadViewerMeta(rel, seq);
    var ext = name.split(".").pop().toLowerCase();

    $jsonTree.checked = jsonTree;
    $jsonToggle.hidden = ext !== "json";

    if (isImageExt(ext)) {
      var rendered = row ? row.getAttribute("data-viewer") : "";
      return showViewerImage(rel, seq, rendered, ext);
    }
    if (isVideoExtJS(ext)) {
      var thumb = row ? row.getAttribute("data-thumb") : "";
      return showVideo(rel, seq, thumb);
    }
    if (ext === "md" || ext === "markdown") return showMarkdown(rel, seq);
    if (ext === "pdf") {
      viewerMode = "frame";
      $viewerFrame.hidden = false;
      $viewerFrame.src = fileURL(rel, true);
      return;
    }
    if (ext === "docx") return showDocx(rel, seq);
    if ((ext === "xlsx" || ext === "xls" || ext === "csv") && LD.sheet) {
      viewerMode = "doc";
      $viewerStage.classList.add("doc-full");
      return LD.sheet.show(rel, ext === "csv", {
        $doc: $viewerDoc,
        isCurrent: function () { return seq === viewSeq; },
        note: viewerNote,
      });
    }
    if (ext === "json" && jsonTree) return showJSON(rel, seq);
    if (isTextExt(ext) || isTextBaseName(name)) return showText(rel, seq);
    return viewerNote(t("previewFailed"));
  }

  var TEXT_EXTS = ["txt", "log", "text", "out", "ini", "conf", "cfg", "config",
    "properties", "env", "toml", "yaml", "yml", "json", "jsonl", "ndjson",
    "xml", "html", "htm", "xhtml", "css", "scss", "less",
    "js", "mjs", "cjs", "ts", "tsx", "jsx", "go", "py", "rb", "php", "pl", "lua",
    "java", "kt", "kts", "scala", "groovy", "c", "h", "cc", "cpp", "cxx", "hpp",
    "hh", "cs", "rs", "swift", "m", "mm", "dart", "sh", "bash", "zsh", "fish",
    "bat", "cmd", "ps1", "psm1", "sql", "graphql", "gql", "proto", "thrift",
    "patch", "diff", "gitignore", "dockerignore", "editorconfig", "gitattributes",
    "npmrc", "gitmodules"];

  var TEXT_NAMES = ["makefile", "dockerfile", "containerfile", "license", "licence",
    "readme", "changelog", "procfile", "gemfile", "rakefile", "vagrantfile"];

  function isTextExt(ext) { return TEXT_EXTS.indexOf(ext) >= 0; }
  function isTextBaseName(name) { return TEXT_NAMES.indexOf(name.toLowerCase()) >= 0; }
  function isImageExt(ext) {
    return ["jpg", "jpeg", "png", "gif", "bmp", "webp", "tif", "tiff", "svg", "heic", "heif", "avif"].indexOf(ext) >= 0;
  }
  function isVideoExtJS(ext) {
    return ["mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "flv", "mpg", "mpeg", "3gp"].indexOf(ext) >= 0;
  }

  function formatDuration(seconds) {
    var s = Math.round(seconds);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    if (h > 0) return h + ":" + ("0" + m).slice(-2) + ":" + ("0" + sec).slice(-2);
    return m + ":" + ("0" + sec).slice(-2);
  }

  function trimNum(v) {
    var n = Number(v);
    if (!isFinite(n)) return "";
    return String(Math.round(n * 100) / 100);
  }

  async function loadViewerMeta(rel, seq) {
    try {
      var res = await fetch("/api/preview/info?share=" + encodeURIComponent(shareId) +
        "&path=" + encodeURIComponent(rel));
      if (!res.ok) return;
      var m = await res.json();
      if (seq !== viewSeq) return;
      currentVideoMeta = m;
      if (viewerMode === "video" && LD.player) {
        LD.player.setMeta(m);
        if (videoStage === "sdr" && m.hdr) {
          LD.player.setTranscoding(true, t("hdrToneMapping"));
          setVideoStatusChip(t("hdrToneMapping"));
        }
      }
      var extra = "";
      if (m.hdr) extra += '<span class="meta-chip hdr-badge"><span>' + esc(m.hdr) + "</span></span>";
      if (m.width && m.height) extra += metaChipHTML(t("resolution"), m.width + " × " + m.height);
      if (m.dpi) extra += metaChipHTML("DPI", String(m.dpi));
      if (m.frameRate) extra += metaChipHTML(t("frameRate"), trimNum(m.frameRate) + " fps");
      if (m.duration) extra += metaChipHTML(t("duration"), formatDuration(m.duration));
      if (m.codec) extra += metaChipHTML(t("codec"), m.codec);
      if (extra) $viewerMeta.insertAdjacentHTML("beforeend", extra);
    } catch (e) { /* metadata is optional */ }
  }

  /* ---------------- image viewer ---------------- */

  function syncImgGrid() {
    $viewerImg.classList.toggle("checker", imgGrid);
    if ($imgGridToggle) $imgGridToggle.setAttribute("aria-pressed", imgGrid ? "true" : "false");
  }

  function showViewerImage(rel, seq, rendered, ext) {
    viewerMode = "image";
    $viewer.classList.add("media-mode");
    $viewerImgWrap.hidden = false;
    $viewerTools.hidden = false;
    $viewerStage.classList.add("panning");
    setLoading(true);
    imgRotation = 0;
    $viewerImg.style.transform = "";
    imgGrid = ext === "svg";
    syncImgGrid();

    // Prefer native original delivery for AVIF (all modern browsers support
    // HDR AVIF natively) and for HEIC/HEIF on Apple Safari (preserves native
    // Apple HDR Gain Map). If the browser cannot decode the original, fall
    // back seamlessly to the server-rendered JPEG rendition.
    var preferNative = ext === "avif" || ((ext === "heic" || ext === "heif") && isAppleSafari());
    var primarySrc = preferNative ? fileURL(rel, true) : (rendered || fileURL(rel, true));
    var fallbackSrc = (preferNative && rendered) ? rendered : "";

    $viewerImg.onload = function () {
      if (seq !== viewSeq) return;
      setLoading(false);
      fitImage();
      $viewerImg.classList.add("loaded");
    };
    $viewerImg.onerror = function () {
      if (seq !== viewSeq) return;
      if (fallbackSrc) {
        var next = fallbackSrc;
        fallbackSrc = "";
        $viewerImg.src = next;
        return;
      }
      setLoading(false);
      viewerNote(t("previewFailed"));
    };
    $viewerImg.src = primarySrc;
  }

  function fitImage() {
    var iw = $viewerImg.naturalWidth;
    var ih = $viewerImg.naturalHeight;
    if (!iw || !ih) return;
    var sw = $viewerStage.clientWidth;
    var sh = $viewerStage.clientHeight;
    var quarter = Math.abs(imgRotation) % 180 !== 0;
    var vw = quarter ? ih : iw;
    var vh = quarter ? iw : ih;
    var pad = 28;
    var s = Math.min((sw - pad) / vw, (sh - pad) / vh, 1);
    if (s <= 0) s = Math.min(sw / vw, sh / vh, 1);
    fitScale = s;
    zoom.scale = s;
    zoom.x = (sw - iw * s) / 2;
    zoom.y = (sh - ih * s) / 2;
    applyZoom();
  }

  function applyZoom() {
    $viewerImgWrap.style.transform =
      "translate3d(" + zoom.x + "px," + zoom.y + "px,0) scale(" + zoom.scale + ")";
    $zoomPct.textContent = Math.round(zoom.scale * 100) + "%";
  }

  function setZoomAt(px, py, next) {
    next = Math.max(0.05, Math.min(12, next));
    var wx = (px - zoom.x) / zoom.scale;
    var wy = (py - zoom.y) / zoom.scale;
    zoom.x = px - wx * next;
    zoom.y = py - wy * next;
    zoom.scale = next;
    applyZoom();
  }

  function zoomAtCenter(factor) {
    setZoomAt($viewerStage.clientWidth / 2, $viewerStage.clientHeight / 2, zoom.scale * factor);
  }

  function rotateImage() {
    if (viewerMode !== "image") return;
    imgRotation += 90;
    $viewerImg.style.transform = "rotate(" + imgRotation + "deg)";
    fitImage();
  }

  $viewerStage.addEventListener("wheel", function (e) {
    if (viewerMode !== "image" || $viewerImgWrap.hidden) return;
    e.preventDefault();
    var r = $viewerStage.getBoundingClientRect();
    setZoomAt(e.clientX - r.left, e.clientY - r.top,
      zoom.scale * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  function pointerPair() {
    var keys = Object.keys(pointers);
    if (keys.length < 2) return null;
    return [pointers[keys[0]], pointers[keys[1]]];
  }

  $viewerStage.addEventListener("pointerdown", function (e) {
    if (e.target.closest(".viewer-nav")) return;
    if (viewerMode !== "image" || $viewerImgWrap.hidden) return;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    var pair = pointerPair();
    if (pair) {
      drag = null;
      var dx = pair[0].x - pair[1].x;
      var dy = pair[0].y - pair[1].y;
      var r = $viewerStage.getBoundingClientRect();
      pinch = {
        dist: Math.hypot(dx, dy) || 1,
        scale: zoom.scale,
        cx: (pair[0].x + pair[1].x) / 2 - r.left,
        cy: (pair[0].y + pair[1].y) / 2 - r.top,
      };
      return;
    }
    didDrag = false;
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      ox: zoom.x,
      oy: zoom.y,
      touch: e.pointerType === "touch",
      onImg: e.target === $viewerImg,
    };
    try { $viewerStage.setPointerCapture(e.pointerId); } catch (_) {}
    if (drag.onImg) $viewerImg.classList.add("dragging");
  });

  $viewerStage.addEventListener("pointermove", function (e) {
    if (pointers[e.pointerId]) {
      pointers[e.pointerId].x = e.clientX;
      pointers[e.pointerId].y = e.clientY;
    }
    var pair = pointerPair();
    if (pinch && pair) {
      var dist = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) || 1;
      var r = $viewerStage.getBoundingClientRect();
      var cx = (pair[0].x + pair[1].x) / 2 - r.left;
      var cy = (pair[0].y + pair[1].y) / 2 - r.top;
      setZoomAt(cx, cy, pinch.scale * (dist / pinch.dist));
      didDrag = true;
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) didDrag = true;
    if (!drag.onImg && !drag.touch) return;
    zoom.x = drag.ox + dx;
    zoom.y = drag.oy + dy;
    applyZoom();
  });

  function endPointer(e) {
    delete pointers[e.pointerId];
    if (pinch && Object.keys(pointers).length < 2) {
      pinch = null;
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    var state = drag;
    drag = null;
    $viewerImg.classList.remove("dragging");

    // Touch horizontal swipe at fit scale navigates between photos.
    if (state.touch && Math.abs(zoom.scale - fitScale) < 0.06) {
      var dx = e.clientX - state.x;
      var dy = e.clientY - state.y;
      if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepViewer(dx < 0 ? 1 : -1);
        return;
      }
      if (didDrag) fitImage();
    }
  }

  $viewerStage.addEventListener("pointerup", endPointer);
  $viewerStage.addEventListener("pointercancel", endPointer);

  var $videoPlayer = document.getElementById("videoPlayer");
  // Clicking empty backdrop area closes the viewer cleanly.
  $viewerStage.addEventListener("click", function (e) {
    if (didDrag) { didDrag = false; return; }
    if (e.target === $viewerStage || e.target === $videoPlayer) closeViewer();
  });

  $viewerImg.addEventListener("dblclick", function () {
    if (viewerMode !== "image") return;
    if (Math.abs(zoom.scale - fitScale) > 0.04) fitImage();
    else setZoomAt($viewerStage.clientWidth / 2, $viewerStage.clientHeight / 2, Math.max(fitScale * 2, 1.5));
  });

  document.getElementById("zoomIn").addEventListener("click", function () {
    if (viewerMode === "docx") stepDocZoom(1.2);
    else zoomAtCenter(1.25);
  });
  document.getElementById("zoomOut").addEventListener("click", function () {
    if (viewerMode === "docx") stepDocZoom(0.8333);
    else zoomAtCenter(0.8);
  });
  document.getElementById("zoomFit").addEventListener("click", function () {
    if (viewerMode === "docx") fitDocx();
    else fitImage();
  });
  document.getElementById("rotateImg").addEventListener("click", rotateImage);
  if ($imgGridToggle) {
    $imgGridToggle.addEventListener("click", function () {
      imgGrid = !imgGrid;
      syncImgGrid();
    });
  }

  /* ---------------- video viewer (custom frosted player) ---------------- */

  function showVideoExtControl() {
    var ext = LD.extPlayers;
    if (!$viewerExtWrap || !ext || !ext.list || !ext.list.length) return;
    $viewerExtWrap.hidden = false;
    var single = ext.list.length === 1;
    var singleName = single ? ext.name(ext.list[0]) : "";
    if ($viewerExtSvg) $viewerExtSvg.hidden = single;
    if ($viewerExtImg) {
      if (single) {
        $viewerExtImg.src = ext.iconURL(ext.list[0]);
        $viewerExtImg.hidden = false;
      } else {
        $viewerExtImg.hidden = true;
      }
    }
    if ($viewerExtLabel) {
      $viewerExtLabel.textContent = single ? singleName : t("openExternal");
    }
    if ($viewerExtChev) $viewerExtChev.hidden = single;
    if ($viewerExtBtn) {
      var tip = single ? (t("openExternal") + " · " + singleName) : t("openExternal");
      $viewerExtBtn.setAttribute("title", tip);
      $viewerExtBtn.setAttribute("aria-label", tip);
      if (single) $viewerExtBtn.removeAttribute("aria-haspopup");
      else $viewerExtBtn.setAttribute("aria-haspopup", "menu");
    }
    if (!single && $viewerExtMenu && !$viewerExtMenu.childElementCount) {
      ext.renderList($viewerExtMenu);
    }
  }

  function closeViewerExtMenu() {
    if (!$viewerExtMenu || $viewerExtMenu.hidden) return;
    $viewerExtMenu.hidden = true;
    if ($viewerExtBtn) $viewerExtBtn.setAttribute("aria-expanded", "false");
    if (LD.player && LD.player.setChromeHold) LD.player.setChromeHold(false);
  }

  function launchFromViewer(player) {
    if (!player || !viewerRel || !LD.extPlayers) return;
    if (LD.player) LD.player.pause();
    closeViewerExtMenu();
    LD.extPlayers.launch(player, viewerRel);
  }

  if ($viewerExtBtn) {
    $viewerExtBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var ext = LD.extPlayers;
      if (!ext || !ext.list || !ext.list.length || !viewerRel) return;
      if (ext.list.length === 1) {
        launchFromViewer(ext.list[0]);
        return;
      }
      if (ext.isDesktop()) {
        var open = $viewerExtMenu.hidden;
        if (open && !$viewerExtMenu.childElementCount) ext.renderList($viewerExtMenu);
        $viewerExtMenu.hidden = !open;
        $viewerExtBtn.setAttribute("aria-expanded", open ? "true" : "false");
        if (LD.player && LD.player.setChromeHold) LD.player.setChromeHold(open);
      } else {
        closeViewerExtMenu();
        ext.openOverlay(viewerRel, function () {
          if (LD.player) LD.player.pause();
        });
      }
    });
  }

  if ($viewerExtMenu) {
    $viewerExtMenu.addEventListener("click", function (e) {
      var item = e.target.closest("button[data-ext-idx]");
      if (!item || !LD.extPlayers) return;
      var idx = Number(item.getAttribute("data-ext-idx"));
      launchFromViewer(LD.extPlayers.list[idx]);
    });
  }

  document.addEventListener("pointerdown", function (e) {
    if ($viewerExtMenu && !$viewerExtMenu.hidden && $viewerExtWrap && !$viewerExtWrap.contains(e.target)) {
      closeViewerExtMenu();
    }
  });

  function isAppleSafari() {
    var ua = navigator.userAgent || "";
    return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|EdgA|EdgiOS|OPR|FxiOS|Firefox/i.test(ua);
  }

  var codecProbeVideo = null;
  function browserCanDecodeCodec(codec, dvProfile) {
    if (dvProfile === 5 && !isAppleSafari()) return false;
    var c = (codec || "").toLowerCase();
    if (!c) return true;
    if (!codecProbeVideo) codecProbeVideo = document.createElement("video");
    if (!codecProbeVideo || !codecProbeVideo.canPlayType) return false;
    if (c === "h264" || c === "avc") {
      return !!codecProbeVideo.canPlayType('video/mp4; codecs="avc1.640028"');
    }
    if (c === "hevc" || c === "h265") {
      return !!(codecProbeVideo.canPlayType('video/mp4; codecs="hvc1.2.4.L153.B0"') ||
        codecProbeVideo.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"'));
    }
    if (c === "av1") {
      return !!(codecProbeVideo.canPlayType('video/mp4; codecs="av01.0.08M.10"') ||
        codecProbeVideo.canPlayType('video/mp4; codecs="av01.0.04M.08"'));
    }
    if (c === "vp9") {
      return !!(codecProbeVideo.canPlayType('video/mp4; codecs="vp09.02.10.10"') ||
        codecProbeVideo.canPlayType('video/mp4; codecs="vp09.00.10.08"'));
    }
    return false;
  }

  function containerNeedsRemux(rel) {
    var ext = (rel || "").split(".").pop().toLowerCase();
    return ext !== "mp4" && ext !== "m4v";
  }

  function setVideoStatusChip(label) {
    if (!$viewerMeta) return;
    var prev = $viewerMeta.querySelector(".viewer-converting");
    if (prev) prev.remove();
    if (label) {
      $viewerMeta.insertAdjacentHTML("beforeend",
        '<span class="meta-chip viewer-converting">' + esc(label) + "</span>");
    }
  }

  function videoChromeSync(idle) {
    if (viewerMode === "video") {
      if (idle) closeViewerExtMenu();
      $viewer.classList.toggle("chrome-hidden", idle);
    }
  }

  function showVideo(rel, seq, thumb) {
    viewerMode = "video";
    videoStage = "direct";
    $viewer.classList.add("media-mode");
    showVideoExtControl();
    if (!LD.player) return viewerNote(t("previewFailed"));
    LD.player.load(fileURL(rel, true), {
      poster: thumb || "",
      transcoding: false,
      onChrome: videoChromeSync,
      onError: function (reason) {
        if (seq === viewSeq) fallbackVideo(rel, seq, thumb, reason);
      },
    });
  }

  function showVideoFallbackNote() {
    viewerNote(t("videoFallback"));
    showVideoExtControl();
  }

  function fallbackVideo(rel, seq, thumb, reason) {
    if (!HAS_FFMPEG || !LD.player) return showVideoFallbackNote();
    viewerMode = "video";
    $viewer.classList.add("media-mode");
    showVideoExtControl();

    // Stage 1: lossless container remux (e.g. MKV -> fMP4 with hvc1 tag) so
    // browsers that natively decode HEVC/AV1 HDR play true HDR at ~1% CPU.
    var canTryRemux = videoStage === "direct" &&
      reason !== "no-video" &&
      containerNeedsRemux(rel) &&
      (!currentVideoMeta || browserCanDecodeCodec(currentVideoMeta.codec, currentVideoMeta.dvProfile));

    if (canTryRemux) {
      videoStage = "remux";
      var remuxLabel = t("remuxing");
      setVideoStatusChip(remuxLabel);
      LD.player.load("/api/media/transcode?share=" + encodeURIComponent(shareId) +
        "&path=" + encodeURIComponent(rel) + "&mode=remux", {
        poster: thumb || "",
        transcoding: true,
        badge: remuxLabel,
        onChrome: videoChromeSync,
        onError: function (r) {
          if (seq === viewSeq) fallbackVideo(rel, seq, thumb, r);
        },
      });
      return;
    }

    // Stage 2: universal H.264/AAC SDR transcode with automatic HDR -> SDR
    // tone mapping on the server so HDR clips never wash out gray.
    if (videoStage === "sdr") {
      return showVideoFallbackNote();
    }
    videoStage = "sdr";
    var isHDR = !!(currentVideoMeta && currentVideoMeta.hdr);
    var sdrBadge = isHDR ? t("hdrToneMapping") : t("transcoding");
    setVideoStatusChip(isHDR ? t("hdrToneMapping") : t("videoConverting"));
    LD.player.load("/api/media/transcode?share=" + encodeURIComponent(shareId) +
      "&path=" + encodeURIComponent(rel) + "&mode=sdr", {
      poster: thumb || "",
      transcoding: true,
      badge: sdrBadge,
      onChrome: videoChromeSync,
      onError: function () {
        if (seq === viewSeq) showVideoFallbackNote();
      },
    });
  }

  /* ---------------- document tools (copy, wrap, paper) ---------------- */

  function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy") ? resolve() : reject(new Error("copy failed"));
      } catch (e) {
        reject(e);
      } finally {
        document.body.removeChild(ta);
      }
    });
  }

  if ($docCopy) {
    $docCopy.addEventListener("click", function () {
      if (!currentCopyText) return;
      copyTextToClipboard(currentCopyText).then(function () {
        toast(t("copied"));
      }).catch(function () {});
    });
  }

  if ($docWrap) {
    $docWrap.addEventListener("click", function () {
      docWrap = !docWrap;
      $docWrap.setAttribute("aria-pressed", docWrap ? "true" : "false");
      $viewerDoc.classList.toggle("wrap", docWrap);
    });
  }

  if ($docPaper) {
    $docPaper.addEventListener("click", function () {
      var on = $viewerDoc.classList.toggle("paper-light");
      $docPaper.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  $jsonTree.addEventListener("change", function () {
    jsonTree = $jsonTree.checked;
    if (viewerMode !== "doc" || !viewerRel) return;
    if (viewerRel.split(".").pop().toLowerCase() !== "json") return;
    openViewer(viewerRel);
  });

  var TEXT_MAX_BYTES = 2 << 20;
  var TEXT_MAX_LINES = 5000;
  var TEXT_MAX_LABEL = "2 MB";

  function showDocLoading() {
    $viewerDoc.hidden = false;
    $viewerDoc.innerHTML = '<div class="viewer-note"><span class="spinner" aria-hidden="true"></span><span>' +
      esc(t("previewLoading")) + "</span></div>";
  }

  async function showText(rel, seq) {
    viewerMode = "doc";
    $viewerDoc.className = "viewer-doc text" + (docWrap ? " wrap" : "");
    showDocLoading();
    try {
      var res = await fetch(fileURL(rel, true));
      if (!res.ok) throw new Error("HTTP " + res.status);
      var buf = await res.arrayBuffer();
      if (seq !== viewSeq) return;
      if (buf.byteLength > TEXT_MAX_BYTES) {
        return viewerNote(t("textTooLarge", [TEXT_MAX_LABEL]));
      }
      var decoded = decodeText(buf);
      currentCopyText = decoded;
      $docTools.hidden = false;
      $docCopy.hidden = false;
      $docWrap.hidden = false;
      $docWrap.setAttribute("aria-pressed", docWrap ? "true" : "false");

      var lines = decoded.split("\n");
      var clipped = lines.length > TEXT_MAX_LINES;
      if (clipped) lines = lines.slice(0, TEXT_MAX_LINES);
      var numbers = [];
      for (var n = 1; n <= lines.length; n++) numbers.push(n);
      var html = "";
      if (clipped) {
        html += '<p class="text-note">' + esc(t("rowsOmitted", [TEXT_MAX_LINES])) + "</p>";
      }
      html += '<div class="code-scroll">';
      html += '<pre class="code-ln" aria-hidden="true">' + numbers.join("\n") + "</pre>";
      html += '<pre class="viewer-code">' + esc(lines.join("\n")) + "</pre>";
      html += "</div>";
      $viewerDoc.innerHTML = html;
    } catch (e) {
      if (seq === viewSeq) viewerNote(t("previewFailed"));
    }
  }

  async function showJSON(rel, seq) {
    viewerMode = "doc";
    $viewerDoc.className = "viewer-doc json";
    showDocLoading();
    try {
      await loadScript(vendorURL("json-formatter.umd.js"));
      if (seq !== viewSeq) return;
      var res = await fetch(fileURL(rel, true));
      if (!res.ok) throw new Error("HTTP " + res.status);
      var buf = await res.arrayBuffer();
      if (seq !== viewSeq) return;
      if (buf.byteLength > TEXT_MAX_BYTES) {
        return viewerNote(t("textTooLarge", [TEXT_MAX_LABEL]));
      }
      var raw = decodeText(buf);
      var data;
      try {
        data = JSON.parse(raw);
      } catch (_) {
        return showText(rel, seq);
      }
      if (seq !== viewSeq) return;
      currentCopyText = raw;
      $docTools.hidden = false;
      $docCopy.hidden = false;
      var formatter = new window.JSONFormatter(data, 1, {
        theme: isDarkOS() ? "dark" : "light",
        hoverPreviewEnabled: true,
        animateOpen: true,
        animateClose: true,
      });
      $viewerDoc.innerHTML = "";
      $viewerDoc.appendChild(formatter.render());
    } catch (e) {
      if (seq === viewSeq) viewerNote(t("previewFailed"));
    }
  }

  async function showMarkdown(rel, seq) {
    viewerMode = "doc";
    showDocLoading();
    try {
      await Promise.all([
        loadScript(vendorURL("marked.min.js")),
        loadScript(vendorURL("purify.min.js")),
      ]);
      if (seq !== viewSeq) return;
      var res = await fetch(fileURL(rel, true));
      if (!res.ok) throw new Error("HTTP " + res.status);
      var text = await res.text();
      if (seq !== viewSeq) return;
      currentCopyText = text;
      $docTools.hidden = false;
      $docCopy.hidden = false;
      var html = window.marked.parse(text, { gfm: true });
      $viewerDoc.innerHTML = window.DOMPurify.sanitize(html);
    } catch (e) {
      if (seq === viewSeq) viewerNote(t("previewLibFail"));
    }
  }

  /* ---------------- DOCX mobile auto-fit & pinch/toolbar zoom ---------------- */

  function applyDocZoom(next, clientX, clientY) {
    if (!docxState) return;
    var minScale = Math.min(0.35, docxState.fit);
    next = Math.max(minScale, Math.min(3, next));
    var prev = docxState.scale || 1;
    var rect = $viewerDoc.getBoundingClientRect();
    var vx = clientX !== undefined ? (clientX - rect.left) : ($viewerDoc.clientWidth / 2);
    var vy = clientY !== undefined ? (clientY - rect.top) : ($viewerDoc.clientHeight / 2);
    var docX = ($viewerDoc.scrollLeft + vx) / prev;
    var docY = ($viewerDoc.scrollTop + vy) / prev;

    docxState.scale = next;
    docxState.content.style.transform = next === 1 ? "" : "scale(" + next + ")";
    docxState.box.style.width = Math.ceil(docxState.w * next) + "px";
    docxState.box.style.height = Math.ceil(docxState.h * next) + "px";
    $zoomPct.textContent = Math.round(next * 100) + "%";

    if (clientX !== undefined || Math.abs(next - prev) > 0.001) {
      $viewerDoc.scrollLeft = Math.max(0, docX * next - vx);
      $viewerDoc.scrollTop = Math.max(0, docY * next - vy);
    }
  }

  function measureDocx(resetToFit) {
    if (!docxState || viewerMode !== "docx") return;
    var content = docxState.content;
    var box = docxState.box;
    var vp = docxState.viewport;
    var cs = window.getComputedStyle(vp);
    var padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    var availW = Math.max(220, ($viewerDoc.clientWidth || window.innerWidth) - padX);

    content.style.transform = "";
    content.style.width = "";
    box.style.width = "100%";
    box.style.height = "auto";

    var naturalW = Math.max(availW, content.scrollWidth);
    content.style.width = naturalW + "px";
    var naturalH = Math.max(content.scrollHeight, content.offsetHeight, 100);
    var fit = Math.min(1, availW / naturalW);
    var wasFit = !docxState.fit || Math.abs(docxState.scale - docxState.fit) < 0.03;

    docxState.w = naturalW;
    docxState.h = naturalH;
    docxState.fit = fit;
    applyDocZoom((resetToFit || wasFit) ? fit : docxState.scale);
  }

  function stepDocZoom(factor) {
    if (!docxState) return;
    applyDocZoom(docxState.scale * factor);
  }

  function fitDocx() {
    if (!docxState) return;
    applyDocZoom(docxState.fit);
    $viewerDoc.scrollLeft = 0;
  }

  $viewerDoc.addEventListener("wheel", function (e) {
    if (viewerMode !== "docx" || !docxState) return;
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    applyDocZoom(docxState.scale * Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY);
  }, { passive: false });

  $viewerDoc.addEventListener("touchstart", function (e) {
    if (viewerMode !== "docx" || !docxState) return;
    if (e.touches.length === 2) {
      var t0 = e.touches[0], t1 = e.touches[1];
      docPinch = {
        dist: Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY) || 1,
        scale: docxState.scale,
      };
      return;
    }
    if (e.touches.length === 1 && !e.target.closest("a")) {
      var touch = e.touches[0];
      var now = Date.now();
      var near = Math.hypot(touch.clientX - lastDocTapX, touch.clientY - lastDocTapY) < 44;
      if (now - lastDocTap < 280 && near) {
        lastDocTap = 0;
        if (Math.abs(docxState.scale - docxState.fit) > 0.06) {
          applyDocZoom(docxState.fit, touch.clientX, touch.clientY);
        } else {
          var target = Math.min(2, Math.max(1.35, docxState.fit * 1.75));
          applyDocZoom(target, touch.clientX, touch.clientY);
        }
      } else {
        lastDocTap = now;
        lastDocTapX = touch.clientX;
        lastDocTapY = touch.clientY;
      }
    }
  }, { passive: true });

  $viewerDoc.addEventListener("touchmove", function (e) {
    if (viewerMode !== "docx" || !docxState || !docPinch || e.touches.length !== 2) return;
    e.preventDefault();
    var t0 = e.touches[0], t1 = e.touches[1];
    var dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY) || 1;
    var mx = (t0.clientX + t1.clientX) / 2;
    var my = (t0.clientY + t1.clientY) / 2;
    applyDocZoom(docPinch.scale * (dist / docPinch.dist), mx, my);
  }, { passive: false });

  function endDocPinch(e) {
    if (docPinch && (!e.touches || e.touches.length < 2)) docPinch = null;
  }
  $viewerDoc.addEventListener("touchend", endDocPinch, { passive: true });
  $viewerDoc.addEventListener("touchcancel", endDocPinch, { passive: true });

  async function showDocx(rel, seq) {
    viewerMode = "docx";
    // Word files often carry literal black text; default to a white paper card
    // in dark mode and let the user toggle it in the top bar.
    var paperDefault = isDarkOS();
    $viewerDoc.className = "viewer-doc word" + (paperDefault ? " paper-light" : "");
    showDocLoading();
    try {
      await loadScript(vendorURL("jszip.min.js"));
      await loadScript(vendorURL("docx-preview.min.js"));
      if (seq !== viewSeq) return;
      var res = await fetch(fileURL(rel, true));
      if (!res.ok) throw new Error("HTTP " + res.status);
      var buf = await res.arrayBuffer();
      if (seq !== viewSeq) return;

      $viewerTools.hidden = false;
      if ($rotateImg) $rotateImg.hidden = true;
      if ($imgGridToggle) $imgGridToggle.hidden = true;
      $docTools.hidden = false;
      $docPaper.hidden = false;
      $docPaper.setAttribute("aria-pressed", paperDefault ? "true" : "false");

      $viewerDoc.innerHTML = '<div class="docx-viewport"><div class="docx-scale-box"><div class="docx-content"></div></div></div>';
      var viewport = $viewerDoc.querySelector(".docx-viewport");
      var box = $viewerDoc.querySelector(".docx-scale-box");
      var content = $viewerDoc.querySelector(".docx-content");

      await window.docx.renderAsync(buf, content, null, {
        className: "docx-preview",
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: true,
        ignoreFonts: false,
        breakPages: false,
      });
      if (seq !== viewSeq) return;

      docxState = { viewport: viewport, box: box, content: content, w: 0, h: 0, scale: 1, fit: 1 };
      measureDocx(true);
      requestAnimationFrame(function () {
        if (seq === viewSeq) measureDocx(true);
      });

      // Re-measure height once embedded pictures finish decoding.
      var imgs = content.querySelectorAll("img");
      for (var i = 0; i < imgs.length; i++) {
        if (!imgs[i].complete) {
          imgs[i].addEventListener("load", function () {
            if (seq === viewSeq) measureDocx(false);
          }, { once: true });
        }
      }
    } catch (e) {
      if (seq === viewSeq) viewerNote(t("previewLibFail"));
    }
  }

  function closeViewer() {
    if ($viewer.hidden || $viewer.classList.contains("closing")) return;
    var seq = ++viewSeq;
    // Stop media immediately so sound never trails during the fade-out.
    if (LD.player) LD.player.reset();
    $viewer.classList.remove("open");
    $viewer.classList.add("closing");
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () {
      if (seq !== viewSeq) return;
      $viewer.hidden = true;
      $viewer.classList.remove("closing");
      resetViewer();
      $viewerDoc.innerHTML = "";
    }, 240);
  }

  document.getElementById("viewerClose").addEventListener("click", closeViewer);
  $viewerPrev.addEventListener("click", function (e) { e.stopPropagation(); stepViewer(-1); });
  $viewerNext.addEventListener("click", function (e) { e.stopPropagation(); stepViewer(1); });

  document.getElementById("viewerDownload").addEventListener("click", function () {
    if (!viewerRel) return;
    var a = document.createElement("a");
    a.href = fileURL(viewerRel, false);
    a.download = viewerRel.split("/").pop();
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast(t("downloadStarted", [viewerRel.split("/").pop()]));
  });

  document.addEventListener("keydown", function (e) {
    if ($viewer.hidden || $viewer.classList.contains("closing")) return;
    if (LD.isModalOpen && LD.isModalOpen()) return;
    if (LD.extPlayers && LD.extPlayers.isOverlayOpen()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if ($viewerExtMenu && !$viewerExtMenu.hidden) {
        closeViewerExtMenu();
        return;
      }
      closeViewer();
      return;
    }
    if (viewerMode === "video" && LD.player) {
      if (e.shiftKey && e.key === "ArrowLeft") { e.preventDefault(); stepViewer(-1); return; }
      if (e.shiftKey && e.key === "ArrowRight") { e.preventDefault(); stepViewer(1); return; }
      if (LD.player.handleKey(e)) return;
    }
    if (e.key === "ArrowLeft" && viewerMode !== "video") { e.preventDefault(); stepViewer(-1); return; }
    if (e.key === "ArrowRight" && viewerMode !== "video") { e.preventDefault(); stepViewer(1); return; }
    if (viewerMode === "image") {
      if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomAtCenter(1.25); }
      else if (e.key === "-") { e.preventDefault(); zoomAtCenter(0.8); }
      else if (e.key === "0") { e.preventDefault(); fitImage(); }
      else if (e.key === "r" || e.key === "R") { e.preventDefault(); rotateImage(); }
    } else if (viewerMode === "docx") {
      if (e.key === "+" || e.key === "=") { e.preventDefault(); stepDocZoom(1.2); }
      else if (e.key === "-") { e.preventDefault(); stepDocZoom(0.8333); }
      else if (e.key === "0") { e.preventDefault(); fitDocx(); }
    }
  });

  window.addEventListener("resize", function () {
    if ($viewer.hidden) return;
    if (viewerMode === "image" && $viewerImg.naturalWidth) fitImage();
    else if (viewerMode === "docx" && docxState) measureDocx(false);
  });

  LD.openViewer = openViewer;
  LD.isViewerOpen = function () { return !$viewer.hidden && !$viewer.classList.contains("closing"); };
})();
