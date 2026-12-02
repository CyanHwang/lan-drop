(function () {
  "use strict";

  var LD = window.__LD;
  if (!LD) return;

  var t = LD.t;
  var esc = LD.esc;
  var fileURL = LD.fileURL;
  var vendorURL = LD.vendorURL;
  var loadScript = LD.loadScript;
  var decodeText = LD.decodeText;

  var currentWorkbook = null;

  // The grid is virtual: only the rows on screen exist in the DOM. Parsing a
  // 20 000-row workbook takes half a second; building 300 000 cells is what
  // made opening and scrolling slow, and no amount of batching fixed that.
  var SHEET_HEAD_H = 34;
  var SHEET_GUTTER_W = 52;
  var SHEET_ROW_H = 30;
  var SHEET_MIN_COL_W = 48;
  var SHEET_OVERSCAN = 6;
  var SHEET_MAX_COLS = 200;

  var sheetState = null;
  var sheetScrollQueued = false;
  var sheetIsCSV = false;
  var sheetDoc = null;

  function resetSheet() {
    // The table's scroll listener belongs to the DOM that is about to be
    // replaced; dropping the state stops it from appending to a dead node.
    sheetState = null;
  }

  async function showSheet(rel, isCSV, ctx) {
    var $doc = ctx.$doc;
    sheetDoc = $doc;
    $doc.className = "viewer-doc spreadsheet";
    $doc.hidden = false;
    $doc.innerHTML = '<div class="viewer-note"><span class="spinner" aria-hidden="true"></span><span>' +
      esc(t("previewLoading")) + "</span></div>";
    try {
      await loadScript(vendorURL("xlsx.mini.min.js"));
      if (!ctx.isCurrent()) return;
      var res = await fetch(fileURL(rel, true));
      if (!res.ok) throw new Error("HTTP " + res.status);
      var wb;
      if (isCSV) {
        // A CSV is text, so it is decoded here — which also covers the GBK
        // files Windows tools still produce.
        var rows = parseDelimited(decodeText(await res.arrayBuffer()), 0);
        if (!ctx.isCurrent()) return;
        var ws = window.XLSX.utils.aoa_to_sheet(rows);
        // A CSV declares no widths, so every column would come out identical.
        // The length of the first 200 values is a good enough guess and makes
        // the table look like the file it came from.
        ws["!cols"] = estimateColWidths(rows, sheetColCount(rows));
        wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, "CSV");
      } else {
        var buf = await res.arrayBuffer();
        if (!ctx.isCurrent()) return;
        // cellStyles brings cell fills across; fonts and borders are not in the
        // mini build, so the grid chrome below supplies the rest.
        wb = window.XLSX.read(new Uint8Array(buf), { type: "array", cellStyles: true });
      }
      if (!wb.SheetNames.length) throw new Error("empty workbook");
      currentWorkbook = wb;
      sheetIsCSV = !!isCSV;
      if (ctx.isCurrent()) renderSheetTab(0);
    } catch (e) {
      if (ctx.isCurrent()) ctx.note(t("previewFailed"));
    }
  }

  function sheetColCount(rows) {
    var n = 0;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].length > n) n = rows[i].length;
    }
    return n;
  }

  function estimateColWidths(rows, count) {
    var out = [];
    var sample = Math.min(rows.length, 200);
    for (var c = 0; c < count; c++) {
      var longest = 6;
      for (var r = 0; r < sample; r++) {
        var v = rows[r] && rows[r][c];
        if (v != null) {
          var len = String(v).length;
          if (len > longest) longest = len;
        }
      }
      out.push(Math.min(Math.max(SHEET_MIN_COL_W, longest * 7 + 22), 320));
    }
    return out;
  }

  // Delimited text with quoted fields and doubled quotes. The delimiter is
  // guessed because an export depends on the machine's locale. maxRows of 0
  // means "no limit".
  function parseDelimited(text, maxRows) {
    var delim = sniffDelimiter(text);
    var limit = maxRows > 0 ? maxRows : Infinity;
    var rows = [];
    var row = [];
    var field = "";
    var quoted = false;
    for (var i = 0; i < text.length && rows.length < limit; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else {
          field += c;
        }
        continue;
      }
      if (c === '"') { quoted = true; continue; }
      if (c === delim) { row.push(field); field = ""; continue; }
      if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        continue;
      }
      field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function sniffDelimiter(text) {
    var sample = text.slice(0, 8192);
    var candidates = [",", ";", "\t"];
    var best = ",";
    var bestCount = -1;
    for (var k = 0; k < candidates.length; k++) {
      var d = candidates[k];
      var n = 0;
      var quoted = false;
      for (var i = 0; i < sample.length; i++) {
        var c = sample[i];
        if (c === '"') quoted = !quoted;
        else if (c === d && !quoted) n++;
      }
      if (n > bestCount) { bestCount = n; best = d; }
    }
    return best;
  }

  // Fills arrive as ARGB ("FF1F4E79") or RGB ("1F4E79"), and sometimes as a
  // theme or palette index that has no literal colour in the file. Only the
  // literal forms are used; anything else falls back to the grid's own look.
  function fillColor(cell) {
    var s = cell && cell.s;
    if (!s || s.patternType === "none") return "";
    var rgb = s.fgColor && s.fgColor.rgb;
    if (!rgb || typeof rgb !== "string") return "";
    rgb = rgb.replace(/^#/, "");
    if (rgb.length === 8) rgb = rgb.slice(2);
    if (rgb.length !== 6 || /[^0-9a-fA-F]/.test(rgb)) return "";
    return "#" + rgb;
  }

  function cellText(cell) {
    if (!cell) return "";
    // w is the formatted value: currency, percentages and dates all arrive the
    // way the spreadsheet shows them, without a second formatting pass here.
    if (cell.w != null && cell.w !== "") return String(cell.w);
    if (cell.v == null) return "";
    return String(cell.v);
  }

  function renderSheetTab(index) {
    var wb = currentWorkbook;
    if (!wb || !sheetDoc) return;
    var XLSX = window.XLSX;
    var ws = wb.Sheets[wb.SheetNames[index]] || {};

    var range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
    var firstRow = range ? range.s.r : 0;
    var firstCol = range ? range.s.c : 0;
    var rowCount = range ? range.e.r - firstRow + 1 : 0;
    var colCount = range ? range.e.c - firstCol + 1 : 0;
    if (colCount > SHEET_MAX_COLS) colCount = SHEET_MAX_COLS;
    if (rowCount < 0) rowCount = 0;
    if (colCount < 0) colCount = 0;

    var colWidths = new Float64Array(colCount);
    var colOffsets = new Float64Array(colCount + 1);
    var cols = ws["!cols"] || [];
    for (var c = 0; c < colCount; c++) {
      var decl = cols[firstCol + c];
      var px = decl ? (decl.wpx || (decl.wch ? Math.round(decl.wch * 7 + 5) : 0)) : 0;
      colWidths[c] = px ? Math.max(px, SHEET_MIN_COL_W) : 96;
      colOffsets[c + 1] = colOffsets[c] + colWidths[c];
    }

    var rowHeights = new Float64Array(rowCount);
    var rowOffsets = new Float64Array(rowCount + 1);
    var rowsMeta = ws["!rows"] || [];
    for (var r = 0; r < rowCount; r++) {
      var info = rowsMeta[firstRow + r];
      rowHeights[r] = info && info.hpx ? info.hpx : SHEET_ROW_H;
      rowOffsets[r + 1] = rowOffsets[r] + rowHeights[r];
    }

    // Merged ranges. A merge that starts outside the window is clamped, and
    // cells it covers are skipped so the anchor can span them.
    var merges = ws["!merges"] || [];
    var spanAt = {};
    var covered = {};
    for (var mi = 0; mi < merges.length; mi++) {
      var m = merges[mi];
      var rs = Math.min(m.e.r, firstRow + rowCount - 1) - m.s.r + 1;
      var cs = Math.min(m.e.c, firstCol + colCount - 1) - m.s.c + 1;
      if (rs < 1 || cs < 1) continue;
      spanAt[m.s.r + ":" + m.s.c] = { rs: rs, cs: cs };
      for (var mr = m.s.r; mr < m.s.r + rs; mr++) {
        for (var mc = m.s.c; mc < m.s.c + cs; mc++) {
          if (mr !== m.s.r || mc !== m.s.c) covered[mr + ":" + mc] = true;
        }
      }
    }

    var tabs = "";
    for (var i = 0; i < wb.SheetNames.length; i++) {
      tabs += '<button type="button" class="grid-tab' + (i === index ? " on" : "") +
        '" data-sheet="' + i + '">' + esc(wb.SheetNames[i]) + "</button>";
    }

    var head = '<div class="grid-head"><div class="grid-corner"></div>';
    for (var hc = 0; hc < colCount; hc++) {
      head += '<div class="grid-colhead" data-col="' + hc + '">' +
        esc(XLSX.utils.encode_col(firstCol + hc)) +
        '<i class="grid-col-grip" data-col="' + hc + '"></i></div>';
    }
    head += "</div>";

    var html = '<div class="grid-tabs">' + tabs + "</div>";
    html += '<div class="grid-scroll"><div class="grid-canvas" style="width:' +
      (SHEET_GUTTER_W + colOffsets[colCount]) + 'px">' + head +
      '<div class="grid-body" style="height:' + rowOffsets[rowCount] + 'px"></div></div></div>';
    sheetDoc.innerHTML = html;

    sheetState = {
      ws: ws,
      XLSX: XLSX,
      csv: sheetIsCSV,
      firstRow: firstRow,
      firstCol: firstCol,
      rowCount: rowCount,
      colCount: colCount,
      colWidths: colWidths,
      colOffsets: colOffsets,
      rowHeights: rowHeights,
      rowOffsets: rowOffsets,
      spanAt: spanAt,
      covered: covered,
      merges: merges,
      scroll: sheetDoc.querySelector(".grid-scroll"),
      body: sheetDoc.querySelector(".grid-body"),
      grid: sheetDoc.querySelector(".grid-canvas"),
      first: -1,
      last: -1,
    };
    sheetState.scroll.addEventListener("scroll", onSheetScroll, { passive: true });
    applyColTemplate(sheetState);
    bindSheetInteractions();

    var buttons = sheetDoc.querySelectorAll("button[data-sheet]");
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].addEventListener("click", function (e) {
        renderSheetTab(Number(e.currentTarget.getAttribute("data-sheet")));
      });
    }

    renderVisible();
  }

  // Binary search: the last row whose top edge is at or above y.
  function rowAtOffset(offsets, y) {
    var lo = 0;
    var hi = offsets.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (offsets[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function onSheetScroll() {
    if (sheetScrollQueued) return;
    sheetScrollQueued = true;
    requestAnimationFrame(function () {
      sheetScrollQueued = false;
      renderVisible();
    });
  }

  function renderVisible() {
    var s = sheetState;
    if (!s || !s.scroll) return;
    var el = s.scroll;
    var viewH = el.clientHeight || 600;
    var top = el.scrollTop - SHEET_HEAD_H;
    if (top < 0) top = 0;
    var bottom = top + viewH;

    var first = rowAtOffset(s.rowOffsets, top) - SHEET_OVERSCAN;
    var last = rowAtOffset(s.rowOffsets, bottom) + SHEET_OVERSCAN + 1;
    if (first < 0) first = 0;
    if (last > s.rowCount) last = s.rowCount;
    if (last < first) last = first;
    if (first === s.first && last === s.last) return;

    var html = "";
    for (var r = first; r < last; r++) {
      html += rowHTML(s, r);
    }
    // Merged ranges come last so they paint over the rows they cover — and a
    // merge that starts above the window is still drawn, or its text would
    // vanish as soon as you scrolled past its first row.
    for (var mi = 0; mi < s.merges.length; mi++) {
      var m = s.merges[mi];
      var mStart = m.s.r - s.firstRow;
      var mEnd = m.e.r - s.firstRow;
      if (mStart < 0 || mEnd < first || mStart >= last) continue;
      html += mergeBlockHTML(s, m, mStart);
    }
    s.body.innerHTML = html;
    s.first = first;
    s.last = last;
  }

  function rowHTML(s, r) {
    var rn = s.firstRow + r;
    var cls = "grid-row";
    if (rn % 2 === 1) cls += " alt";
    if (s.csv && rn === 0) cls += " grid-headrow";
    var html = '<div class="' + cls + '" style="top:' + s.rowOffsets[r] +
      "px;height:" + s.rowHeights[r] + 'px">' +
      '<div class="grid-gutter" data-row="' + r + '">' + (rn + 1) +
      '<i class="grid-row-grip" data-row="' + r + '"></i></div>';
    for (var c = 0; c < s.colCount; c++) {
      var cn = s.firstCol + c;
      // Merged cells are painted as one block over the grid, so neither the
      // anchor nor the cells it covers are emitted as ordinary cells.
      if (s.covered[rn + ":" + cn] || s.spanAt[rn + ":" + cn]) continue;
      html += cellHTML(s, r, rn, c, cn);
    }
    html += "</div>";
    return html;
  }

  function cellHTML(s, r, rn, c, cn) {
    var cell = s.ws[s.XLSX.utils.encode_cell({ r: rn, c: cn })];
    // Column 1 is the row gutter, so the sheet's first column lands on 2.
    var style = "grid-column:" + (c + 2) + ";";
    var fill = fillColor(cell);
    if (fill) style += "background:" + fill + ";";
    var align = cell && cell.s && cell.s.alignment && cell.s.alignment.horizontal;
    if (align === "center" || align === "right" || align === "left") {
      style += "text-align:" + align + ";";
    } else if (cell && cell.t === "n") {
      // Excel's own default: numbers right, text left.
      style += "text-align:right;";
    }
    var text = cellText(cell);
    var title = text ? ' title="' + esc(text.length > 300 ? text.slice(0, 300) : text) + '"' : "";
    return '<div class="grid-cell" style="' + style + '"' + title + ">" +
      '<span class="txt">' + esc(text) + "</span></div>";
  }

  // A merged range is drawn once, over the rows, as an absolutely positioned
  // block sized from the same offsets the grid template uses.
  function mergeBlockHTML(s, m, mStart) {
    var c = m.s.c - s.firstCol;
    if (c < 0 || c >= s.colCount) return "";
    var span = s.spanAt[m.s.r + ":" + m.s.c];
    if (!span) return "";
    var cell = s.ws[s.XLSX.utils.encode_cell({ r: m.s.r, c: m.s.c })];
    var cEnd = Math.min(c + span.cs, s.colCount);
    var bottomRow = Math.min(mStart + span.rs, s.rowCount);
    var style = "left:" + (SHEET_GUTTER_W + s.colOffsets[c]) + "px;top:" +
      s.rowOffsets[mStart] + "px;width:" + (s.colOffsets[cEnd] - s.colOffsets[c]) +
      "px;height:" + (s.rowOffsets[bottomRow] - s.rowOffsets[mStart]) + "px;";
    var fill = fillColor(cell);
    style += "background:" + (fill || "var(--surface)") + ";";
    var text = cellText(cell);
    var title = text ? ' title="' + esc(text.length > 300 ? text.slice(0, 300) : text) + '"' : "";
    return '<div class="grid-cell span" style="' + style + '"' + title + ">" +
      '<span class="txt">' + esc(text) + "</span></div>";
  }

  // The single source of column widths: the header and every row inherit this
  // template, so they cannot disagree.
  function applyColTemplate(s) {
    var parts = [SHEET_GUTTER_W + "px"];
    for (var i = 0; i < s.colCount; i++) parts.push(s.colWidths[i] + "px");
    s.grid.style.setProperty("--cols", parts.join(" "));
    s.grid.style.width = (SHEET_GUTTER_W + s.colOffsets[s.colCount]) + "px";
  }

  // Column and row grips. Widths and heights are a viewing aid: they are held
  // in the page and never written back to the file.
  function bindSheetInteractions() {
    var s = sheetState;
    if (!s) return;
    s.scroll.addEventListener("pointerdown", function (e) {
      var grip = e.target.closest ? e.target.closest(".grid-col-grip") : null;
      if (grip) {
        e.preventDefault();
        startColDrag(Number(grip.getAttribute("data-col")), e.clientX);
        return;
      }
      var rg = e.target.closest ? e.target.closest(".grid-row-grip") : null;
      if (rg) {
        e.preventDefault();
        startRowDrag(Number(rg.getAttribute("data-row")), e.clientY);
      }
    });
  }

  function startColDrag(col, startX) {
    var s = sheetState;
    if (!s) return;
    var startW = s.colWidths[col];
    var guide = document.createElement("div");
    guide.className = "grid-resize-guide";
    guide.style.left = (SHEET_GUTTER_W + s.colOffsets[col + 1]) + "px";
    s.grid.appendChild(guide);
    function move(ev) {
      var w = Math.max(SHEET_MIN_COL_W, startW + (ev.clientX - startX));
      s.colWidths[col] = w;
      for (var i = col; i < s.colCount; i++) s.colOffsets[i + 1] = s.colOffsets[i] + s.colWidths[i];
      guide.style.left = (SHEET_GUTTER_W + s.colOffsets[col + 1]) + "px";
      applyColTemplate(s);
      s.first = -1;
      renderVisible();
    }
    function up() {
      if (guide.parentNode) guide.remove();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
    }
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  }

  function startRowDrag(row, startY) {
    var s = sheetState;
    if (!s) return;
    var startH = s.rowHeights[row];
    function move(ev) {
      var h = Math.max(18, startH + (ev.clientY - startY));
      s.rowHeights[row] = h;
      for (var i = row; i < s.rowCount; i++) s.rowOffsets[i + 1] = s.rowOffsets[i] + s.rowHeights[i];
      s.body.style.height = s.rowOffsets[s.rowCount] + "px";
      s.first = -1;
      renderVisible();
    }
    function up() {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
    }
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  }

  LD.sheet = {
    show: showSheet,
    reset: resetSheet,
  };
})();
