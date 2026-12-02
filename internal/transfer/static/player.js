(function () {
  "use strict";

  var LD = window.__LD;
  if (!LD) return;

  var t = LD.t;

  var $root = document.getElementById("videoPlayer");
  var $frame = document.getElementById("vpFrame");
  var $ambient = document.getElementById("vpAmbient");
  var $poster = document.getElementById("vpPoster");
  var $video = document.getElementById("viewerVideo");
  var $transcode = document.getElementById("vpTranscode");
  var $boost = document.getElementById("vpBoost");
  var $spinner = document.getElementById("vpSpinner");
  var $bigPlay = document.getElementById("vpBigPlay");
  var $hud = document.getElementById("vpHud");
  var $rippleL = document.getElementById("vpRippleL");
  var $rippleR = document.getElementById("vpRippleR");
  var $controls = document.getElementById("vpControls");
  var $scrub = document.getElementById("vpScrub");
  var $tip = document.getElementById("vpTip");
  var $buf = document.getElementById("vpBuf");
  var $prog = document.getElementById("vpProg");
  var $thumb = document.getElementById("vpThumb");

  var $playBtn = document.getElementById("vpPlayBtn");
  var $icoPlay = $playBtn ? $playBtn.querySelector(".vp-ico-play") : null;
  var $icoPause = $playBtn ? $playBtn.querySelector(".vp-ico-pause") : null;
  var $back10 = document.getElementById("vpBack10");
  var $fwd10 = document.getElementById("vpFwd10");
  var $muteBtn = document.getElementById("vpMuteBtn");
  var $icoVHigh = $muteBtn ? $muteBtn.querySelector(".vp-ico-vhigh") : null;
  var $icoVLow = $muteBtn ? $muteBtn.querySelector(".vp-ico-vlow") : null;
  var $icoVMute = $muteBtn ? $muteBtn.querySelector(".vp-ico-vmute") : null;
  var $volRange = document.getElementById("vpVolRange");
  var $timeBtn = document.getElementById("vpTime");
  var $speedWrap = document.getElementById("vpSpeedWrap");
  var $speedBtn = document.getElementById("vpSpeedBtn");
  var $speedMenu = document.getElementById("vpSpeedMenu");
  var $loopBtn = document.getElementById("vpLoopBtn");
  var $fitBtn = document.getElementById("vpFitBtn");
  var $pipBtn = document.getElementById("vpPipBtn");
  var $fullBtn = document.getElementById("vpFullBtn");
  var $icoFIn = $fullBtn ? $fullBtn.querySelector(".vp-ico-fin") : null;
  var $icoFOut = $fullBtn ? $fullBtn.querySelector(".vp-ico-fout") : null;

  if (!$root || !$video) return;

  var ambientCtx = null;
  try { ambientCtx = $ambient ? $ambient.getContext("2d", { alpha: false }) : null; } catch (_) {}

  var reducedMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var active = false;
  var metaDuration = 0;
  var showRemaining = false;
  var draggingScrub = false;
  var hoveringControls = false;
  var externalHold = false;
  var idleTimer = 0;
  var ambientTimer = 0;
  var hudTimer = 0;
  var noVideoTimer = 0;
  var lastVol = 1;
  var baseRate = 1;
  var boosting = false;
  var onErrorCb = null;
  var onChromeCb = null;

  // Reveal PiP only when the browser supports it.
  if ($pipBtn && document.pictureInPictureEnabled && !$video.disablePictureInPicture) {
    $pipBtn.hidden = false;
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var s = Math.floor(sec);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    if (h > 0) return h + ":" + ("0" + m).slice(-2) + ":" + ("0" + r).slice(-2);
    return m + ":" + ("0" + r).slice(-2);
  }

  function totalDuration() {
    var d = $video.duration;
    if (isFinite(d) && d > 0) return d;
    return metaDuration > 0 ? metaDuration : 0;
  }

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  /* ---------------- HUD & visual feedback ---------------- */

  function flashHud(html) {
    if (!$hud) return;
    clearTimeout(hudTimer);
    $hud.classList.remove("flash", "hold");
    $hud.innerHTML = html;
    // Force reflow so rapid repeated actions re-trigger the spring pop.
    void $hud.offsetWidth;
    $hud.classList.add("flash");
    hudTimer = setTimeout(function () {
      $hud.classList.remove("flash");
    }, 700);
  }

  function holdHud(text) {
    if (!$hud) return;
    clearTimeout(hudTimer);
    $hud.classList.remove("flash");
    $hud.textContent = text;
    $hud.classList.add("hold");
  }

  function releaseHud() {
    if (!$hud) return;
    $hud.classList.remove("hold");
  }

  function flashRipple(side) {
    var el = side < 0 ? $rippleL : $rippleR;
    if (!el) return;
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  function setBuffering(on) {
    $frame.classList.toggle("buffering", on);
    $spinner.hidden = !on;
  }

  /* ---------------- idle / chrome sync ---------------- */

  function setIdle(idle) {
    $frame.classList.toggle("vp-idle", idle);
    if (onChromeCb) onChromeCb(idle);
  }

  function wakeControls() {
    clearTimeout(idleTimer);
    setIdle(false);
    if (!active || $video.paused || draggingScrub || hoveringControls || externalHold || !$speedMenu.hidden) {
      return;
    }
    idleTimer = setTimeout(function () {
      if (active && !$video.paused && !draggingScrub && !hoveringControls && !externalHold && $speedMenu.hidden) {
        setIdle(true);
      }
    }, 2600);
  }

  /* ---------------- ambient glow ---------------- */

  function stopAmbient() {
    clearTimeout(ambientTimer);
    ambientTimer = 0;
  }

  function tickAmbient() {
    stopAmbient();
    if (!active || reducedMotion || !ambientCtx || $video.paused || isFullscreen()) return;
    if ($video.readyState >= 2 && $video.videoWidth > 0) {
      try {
        ambientCtx.drawImage($video, 0, 0, $ambient.width, $ambient.height);
        $root.classList.add("has-ambient");
      } catch (_) {
        $root.classList.remove("has-ambient");
        return;
      }
    }
    ambientTimer = setTimeout(tickAmbient, 180);
  }

  /* ---------------- state sync ---------------- */

  function syncPlayState() {
    var playing = !$video.paused && !$video.ended;
    $frame.classList.toggle("playing", playing);
    if ($icoPlay) $icoPlay.hidden = playing;
    if ($icoPause) $icoPause.hidden = !playing;
    var label = playing ? t("pause") : t("play");
    $playBtn.setAttribute("aria-label", label);
    $playBtn.setAttribute("title", label);
    if (playing) {
      wakeControls();
      tickAmbient();
    } else {
      stopAmbient();
      clearTimeout(idleTimer);
      setIdle(false);
    }
  }

  function syncVolume() {
    var muted = $video.muted || $video.volume === 0;
    var v = muted ? 0 : $video.volume;
    if ($icoVMute) $icoVMute.hidden = !muted;
    if ($icoVLow) $icoVLow.hidden = muted || v > 0.5;
    if ($icoVHigh) $icoVHigh.hidden = muted || v <= 0.5;
    if ($volRange) {
      $volRange.value = String(v);
      $volRange.style.setProperty("--vol-pct", Math.round(v * 100) + "%");
    }
    var label = muted ? t("unmute") : t("mute");
    $muteBtn.setAttribute("aria-label", label);
    $muteBtn.setAttribute("title", label);
  }

  function syncTime(overrideCur) {
    var dur = totalDuration();
    var cur = overrideCur !== undefined ? overrideCur : ($video.currentTime || 0);
    if (dur > 0 && cur > dur) cur = dur;
    var pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;

    $prog.style.width = pct + "%";
    $thumb.style.left = pct + "%";
    $scrub.setAttribute("aria-valuenow", String(Math.round(pct)));

    if (showRemaining && dur > 0) {
      $timeBtn.textContent = "-" + fmtTime(Math.max(0, dur - cur)) + " / " + fmtTime(dur);
    } else {
      $timeBtn.textContent = fmtTime(cur) + " / " + (dur > 0 ? fmtTime(dur) : "--:--");
    }
  }

  function syncBuffered() {
    var dur = totalDuration();
    if (!dur || !$video.buffered || !$video.buffered.length) {
      $buf.style.width = "0%";
      return;
    }
    var cur = $video.currentTime || 0;
    var end = 0;
    for (var i = 0; i < $video.buffered.length; i++) {
      var s = $video.buffered.start(i);
      var e = $video.buffered.end(i);
      if (s <= cur + 0.5 && e > end) end = e;
    }
    if (!end) end = $video.buffered.end($video.buffered.length - 1);
    $buf.style.width = Math.max(0, Math.min(100, (end / dur) * 100)) + "%";
  }

  function syncFullscreenIcon() {
    var fs = isFullscreen();
    if ($icoFIn) $icoFIn.hidden = fs;
    if ($icoFOut) $icoFOut.hidden = !fs;
    var label = fs ? t("exitFullscreen") : t("fullscreen");
    $fullBtn.setAttribute("aria-label", label);
    $fullBtn.setAttribute("title", label);
    if (fs) stopAmbient();
    else if (active && !$video.paused) tickAmbient();
  }

  function syncRateUI(rate) {
    $speedBtn.textContent = rate + "×";
    var items = $speedMenu.querySelectorAll("button[data-rate]");
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle("on", Number(items[i].getAttribute("data-rate")) === rate);
    }
  }

  /* ---------------- actions ---------------- */

  function togglePlay(withHud) {
    if (!active) return;
    if ($video.paused || $video.ended) {
      var p = $video.play();
      if (p && p.catch) p.catch(function () {});
      if (withHud && $icoPlay) flashHud($icoPlay.innerHTML);
    } else {
      $video.pause();
      if (withHud && $icoPause) flashHud($icoPause.innerHTML);
    }
  }

  function seekBy(delta, withRipple) {
    if (!active) return;
    var dur = totalDuration();
    var target = ($video.currentTime || 0) + delta;
    if (target < 0) target = 0;
    if (dur > 0 && target > dur) target = dur;
    try { $video.currentTime = target; } catch (_) {}
    syncTime(target);
    wakeControls();
    if (withRipple) {
      flashRipple(delta < 0 ? -1 : 1);
    } else {
      flashHud((delta > 0 ? "+" : "") + Math.round(delta) + "s");
    }
  }

  function seekToFrac(frac) {
    var dur = totalDuration();
    if (!dur) return;
    var target = Math.max(0, Math.min(1, frac)) * dur;
    try { $video.currentTime = target; } catch (_) {}
    syncTime(target);
  }

  function toggleMute(withHud) {
    if ($video.muted || $video.volume === 0) {
      $video.muted = false;
      $video.volume = lastVol > 0.05 ? lastVol : 0.8;
    } else {
      lastVol = $video.volume;
      $video.muted = true;
    }
    syncVolume();
    if (withHud) {
      var ico = ($video.muted || $video.volume === 0) ? $icoVMute : $icoVHigh;
      if (ico) flashHud(ico.innerHTML + "<span>" + Math.round(($video.muted ? 0 : $video.volume) * 100) + "%</span>");
    }
  }

  function changeVolume(delta) {
    var next = Math.max(0, Math.min(1, ($video.muted ? 0 : $video.volume) + delta));
    $video.muted = next === 0;
    $video.volume = next;
    if (next > 0) lastVol = next;
    syncVolume();
    var ico = next === 0 ? $icoVMute : (next <= 0.5 ? $icoVLow : $icoVHigh);
    if (ico) flashHud(ico.innerHTML + "<span>" + Math.round(next * 100) + "%</span>");
    wakeControls();
  }

  function setRate(rate) {
    baseRate = rate;
    $video.playbackRate = rate;
    syncRateUI(rate);
    closeSpeedMenu();
  }

  function closeSpeedMenu() {
    if ($speedMenu.hidden) return;
    $speedMenu.hidden = true;
    $speedBtn.setAttribute("aria-expanded", "false");
  }

  function toggleFullscreen() {
    if (isFullscreen()) {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    if ($frame.requestFullscreen) {
      $frame.requestFullscreen().catch(function () {});
    } else if ($frame.webkitRequestFullscreen) {
      $frame.webkitRequestFullscreen();
    } else if ($video.webkitEnterFullscreen) {
      // iOS Safari fallback: native fullscreen player
      $video.webkitEnterFullscreen();
    }
  }

  function togglePiP() {
    if (!document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(function () {});
    } else if ($video.requestPictureInPicture) {
      $video.requestPictureInPicture().catch(function () {});
    }
  }

  /* ---------------- video events ---------------- */

  $video.addEventListener("play", syncPlayState);
  $video.addEventListener("pause", syncPlayState);
  $video.addEventListener("ended", syncPlayState);
  $video.addEventListener("volumechange", syncVolume);
  $video.addEventListener("timeupdate", function () {
    if (!draggingScrub) syncTime();
  });
  $video.addEventListener("durationchange", function () {
    syncTime();
    syncBuffered();
  });
  $video.addEventListener("progress", syncBuffered);
  $video.addEventListener("waiting", function () {
    if (active) setBuffering(true);
  });
  $video.addEventListener("seeking", function () {
    if (active && !draggingScrub) setBuffering(true);
  });
  $video.addEventListener("canplay", function () {
    setBuffering(false);
    syncBuffered();
  });
  $video.addEventListener("playing", function () {
    setBuffering(false);
    $poster.classList.remove("show");
    tickAmbient();
  });
  function checkVideoTrack() {
    clearTimeout(noVideoTimer);
    if (!active) return;
    if ($video.videoWidth > 0 && $video.videoHeight > 0) return;
    // Some browsers open a 10-bit HEVC HDR container and decode audio silently
    // with zero video frames (never firing "error"). Detect that and hand off
    // to the fallback pipeline.
    if ($video.readyState >= 1) {
      noVideoTimer = setTimeout(function () {
        if (active && $video.readyState >= 1 && $video.videoWidth === 0 && $video.videoHeight === 0) {
          setBuffering(false);
          if (onErrorCb) onErrorCb("no-video");
        }
      }, 450);
    }
  }

  $video.addEventListener("loadedmetadata", function () {
    syncTime();
    syncBuffered();
    checkVideoTrack();
  });
  $video.addEventListener("loadeddata", function () {
    setBuffering(false);
    $poster.classList.remove("show");
    syncTime();
    syncBuffered();
    checkVideoTrack();
  });
  $video.addEventListener("error", function () {
    if (!active) return;
    clearTimeout(noVideoTimer);
    setBuffering(false);
    if (onErrorCb) onErrorCb("media-error");
  });

  document.addEventListener("fullscreenchange", syncFullscreenIcon);
  document.addEventListener("webkitfullscreenchange", syncFullscreenIcon);

  /* ---------------- control bar bindings ---------------- */

  $bigPlay.addEventListener("click", function (e) {
    e.stopPropagation();
    togglePlay(false);
  });
  $playBtn.addEventListener("click", function () { togglePlay(false); });
  if ($back10) $back10.addEventListener("click", function () { seekBy(-10, true); });
  if ($fwd10) $fwd10.addEventListener("click", function () { seekBy(10, true); });
  $muteBtn.addEventListener("click", function () { toggleMute(false); });

  if ($volRange) {
    $volRange.addEventListener("input", function () {
      var v = parseFloat($volRange.value);
      $video.muted = v === 0;
      $video.volume = v;
      if (v > 0) lastVol = v;
      syncVolume();
    });
  }

  $timeBtn.addEventListener("click", function () {
    showRemaining = !showRemaining;
    syncTime();
  });

  $speedBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    var open = $speedMenu.hidden;
    $speedMenu.hidden = !open;
    $speedBtn.setAttribute("aria-expanded", open ? "true" : "false");
    wakeControls();
  });
  $speedMenu.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-rate]");
    if (!btn) return;
    e.stopPropagation();
    setRate(Number(btn.getAttribute("data-rate")));
  });

  if ($loopBtn) {
    $loopBtn.addEventListener("click", function () {
      $video.loop = !$video.loop;
      $loopBtn.setAttribute("aria-pressed", $video.loop ? "true" : "false");
    });
  }

  if ($fitBtn) {
    $fitBtn.addEventListener("click", function () {
      var fill = $frame.classList.toggle("fill-cover");
      $fitBtn.setAttribute("aria-pressed", fill ? "true" : "false");
      var label = fill ? t("fitContain") : t("fitFill");
      $fitBtn.setAttribute("aria-label", label);
      $fitBtn.setAttribute("title", label);
    });
  }

  if ($pipBtn) $pipBtn.addEventListener("click", togglePiP);
  $fullBtn.addEventListener("click", toggleFullscreen);

  $controls.addEventListener("pointerenter", function () {
    hoveringControls = true;
    wakeControls();
  });
  $controls.addEventListener("pointerleave", function () {
    hoveringControls = false;
    wakeControls();
  });
  $controls.addEventListener("pointerdown", function (e) {
    e.stopPropagation();
    wakeControls();
  });

  document.addEventListener("pointerdown", function (e) {
    if (!$speedMenu.hidden && !$speedWrap.contains(e.target)) {
      closeSpeedMenu();
    }
  });

  /* ---------------- precision timeline scrubber ---------------- */

  function scrubFracFromEvent(e) {
    var r = $scrub.getBoundingClientRect();
    if (!r.width) return 0;
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  }

  function positionTip(frac) {
    var dur = totalDuration();
    $tip.textContent = dur > 0 ? fmtTime(frac * dur) : "0:00";
    var w = $scrub.clientWidth || 1;
    var x = frac * w;
    var pad = 26;
    x = Math.max(pad, Math.min(w - pad, x));
    $tip.style.left = x + "px";
  }

  $scrub.addEventListener("pointerenter", function () {
    $scrub.classList.add("hovering");
  });
  $scrub.addEventListener("pointerleave", function () {
    if (!draggingScrub) $scrub.classList.remove("hovering");
  });
  $scrub.addEventListener("pointerdown", function (e) {
    if (e.button && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    draggingScrub = true;
    $scrub.classList.add("dragging");
    try { $scrub.setPointerCapture(e.pointerId); } catch (_) {}
    var frac = scrubFracFromEvent(e);
    positionTip(frac);
    seekToFrac(frac);
    wakeControls();
  });
  $scrub.addEventListener("pointermove", function (e) {
    var frac = scrubFracFromEvent(e);
    positionTip(frac);
    if (draggingScrub) seekToFrac(frac);
  });
  function endScrub(e) {
    if (!draggingScrub) return;
    draggingScrub = false;
    $scrub.classList.remove("dragging");
    if (e) {
      var r = $scrub.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        $scrub.classList.remove("hovering");
      }
    }
    wakeControls();
  }
  $scrub.addEventListener("pointerup", endScrub);
  $scrub.addEventListener("pointercancel", endScrub);

  /* ---------------- frame pointer gestures (click, dblclick, 2x boost, touch scrub) ---------------- */

  var ptr = null;
  var lastTapTime = 0;
  var lastTapX = 0;
  var clickTimer = 0;

  function startBoost() {
    if (boosting || !active || $video.paused) return;
    boosting = true;
    baseRate = $video.playbackRate || 1;
    $video.playbackRate = 2;
    $boost.textContent = "▸▸ " + t("speedBoost");
    $boost.hidden = false;
  }

  function stopBoost() {
    if (!boosting) return;
    boosting = false;
    $video.playbackRate = baseRate;
    $boost.hidden = true;
  }

  $frame.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "touch") wakeControls();
    if (!ptr || e.pointerId !== ptr.id) return;
    var dx = e.clientX - ptr.x;
    var dy = e.clientY - ptr.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      clearTimeout(ptr.holdTimer);
    }
    // Horizontal touch swipe scrubbing
    if (ptr.touch && !boosting) {
      if (!ptr.scrubbing && Math.abs(dx) > 22 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        ptr.scrubbing = true;
        ptr.startCur = $video.currentTime || 0;
      }
      if (ptr.scrubbing) {
        var dur = totalDuration();
        if (dur > 0) {
          var span = Math.min(dur, 120);
          var delta = (dx / Math.max(240, $frame.clientWidth)) * span;
          var target = Math.max(0, Math.min(dur, ptr.startCur + delta));
          ptr.target = target;
          var sign = delta >= 0 ? "+" : "-";
          holdHud(fmtTime(target) + " (" + sign + Math.round(Math.abs(delta)) + "s)");
          syncTime(target);
        }
      }
    }
  });

  $frame.addEventListener("pointerdown", function (e) {
    if (!active) return;
    if (e.target.closest("#vpControls") || e.target.closest("#vpBigPlay")) return;
    if (e.button && e.button !== 0) return;
    closeSpeedMenu();
    var touch = e.pointerType === "touch";
    ptr = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      touch: touch,
      scrubbing: false,
      boosted: false,
      startCur: 0,
      target: null,
      holdTimer: setTimeout(function () {
        if (ptr && !ptr.scrubbing && !$video.paused) {
          ptr.boosted = true;
          startBoost();
        }
      }, 360),
    };
  });

  function finishPointer(e, cancelled) {
    if (!ptr || e.pointerId !== ptr.id) return;
    var state = ptr;
    ptr = null;
    clearTimeout(state.holdTimer);

    if (state.boosted) {
      stopBoost();
      return;
    }
    if (state.scrubbing) {
      releaseHud();
      if (!cancelled && state.target !== null) {
        try { $video.currentTime = state.target; } catch (_) {}
      }
      wakeControls();
      return;
    }
    if (cancelled) return;
    if (Math.abs(e.clientX - state.x) > 12 || Math.abs(e.clientY - state.y) > 12) return;

    var now = Date.now();
    var isDouble = (now - lastTapTime < 280) && Math.abs(e.clientX - lastTapX) < 60;
    lastTapTime = now;
    lastTapX = e.clientX;

    if (state.touch) {
      if (isDouble) {
        clearTimeout(clickTimer);
        lastTapTime = 0;
        var rect = $frame.getBoundingClientRect();
        var relX = (e.clientX - rect.left) / (rect.width || 1);
        if (relX < 0.36) seekBy(-10, true);
        else if (relX > 0.64) seekBy(10, true);
        else togglePlay(true);
      } else {
        clickTimer = setTimeout(function () {
          if ($frame.classList.contains("vp-idle")) wakeControls();
          else if (!$video.paused) setIdle(true);
        }, 240);
      }
      return;
    }

    // Desktop mouse: single click toggles play/pause; double-click toggles fullscreen.
    if (isDouble) {
      clearTimeout(clickTimer);
      lastTapTime = 0;
      toggleFullscreen();
    } else {
      clickTimer = setTimeout(function () {
        togglePlay(true);
      }, 210);
    }
  }

  $frame.addEventListener("pointerup", function (e) { finishPointer(e, false); });
  $frame.addEventListener("pointercancel", function (e) { finishPointer(e, true); });

  /* ---------------- keyboard shortcuts ---------------- */

  function handleKey(e) {
    if (!active) return false;
    var k = e.key;
    if (k === " " || k === "k" || k === "K") {
      e.preventDefault();
      togglePlay(true);
      return true;
    }
    if (k === "ArrowLeft" && !e.shiftKey) {
      e.preventDefault();
      seekBy(-5, false);
      return true;
    }
    if (k === "ArrowRight" && !e.shiftKey) {
      e.preventDefault();
      seekBy(5, false);
      return true;
    }
    if (k === "j" || k === "J") {
      e.preventDefault();
      seekBy(-10, true);
      return true;
    }
    if (k === "l" || k === "L") {
      e.preventDefault();
      seekBy(10, true);
      return true;
    }
    if (k === "ArrowUp") {
      e.preventDefault();
      changeVolume(0.05);
      return true;
    }
    if (k === "ArrowDown") {
      e.preventDefault();
      changeVolume(-0.05);
      return true;
    }
    if (k === "m" || k === "M") {
      e.preventDefault();
      toggleMute(true);
      return true;
    }
    if (k === "f" || k === "F") {
      e.preventDefault();
      toggleFullscreen();
      return true;
    }
    if (k === "p" || k === "P") {
      e.preventDefault();
      togglePiP();
      return true;
    }
    if ((k === "," || k === ".") && $video.paused) {
      e.preventDefault();
      seekBy(k === "." ? 1 / 30 : -1 / 30, false);
      return true;
    }
    if (k >= "0" && k <= "9" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      seekToFrac(Number(k) / 10);
      wakeControls();
      return true;
    }
    return false;
  }

  /* ---------------- public lifecycle ---------------- */

  var $transcodeLabel = $transcode ? $transcode.querySelector("span") : null;

  function setTranscoding(on, label) {
    if (!$transcode) return;
    $transcode.hidden = !on;
    if ($transcodeLabel && label) {
      $transcodeLabel.textContent = label;
    }
  }

  function load(src, opts) {
    opts = opts || {};
    active = true;
    clearTimeout(noVideoTimer);
    onErrorCb = opts.onError || null;
    onChromeCb = opts.onChrome || null;
    metaDuration = opts.duration || metaDuration || 0;

    $root.hidden = false;
    $video.hidden = false;
    setTranscoding(!!opts.transcoding, opts.badge || t("transcoding"));
    setBuffering(true);

    if (opts.poster) {
      $poster.style.backgroundImage = 'url("' + opts.poster.replace(/"/g, '\\"') + '")';
      $poster.classList.add("show");
    } else {
      $poster.style.backgroundImage = "";
      $poster.classList.remove("show");
    }

    syncVolume();
    syncRateUI(baseRate);
    syncFullscreenIcon();
    syncTime(0);
    $buf.style.width = "0%";
    wakeControls();

    $video.src = src;
    $video.playbackRate = baseRate;
    var started = $video.play();
    if (started && started.catch) {
      started.catch(function () {
        setBuffering(false);
        syncPlayState();
      });
    }
  }

  function setMeta(m) {
    if (!active || !m) return;
    if (m.duration && isFinite(m.duration)) {
      metaDuration = m.duration;
      syncTime();
      syncBuffered();
    }
  }

  function reset() {
    active = false;
    onErrorCb = null;
    onChromeCb = null;
    metaDuration = 0;
    draggingScrub = false;
    hoveringControls = false;
    externalHold = false;
    stopBoost();
    stopAmbient();
    clearTimeout(idleTimer);
    clearTimeout(hudTimer);
    clearTimeout(clickTimer);
    clearTimeout(noVideoTimer);
    if (ptr) {
      clearTimeout(ptr.holdTimer);
      ptr = null;
    }
    closeSpeedMenu();
    if (isFullscreen()) {
      try {
        if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch (_) {}
    }
    if (document.pictureInPictureElement === $video) {
      try { document.exitPictureInPicture().catch(function () {}); } catch (_) {}
    }
    $root.hidden = true;
    $root.classList.remove("has-ambient");
    $frame.classList.remove("playing", "buffering", "vp-idle", "fill-cover");
    if ($fitBtn) $fitBtn.setAttribute("aria-pressed", "false");
    $transcode.hidden = true;
    $boost.hidden = true;
    $spinner.hidden = true;
    $poster.style.backgroundImage = "";
    $poster.classList.remove("show");
    $hud.classList.remove("flash", "hold");
    $prog.style.width = "0%";
    $buf.style.width = "0%";
    $thumb.style.left = "0%";
    $timeBtn.textContent = "0:00 / 0:00";

    try { $video.pause(); } catch (_) {}
    $video.removeAttribute("src");
    try { $video.load(); } catch (_) {}
  }

  function pause() {
    if (!active) return;
    try { $video.pause(); } catch (_) {}
  }

  function setChromeHold(on) {
    externalHold = !!on;
    wakeControls();
  }

  LD.player = {
    load: load,
    pause: pause,
    setChromeHold: setChromeHold,
    setMeta: setMeta,
    setTranscoding: setTranscoding,
    reset: reset,
    isActive: function () { return active; },
    handleKey: handleKey,
  };
})();
