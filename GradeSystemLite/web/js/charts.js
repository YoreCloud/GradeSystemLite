/* =========================================================================
 * GradeSystemLite Web v0.0.2 · charts.js
 * 纯 SVG 图表（零依赖、离线可用、颜色走 CSS 变量，自动适配深浅主题）
 *   GSLCharts.trend(series, opts)   三次考试均分走势
 *   GSLCharts.predict(ft, pred, names)  趋势拟合 + 第 4 次预测 + 参考区间
 * ========================================================================= */
(function (root) {
  "use strict";
  var uid = 0;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function f1(x) { return (Math.round(x * 10) / 10).toFixed(1); }
  function f2(x) { return (Math.round(x * 100) / 100).toFixed(2); }

  /* 取整刻度：返回 {lo, hi, ticks}，保证刻度是 1/2/5/10… 的整数或一位小数 */
  function niceScale(min, max, padLow, padHigh) {
    var span = Math.max(max - min, 4);
    var lo = Math.max(0, min - span * (padLow == null ? 0.25 : padLow));
    var hi = Math.min(100, max + span * (padHigh == null ? 0.3 : padHigh));
    var raw = (hi - lo) / 4;
    var steps = [1, 2, 5, 10, 20, 25], step = 50, i;
    for (i = 0; i < steps.length; i++) { if (steps[i] >= raw) { step = steps[i]; break; } }
    lo = Math.max(0, Math.floor(lo / step) * step);
    hi = Math.min(100, Math.ceil(hi / step) * step);
    while (hi - lo < step * 3 && hi < 100) hi = Math.min(100, hi + step);
    if (hi - lo < step * 2) lo = Math.max(0, hi - step * 3);
    var ticks = [];
    for (var v = lo; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
    return { lo: lo, hi: hi, ticks: ticks };
  }
  function tickText(v) { return Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : v.toFixed(1); }

  function grid(scale, Y, padL, W, padR) {
    var s = "";
    scale.ticks.forEach(function (v) {
      var y = Y(v);
      s += '<line class="ch-grid" x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '"/>';
      s += '<text class="ch-axis" x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + tickText(v) + "</text>";
    });
    return s;
  }

  /* series: [{label, sub, value|null}]，value 为均分；opts: {active, unit, digit} */
  function trend(series, opts) {
    opts = opts || {};
    var W = 640, H = 236, padL = 44, padR = 24, padT = 28, padB = 44;
    var n = series.length;
    var valid = series.filter(function (d) { return d.value != null && isFinite(d.value); });
    if (!valid.length) return '<div class="chart-empty">暂无有效成绩，无法绘制走势</div>';
    var min = Infinity, max = -Infinity;
    valid.forEach(function (d) { if (d.value < min) min = d.value; if (d.value > max) max = d.value; });
    var scale = niceScale(min, max, 0.25, 0.3);
    var lo = scale.lo, hi = scale.hi;
    var iw = W - padL - padR, ih = H - padT - padB;
    var X = function (i) { return padL + (n <= 1 ? iw / 2 : i * iw / (n - 1)); };
    var Y = function (v) { return padT + (hi - v) * ih / (hi - lo); };
    var gid = "gslTrendGrad" + (++uid);
    var s = '<svg class="chart-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="三次考试均分走势图">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" class="g-stop-a"/><stop offset="100%" class="g-stop-b"/></linearGradient></defs>';
    s += grid(scale, Y, padL, W, padR);

    var pts = series.map(function (d, i) {
      return { x: X(i), y: (d.value != null && isFinite(d.value)) ? Y(d.value) : null, v: d.value };
    });
    var allValid = pts.every(function (p) { return p.y != null; });
    if (allValid) {
      var area = "M" + pts[0].x + "," + (padT + ih);
      pts.forEach(function (p) { area += " L" + p.x + "," + p.y; });
      area += " L" + pts[pts.length - 1].x + "," + (padT + ih) + " Z";
      s += '<path class="ch-area" d="' + area + '" fill="url(#' + gid + ')"/>';
    }
    if (opts.active != null && pts[opts.active]) {
      var ax = pts[opts.active].x;
      s += '<line class="ch-active-line" x1="' + ax + '" y1="' + padT + '" x2="' + ax + '" y2="' + (padT + ih) + '"/>';
    }
    var path = "", seg = [];
    pts.forEach(function (p, idx) {
      if (p.y != null) seg.push(p);
      if (p.y == null || idx === pts.length - 1) {
        if (seg.length >= 2) path += (path ? " " : "") + seg.map(function (q, k) { return (k ? "L" : "M") + q.x + "," + q.y; }).join(" ");
        seg = [];
      }
    });
    if (path) s += '<path class="ch-line" d="' + path + '"/>';

    pts.forEach(function (p, i) {
      var d = series[i];
      s += '<text class="ch-xlabel" x="' + p.x + '" y="' + (H - 20) + '" text-anchor="middle">' + esc(d.label) + "</text>";
      s += '<text class="ch-xsub" x="' + p.x + '" y="' + (H - 5) + '" text-anchor="middle">' + esc(d.sub || "") + "</text>";
      if (p.y == null) {
        s += '<text class="ch-nodata" x="' + p.x + '" y="' + (padT + ih / 2) + '" text-anchor="middle">暂无成绩</text>';
      } else {
        var act = opts.active === i;
        s += '<circle class="ch-point' + (act ? " ch-point-active" : "") + '" cx="' + p.x + '" cy="' + p.y + '" r="' + (act ? 6 : 5) + '"/>';
        s += '<text class="ch-val" x="' + p.x + '" y="' + (p.y - 12) + '" text-anchor="middle">' +
          (opts.digit === 1 ? f1(p.v) : f2(p.v)) + esc(opts.unit || "") + "</text>";
      }
    });
    return s + "</svg>";
  }

  /* ft: core.fitLine 结果；pred: 预测值；examNames: 三场考试名 */
  function predict(ft, pred, examNames) {
    var W = 680, H = 304, padL = 50, padR = 34, padT = 36, padB = 50;
    var vals = [], e;
    for (e = 0; e < 3; e++) if (ft.has[e]) vals.push(ft.y[e]);
    vals.push(pred);
    var scale = niceScale(Math.min.apply(null, vals), Math.max.apply(null, vals), 0.25, 0.3);
    var lo = scale.lo, hi = scale.hi;
    var iw = W - padL - padR, ih = H - padT - padB;
    var X = function (i) { return padL + (i - 1) * iw / 3; };
    var Y = function (v) { return padT + (hi - v) * ih / (hi - lo); };
    var s = '<svg class="chart-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="成绩趋势拟合与预测图">';
    s += grid(scale, Y, padL, W, padR);

    /* 参考区间（只画在预测点处） */
    var half = 1.96 * ft.rmse;
    if (ft.n >= 2 && ft.rmse > 0.05) {
      var top = Math.min(100, pred + half), bot = Math.max(0, pred - half);
      var by = Y(top), bh = Math.max(2, Y(bot) - Y(top));
      s += '<rect class="ch-band" x="' + (X(4) - 16) + '" y="' + by + '" width="32" height="' + bh + '" rx="6"/>';
      s += '<line class="ch-cap" x1="' + (X(4) - 21) + '" y1="' + Y(top) + '" x2="' + (X(4) + 21) + '" y2="' + Y(top) + '"/>';
      s += '<line class="ch-cap" x1="' + (X(4) - 21) + '" y1="' + Y(bot) + '" x2="' + (X(4) + 21) + '" y2="' + Y(bot) + '"/>';
    }
    /* 拟合直线 */
    if (ft.n >= 2) {
      var yy1 = Math.min(100, Math.max(0, ft.a + ft.b * 1));
      var yy4 = Math.min(100, Math.max(0, ft.a + ft.b * 4));
      s += '<line class="ch-fit" x1="' + X(1) + '" y1="' + Y(yy1) + '" x2="' + X(4) + '" y2="' + Y(yy4) + '"/>';
    }
    /* 实际点 */
    for (e = 0; e < 3; e++) {
      if (!ft.has[e]) {
        s += '<text class="ch-nodata" x="' + X(e + 1) + '" y="' + (padT + ih / 2) + '" text-anchor="middle">无成绩</text>';
        continue;
      }
      s += '<circle class="ch-point" cx="' + X(e + 1) + '" cy="' + Y(ft.y[e]) + '" r="5"/>';
      s += '<text class="ch-val" x="' + X(e + 1) + '" y="' + (Y(ft.y[e]) - 11) + '" text-anchor="middle">' + f2(ft.y[e]) + "</text>";
    }
    /* 预测点 */
    s += '<circle class="ch-pred" cx="' + X(4) + '" cy="' + Y(pred) + '" r="6"/>';
    s += '<text class="ch-pred-val" x="' + X(4) + '" y="' + (Y(pred) - 14) + '" text-anchor="middle">' + f2(pred) + "</text>";

    var labels = [examNames[0], examNames[1], examNames[2], "第 4 次（预测）"];
    labels.forEach(function (lb, i) {
      s += '<text class="ch-xlabel" x="' + X(i + 1) + '" y="' + (H - 14) + '" text-anchor="middle">' + esc(lb) + "</text>";
    });
    /* 图例 */
    var lx = padL, ly = 17;
    s += '<circle class="ch-point" cx="' + (lx + 4) + '" cy="' + ly + '" r="4"/><text class="ch-legend" x="' + (lx + 14) + '" y="' + (ly + 4) + '">实际分数</text>';
    s += '<circle class="ch-pred" cx="' + (lx + 78) + '" cy="' + ly + '" r="4"/><text class="ch-legend" x="' + (lx + 88) + '" y="' + (ly + 4) + '">预测值</text>';
    s += '<line class="ch-fit" x1="' + (lx + 144) + '" y1="' + ly + '" x2="' + (lx + 174) + '" y2="' + ly + '"/><text class="ch-legend" x="' + (lx + 180) + '" y="' + (ly + 4) + '">拟合直线</text>';
    if (ft.n >= 2 && ft.rmse > 0.05) {
      s += '<rect class="ch-band" x="' + (lx + 246) + '" y="' + (ly - 5) + '" width="16" height="10" rx="2"/><text class="ch-legend" x="' + (lx + 268) + '" y="' + (ly + 4) + '">±1.96×RMSE 参考区间</text>';
    }
    return s + "</svg>";
  }

  root.GSLCharts = { trend: trend, predict: predict };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GSLCharts;
})(typeof window !== "undefined" ? window : globalThis);
