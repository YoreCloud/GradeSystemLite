/* =========================================================================
 * GradeSystemLite Web · core.js
 * 纯逻辑层：从 C 源码 v1.1（0.0.1 打包版）逐条移植，无 DOM 依赖。
 * 浏览器挂到 window.GSLCore；Node 下 module.exports，供自动化测试。
 * ========================================================================= */
(function (root) {
  "use strict";

  var MAX_EXAMS = 3, MAX_STUDENTS = 500, MAX_COURSES = 32, MAX_SCORES = 48000;
  var PASS = 60, EXCELLENT = 90;
  var ROLE_NONE = 0, ROLE_STUDENT = 1, ROLE_TEACHER = 2;
  var ST_VALUE = "value", ST_ABSENT = "absent", ST_NONE = "none";

  /* ---------- 数字格式化（对齐 C printf） ---------- */
  function f1(x) { return (Math.round(x * 10) / 10).toFixed(1); }
  function f2(x) { return (Math.round(x * 100) / 100).toFixed(2); }
  function f3(x) { return (Math.round(x * 1000) / 1000).toFixed(3); }
  function p1(x) { return (x >= 0 ? "+" : "") + f1(x); }
  function p2(x) { return (x >= 0 ? "+" : "") + f2(x); }
  /* GBK 字节长度：汉字 2 字节，ASCII 1 字节（AI 实体抽取比长度用） */
  function gbkLen(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) > 0x7f ? 2 : 1;
    return n;
  }

  /* ---------- 状态 ---------- */
  function createState(data) {
    return {
      students: data.students.map(function (s) { return Object.assign({}, s); }),
      courses: data.courses.map(function (c) { return Object.assign({}, c); }),
      exams: data.exams.map(function (e) { return Object.assign({}, e); }),
      scores: data.scores.map(function (s) { return Object.assign({}, s); }),
      curexam: 1, role: ROLE_NONE, selfIdx: -1, dirty: false
    };
  }

  /* ---------- 查找 ---------- */
  function findStudentById(st, key) {
    if (!key) return -1;
    for (var i = 0; i < st.students.length; i++)
      if (st.students[i].id === key) return i;
    return -1;
  }
  function findStudent(st, key) {
    if (!key) return -1;
    var i;
    for (i = 0; i < st.students.length; i++) if (st.students[i].id === key) return i;
    for (i = 0; i < st.students.length; i++) if (st.students[i].name === key) return i;
    for (i = 0; i < st.students.length; i++) if (st.students[i].name.indexOf(key) >= 0) return i;
    return -1;
  }
  function findCourse(st, key) {
    if (!key) return -1;
    var i;
    for (i = 0; i < st.courses.length; i++) if (st.courses[i].id === key) return i;
    for (i = 0; i < st.courses.length; i++) if (st.courses[i].name === key) return i;
    for (i = 0; i < st.courses.length; i++) if (st.courses[i].name.indexOf(key) >= 0) return i;
    return -1;
  }

  /* ---------- 成绩三态 ---------- */
  function scoreState(st, sid, cid, exam) {
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.sid === sid && r.cid === cid)
        return r.sc >= 0 ? ST_VALUE : ST_ABSENT;
    }
    return ST_NONE;
  }
  function getScore(st, sid, cid, exam) {
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.sid === sid && r.cid === cid) return r.sc;
    }
    return -1;
  }
  function scoreStateText(st, sid, cid, exam) {
    var s = scoreState(st, sid, cid, exam);
    if (s === ST_ABSENT) return "缺考";
    if (s === ST_NONE) return "未录入";
    return f1(getScore(st, sid, cid, exam));
  }
  function setScore(st, sid, cid, exam, value) {
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.sid === sid && r.cid === cid) {
        r.sc = value; st.dirty = true; return true;
      }
    }
    if (st.scores.length >= MAX_SCORES) return false;
    st.scores.push({ sid: sid, cid: cid, exam: exam, sc: value });
    st.dirty = true;
    return true;
  }
  function countValid(st, sid, exam) {
    var n = 0;
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.sid === sid && r.sc >= 0) n++;
    }
    return n;
  }
  function countStudentState(st, sidx, exam, state) {
    var n = 0, sid = st.students[sidx].id;
    for (var i = 0; i < st.courses.length; i++)
      if (scoreState(st, sid, st.courses[i].id, exam) === state) n++;
    return n;
  }
  function countExamState(st, exam, state) {
    var n = 0;
    for (var i = 0; i < st.students.length; i++)
      for (var j = 0; j < st.courses.length; j++)
        if (scoreState(st, st.students[i].id, st.courses[j].id, exam) === state) n++;
    return n;
  }
  function countCourseState(st, cidx, exam, state) {
    var n = 0, cid = st.courses[cidx].id;
    for (var i = 0; i < st.students.length; i++)
      if (scoreState(st, st.students[i].id, cid, exam) === state) n++;
    return n;
  }

  /* ---------- 输入校验（移植 parse_score / parse_choice_int / date_is_valid / text_is_valid） ---------- */
  function parseScore(s) {
    s = String(s == null ? "" : s);
    var i = 0, neg = false, intdigits = 0, intpart = 0;
    var fracn = 0, frac1 = 0, frac2 = 0, fracnonzero = false;
    var invalid = { state: "invalid", value: 0 };
    function ch(k) { return k < s.length ? s[k] : "\0"; }
    while (ch(i) === " " || ch(i) === "\t") i++;
    if (ch(i) === "\0") return { state: "none", value: 0 };
    if (ch(i) === "-") { neg = true; i++; }
    while (ch(i) >= "0" && ch(i) <= "9") {
      intdigits++;
      intpart = intpart * 10 + (s.charCodeAt(i) - 48);
      if (intpart > 100) return invalid;
      i++;
    }
    if (ch(i) === ".") {
      i++;
      while (ch(i) >= "0" && ch(i) <= "9") {
        fracn++;
        if (fracn === 1) frac1 = s.charCodeAt(i) - 48;
        if (fracn === 2) frac2 = s.charCodeAt(i) - 48;
        if (ch(i) !== "0") fracnonzero = true;
        i++;
      }
    }
    if (intdigits === 0 && fracn === 0) return invalid;
    while (ch(i) === " " || ch(i) === "\t") i++;
    if (ch(i) !== "\0") return invalid;
    if (neg) {
      if (intpart === 1 && !fracnonzero) return { state: "absent", value: -1 };
      return invalid;
    }
    if (intpart === 100 && fracnonzero) return invalid;
    var tenths = intpart * 10 + frac1;
    if (frac2 >= 5) tenths++;
    return { state: "value", value: tenths / 10 };
  }

  function parseChoiceInt(s, lo, hi) {
    s = String(s == null ? "" : s);
    if (s.length === 0) return -1;
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c < "0" || c > "9") return -1;
      n = n * 10 + (s.charCodeAt(i) - 48);
      if (n > hi) return -1;
    }
    return n < lo ? -1 : n;
  }

  function dateIsValid(s) {
    s = String(s == null ? "" : s);
    var days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (s.length !== 10) return false;
    if (s[4] !== "-" || s[7] !== "-") return false;
    for (var i = 0; i < 10; i++) {
      if (i === 4 || i === 7) continue;
      if (s[i] < "0" || s[i] > "9") return false;
    }
    var year = +s.slice(0, 4), month = +s.slice(5, 7), day = +s.slice(8, 10);
    if (year < 1900 || year > 2999) return false;
    if (month < 1 || month > 12) return false;
    var maxday = days[month - 1];
    if (month === 2 && ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)) maxday = 29;
    return day >= 1 && day <= maxday;
  }

  /* Web 文本规则：去首尾空格/制表符后非空、不含英文逗号/竖线/控制字符。
   * C 版另查 GBK 汉字完整性；JS 字符串天然完整，无需该检查。 */
  function cleanText(s) {
    return String(s == null ? "" : s).replace(/^[ \t]+|[ \t]+$/g, "");
  }
  function textIsValid(s) {
    if (!s) return false;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 32 || c === 127 || s[i] === "," || s[i] === "|") return false;
    }
    return true;
  }

  /* ---------- 等级 / 绩点 / 趋势词 ---------- */
  function gradeText(s) {
    if (s >= 90) return "优秀";
    if (s >= 80) return "良好";
    if (s >= 70) return "中等";
    if (s >= 60) return "及格";
    return "不及格";
  }
  function scoreToGp(s) {
    if (s >= 90) return 4.0;
    if (s >= 85) return 3.7;
    if (s >= 82) return 3.3;
    if (s >= 78) return 3.0;
    if (s >= 75) return 2.7;
    if (s >= 72) return 2.3;
    if (s >= 68) return 2.0;
    if (s >= 64) return 1.5;
    if (s >= 60) return 1.0;
    return 0.0;
  }
  function trendWord(b) {
    if (b >= 0.5) return "稳步上升";
    if (b > -0.5) return "基本持平";
    return "持续下滑";
  }
  function fitQuality(r2) {
    if (r2 >= 0.8) return "拟合度高：三次成绩很接近一条直线，趋势判断可信";
    if (r2 >= 0.5) return "拟合度中：大方向可信，个别场次有波动";
    return "拟合度低：成绩起伏不规则，趋势只作参考";
  }

  /* ---------- 统计 ---------- */
  function calcStat(values) {
    var st = { cnt: 0, avg: 0, max: 0, min: 0, median: 0, stddev: 0,
               passrate: 0, excellentrate: 0, fail: 0, excellent: 0 };
    var n = values.length;
    if (n <= 0) return st;
    if (n > MAX_SCORES) n = MAX_SCORES;
    var v = values.slice(0, n);
    var sum = 0, i;
    for (i = 0; i < n; i++) sum += v[i];
    var sorted = v.slice().sort(function (a, b) { return a - b; });
    st.cnt = n;
    st.avg = sum / n;
    st.min = sorted[0];
    st.max = sorted[n - 1];
    st.median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    var sq = 0;
    for (i = 0; i < n; i++) {
      sq += (v[i] - st.avg) * (v[i] - st.avg);
      if (v[i] < PASS) st.fail++;
      if (v[i] >= EXCELLENT) st.excellent++;
    }
    st.stddev = Math.sqrt(sq / n);
    st.passrate = (n - st.fail) * 100 / n;
    st.excellentrate = st.excellent * 100 / n;
    return st;
  }
  function statExam(st, exam) {
    var v = [];
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.sc >= 0) v.push(r.sc);
    }
    return calcStat(v);
  }
  function statCourse(st, cidx, exam) {
    var v = [], cid = st.courses[cidx].id;
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.cid === cid && r.sc >= 0) {
        if (v.length < MAX_STUDENTS) v.push(r.sc);
      }
    }
    return calcStat(v);
  }
  function weighted(st, sid, exam) {
    var sum = 0, cr = 0;
    for (var i = 0; i < st.courses.length; i++) {
      var s = getScore(st, sid, st.courses[i].id, exam);
      if (s < 0) continue;
      sum += s * st.courses[i].credit;
      cr += st.courses[i].credit;
    }
    return cr <= 0 ? 0 : sum / cr;
  }
  function gpa(st, sid, exam) {
    var sum = 0, cr = 0;
    for (var i = 0; i < st.courses.length; i++) {
      var s = getScore(st, sid, st.courses[i].id, exam);
      if (s < 0) continue;
      sum += scoreToGp(s) * st.courses[i].credit;
      cr += st.courses[i].credit;
    }
    return cr <= 0 ? 0 : sum / cr;
  }
  function creditEarned(st, sid, exam) {
    var cr = 0;
    for (var i = 0; i < st.courses.length; i++) {
      var s = getScore(st, sid, st.courses[i].id, exam);
      if (s >= PASS) cr += st.courses[i].credit;
    }
    return cr;
  }
  function creditTotal(st) {
    var cr = 0;
    for (var i = 0; i < st.courses.length; i++) cr += st.courses[i].credit;
    return cr;
  }

  /* ---------- 排名 ---------- */
  function rankReady(st, sid, exam) {
    if (st.courses.length <= 0) return false;
    for (var i = 0; i < st.courses.length; i++)
      if (scoreState(st, sid, st.courses[i].id, exam) !== ST_VALUE) return false;
    return true;
  }
  function buildRank(st, exam) {
    var n = st.students.length, order = [], rankv = [], key = [], nok = 0, i;
    for (i = 0; i < n; i++) {
      order[i] = i; rankv[i] = 0;
      if (rankReady(st, st.students[i].id, exam)) {
        key[i] = weighted(st, st.students[i].id, exam); nok++;
      } else key[i] = -1;
    }
    order.sort(function (a, b) { return key[b] - key[a] || a - b; });
    for (i = 0; i < nok; i++) {
      if (i > 0 && Math.abs(key[order[i]] - key[order[i - 1]]) < 0.000001)
        rankv[order[i]] = rankv[order[i - 1]];
      else rankv[order[i]] = i + 1;
    }
    return { order: order, rankv: rankv, nok: nok };
  }
  function rankInClass(st, sidx, exam) {
    if (!rankReady(st, st.students[sidx].id, exam)) return { rank: 0, total: 0 };
    var my = weighted(st, st.students[sidx].id, exam);
    var cnt = 0, better = 1;
    for (var i = 0; i < st.students.length; i++) {
      if (st.students[i].cls !== st.students[sidx].cls) continue;
      cnt++;
      if (rankReady(st, st.students[i].id, exam) &&
          weighted(st, st.students[i].id, exam) > my + 0.000001) better++;
    }
    return { rank: better, total: cnt };
  }
  function ratingStars(wt) {
    var stars = Math.floor(wt / 20);
    if (stars > 5) stars = 5;
    if (stars < 0) stars = 0;
    var s = "";
    for (var k = 0; k < stars; k++) s += "*";
    for (k = stars; k < 5; k++) s += ".";
    return s;
  }

  /* ---------- 趋势拟合 ---------- */
  function fitLine(y, has) {
    var f = { n: 0, a: 0, b: 0, r2: 0, rmse: 0, y: [0, 0, 0], has: [0, 0, 0] };
    var sx = 0, sy = 0, sxx = 0, sxy = 0, sse = 0, sst = 0, cnt = 0, i;
    var n = Math.min(y.length, MAX_EXAMS);
    for (i = 0; i < n; i++) {
      f.y[i] = y[i]; f.has[i] = has[i];
      if (!has[i]) continue;
      cnt++;
      sx += i + 1; sy += y[i];
      sxx += (i + 1) * (i + 1);
      sxy += (i + 1) * y[i];
    }
    f.n = cnt;
    if (cnt === 0) return f;
    var mean = sy / cnt;
    if (cnt === 1) { f.a = mean; f.b = 0; return f; }
    var den = sxx - sx * sx / cnt;
    f.b = den > 1e-12 ? (sxy - sx * sy / cnt) / den : 0;
    f.a = mean - f.b * (sx / cnt);
    for (i = 0; i < n; i++) {
      if (!has[i]) continue;
      var pred = f.a + f.b * (i + 1);
      var e = y[i] - pred;
      sse += e * e;
      sst += (y[i] - mean) * (y[i] - mean);
    }
    f.r2 = sst > 1e-12 ? 1 - sse / sst : 1;
    if (f.r2 < 0) f.r2 = 0;
    f.rmse = cnt > 2 ? Math.sqrt(sse / (cnt - 2)) : Math.sqrt(sse / cnt);
    return f;
  }
  function fitStudentTrend(st, sidx) {
    var y = [], has = [], sid = st.students[sidx].id;
    for (var e = 0; e < MAX_EXAMS; e++) {
      has[e] = countValid(st, sid, e) > 0 ? 1 : 0;
      y[e] = has[e] ? weighted(st, sid, e) : 0;
    }
    return fitLine(y, has);
  }
  function fitCourseTrend(st, sidx, cidx) {
    var y = [], has = [], sid = st.students[sidx].id, cid = st.courses[cidx].id;
    for (var e = 0; e < MAX_EXAMS; e++) {
      var s = getScore(st, sid, cid, e);
      if (s >= 0) { y[e] = s; has[e] = 1; } else { y[e] = 0; has[e] = 0; }
    }
    return fitLine(y, has);
  }
  function predictNext(f) {
    var pred = f.a + f.b * (MAX_EXAMS + 1);
    if (pred > 100) pred = 100;
    if (pred < 0) pred = 0;
    return pred;
  }

  /* ---------- AI 助手（本地规则版，移植 page_ai） ---------- */
  function examInQuestion(st, q) {
    for (var k = 0; k < MAX_EXAMS; k++)
      if (q.indexOf(st.exams[k].name) >= 0) return k;
    if (q.indexOf("开学") >= 0) return 0;
    if (q.indexOf("期中") >= 0) return 1;
    if (q.indexOf("期末") >= 0) return 2;
    return -1;
  }
  function aiAnswer(st, q, role, selfIdx, curexam) {
    var lines = [], i, j, idx = -1;
    q = String(q == null ? "" : q);
    if (!q) return { lines: [] };

    /* 实体抽取 */
    if (role === ROLE_STUDENT) {
      var hit = -1, hitLen = 0;
      for (i = 0; i < st.students.length; i++) {
        var s = st.students[i];
        if (q.indexOf(s.name) >= 0 && gbkLen(s.name) > hitLen) { hitLen = gbkLen(s.name); hit = i; }
        if (q.indexOf(s.id) >= 0 && gbkLen(s.id) > hitLen) { hitLen = gbkLen(s.id); hit = i; }
      }
      if (hit >= 0 && hit !== selfIdx)
        return { lines: ["× 学生身份仅可查看本人信息，不能查询其他同学。"] };
      if (hit === selfIdx || q.indexOf("我") >= 0 || q.indexOf("本人") >= 0 || q.indexOf("自己") >= 0)
        idx = selfIdx;
    } else {
      for (i = 0; i < st.students.length; i++)
        if (q.indexOf(st.students[i].name) >= 0) { idx = i; break; }
      if (idx < 0)
        for (i = 0; i < st.students.length; i++)
          if (q.indexOf(st.students[i].id) >= 0) { idx = i; break; }
    }

    var e = examInQuestion(st, q);
    if (e < 0) e = curexam;
    var en = st.exams[e].name, ed = st.exams[e].date;

    function has() { for (var k = 0; k < arguments.length; k++) if (q.indexOf(arguments[k]) >= 0) return true; return false; }

    if (idx >= 0 && has("预测", "下次", "趋势")) {
      var f = fitStudentTrend(st, idx);
      if (f.n < 2) {
        lines.push(st.students[idx].name + " 只有 " + f.n + " 场有成绩，至少 2 场才能拟合趋势。");
      } else {
        var pred = predictNext(f), half = 1.96 * f.rmse;
        lines.push(st.students[idx].name + " 三次加权均分 " + f2(f.y[0]) + " / " + f2(f.y[1]) + " / " + f2(f.y[2]) +
          "，拟合 y = " + f2(f.a) + " " + (f.b >= 0 ? "+" : "-") + " " + f2(Math.abs(f.b)) + "*x。");
        var tail = "判定：" + trendWord(f.b) + "（每场 " + p2(f.b) + " 分），预测第 4 次 " + f2(pred) + " 分";
        tail += f.rmse > 0.05
          ? "，参考区间 " + f1(pred - half) + " ~ " + f1(pred + half) + "。"
          : "，三点共线，残差为 0。";
        lines.push(tail);
      }
    } else if (idx >= 0 && has("排名", "第几", "名次")) {
      var sid = st.students[idx].id;
      if (countValid(st, sid, e) === 0) {
        lines.push(st.students[idx].name + " 的" + en + "没有有效成绩，暂无排名。");
      } else if (!rankReady(st, sid, e)) {
        lines.push(st.students[idx].name + " 的" + en + "已录 " + countValid(st, sid, e) + "/" +
          st.courses.length + " 门有效成绩，未排名（需所有科目都有有效成绩）。");
      } else {
        var rk = buildRank(st, e), rc = rankInClass(st, idx, e);
        lines.push(st.students[idx].name + " 的" + en + "加权均分 " + f2(weighted(st, sid, e)) +
          "，年级第 " + rk.rankv[idx] + "（共 " + st.students.length + " 人），班内第 " + rc.rank +
          "（共 " + rc.total + " 人）。");
      }
    } else if (idx >= 0) {
      var stu = st.students[idx], sid2 = stu.id;
      lines.push("【学生档案】" + stu.name + " " + stu.id + "，" + stu.sex + "，" + stu.major + " " + stu.cls + "，" + stu.year + " 级");
      lines.push("以下数据对应：" + en + "（" + ed + "）");
      if (countValid(st, sid2, e) === 0) {
        var ab = countStudentState(st, idx, e, ST_ABSENT), un = countStudentState(st, idx, e, ST_NONE);
        lines.push(ab === 0
          ? "▲ 这一场还没有成绩记录（未录入 " + un + " 门）。"
          : "▲ 这一场没有有效成绩（缺考 " + ab + " 门，未录入 " + un + " 门）。");
      } else {
        if (!rankReady(st, sid2, e)) {
          lines.push("已录 " + countValid(st, sid2, e) + "/" + st.courses.length + " 门有效成绩：加权均分 " +
            f2(weighted(st, sid2, e)) + "，GPA " + f2(gpa(st, sid2, e)) + "，已获学分 " +
            f1(creditEarned(st, sid2, e)) + " / " + f1(creditTotal(st)) + "（未排名）。");
          lines.push("所有科目都有有效成绩后才参与排名。");
        } else {
          lines.push("学分加权平均分 " + f2(weighted(st, sid2, e)) + "，GPA " + f2(gpa(st, sid2, e)) +
            "，已获学分 " + f1(creditEarned(st, sid2, e)) + " / " + f1(creditTotal(st)) + "。");
          var rk2 = buildRank(st, e), rc2 = rankInClass(st, idx, e);
          lines.push("全年级排名第 " + rk2.rankv[idx] + " / " + st.students.length +
            "，班级排名第 " + rc2.rank + " / " + rc2.total + "。");
        }
        lines.push("各科成绩：");
        var fail = 0, besti = -1, worsti = -1, best = -1, worst = 101;
        for (i = 0; i < st.courses.length; i++) {
          var sc = getScore(st, sid2, st.courses[i].id, e);
          if (sc < 0) {
            lines.push("- " + st.courses[i].name + "：" +
              (scoreState(st, sid2, st.courses[i].id, e) === ST_ABSENT ? "缺考" : "未录入"));
            continue;
          }
          var cs = statCourse(st, i, e);
          lines.push("- " + st.courses[i].name + "：" + f1(sc) + " 分（" + gradeText(sc) +
            "），课程均分 " + f1(cs.avg) + "，" + p1(sc - cs.avg) + " 分");
          if (sc < PASS) fail++;
          if (sc > best) { best = sc; besti = i; }
          if (sc < worst) { worst = sc; worsti = i; }
        }
        if (fail > 0)
          lines.push("结论：有 " + fail + " 门不及格，最薄弱科目是" + st.courses[worsti].name +
            "（" + f1(worst) + " 分），存在学业预警风险。");
        else if (besti >= 0)
          lines.push("结论：全部及格，最强科目是" + st.courses[besti].name + "（" + f1(best) + " 分）。");
        var parts = [];
        for (i = 0; i < MAX_EXAMS; i++) {
          if (countValid(st, sid2, i) === 0) {
            var ab2 = countStudentState(st, idx, i, ST_ABSENT), un2 = countStudentState(st, idx, i, ST_NONE);
            parts.push(ab2 === 0 ? st.exams[i].name + " 未录入"
              : st.exams[i].name + " 无有效成绩（缺考 " + ab2 + " 门，未录入 " + un2 + " 门）");
          } else parts.push(st.exams[i].name + " " + f2(weighted(st, sid2, i)));
        }
        lines.push("三次考试加权均分：" + parts.join("，") + "。");
      }
    } else if (has("谁") && has("不及格")) {
      if (role === ROLE_STUDENT) {
        lines.push("学生身份仅可查看本人信息，不显示其他同学的不及格名单。");
      } else {
        lines.push(en + "不及格名单：");
        var n = 0;
        for (i = 0; i < st.students.length; i++)
          for (j = 0; j < st.courses.length; j++) {
            var s2 = getScore(st, st.students[i].id, st.courses[j].id, e);
            if (s2 >= 0 && s2 < PASS) {
              lines.push(st.students[i].id + " " + st.students[i].name + "  " + st.courses[j].name + " " + f1(s2));
              n++;
            }
          }
        if (n === 0) lines.push("无");
        lines.push("共 " + n + " 人次。");
      }
    } else if (has("及格率", "平均", "均分")) {
      var stt = statExam(st, e);
      var ab3 = countExamState(st, e, ST_ABSENT), un3 = countExamState(st, e, ST_NONE);
      if (stt.cnt === 0) {
        lines.push(ab3 === 0
          ? en + "还没有成绩记录（未录入 " + un3 + " 条），算不出均分和及格率。"
          : en + "没有有效成绩（缺考 " + ab3 + " 条，未录入 " + un3 + " 条），算不出均分和及格率。");
      } else {
        lines.push(en + "全班：参评 " + stt.cnt + " 人，均分 " + f2(stt.avg) + "，及格率 " +
          f1(stt.passrate) + "%，最高 " + f1(stt.max) + "，最低 " + f1(stt.min) +
          "；缺考 " + ab3 + " 条，未录入 " + un3 + " 条。");
      }
    } else if (has("哪门", "最难", "最差")) {
      var worstc = 0, wa = 101;
      for (i = 0; i < st.courses.length; i++) {
        var cs2 = statCourse(st, i, e);
        if (cs2.cnt > 0 && cs2.avg < wa) { wa = cs2.avg; worstc = i; }
      }
      if (wa < 101) {
        var cs3 = statCourse(st, worstc, e);
        lines.push(en + "均分最低的是《" + st.courses[worstc].name + "》，" + f2(wa) +
          " 分（及格率 " + f1(cs3.passrate) + "%）。");
      } else lines.push("这一场没有有效成绩，算不出来。");
    } else {
      lines.push("这台机器离线运行，我只会按规则回答上面列出的几类问题。");
      lines.push("要自由对话得联网调大模型，那部分超出大一上的范围。");
    }
    return { lines: lines, exam: e, studentIdx: idx };
  }

  /* ---------- 报表导出（移植 page_export 的三种文件格式） ---------- */
  function exportGradeTable(st, exam) {
    var out = "学号,姓名,班级", i, j;
    for (i = 0; i < st.courses.length; i++) out += "," + st.courses[i].name;
    out += ",加权均分,GPA\n";
    for (i = 0; i < st.students.length; i++) {
      var stu = st.students[i];
      out += stu.id + "," + stu.name + "," + stu.cls;
      for (j = 0; j < st.courses.length; j++) {
        var s = getScore(st, stu.id, st.courses[j].id, exam);
        if (s < 0) out += "," + (scoreState(st, stu.id, st.courses[j].id, exam) === ST_ABSENT ? "缺考" : "未录入");
        else out += "," + f1(s);
      }
      if (countValid(st, stu.id, exam) === 0) out += ",无有效成绩,-\n";
      else out += "," + f2(weighted(st, stu.id, exam)) + "," + f2(gpa(st, stu.id, exam)) + "\n";
    }
    return out;
  }
  function exportExamComparison(st) {
    var out = "学号,姓名,班级," + st.exams[0].name + "," + st.exams[1].name + "," + st.exams[2].name + ",期末-开学", i, k;
    for (i = 0; i < st.courses.length; i++) out += "," + st.courses[i].name + "期末";
    out += "\n";
    for (i = 0; i < st.students.length; i++) {
      var stu = st.students[i];
      out += stu.id + "," + stu.name + "," + stu.cls + ",";
      for (k = 0; k < MAX_EXAMS; k++)
        out += (countValid(st, stu.id, k) === 0 ? "无有效成绩" : f2(weighted(st, stu.id, k))) + ",";
      out += (countValid(st, stu.id, 0) > 0 && countValid(st, stu.id, 2) > 0)
        ? p2(weighted(st, stu.id, 2) - weighted(st, stu.id, 0)) : "-";
      for (k = 0; k < st.courses.length; k++) {
        var s = getScore(st, stu.id, st.courses[k].id, 2);
        if (s < 0) out += "," + (scoreState(st, stu.id, st.courses[k].id, 2) === ST_ABSENT ? "缺考" : "未录入");
        else out += "," + f1(s);
      }
      out += "\n";
    }
    return out;
  }
  function exportAnalysisReport(st, exam) {
    var out = "", i, j, k;
    var vals = [];
    for (i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam === exam && r.sc >= 0) vals.push(r.sc);
    }
    var stt = calcStat(vals);
    out += "学生成绩管理系统（大一上版）  成绩分析报告\n";
    out += "考试：" + st.exams[exam].name + "  考期：" + st.exams[exam].date + "\n";
    out += "----------------------------------------\n";
    out += "数据规模：" + st.students.length + " 名学生 / " + st.courses.length + " 门课程 / " + st.scores.length + " 条成绩\n";
    if (vals.length === 0) {
      out += "总体：无有效成绩（缺考 " + countExamState(st, exam, ST_ABSENT) +
        " 条，未录入 " + countExamState(st, exam, ST_NONE) + " 条）\n\n";
    } else {
      out += "总体均分 " + f2(stt.avg) + "  及格率 " + f1(stt.passrate) + "%  优秀率 " +
        f1(stt.excellentrate) + "%  标准差 " + f2(stt.stddev) + "\n\n";
    }
    out += "三次考试：\n";
    for (k = 0; k < MAX_EXAMS; k++) {
      var es = statExam(st, k);
      var ab = countExamState(st, k, ST_ABSENT), un = countExamState(st, k, ST_NONE);
      if (es.cnt === 0) {
        out += ab === 0
          ? "  " + st.exams[k].name + "  无成绩记录（未录入 " + un + " 条）\n"
          : "  " + st.exams[k].name + "  无有效成绩（缺考 " + ab + " 条，未录入 " + un + " 条）\n";
      } else {
        out += "  " + st.exams[k].name + "  参评 " + es.cnt + "  均分 " + f2(es.avg) +
          "  及格率 " + f1(es.passrate) + "%  不及格 " + es.fail + " 人次  缺考 " + ab +
          " 条  未录入 " + un + " 条\n";
      }
    }
    out += "\n各课程（" + st.exams[exam].name + "）：\n";
    for (i = 0; i < st.courses.length; i++) {
      var cs = statCourse(st, i, exam);
      var ab2 = countCourseState(st, i, exam, ST_ABSENT), un2 = countCourseState(st, i, exam, ST_NONE);
      if (cs.cnt === 0) {
        out += ab2 === 0
          ? "  " + st.courses[i].name + "  本场未录入（未录入 " + un2 + " 条）\n"
          : "  " + st.courses[i].name + "  本场无有效成绩（缺考 " + ab2 + " 条，未录入 " + un2 + " 条）\n";
      } else {
        out += "  " + st.courses[i].name + "  均分 " + f1(cs.avg) + "  及格率 " + f1(cs.passrate) +
          "%  不及格 " + cs.fail + " 人  缺考 " + ab2 + " 条  未录入 " + un2 + " 条\n";
      }
    }
    out += "\n不及格名单：\n";
    var any = false;
    for (i = 0; i < st.students.length; i++)
      for (j = 0; j < st.courses.length; j++) {
        var s = getScore(st, st.students[i].id, st.courses[j].id, exam);
        if (s >= 0 && s < PASS) {
          out += "  " + st.students[i].id + " " + st.students[i].name + "  " + st.courses[j].name + " " + f1(s) + "\n";
          any = true;
        }
      }
    if (!any) out += "  无\n";
    return out;
  }

  /* ---------- CSV 序列化 / 导入（与 C 的 save/load 规则一致） ---------- */
  function saveStudentsCsv(st) {
    var out = "id,name,sex,major,class,year\n";
    for (var i = 0; i < st.students.length; i++) {
      var s = st.students[i];
      out += s.id + "," + s.name + "," + s.sex + "," + s.major + "," + s.cls + "," + s.year + "\n";
    }
    return out;
  }
  function saveCoursesCsv(st) {
    var out = "id,name,credit,teacher\n";
    for (var i = 0; i < st.courses.length; i++) {
      var c = st.courses[i];
      out += c.id + "," + c.name + "," + f1(c.credit) + "," + c.teacher + "\n";
    }
    return out;
  }
  function saveScoresCsv(st) {
    var out = "student_id,course_id,exam,score\n";
    for (var i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      out += r.sid + "," + r.cid + "," + r.exam + "," + f1(r.sc) + "\n";
    }
    return out;
  }
  function csvRows(text) {
    var ls = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
    var rows = [];
    for (var i = 1; i < ls.length; i++) {
      if (!ls[i].trim()) continue;
      rows.push({ line: i + 1, f: ls[i].split(",").map(function (x) { return x.trim(); }) });
    }
    return rows;
  }
  function importStudents(st, text) {
    var warn = [], n = 0;
    csvRows(text).forEach(function (r) {
      var f = r.f;
      if (f.length < 6 || !f[0] || !f[1]) return;
      if (n >= MAX_STUDENTS) return;
      st.students.push({ id: f[0], name: f[1], sex: f[2] || "", major: f[3] || "",
        cls: f[4] || "", year: /^[0-9]+$/.test(f[5]) ? +f[5] : 0 });
      n++;
    });
    return warn;
  }
  function importCourses(st, text) {
    var n = 0;
    csvRows(text).forEach(function (r) {
      var f = r.f;
      if (f.length < 4 || !f[0] || !f[1]) return;
      if (n >= MAX_COURSES) return;
      st.courses.push({ id: f[0], name: f[1], credit: /^[0-9]+(\.[0-9]+)?$/.test(f[2]) ? +f[2] : 0, teacher: f[3] || "" });
      n++;
    });
  }
  function importScores(st, text) {
    var warn = [], n = 0;
    csvRows(text).forEach(function (r) {
      var f = r.f;
      if (f.length < 4 || !f[0] || !f[1]) return;
      if (!/^[0-9]+$/.test(f[2])) return;
      var e = +f[2];
      if (e < 0 || e >= MAX_EXAMS) return;
      var pr = parseScore(f[3]);
      if (pr.state === "none") return;
      if (pr.state === "invalid") { warn.push("scores.csv 第 " + r.line + " 行分数非法，已跳过：" + f[3]); return; }
      if (n >= MAX_SCORES) return;
      st.scores.push({ sid: f[0], cid: f[1], exam: e, sc: pr.value });
      n++;
    });
    return warn;
  }
  function importExams(st, text) {
    csvRows(text).forEach(function (r) {
      var f = r.f;
      if (f.length < 3 || !/^[0-9]+$/.test(f[0])) return;
      var e = +f[0];
      if (e < 0 || e >= MAX_EXAMS || !f[1] || !f[2]) return;
      if (!dateIsValid(f[2])) return;
      st.exams[e] = { name: f[1], date: f[2] };
    });
  }

  /* ---------- 页面权限 ---------- */
  var STUDENT_PAGES = [1, 4, 5, 6, 11, 12, 13];
  var PERSONAL_PAGES = [1, 4, 5, 11, 13];
  function isQueryPage(c) { return STUDENT_PAGES.indexOf(c) >= 0; }
  function isPersonalPage(c) { return PERSONAL_PAGES.indexOf(c) >= 0; }

  var api = {
    MAX_EXAMS: MAX_EXAMS, MAX_STUDENTS: MAX_STUDENTS, MAX_COURSES: MAX_COURSES, MAX_SCORES: MAX_SCORES,
    PASS: PASS, EXCELLENT: EXCELLENT,
    ROLE_NONE: ROLE_NONE, ROLE_STUDENT: ROLE_STUDENT, ROLE_TEACHER: ROLE_TEACHER,
    ST_VALUE: ST_VALUE, ST_ABSENT: ST_ABSENT, ST_NONE: ST_NONE,
    f1: f1, f2: f2, f3: f3, p1: p1, p2: p2, gbkLen: gbkLen,
    createState: createState,
    findStudentById: findStudentById, findStudent: findStudent, findCourse: findCourse,
    scoreState: scoreState, getScore: getScore, scoreStateText: scoreStateText, setScore: setScore,
    countValid: countValid, countStudentState: countStudentState, countExamState: countExamState, countCourseState: countCourseState,
    parseScore: parseScore, parseChoiceInt: parseChoiceInt, dateIsValid: dateIsValid, cleanText: cleanText, textIsValid: textIsValid,
    gradeText: gradeText, scoreToGp: scoreToGp, trendWord: trendWord, fitQuality: fitQuality,
    calcStat: calcStat, statExam: statExam, statCourse: statCourse,
    weighted: weighted, gpa: gpa, creditEarned: creditEarned, creditTotal: creditTotal,
    rankReady: rankReady, buildRank: buildRank, rankInClass: rankInClass, ratingStars: ratingStars,
    fitLine: fitLine, fitStudentTrend: fitStudentTrend, fitCourseTrend: fitCourseTrend, predictNext: predictNext,
    examInQuestion: examInQuestion, aiAnswer: aiAnswer,
    exportGradeTable: exportGradeTable, exportExamComparison: exportExamComparison, exportAnalysisReport: exportAnalysisReport,
    saveStudentsCsv: saveStudentsCsv, saveCoursesCsv: saveCoursesCsv, saveScoresCsv: saveScoresCsv,
    importStudents: importStudents, importCourses: importCourses, importScores: importScores, importExams: importExams,
    STUDENT_PAGES: STUDENT_PAGES, PERSONAL_PAGES: PERSONAL_PAGES, isQueryPage: isQueryPage, isPersonalPage: isPersonalPage
  };

  root.GSLCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);