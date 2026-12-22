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

  /* ---------- AI 助手（本地规则版，移植 page_ai；v0.0.2 增强意图与追问） ---------- */
  function examInQuestion(st, q) {
    for (var k = 0; k < MAX_EXAMS; k++)
      if (q.indexOf(st.exams[k].name) >= 0) return k;
    if (q.indexOf("开学") >= 0) return 0;
    if (q.indexOf("期中") >= 0) return 1;
    if (q.indexOf("期末") >= 0) return 2;
    var m = q.match(/第\s*([123一二三])\s*[次场]/);
    if (m) return { "1": 0, "2": 1, "3": 2, "一": 0, "二": 1, "三": 2 }[m[1]];
    return -1;
  }

  /* 问句里的班级：完整班级名最长匹配；也支持「2301班」这类数字简称 */
  function classInQuestion(st, q) {
    var seen = {}, best = "", i, c;
    for (i = 0; i < st.students.length; i++) {
      c = st.students[i].cls;
      if (!c || seen[c]) continue;
      seen[c] = 1;
      if (q.indexOf(c) >= 0 && c.length > best.length) best = c;
    }
    if (best) return best;
    var m = q.match(/(\d{2,6})\s*班/);
    if (m) { for (c in seen) if (c.indexOf(m[1]) >= 0) return c; }
    return "";
  }

  /* 中文数字 / 阿拉伯数字 → 整数（用于「前N名」） */
  function cnNum(s) {
    if (/^[0-9]+$/.test(s)) return +s;
    var d = { "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
    if (s === "十") return 10;
    var m = s.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
    if (m) return (m[1] ? d[m[1]] : 1) * 10 + (m[2] ? d[m[2]] : 0);
    return d[s] || 0;
  }

  function aiAnswer(st, q, role, selfIdx, curexam, opts) {
    var lines = [], i, j, idx = -1, idx2 = -1;
    q = String(q == null ? "" : q);
    if (!q) return { lines: [], intent: "empty", exam: curexam, studentIdx: -1, courseIdx: -1, followUps: [] };
    opts = opts || {};
    function has() { for (var k = 0; k < arguments.length; k++) if (q.indexOf(arguments[k]) >= 0) return true; return false; }
    function sampleName() {
      for (var k = 0; k < st.students.length; k++) if (st.students[k].name === "田清扬") return st.students[k].name;
      return st.students.length ? st.students[0].name : "某同学";
    }
    var ci = courseInQuestion(st, q);
    var intent = "fallback", fu = [];

    /* 问候 / 致谢 / 帮助：先短路，不触碰数据 */
    if (/^(你好|您好|嗨|哈喽|hi|hello|在吗|在不在)[!！~～。.，,\s]*$/i.test(q)) {
      lines.push("你好！我是离线规则助手，不联网、不调大模型，每个数字都按 C 版算法现算。");
      lines.push(role === ROLE_STUDENT
        ? "可以问本人成绩、排名、趋势、GPA、补考建议，也能问全班统计。输入「帮助」查看全部问法。"
        : "可以问学生成绩、排名、预测，也能问全班统计、预警与班级对比。输入「帮助」查看全部问法。");
      return { lines: lines, intent: "greet", exam: curexam, studentIdx: -1, courseIdx: -1, followUps: ["帮助", "全班及格率多少", "谁不及格"] };
    }
    if (/^(谢谢|多谢|感谢|辛苦了|thanks|thank you)[!！~～。.\s]*$/i.test(q)) {
      lines.push("不客气！数据都是现算的，随时再来问。");
      return { lines: lines, intent: "thanks", exam: curexam, studentIdx: -1, courseIdx: -1, followUps: ["帮助"] };
    }
    if (/^(再见|拜拜|bye|goodbye)[!！~～。.\s]*$/i.test(q)) {
      lines.push("再见！记得让老师及时保存数据。");
      return { lines: lines, intent: "bye", exam: curexam, studentIdx: -1, courseIdx: -1, followUps: [] };
    }
    if (has("帮助", "help", "你会什么", "你能做什么", "会做什么", "能问什么", "可以问什么", "怎么用", "使用说明", "问法")) {
      var nmH = sampleName(), nmH2 = "", clsH = "", crsH = st.courses.length ? st.courses[0].name : "某课程";
      for (i = 0; i < st.students.length; i++) { if (st.students[i].name !== nmH) { nmH2 = st.students[i].name; break; } }
      if (!nmH2) nmH2 = nmH;
      for (i = 0; i < st.students.length; i++) { if (st.students[i].cls) { clsH = st.students[i].cls; break; } }
      if (!clsH) clsH = "某班级";
      lines.push("我是离线规则助手，只会按规则回答下面几类问题（数字全部现算，不联网、不调大模型）：");
      if (role === ROLE_STUDENT) {
        lines.push("· 本人成绩：我的期中考考得怎么样 / 我挂了几科 / 我哪科最差 / 我缺考了吗");
        lines.push("· 排名与绩点：我的排名 / 我的GPA");
        lines.push("· 趋势预测：我的趋势 / 预测我下次考多少分");
        lines.push("· 建议：我的补考建议");
        lines.push("· 全班统计：全班及格率多少 / 全班优秀率多少 / 中位数多少 / 分数段分布 / 哪门课最难 / 哪门课最简单 / 各班级均分对比");
        lines.push("· 追问：问完一个问题后，可以直接问「期末呢」切换场次重算。输入「帮助」随时查看本清单。");
      } else {
        lines.push("· 学生：" + nmH + "期中考考得怎么样 / " + nmH + "排第几 / " + nmH + "的GPA / " + nmH + "挂了几科 / " + nmH + "缺考了吗 / " + nmH + "哪科最差");
        lines.push("· 对比与榜单：" + nmH + "和" + nmH2 + "谁考得好 / 前10名 / 谁第一 / 进步最大的是谁");
        lines.push("· 预测：预测" + nmH + "下次考多少分");
        lines.push("· 预警：谁不及格 / 不及格多少人 / 谁缺考 / 谁需要补考 / 哪门课挂科最多");
        lines.push("· 统计：全班及格率多少 / 全班优秀率多少 / 中位数多少 / 分数段分布 / 各班级均分对比 / " + clsH + "怎么样");
        lines.push("· 课程：" + crsH + "怎么样 / 哪门课最难 / 哪门课最简单 / 有多少学生");
        lines.push("· 追问：问完某位同学后可直接问「他排第几」「他的GPA」；问完后可问「期末呢」切换场次重算。");
      }
      lines.push("提示：问题里带上考试名（开学考 / 期中考 / 期末考）可指定场次，否则按顶栏当前考试计算。");
      return { lines: lines, intent: "help", exam: curexam, studentIdx: -1, courseIdx: -1, followUps: role === ROLE_STUDENT ? ["我的排名", "我的GPA", "全班及格率多少"] : ["谁不及格", "前10名", "全班及格率多少"] };
    }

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
      var hitLenT = 0;
      for (i = 0; i < st.students.length; i++) {
        var nmT = st.students[i].name, idT = st.students[i].id;
        if (nmT && q.indexOf(nmT) >= 0 && gbkLen(nmT) > hitLenT) { hitLenT = gbkLen(nmT); idx = i; }
        if (idT && q.indexOf(idT) >= 0 && gbkLen(idT) > hitLenT) { hitLenT = gbkLen(idT); idx = i; }
      }
      if (idx >= 0) {
        var hitLen2 = 0;
        for (i = 0; i < st.students.length; i++) {
          if (i === idx) continue;
          var nmT2 = st.students[i].name, idT2 = st.students[i].id;
          if (nmT2 && q.indexOf(nmT2) >= 0 && gbkLen(nmT2) > hitLen2) { hitLen2 = gbkLen(nmT2); idx2 = i; }
          if (idT2 && q.indexOf(idT2) >= 0 && gbkLen(idT2) > hitLen2) { hitLen2 = gbkLen(idT2); idx2 = i; }
        }
      }
    }

    var e = examInQuestion(st, q);
    if (typeof opts.forceExam === "number" && opts.forceExam >= 0 && opts.forceExam < MAX_EXAMS) e = opts.forceExam;
    if (e < 0) e = curexam;
    var en = st.exams[e].name, ed = st.exams[e].date;

    if (idx >= 0 && idx2 >= 0 && has("和", "与", "跟", "vs", "VS", "比", "对比", "比较")) {
      intent = "compare";
      var cA = st.students[idx], cB = st.students[idx2];
      var cwa = countValid(st, cA.id, e) > 0 ? weighted(st, cA.id, e) : -1;
      var cwb = countValid(st, cB.id, e) > 0 ? weighted(st, cB.id, e) : -1;
      lines.push("【对比】" + cA.name + " vs " + cB.name + " · " + en + "（" + ed + "）");
      if (cwa < 0 || cwb < 0) {
        lines.push((cwa < 0 ? cA.name : cB.name) + " 在" + en + "没有有效成绩，无法对比。");
      } else {
        var rkC = buildRank(st, e);
        lines.push(cA.name + "：加权均分 " + f2(cwa) + (rankReady(st, cA.id, e) ? "，年级第 " + rkC.rankv[idx] : "（未排名）") + "，GPA " + f2(gpa(st, cA.id, e)));
        lines.push(cB.name + "：加权均分 " + f2(cwb) + (rankReady(st, cB.id, e) ? "，年级第 " + rkC.rankv[idx2] : "（未排名）") + "，GPA " + f2(gpa(st, cB.id, e)));
        lines.push("加权均分差距 " + p2(cwa - cwb) + " 分，" + (cwa === cwb ? "两人持平" : (cwa > cwb ? cA.name : cB.name) + " 更高") + "。");
        var winA = 0, winB = 0, tieN = 0, det = [];
        for (i = 0; i < st.courses.length; i++) {
          var saC = getScore(st, cA.id, st.courses[i].id, e), sbC = getScore(st, cB.id, st.courses[i].id, e);
          if (saC < 0 || sbC < 0) { det.push("- " + st.courses[i].name + "：" + (saC < 0 ? cA.name + " 缺考/未录入" : cB.name + " 缺考/未录入")); continue; }
          if (saC > sbC) winA++; else if (sbC > saC) winB++; else tieN++;
          det.push("- " + st.courses[i].name + "：" + f1(saC) + " vs " + f1(sbC) + "（" + (saC === sbC ? "平" : (saC > sbC ? cA.name : cB.name) + " 高 " + f1(Math.abs(saC - sbC))) + "）");
        }
        lines.push("逐科对比（" + cA.name + " 胜 " + winA + " 门 / " + cB.name + " 胜 " + winB + " 门 / 平 " + tieN + " 门）：");
        for (i = 0; i < det.length; i++) lines.push(det[i]);
      }
      fu = [cA.name + "排第几", cB.name + "排第几", "预测" + cA.name + "下次考多少分"];
    } else if (idx >= 0 && has("预测", "下次", "趋势", "进步", "退步", "提高", "下滑", "走势")) {
      intent = "fit";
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
      fu = [st.students[idx].name + "排第几", st.students[idx].name + "的GPA"];
    } else if (idx >= 0 && has("排名", "第几", "名次")) {
      intent = "rank";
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
      fu = [st.students[idx].name + "的GPA", "预测" + st.students[idx].name + "下次考多少分"];
    } else if (idx >= 0 && has("GPA", "gpa", "绩点", "学分")) {
      intent = "gpa";
      var gsid = st.students[idx].id;
      if (countValid(st, gsid, e) === 0) {
        lines.push(st.students[idx].name + " 的" + en + "没有有效成绩，暂无 GPA 与学分。");
      } else {
        lines.push(st.students[idx].name + " " + en + "：加权均分 " + f2(weighted(st, gsid, e)) +
          "，GPA " + f2(gpa(st, gsid, e)) + "（4.0 制），已获学分 " + f1(creditEarned(st, gsid, e)) +
          " / " + f1(creditTotal(st)) + "。");
      }
      fu = [st.students[idx].name + "排第几", st.students[idx].name + "挂了几科"];
    } else if (idx >= 0 && has("挂科", "挂了", "不及格")) {
      intent = "stu-fail";
      var fstu = st.students[idx], fcnt = 0, flist = [];
      for (i = 0; i < st.courses.length; i++) {
        var scF = getScore(st, fstu.id, st.courses[i].id, e);
        if (scF >= 0 && scF < PASS) { fcnt++; flist.push(st.courses[i].name + " " + f1(scF)); }
      }
      var fab = countStudentState(st, idx, e, ST_ABSENT), fun = countStudentState(st, idx, e, ST_NONE);
      if (fcnt === 0) lines.push(fstu.name + " 的" + en + "没有不及格科目。");
      else lines.push(fstu.name + " 的" + en + "有 " + fcnt + " 门不及格：" + flist.join("、") + "。");
      if (fab || fun) lines.push("另有缺考 " + fab + " 门、未录入 " + fun + " 门；缺考与未录入不计入及格统计，但会失去本场排名资格。");
      fu = [fstu.name + "哪科最差", fstu.name + "排第几", "谁需要补考"];
    } else if (idx >= 0 && has("缺考")) {
      intent = "stu-absent";
      var absList = [];
      for (i = 0; i < st.courses.length; i++)
        if (scoreState(st, st.students[idx].id, st.courses[i].id, e) === ST_ABSENT) absList.push(st.courses[i].name);
      if (absList.length) lines.push(st.students[idx].name + " 的" + en + "缺考 " + absList.length + " 门：" + absList.join("、") + "。缺考不计入均分与及格率，但会失去本场排名资格。");
      else lines.push(st.students[idx].name + " 的" + en + "没有缺考记录。");
      fu = [st.students[idx].name + "考得怎么样", st.students[idx].name + "排第几"];
    } else if (idx >= 0 && has("哪科", "哪门") && has("最差", "最好", "最强", "最弱", "最高", "最低")) {
      intent = "stu-bestworst";
      var bwI = -1, wwI = -1, bv = -1, wv = 101;
      for (i = 0; i < st.courses.length; i++) {
        var scBW = getScore(st, st.students[idx].id, st.courses[i].id, e);
        if (scBW < 0) continue;
        if (scBW > bv) { bv = scBW; bwI = i; }
        if (scBW < wv) { wv = scBW; wwI = i; }
      }
      if (bwI < 0) lines.push(st.students[idx].name + " 的" + en + "没有有效成绩，无法比较科目。");
      else {
        var csBW = statCourse(st, wwI, e), csBB = statCourse(st, bwI, e);
        lines.push(st.students[idx].name + " 的" + en + "：");
        lines.push("最薄弱：" + st.courses[wwI].name + " " + f1(wv) + " 分（课程均分 " + f1(csBW.avg) + "，" + p1(wv - csBW.avg) + "）");
        lines.push("最强：" + st.courses[bwI].name + " " + f1(bv) + " 分（课程均分 " + f1(csBB.avg) + "，" + p1(bv - csBB.avg) + "）");
      }
      fu = [st.students[idx].name + "挂了几科", st.students[idx].name + "排第几"];
    } else if (idx >= 0) {
      intent = "profile";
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
      fu = ["预测" + stu.name + "下次考多少分", stu.name + "排第几", stu.name + "的GPA", stu.name + "挂了几科"];
    } else if (has("谁", "哪些", "名单") && has("不及格")) {
      intent = "fail-list";
      if (role === ROLE_STUDENT) {
        lines.push("学生身份仅可查看本人信息，不显示其他同学的不及格名单。");
      } else {
        var ckF = classInQuestion(st, q);
        lines.push(en + (ckF ? "「" + ckF + "」" : "") + "不及格名单：");
        var n = 0;
        for (i = 0; i < st.students.length; i++) {
          if (ckF && clsKey(st.students[i].cls) !== ckF) continue;
          for (j = 0; j < st.courses.length; j++) {
            var s2 = getScore(st, st.students[i].id, st.courses[j].id, e);
            if (s2 >= 0 && s2 < PASS) {
              lines.push(st.students[i].id + " " + st.students[i].name + "  " + st.courses[j].name + " " + f1(s2));
              n++;
            }
          }
        }
        if (n === 0) lines.push("无");
        lines.push("共 " + n + " 人次。");
      }
      fu = ["谁需要补考", "不及格多少人", "哪门课挂科最多"];
    } else if (has("缺考")) {
      intent = "absent";
      var abAll = countExamState(st, e, ST_ABSENT), unAll = countExamState(st, e, ST_NONE);
      var whoWords = has("谁", "哪些", "名单", "名字");
      if (role === ROLE_STUDENT && whoWords) {
        lines.push("学生身份仅可查看本人信息，不显示其他同学的缺考名单。");
      } else if (role === ROLE_TEACHER && whoWords) {
        lines.push(en + "缺考名单：");
        var abN = 0;
        for (i = 0; i < st.students.length; i++)
          for (j = 0; j < st.courses.length; j++)
            if (scoreState(st, st.students[i].id, st.courses[j].id, e) === ST_ABSENT) {
              lines.push(st.students[i].id + " " + st.students[i].name + "  " + st.courses[j].name);
              abN++;
            }
        if (abN === 0) lines.push("无");
        lines.push("共 " + abN + " 条缺考记录；缺考不计入均分与及格率，但会让学生失去该场排名资格。");
      } else {
        lines.push(en + "：缺考 " + abAll + " 条，未录入 " + unAll + " 条。缺考不计入均分与及格率。");
      }
      fu = ["谁需要补考", "全班及格率多少"];
    } else if (has("各班", "班级") && has("对比", "比较", "均分", "平均", "情况", "怎么样", "排名", "最好", "最强", "最差", "哪个")) {
      intent = "class-compare";
      var clsRows = classStats(st, e);
      if (!clsRows.length) {
        lines.push("暂无学生，无法做班级对比。");
      } else {
        lines.push(en + "各班加权均分对比：");
        for (i = 0; i < clsRows.length; i++)
          lines.push("- " + clsRows[i].cls + "：" + clsRows[i].cnt + " 人，均分 " +
            (clsRows[i].validCnt ? f2(clsRows[i].avg) : "暂无有效成绩"));
        var bestCls = null;
        for (i = 0; i < clsRows.length; i++)
          if (clsRows[i].validCnt > 0 && (!bestCls || clsRows[i].avg > bestCls.avg)) bestCls = clsRows[i];
        if (bestCls) lines.push("均分最高：" + bestCls.cls + "（" + f2(bestCls.avg) + "）。");
      }
      fu = [(clsRows.length ? clsRows[0].cls : "某班级") + "怎么样", "全班及格率多少"];
    } else if (classInQuestion(st, q)) {
      intent = "class-single";
      var ck = classInQuestion(st, q), cRows = classStats(st, e), cRow = null, cPos = 0;
      for (i = 0; i < cRows.length; i++) if (cRows[i].cls === ck) { cRow = cRows[i]; cPos = i; }
      if (!cRow) {
        lines.push("没有找到班级「" + ck + "」的数据。");
      } else {
        lines.push("【班级】" + ck + " · " + en + "（" + ed + "）");
        lines.push("人数 " + cRow.cnt + " 人，有有效成绩 " + cRow.validCnt + " 人，加权均分 " + (cRow.validCnt ? f2(cRow.avg) : "暂无有效成绩") + "。");
        var ckSc = 0, ckPass = 0, ckFail = 0;
        for (i = 0; i < st.students.length; i++) {
          if (clsKey(st.students[i].cls) !== ck) continue;
          for (j = 0; j < st.courses.length; j++) {
            var scK = getScore(st, st.students[i].id, st.courses[j].id, e);
            if (scK < 0) continue;
            ckSc++; if (scK >= PASS) ckPass++; else ckFail++;
          }
        }
        if (ckSc) lines.push("单科有效成绩 " + ckSc + " 条，及格率 " + f1(ckPass * 100 / ckSc) + "%，不及格 " + ckFail + " 人次。");
        else lines.push("本场还没有单科有效成绩。");
        if (cRows.length > 1) lines.push("在 " + cRows.length + " 个班级中，加权均分排第 " + (cPos + 1) + "。");
        if (role === ROLE_TEACHER && cRow.validCnt > 0) {
          var ckBest = -1, ckWorst = -1, ckBv = -1, ckWv = 101;
          for (i = 0; i < st.students.length; i++) {
            if (clsKey(st.students[i].cls) !== ck || countValid(st, st.students[i].id, e) === 0) continue;
            var wK = weighted(st, st.students[i].id, e);
            if (wK > ckBv) { ckBv = wK; ckBest = i; }
            if (wK < ckWv) { ckWv = wK; ckWorst = i; }
          }
          if (ckBest >= 0) lines.push("班内最高：" + st.students[ckBest].name + " " + f2(ckBv) + "；最低：" + st.students[ckWorst].name + " " + f2(ckWv) + "。");
        }
      }
      fu = ["各班级均分对比", "全班及格率多少"];
    } else if (has("进步", "退步", "提升", "下滑") && has("最大", "最快", "最明显", "谁", "哪些", "榜")) {
      intent = "improve";
      var imp = [], need0 = st.exams[0].name, need2 = st.exams[2].name;
      for (i = 0; i < st.students.length; i++) {
        var impSid = st.students[i].id;
        if (countValid(st, impSid, 0) > 0 && countValid(st, impSid, 2) > 0)
          imp.push({ i: i, d: weighted(st, impSid, 2) - weighted(st, impSid, 0) });
      }
      if (role === ROLE_STUDENT) {
        lines.push("学生身份仅可查看本人信息，不显示其他同学的进步/退步排名。");
      } else if (!imp.length) {
        lines.push("还没有同时具备" + need0 + "与" + need2 + "有效成绩的学生，算不出进步榜。");
      } else {
        imp.sort(function (a, b) { return b.d - a.d || a.i - b.i; });
        var upN = Math.min(3, imp.length), parts2 = [];
        lines.push("以" + need0 + "→" + need2 + "加权均分变化计（仅统计两场均有效的学生，共 " + imp.length + " 人）：");
        lines.push("进步最大：" + st.students[imp[0].i].name + "（" + st.students[imp[0].i].id + "），" +
          f2(weighted(st, st.students[imp[0].i].id, 0)) + " → " + f2(weighted(st, st.students[imp[0].i].id, 2)) +
          "，" + p2(imp[0].d) + " 分。");
        if (imp.length > 1) {
          var dn = imp[imp.length - 1];
          lines.push("退步最大：" + st.students[dn.i].name + "（" + st.students[dn.i].id + "），" +
            f2(weighted(st, st.students[dn.i].id, 0)) + " → " + f2(weighted(st, st.students[dn.i].id, 2)) +
            "，" + p2(dn.d) + " 分。");
        }
        for (i = 0; i < upN; i++) parts2.push(st.students[imp[i].i].name + " " + p2(imp[i].d));
        lines.push("进步前三：" + parts2.join("、") + "。");
      }
      fu = ["谁需要补考", "预测" + sampleName() + "下次考多少分"];
    } else if (/前\s*(\d+|[一二两三四五六七八九十]+)\s*名?/.test(q) && !has("预测", "下次")) {
      intent = "topn";
      var mN = q.match(/前\s*(\d+|[一二两三四五六七八九十]+)\s*名?/);
      var wantN = cnNum(mN[1]);
      if (!(wantN > 0)) wantN = 10;
      if (role === ROLE_STUDENT) {
        if (selfIdx < 0) lines.push("请先绑定本人学号。");
        else if (countValid(st, st.students[selfIdx].id, e) === 0) lines.push("你的" + en + "没有有效成绩，暂无排名。");
        else if (!rankReady(st, st.students[selfIdx].id, e)) lines.push("你的" + en + "未排名（需所有科目都有有效成绩）。");
        else {
          var rkS = buildRank(st, e);
          lines.push("学生身份不显示其他同学的名次；你的" + en + "年级第 " + rkS.rankv[selfIdx] + "（共 " + st.students.length + " 人），加权均分 " + f2(weighted(st, st.students[selfIdx].id, e)) + "。");
        }
      } else {
        var rkN = buildRank(st, e);
        if (!rkN.nok) lines.push(en + "还没有可排名的学生（需所有科目都有有效成绩），暂无榜单。");
        else {
          var showN = Math.min(wantN, rkN.nok, 50);
          lines.push(en + "前 " + showN + " 名（按加权均分，同分同名次）：");
          for (i = 0; i < showN; i++) {
            var siN = rkN.order[i];
            lines.push(rkN.rankv[siN] + ". " + st.students[siN].name + "（" + st.students[siN].id + "）" + f2(weighted(st, st.students[siN].id, e)) + " 分");
          }
          if (rkN.nok > showN) lines.push("共 " + rkN.nok + " 人参评，其余略。");
        }
      }
      fu = ["谁第一", "全班及格率多少"];
    } else if (has("建议", "预警", "补考", "重点关注", "风险")) {
      intent = "advice";
      if (role === ROLE_STUDENT) {
        if (selfIdx < 0) lines.push("请先绑定本人学号，才能给出个人建议。");
        else {
          var myF = 0, myList = [];
          for (i = 0; i < st.courses.length; i++) {
            var mySc = getScore(st, st.students[selfIdx].id, st.courses[i].id, e);
            if (mySc >= 0 && mySc < PASS) { myF++; myList.push(st.courses[i].name + " " + f1(mySc)); }
          }
          lines.push(myF ? "你的" + en + "有 " + myF + " 门不及格（" + myList.join("、") + "），建议尽快复习并联系任课教师。"
            : "你的" + en + "没有不及格科目，保持当前节奏即可。");
        }
      } else {
        var fs = failSummary(st, e);
        if (!fs.total) lines.push(en + "没有不及格记录，暂无补考预警。");
        else {
          lines.push(en + "共有 " + fs.total + " 人次不及格，涉及 " + fs.students.length + " 名学生、" + fs.courses.length + " 门课程：");
          for (i = 0; i < fs.courses.length; i++)
            lines.push("- " + fs.courses[i].name + "：" + fs.courses[i].cnt + " 人次不及格");
          var risky = fs.students.slice(0, 3), rparts = [];
          for (i = 0; i < risky.length; i++) rparts.push(risky[i].name + "（" + risky[i].cnt + " 门）");
          lines.push("重点关注：" + rparts.join("、") + (fs.students.length > 3 ? " 等" : "") + "。");
          lines.push("建议：按课程统计安排集中辅导，并优先跟踪不及格门数 ≥ 2 的学生。");
        }
      }
      fu = ["谁不及格", "哪门课挂科最多"];
    } else if (ci < 0 && has("挂科", "不及格") && has("最多", "最严重") && has("哪门", "哪科", "什么课", "哪一门", "课程")) {
      intent = "course-fail";
      var fsM = failSummary(st, e);
      if (!fsM.courses.length) lines.push(en + "没有不及格记录。");
      else {
        lines.push(en + "不及格最多的是《" + fsM.courses[0].name + "》，共 " + fsM.courses[0].cnt + " 人次不及格。");
        if (fsM.courses.length > 1) {
          var mParts = [];
          for (i = 1; i < Math.min(3, fsM.courses.length); i++) mParts.push(fsM.courses[i].name + " " + fsM.courses[i].cnt + " 人次");
          lines.push("其次：" + mParts.join("、") + "。");
        }
        lines.push("可到「不及格预警」页按课程筛选查看具体名单。");
      }
      fu = ["谁不及格", "谁需要补考"];
    } else if (ci < 0 && (has("最简单", "最容易") || (has("哪门", "哪科", "什么课") && has("最好", "最强", "均分最高", "平均分最高")))) {
      intent = "course-easy";
      var easyI = -1, easyAvg = -1;
      for (i = 0; i < st.courses.length; i++) {
        var csE = statCourse(st, i, e);
        if (csE.cnt > 0 && csE.avg > easyAvg) { easyAvg = csE.avg; easyI = i; }
      }
      if (easyI < 0) lines.push("这一场没有有效成绩，算不出来。");
      else {
        var csE2 = statCourse(st, easyI, e);
        lines.push(en + "均分最高（最容易）的是《" + st.courses[easyI].name + "》，" + f2(easyAvg) + " 分（及格率 " + f1(csE2.passrate) + "%）。");
      }
      fu = ["哪门课最难", "哪门课挂科最多"];
    } else if (has("不及格")) {
      intent = "fail-count";
      var fs0 = failSummary(st, e);
      if (!fs0.total) lines.push(en + "没有不及格记录。");
      else lines.push(en + "共有 " + fs0.total + " 人次不及格，涉及 " + fs0.students.length + " 名学生、" +
        fs0.courses.length + " 门课程；可问「谁不及格」查看名单，或问「谁需要补考」获取建议。");
      fu = ["谁不及格", "谁需要补考"];
    } else if (ci >= 0) {
      intent = "course";
      var qci = ci, qcs = statCourse(st, qci, e), qcrs = st.courses[qci];
      if (qcs.cnt === 0) {
        var qab = countCourseState(st, qci, e, ST_ABSENT), qun = countCourseState(st, qci, e, ST_NONE);
        lines.push("《" + qcrs.name + "》在" + en + (qab === 0
          ? "还没有成绩记录（未录入 " + qun + " 条）。"
          : "没有有效成绩（缺考 " + qab + " 条，未录入 " + qun + " 条）。"));
      } else {
        lines.push("《" + qcrs.name + "》" + en + "：参评 " + qcs.cnt + " 人，均分 " + f2(qcs.avg) +
          "，中位数 " + f1(qcs.median) + "，及格率 " + f1(qcs.passrate) + "%，优秀率 " + f1(qcs.excellentrate) +
          "%，最高 " + f1(qcs.max) + "，最低 " + f1(qcs.min) + "，不及格 " + qcs.fail + " 人。");
        if (role === ROLE_TEACHER) {
          var qt = courseTop(st, qci, e, 3), qparts = [];
          for (i = 0; i < qt.length; i++) qparts.push(st.students[qt[i].sidx].name + " " + f1(qt[i].sc));
          if (qparts.length) lines.push("该科前三名：" + qparts.join("、") + "。");
        }
        if (has("分布", "分数段")) {
          var qDist = courseDistribution(st, qci, e);
          lines.push("分数段分布：");
          for (i = 0; i < 5; i++) lines.push("- " + DIST_NAMES[i] + "：" + qDist.segs[i] + " 人（" + f1(qDist.pcts[i]) + "%）");
        }
      }
      fu = [qcrs.name + "的分数段分布", "哪门课最难", "哪门课最简单"];
    } else if (has("分布", "分数段", "中位数", "标准差", "方差", "优秀率", "离散")) {
      intent = "dist";
      var stD = statExam(st, e);
      if (!stD.cnt) lines.push(en + "没有有效成绩，算不出分布与统计量。");
      else {
        lines.push(en + "全体有效成绩：参评 " + stD.cnt + " 条，均分 " + f2(stD.avg) + "，中位数 " + f1(stD.median) +
          "，标准差 " + f2(stD.stddev) + "，优秀率 " + f1(stD.excellentrate) + "%（≥90 共 " + stD.excellent + " 条）。");
        var segD = [0, 0, 0, 0, 0];
        for (i = 0; i < st.scores.length; i++) {
          var rD = st.scores[i];
          if (rD.exam !== e || rD.sc < 0) continue;
          if (rD.sc >= 90) segD[0]++; else if (rD.sc >= 80) segD[1]++; else if (rD.sc >= 70) segD[2]++; else if (rD.sc >= 60) segD[3]++; else segD[4]++;
        }
        lines.push("分数段分布：");
        for (i = 0; i < 5; i++) lines.push("- " + DIST_NAMES[i] + "：" + segD[i] + " 条（" + f1(segD[i] * 100 / stD.cnt) + "%）");
      }
      fu = ["全班及格率多少", "哪门课最难"];
    } else if (has("及格率", "平均", "均分")) {
      intent = "passrate";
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
      fu = ["全班优秀率多少", "分数段分布", "谁不及格"];
    } else if (has("哪门", "最难", "最差")) {
      intent = "course-hard";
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
      fu = ["哪门课最简单", "哪门课挂科最多"];
    } else if (has("最高", "最低", "垫底", "第一名", "最高分", "最低分", "谁第一", "谁是第一", "第一是谁", "榜首")) {
      intent = "extreme";
      if (role === ROLE_STUDENT) {
        if (selfIdx < 0) lines.push("请先绑定本人学号。");
        else {
          var myWt = countValid(st, st.students[selfIdx].id, e) > 0 ? weighted(st, st.students[selfIdx].id, e) : -1;
          lines.push(myWt < 0
            ? "你的" + en + "没有有效成绩。"
            : "学生身份不显示其他同学的个人成绩；你的" + en + "加权均分 " + f2(myWt) + "。");
        }
      } else {
        var rkE = buildRank(st, e), bestI = -1, lowI = -1;
        for (i = 0; i < rkE.nok; i++) {
          if (bestI < 0) bestI = rkE.order[i];
          lowI = rkE.order[i];
        }
        if (bestI < 0) {
          lines.push(en + "还没有可排名的学生（需所有科目都有有效成绩），暂无最高/最低。");
        } else {
          lines.push(en + "加权均分最高：" + st.students[bestI].name + "（" + st.students[bestI].id + "），" +
            f2(weighted(st, st.students[bestI].id, e)) + " 分。");
          if (rkE.nok > 1)
            lines.push("加权均分最低（已排名）：" + st.students[lowI].name + "（" + st.students[lowI].id + "），" +
              f2(weighted(st, st.students[lowI].id, e)) + " 分（参评 " + rkE.nok + " 人）。");
          var hiRec = null, loRec = null;
          for (i = 0; i < st.students.length; i++)
            for (j = 0; j < st.courses.length; j++) {
              var rs = getScore(st, st.students[i].id, st.courses[j].id, e);
              if (rs < 0) continue;
              if (!hiRec || rs > hiRec.sc) hiRec = { sidx: i, cidx: j, sc: rs };
              if (!loRec || rs < loRec.sc) loRec = { sidx: i, cidx: j, sc: rs };
            }
          if (hiRec) lines.push("单科最高：" + st.students[hiRec.sidx].name + " " + st.courses[hiRec.cidx].name +
            " " + f1(hiRec.sc) + " 分；单科最低：" + st.students[loRec.sidx].name + " " + st.courses[loRec.cidx].name +
            " " + f1(loRec.sc) + " 分。");
        }
      }
      fu = ["前10名", "全班及格率多少"];
    } else if (has("多少学生", "多少门", "几门课", "多少门课程", "数据概况", "数据规模", "多少人")) {
      intent = "overview";
      var clsSet = {}, clsN = 0;
      for (i = 0; i < st.students.length; i++) { var ckO = clsKey(st.students[i].cls); if (!clsSet[ckO]) { clsSet[ckO] = 1; clsN++; } }
      var stO = statExam(st, e), abO = countExamState(st, e, ST_ABSENT), unO = countExamState(st, e, ST_NONE);
      lines.push("当前数据：" + st.students.length + " 名学生（" + clsN + " 个班级）、" + st.courses.length + " 门课程（总学分 " + f1(creditTotal(st)) + "）、" + st.scores.length + " 条成绩记录。");
      lines.push("三场考试：" + st.exams[0].name + "（" + st.exams[0].date + "）、" + st.exams[1].name + "（" + st.exams[1].date + "）、" + st.exams[2].name + "（" + st.exams[2].date + "）；当前查看 " + en + "。");
      lines.push(en + "：有效 " + stO.cnt + " 条，缺考 " + abO + " 条，未录入 " + unO + " 条" +
        (has("及格") ? "；及格 " + (stO.cnt - stO.fail) + " 人次（及格率 " + f1(stO.passrate) + "%）" : "") + "。");
      fu = ["全班及格率多少", "谁不及格"];
    } else {
      intent = "fallback";
      var nmF = sampleName();
      lines.push("这台机器离线运行，我只会按规则回答成绩、排名、统计、预警、趋势这几类问题，不会自由聊天。");
      var hintF = [];
      if (has("排名", "名次", "第几")) hintF.push("「" + nmF + "排第几」或「前10名」");
      if (has("预测", "趋势", "下次")) hintF.push("「预测" + nmF + "下次考多少分」");
      if (has("课")) hintF.push("「" + (st.courses.length ? st.courses[0].name : "某门课") + "怎么样」「哪门课最难」「哪门课最简单」");
      if (has("班")) hintF.push("「各班级均分对比」");
      if (has("及格", "挂")) hintF.push("「谁不及格」「谁需要补考」");
      if (role === ROLE_STUDENT) lines.push("可以问：我的成绩 / 我的排名 / 我的GPA / 我的趋势 / 我的补考建议 / 全班及格率 / 哪门课最难。");
      else lines.push("可以问：" + nmF + "考得怎么样 / 排第几 / 预测趋势、谁不及格、谁缺考、全班及格率、哪门课最难、各班级对比、进步最大的是谁、某门课情况、补考建议。");
      if (hintF.length) lines.push("试试这样问：" + hintF.join("；") + "。");
      lines.push("输入「帮助」查看全部问法。");
      fu = ["帮助", "全班及格率多少", "谁不及格"];
    }
    return { lines: lines, exam: e, studentIdx: idx, courseIdx: ci, intent: intent, followUps: fu };
  }  /* ---------- 报表导出（移植 page_export 的三种文件格式） ---------- */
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
  function saveExamsCsv(st) {
    var out = "exam,name,date\n";
    for (var i = 0; i < MAX_EXAMS; i++) out += i + "," + st.exams[i].name + "," + st.exams[i].date + "\n";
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

  /* ======================================================================
   * v0.0.2 新增：分析辅助（纯函数，均不改动状态）
   * ====================================================================== */
  var DIST_NAMES = ["90-100 优秀", "80-89 良好", "70-79 中等", "60-69 及格", "0-59 不及格"];

  function clsKey(s) { return s || "（未填班级）"; }

  /* 班级对比：avg 为「有有效成绩学生的加权均分均值」，与 v0.0.1 总览口径一致 */
  function classStats(st, exam) {
    var order = [], map = {}, sidCls = {}, i;
    for (i = 0; i < st.students.length; i++) {
      var s = st.students[i], key = clsKey(s.cls);
      sidCls[s.id] = key;
      if (!map[key]) { map[key] = { cls: key, cnt: 0, validCnt: 0, sum: 0, minSc: 101, maxSc: -1, scoreCnt: 0, scoreSum: 0, avg: 0, scoreAvg: 0 }; order.push(key); }
      var c = map[key];
      c.cnt++;
      if (countValid(st, s.id, exam) > 0) { c.validCnt++; c.sum += weighted(st, s.id, exam); }
    }
    for (i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam !== exam || r.sc < 0) continue;
      var c2 = map[sidCls[r.sid]];
      if (!c2) continue;
      c2.scoreCnt++; c2.scoreSum += r.sc;
      if (r.sc < c2.minSc) c2.minSc = r.sc;
      if (r.sc > c2.maxSc) c2.maxSc = r.sc;
    }
    return order.map(function (k) {
      var c = map[k];
      c.avg = c.validCnt ? c.sum / c.validCnt : 0;
      c.scoreAvg = c.scoreCnt ? c.scoreSum / c.scoreCnt : 0;
      return c;
    }).sort(function (a, b) { return b.avg - a.avg || (a.cls < b.cls ? -1 : a.cls > b.cls ? 1 : 0); });
  }

  function courseDistribution(st, cidx, exam) {
    var segs = [0, 0, 0, 0, 0], total = 0, cid = st.courses[cidx].id, i;
    for (i = 0; i < st.scores.length; i++) {
      var r = st.scores[i];
      if (r.exam !== exam || r.cid !== cid || r.sc < 0) continue;
      total++;
      if (r.sc >= 90) segs[0]++;
      else if (r.sc >= 80) segs[1]++;
      else if (r.sc >= 70) segs[2]++;
      else if (r.sc >= 60) segs[3]++;
      else segs[4]++;
    }
    return {
      total: total, segs: segs, names: DIST_NAMES.slice(),
      pcts: segs.map(function (n) { return total ? n * 100 / total : 0; })
    };
  }

  /* 课程前 n 名（含边界并列；同分按学生表顺序） */
  function courseTop(st, cidx, exam, n) {
    var cid = st.courses[cidx].id, arr = [], i;
    for (i = 0; i < st.students.length; i++) {
      var sc = getScore(st, st.students[i].id, cid, exam);
      if (sc >= 0) arr.push({ sidx: i, sc: sc });
    }
    arr.sort(function (a, b) { return b.sc - a.sc || a.sidx - b.sidx; });
    if (n <= 0 || !arr.length) return [];
    if (n > arr.length) n = arr.length;
    var out = arr.slice(0, n), last = out[out.length - 1].sc;
    while (n < arr.length && arr[n].sc === last) { out.push(arr[n]); n++; }
    return out;
  }

  /* 课程后 n 名（含边界并列），用于「需关注」名单 */
  function courseBottom(st, cidx, exam, n) {
    var cid = st.courses[cidx].id, arr = [], i;
    for (i = 0; i < st.students.length; i++) {
      var sc = getScore(st, st.students[i].id, cid, exam);
      if (sc >= 0) arr.push({ sidx: i, sc: sc });
    }
    arr.sort(function (a, b) { return a.sc - b.sc || a.sidx - b.sidx; });
    if (n <= 0 || !arr.length) return [];
    if (n > arr.length) n = arr.length;
    var out = arr.slice(0, n), last = out[out.length - 1].sc;
    while (n < arr.length && arr[n].sc === last) { out.push(arr[n]); n++; }
    return out;
  }

  /* 不及格汇总：按学生 / 课程 / 班级三个维度聚合 */
  function failSummary(st, exam) {
    var rows = [], byStu = {}, byCrs = {}, byCls = {}, i, j;
    for (i = 0; i < st.students.length; i++) {
      var s = st.students[i], ck = clsKey(s.cls);
      for (j = 0; j < st.courses.length; j++) {
        var sc = getScore(st, s.id, st.courses[j].id, exam);
        if (sc < 0 || sc >= PASS) continue;
        rows.push({ sidx: i, cidx: j, sc: sc });
        if (!byStu[i]) byStu[i] = { sidx: i, id: s.id, name: s.name, cls: s.cls, cnt: 0, min: 101, sum: 0, courses: [] };
        var bs = byStu[i];
        bs.cnt++; bs.sum += sc; if (sc < bs.min) bs.min = sc;
        bs.courses.push({ cid: st.courses[j].id, name: st.courses[j].name, sc: sc });
        if (!byCrs[j]) byCrs[j] = { cidx: j, id: st.courses[j].id, name: st.courses[j].name, cnt: 0 };
        byCrs[j].cnt++;
        if (!byCls[ck]) byCls[ck] = { cls: ck, cnt: 0, students: {} };
        byCls[ck].cnt++; byCls[ck].students[i] = 1;
      }
    }
    var students = Object.keys(byStu).map(function (k) { return byStu[k]; });
    students.sort(function (a, b) { return b.cnt - a.cnt || a.min - b.min || a.sidx - b.sidx; });
    var courses = Object.keys(byCrs).map(function (k) { return byCrs[k]; });
    courses.sort(function (a, b) { return b.cnt - a.cnt || a.cidx - b.cidx; });
    var classes = Object.keys(byCls).map(function (k) {
      var c = byCls[k];
      return { cls: c.cls, cnt: c.cnt, stuCnt: Object.keys(c.students).length };
    });
    classes.sort(function (a, b) { return b.cnt - a.cnt || (a.cls < b.cls ? -1 : 1); });
    return { total: rows.length, rows: rows, students: students, courses: courses, classes: classes };
  }

  /* 从自然语言问题里识别课程：完整课程名 / 课号 / 唯一前缀（如「高数」不行，「高等」「C语言」可以） */
  function courseInQuestion(st, q) {
    q = String(q == null ? "" : q);
    var i, k, best = -1, bestLen = 0, len;
    for (i = 0; i < st.courses.length; i++) {
      var id = st.courses[i].id;
      if (id && q.indexOf(id) >= 0) return i;
    }
    for (i = 0; i < st.courses.length; i++) {
      var nm = st.courses[i].name || "";
      if (nm && q.indexOf(nm) >= 0 && nm.length > bestLen) { best = i; bestLen = nm.length; }
    }
    if (best >= 0) return best;
    for (len = 4; len >= 2; len--) {
      for (i = 0; i < st.courses.length; i++) {
        var nm2 = st.courses[i].name || "";
        if (nm2.length < len) continue;
        var pre = nm2.slice(0, len);
        if (q.indexOf(pre) < 0) continue;
        var uniq = true;
        for (k = 0; k < st.courses.length; k++)
          if (k !== i && (st.courses[k].name || "").slice(0, len) === pre) { uniq = false; break; }
        if (uniq && len > bestLen) { best = i; bestLen = len; }
      }
    }
    return best;
  }

  /* ======================================================================
   * v0.0.2 新增：导入（自动识别编码 + 事务式校验 + 逐行报告）
   * ====================================================================== */
  function decodeCsvBytes(input) {
    if (typeof input === "string") return input.replace(/^\uFEFF/, "");
    var bytes;
    if (input && typeof input === "object" && typeof input.byteLength === "number") {
      if (typeof input.byteOffset === "number" && input.buffer) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      else bytes = new Uint8Array(input);
    } else bytes = new Uint8Array(input || []);
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) bytes = bytes.subarray(3);
    if (typeof TextDecoder === "undefined") {
      var s = "";
      for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return s;
    }
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { /* 非 UTF-8，继续尝试 GBK */ }
    try { return new TextDecoder("gb18030").decode(bytes); } catch (e2) { /* 环境不支持 GB18030 */ }
    return new TextDecoder("utf-8").decode(bytes);
  }

  function _skip(rep, line, reason, raw) {
    rep.skippedCount++;
    if (rep.skipped.length < 120) rep.skipped.push({ line: line, reason: reason, raw: String(raw == null ? "" : raw).slice(0, 48) });
  }

  /* 只读：解析并校验，不改动 st。返回 { tables, report, errors, notes } */
  function buildImport(st, files) {
    files = files || {};
    var result = { tables: {}, report: [], errors: [], notes: [] };
    var nextStudents = st.students, nextCourses = st.courses, nextExams = st.exams, nextScores = st.scores;

    if (files.students != null) {
      var repS = { key: "students", label: "学生表 students.csv", read: 0, accepted: 0, skippedCount: 0, skipped: [], fatal: "" };
      var listS = [], seenS = {};
      csvRows(files.students).forEach(function (r) {
        repS.read++;
        var f = r.f;
        if (f.length < 6 || !f[0] || !f[1]) { _skip(repS, r.line, f.length < 6 ? "列数不足 6 列" : "学号或姓名为空", r.f.join(",")); return; }
        if (seenS[f[0]]) { _skip(repS, r.line, "学号重复：" + f[0], r.f.join(",")); return; }
        if (listS.length >= MAX_STUDENTS) { _skip(repS, r.line, "超过学生上限 " + MAX_STUDENTS, f[0]); return; }
        seenS[f[0]] = 1;
        listS.push({ id: f[0], name: f[1], sex: f[2] || "", major: f[3] || "", cls: f[4] || "",
          year: /^[0-9]+$/.test(f[5]) ? +f[5] : 0 });
        repS.accepted++;
      });
      if (repS.accepted === 0) {
        repS.fatal = repS.read === 0 ? "文件中没有数据行" : "没有可用的学生行";
        result.errors.push("学生表：" + repS.fatal + "，已保留原学生数据");
      } else { nextStudents = listS; result.tables.students = listS; }
      result.report.push(repS);
    }

    if (files.courses != null) {
      var repC = { key: "courses", label: "课程表 courses.csv", read: 0, accepted: 0, skippedCount: 0, skipped: [], fatal: "" };
      var listC = [], seenC = {};
      csvRows(files.courses).forEach(function (r) {
        repC.read++;
        var f = r.f;
        if (f.length < 4 || !f[0] || !f[1]) { _skip(repC, r.line, f.length < 4 ? "列数不足 4 列" : "课号或课程名为空", r.f.join(",")); return; }
        if (seenC[f[0]]) { _skip(repC, r.line, "课号重复：" + f[0], r.f.join(",")); return; }
        if (listC.length >= MAX_COURSES) { _skip(repC, r.line, "超过课程上限 " + MAX_COURSES, f[0]); return; }
        seenC[f[0]] = 1;
        listC.push({ id: f[0], name: f[1], credit: /^[0-9]+(\.[0-9]+)?$/.test(f[2]) ? +f[2] : 0, teacher: f[3] || "" });
        repC.accepted++;
      });
      if (repC.accepted === 0) {
        repC.fatal = repC.read === 0 ? "文件中没有数据行" : "没有可用的课程行";
        result.errors.push("课程表：" + repC.fatal + "，已保留原课程数据");
      } else { nextCourses = listC; result.tables.courses = listC; }
      result.report.push(repC);
    }

    if (files.scores != null) {
      var repSc = { key: "scores", label: "成绩表 scores.csv", read: 0, accepted: 0, skippedCount: 0, skipped: [], fatal: "" };
      var listSc = [], seenSc = {}, sidSet = {}, cidSet = {}, k;
      for (k = 0; k < nextStudents.length; k++) sidSet[nextStudents[k].id] = 1;
      for (k = 0; k < nextCourses.length; k++) cidSet[nextCourses[k].id] = 1;
      csvRows(files.scores).forEach(function (r) {
        repSc.read++;
        var f = r.f;
        if (f.length < 4 || !f[0] || !f[1]) { _skip(repSc, r.line, f.length < 4 ? "列数不足 4 列" : "学号或课号为空", r.f.join(",")); return; }
        if (!/^[0-9]+$/.test(f[2])) { _skip(repSc, r.line, "考试编号非法：" + f[2], r.f.join(",")); return; }
        var ex = +f[2];
        if (ex < 0 || ex >= MAX_EXAMS) { _skip(repSc, r.line, "考试编号越界（应为 0-" + (MAX_EXAMS - 1) + "）：" + f[2], r.f.join(",")); return; }
        if (!sidSet[f[0]]) { _skip(repSc, r.line, "学号不存在：" + f[0], r.f.join(",")); return; }
        if (!cidSet[f[1]]) { _skip(repSc, r.line, "课号不存在：" + f[1], r.f.join(",")); return; }
        var pr = parseScore(f[3]);
        if (pr.state === "none") { _skip(repSc, r.line, "分数为空", r.f.join(",")); return; }
        if (pr.state === "invalid") { _skip(repSc, r.line, "分数非法：" + f[3], r.f.join(",")); return; }
        var key = f[0] + "\u0001" + f[1] + "\u0001" + ex;
        if (seenSc[key]) { _skip(repSc, r.line, "重复记录（同一学生、课程、考试）", r.f.join(",")); return; }
        if (listSc.length >= MAX_SCORES) { _skip(repSc, r.line, "超过成绩条数上限 " + MAX_SCORES, r.f.join(",")); return; }
        seenSc[key] = 1;
        listSc.push({ sid: f[0], cid: f[1], exam: ex, sc: pr.value });
        repSc.accepted++;
      });
      if (repSc.accepted === 0) {
        repSc.fatal = repSc.read === 0 ? "文件中没有数据行" : "没有可用的成绩行";
        result.errors.push("成绩表：" + repSc.fatal + "，已保留原成绩数据");
      } else { nextScores = listSc; result.tables.scores = listSc; }
      result.report.push(repSc);
    }

    if (files.exams != null) {
      var repE = { key: "exams", label: "考试表 exams.csv", read: 0, accepted: 0, skippedCount: 0, skipped: [], fatal: "" };
      var exCopy = nextExams.map(function (x) { return { name: x.name, date: x.date }; });
      csvRows(files.exams).forEach(function (r) {
        repE.read++;
        var f = r.f;
        if (f.length < 3 || !/^[0-9]+$/.test(f[0])) { _skip(repE, r.line, "列数不足 3 列或场次编号非法", r.f.join(",")); return; }
        var ex = +f[0];
        if (ex < 0 || ex >= MAX_EXAMS) { _skip(repE, r.line, "场次编号越界（应为 0-" + (MAX_EXAMS - 1) + "）", r.f.join(",")); return; }
        if (!f[1]) { _skip(repE, r.line, "考试名称为空", r.f.join(",")); return; }
        if (!dateIsValid(f[2])) { _skip(repE, r.line, "考期格式非法（应为 YYYY-MM-DD 且日期真实存在）：" + f[2], r.f.join(",")); return; }
        exCopy[ex] = { name: f[1], date: f[2] };
        repE.accepted++;
      });
      if (repE.accepted === 0) {
        repE.fatal = repE.read === 0 ? "文件中没有数据行" : "没有可用的考试行";
        result.errors.push("考试表：" + repE.fatal + "，已保留原考试数据");
      } else { nextExams = exCopy; result.tables.exams = exCopy; }
      result.report.push(repE);
    }
    return result;
  }

  /* 事务式导入：只应用校验通过的表；若替换了学生/课程表而未同时导入成绩表，自动清理孤立成绩 */
  function runImport(st, files) {
    var built = buildImport(st, files);
    var applied = [];
    if (built.tables.students) { st.students = built.tables.students; applied.push("students"); }
    if (built.tables.courses) { st.courses = built.tables.courses; applied.push("courses"); }
    if (built.tables.exams) { st.exams = built.tables.exams; applied.push("exams"); }
    if (built.tables.scores) { st.scores = built.tables.scores; applied.push("scores"); }
    if (built.tables.students || built.tables.courses) {
      var sidSet = {}, cidSet = {}, i, before = built.tables.scores ? 0 : st.scores.length;
      for (i = 0; i < st.students.length; i++) sidSet[st.students[i].id] = 1;
      for (i = 0; i < st.courses.length; i++) cidSet[st.courses[i].id] = 1;
      if (before > 0) {
        st.scores = st.scores.filter(function (r) { return sidSet[r.sid] && cidSet[r.cid]; });
        if (st.scores.length !== before)
          built.notes.push("因学生表/课程表被替换，已自动移除 " + (before - st.scores.length) + " 条不再对应任何学生或课程的成绩");
      }
    }
    built.applied = applied;
    if (applied.length) st.dirty = true;
    return built;
  }

  /* ======================================================================
   * v0.0.2 新增：JSON 备份 / 数据体检 / 自动修复
   * ====================================================================== */
  function exportBackup(st) {
    return JSON.stringify({
      app: "GradeSystemLite-Web", version: "0.0.2", exportedAt: new Date().toISOString(), curexam: st.curexam,
      exams: st.exams.map(function (x) { return { name: x.name, date: x.date }; }),
      courses: st.courses.map(function (x) { return { id: x.id, name: x.name, credit: x.credit, teacher: x.teacher || "" }; }),
      students: st.students.map(function (x) { return { id: x.id, name: x.name, sex: x.sex || "", major: x.major || "", cls: x.cls || "", year: x.year }; }),
      scores: st.scores.map(function (x) { return { sid: x.sid, cid: x.cid, exam: x.exam, sc: x.sc }; })
    });
  }

  function parseBackup(text) {
    var out = { ok: false, error: "", data: null, notes: [] };
    var d;
    try { d = JSON.parse(String(text == null ? "" : text).replace(/^\uFEFF/, "")); }
    catch (e) { out.error = "不是合法的 JSON 文本：" + e.message; return out; }
    if (!d || typeof d !== "object") { out.error = "备份文件内容为空或格式不正确"; return out; }
    if (!Array.isArray(d.students) || !Array.isArray(d.courses) || !Array.isArray(d.scores) || !Array.isArray(d.exams)) {
      out.error = "备份文件缺少 students / courses / exams / scores 字段"; return out;
    }
    var students = [], sseen = {}, dropStu = 0;
    d.students.forEach(function (s) {
      if (!s || s.id == null || s.name == null) { dropStu++; return; }
      var id = cleanText(String(s.id)), name = cleanText(String(s.name));
      if (!id || !name || !textIsValid(id) || !textIsValid(name) || id.length > 32 || name.length > 64) { dropStu++; return; }
      if (sseen[id]) { dropStu++; return; }
      if (students.length >= MAX_STUDENTS) { dropStu++; return; }
      sseen[id] = 1;
      var yr = Number(s.year);
      students.push({ id: id, name: name, sex: s.sex == null ? "" : String(s.sex), major: s.major == null ? "" : String(s.major),
        cls: s.cls == null ? "" : String(s.cls), year: (Number.isInteger(yr) && yr >= 1900 && yr <= 2999) ? yr : 0 });
    });
    if (dropStu) out.notes.push("学生表：忽略 " + dropStu + " 条缺失、重复或非法的记录");

    var courses = [], cseen = {}, dropCrs = 0;
    d.courses.forEach(function (c) {
      if (!c || c.id == null || c.name == null) { dropCrs++; return; }
      var id = cleanText(String(c.id)), name = cleanText(String(c.name));
      if (!id || !name || !textIsValid(id) || !textIsValid(name) || id.length > 32 || name.length > 64) { dropCrs++; return; }
      if (cseen[id]) { dropCrs++; return; }
      if (courses.length >= MAX_COURSES) { dropCrs++; return; }
      cseen[id] = 1;
      var cr = Number(c.credit);
      if (!(isFinite(cr) && cr > 0)) { dropCrs++; return; }
      courses.push({ id: id, name: name, credit: cr, teacher: c.teacher == null ? "" : String(c.teacher) });
    });
    if (dropCrs) out.notes.push("课程表：忽略 " + dropCrs + " 条缺失、重复或非法的记录");

    var exams = [], k;
    for (k = 0; k < MAX_EXAMS; k++) {
      var ex = d.exams[k];
      if (!ex || !ex.name || !dateIsValid(ex.date)) {
        out.error = "考试表不完整或考期非法（需要 3 场，考期形如 2026-09-05）"; return out;
      }
      exams.push({ name: cleanText(String(ex.name)), date: ex.date });
    }

    var scores = [], scSeen = {}, dropSc = 0;
    d.scores.forEach(function (r) {
      if (!r || !sseen[r.sid] || !cseen[r.cid]) { dropSc++; return; }
      var ex2 = Number(r.exam);
      if (!(ex2 === 0 || ex2 === 1 || ex2 === 2)) { dropSc++; return; }
      var sc = Number(r.sc);
      if (!(sc === -1 || (sc >= 0 && sc <= 100))) { dropSc++; return; }
      var key = r.sid + "\u0001" + r.cid + "\u0001" + ex2;
      if (scSeen[key]) { dropSc++; return; }
      if (scores.length >= MAX_SCORES) { dropSc++; return; }
      scSeen[key] = 1;
      scores.push({ sid: r.sid, cid: r.cid, exam: ex2, sc: sc });
    });
    if (dropSc) out.notes.push("成绩表：忽略 " + dropSc + " 条孤立、重复或非法的记录");
    var ce = Number(d.curexam);
    out.data = {
      students: students, courses: courses, exams: exams, scores: scores,
      curexam: (ce === 0 || ce === 1 || ce === 2) ? ce : 1
    };
    out.ok = true;
    return out;
  }

  function isValidYear(y) {
    return Number.isInteger(y) && (y === 0 || (y >= 1900 && y <= 2999));
  }

  /* 只读：检查数据一致性，返回 { ok, issues:[{level, code, msg}] } */
  function auditData(st) {
    var issues = [], i, j;
    function add(level, code, msg) { issues.push({ level: level, code: code, msg: msg }); }
    var students = Array.isArray(st.students) ? st.students : [];
    var courses = Array.isArray(st.courses) ? st.courses : [];
    var scores = Array.isArray(st.scores) ? st.scores : [];
    var exams = Array.isArray(st.exams) ? st.exams : [];

    if (!students.length) add("warn", "students.empty", "暂无学生数据");
    if (students.length > MAX_STUDENTS) add("error", "students.limit", "学生数 " + students.length + " 超过上限 " + MAX_STUDENTS);
    var sSeen = {}, dupS = [], emptyId = 0, emptyName = 0, badYear = [];
    for (i = 0; i < students.length; i++) {
      var s = students[i] || {};
      if (!s.id) emptyId++; else if (sSeen[s.id]) dupS.push(s.id); else sSeen[s.id] = 1;
      if (!s.name) emptyName++;
      if (!isValidYear(Number(s.year))) badYear.push(s.name || s.id || "第 " + (i + 1) + " 行");
    }
    if (emptyId) add("error", "students.empty_id", "有 " + emptyId + " 名学生的学号为空");
    if (dupS.length) add("error", "students.dup_id", "学号重复：" + dupS.slice(0, 5).join("、") + (dupS.length > 5 ? " 等 " + dupS.length + " 个" : ""));
    if (emptyName) add("error", "students.empty_name", "有 " + emptyName + " 名学生姓名为空");
    if (badYear.length) add("warn", "students.bad_year", "入学年份异常（应为 1900-2999，或 0 表示未填）：" + badYear.slice(0, 5).join("、") + (badYear.length > 5 ? " 等" : ""));

    if (!courses.length) add("warn", "courses.empty", "暂无课程数据，排名与课程统计无法计算");
    if (courses.length > MAX_COURSES) add("error", "courses.limit", "课程数 " + courses.length + " 超过上限 " + MAX_COURSES);
    var cSeen = {}, cidSet = {}, dupC = [], cEmpty = 0, badCredit = [];
    for (i = 0; i < courses.length; i++) {
      var c = courses[i] || {};
      if (!c.id) cEmpty++; else { cidSet[c.id] = 1; if (cSeen[c.id]) dupC.push(c.id); else cSeen[c.id] = 1; }
      if (!c.name) cEmpty++;
      if (!(isFinite(Number(c.credit)) && Number(c.credit) > 0)) badCredit.push(c.name || c.id || "第 " + (i + 1) + " 行");
    }
    if (cEmpty) add("error", "courses.empty_field", "有 " + cEmpty + " 处课号或课程名为空");
    if (dupC.length) add("error", "courses.dup_id", "课号重复：" + dupC.join("、"));
    if (badCredit.length) add("warn", "courses.bad_credit", "学分不是正数：" + badCredit.slice(0, 5).join("、") + (badCredit.length > 5 ? " 等" : ""));

    if (exams.length !== MAX_EXAMS) add("error", "exams.length", "考试表应恰好有 " + MAX_EXAMS + " 场，当前 " + exams.length + " 场");
    for (i = 0; i < Math.min(exams.length, MAX_EXAMS); i++) {
      var ex = exams[i] || {};
      if (!ex.name) add("error", "exams.name", "第 " + (i + 1) + " 场考试名称为空");
      if (!dateIsValid(ex.date)) add("error", "exams.date", "第 " + (i + 1) + " 场考试考期非法：" + (ex.date || "空"));
    }

    if (scores.length > MAX_SCORES) add("error", "scores.limit", "成绩条数 " + scores.length + " 超过上限 " + MAX_SCORES);
    var unknownSid = 0, unknownCid = 0, badExam = 0, badSc = 0, dupSc = 0, scSeen = {};
    for (i = 0; i < scores.length; i++) {
      var r = scores[i] || {};
      if (!sSeen[r.sid]) unknownSid++;
      if (!cidSet[r.cid]) unknownCid++;
      if (!(Number.isInteger(r.exam) && r.exam >= 0 && r.exam < MAX_EXAMS)) { badExam++; continue; }
      if (!(r.sc === -1 || (typeof r.sc === "number" && isFinite(r.sc) && r.sc >= 0 && r.sc <= 100))) badSc++;
      var key = r.sid + "\u0001" + r.cid + "\u0001" + r.exam;
      if (scSeen[key]) dupSc++; else scSeen[key] = 1;
    }
    if (unknownSid) add("error", "scores.orphan_sid", "有 " + unknownSid + " 条成绩指向不存在的学号（孤立记录）");
    if (unknownCid) add("error", "scores.orphan_cid", "有 " + unknownCid + " 条成绩指向不存在的课号（孤立记录）");
    if (badExam) add("error", "scores.bad_exam", "有 " + badExam + " 条成绩的考试编号不在 0-" + (MAX_EXAMS - 1) + " 范围内");
    if (badSc) add("error", "scores.bad_value", "有 " + badSc + " 条成绩取值非法（只允许 -1 缺考 或 0-100）");
    if (dupSc) add("error", "scores.dup", "有 " + dupSc + " 条重复成绩（同一学生、课程、考试出现多条）");
    return { ok: !issues.some(function (x) { return x.level === "error"; }), issues: issues };
  }

  /* 不改原对象：返回修复后的干净数据与修复条目列表 */
  function repairData(st) {
    var fixed = [], i, k;
    var students = [], sSeen = {}, dropStu = 0, dupStu = 0, yearFix = 0;
    var srcStu = Array.isArray(st.students) ? st.students : [];
    for (i = 0; i < srcStu.length; i++) {
      var s = srcStu[i];
      if (!s || s.id == null || s.name == null || !String(s.id).trim() || !String(s.name).trim()) { dropStu++; continue; }
      var id = String(s.id), name = String(s.name);
      if (sSeen[id]) { dupStu++; continue; }
      if (students.length >= MAX_STUDENTS) { dropStu++; continue; }
      sSeen[id] = 1;
      var yr = Number(s.year);
      if (!isValidYear(yr)) { yr = 0; yearFix++; }
      students.push({ id: id, name: name, sex: s.sex == null ? "" : String(s.sex), major: s.major == null ? "" : String(s.major),
        cls: s.cls == null ? "" : String(s.cls), year: yr });
    }
    if (dropStu) fixed.push("移除缺失学号/姓名或超出上限的学生 " + dropStu + " 人");
    if (dupStu) fixed.push("移除学号重复的学生 " + dupStu + " 人");
    if (yearFix) fixed.push("将 " + yearFix + " 名学生的异常入学年份改为 0（未填）");

    var courses = [], cSeen = {}, dropCrs = 0, dupCrs = 0, creditFix = 0;
    var srcCrs = Array.isArray(st.courses) ? st.courses : [];
    for (i = 0; i < srcCrs.length; i++) {
      var c = srcCrs[i];
      if (!c || c.id == null || c.name == null || !String(c.id).trim() || !String(c.name).trim()) { dropCrs++; continue; }
      var cid = String(c.id), cname = String(c.name);
      if (cSeen[cid]) { dupCrs++; continue; }
      if (courses.length >= MAX_COURSES) { dropCrs++; continue; }
      cSeen[cid] = 1;
      var cr = Number(c.credit);
      if (!(isFinite(cr) && cr > 0)) { cr = 1; creditFix++; }
      courses.push({ id: cid, name: cname, credit: cr, teacher: c.teacher == null ? "" : String(c.teacher) });
    }
    if (dropCrs) fixed.push("移除缺失课号/名称或超出上限的课程 " + dropCrs + " 门");
    if (dupCrs) fixed.push("移除课号重复的课程 " + dupCrs + " 门");
    if (creditFix) fixed.push("将 " + creditFix + " 门非法学分暂按 1.0 修复（请核对）");

    var exams = [], exFix = 0, fallbackNames = ["开学考", "期中考", "期末考"];
    var srcExams = Array.isArray(st.exams) ? st.exams : [];
    for (k = 0; k < MAX_EXAMS; k++) {
      var ex = srcExams[k] || {};
      var nm = ex.name && textIsValid(String(ex.name)) ? String(ex.name) : "";
      var dt = dateIsValid(ex.date) ? ex.date : "";
      if (!nm) { nm = fallbackNames[k]; exFix++; }
      if (!dt) { dt = "2000-01-01"; exFix++; }
      exams.push({ name: nm, date: dt });
    }
    if (exFix) fixed.push("补齐 " + exFix + " 处缺失或非法的考试信息（缺失考期以 2000-01-01 占位，请手工修正）");

    var scores = [], scSeen = {}, dropBadExam = 0, dropOrphan = 0, dropBadVal = 0, dropDup = 0, dropLimit = 0;
    var srcSc = Array.isArray(st.scores) ? st.scores : [];
    for (i = 0; i < srcSc.length; i++) {
      var r = srcSc[i];
      if (!r || r.sid == null || r.cid == null) { dropOrphan++; continue; }
      if (!(Number.isInteger(r.exam) && r.exam >= 0 && r.exam < MAX_EXAMS)) { dropBadExam++; continue; }
      if (!sSeen[r.sid] || !cSeen[r.cid]) { dropOrphan++; continue; }
      var sc = Number(r.sc);
      if (!(sc === -1 || (r.sc !== "" && r.sc != null && isFinite(sc) && sc >= 0 && sc <= 100))) { dropBadVal++; continue; }
      var key = r.sid + "\u0001" + r.cid + "\u0001" + r.exam;
      if (scSeen[key]) { dropDup++; continue; }
      if (scores.length >= MAX_SCORES) { dropLimit++; continue; }
      scSeen[key] = 1;
      scores.push({ sid: r.sid, cid: r.cid, exam: r.exam, sc: sc });
    }
    if (dropBadExam) fixed.push("移除考试编号非法的成绩 " + dropBadExam + " 条");
    if (dropOrphan) fixed.push("移除孤立成绩（学号/课号不存在）" + dropOrphan + " 条");
    if (dropBadVal) fixed.push("移除取值非法的成绩 " + dropBadVal + " 条");
    if (dropDup) fixed.push("移除重复成绩（保留首条）" + dropDup + " 条");
    if (dropLimit) fixed.push("移除超出上限的成绩 " + dropLimit + " 条");

    return { data: { students: students, courses: courses, exams: exams, scores: scores }, fixed: fixed };
  }

  function isDataShape(d) {
    return !!(d && Array.isArray(d.students) && Array.isArray(d.courses) &&
      Array.isArray(d.exams) && d.exams.length === MAX_EXAMS && Array.isArray(d.scores));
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
    examInQuestion: examInQuestion, classInQuestion: classInQuestion, cnNum: cnNum, aiAnswer: aiAnswer,
    exportGradeTable: exportGradeTable, exportExamComparison: exportExamComparison, exportAnalysisReport: exportAnalysisReport,
    saveStudentsCsv: saveStudentsCsv, saveCoursesCsv: saveCoursesCsv, saveScoresCsv: saveScoresCsv, saveExamsCsv: saveExamsCsv,
    importStudents: importStudents, importCourses: importCourses, importScores: importScores, importExams: importExams,
    /* v0.0.2 新增 */
    DIST_NAMES: DIST_NAMES, classStats: classStats, courseDistribution: courseDistribution,
    courseTop: courseTop, courseBottom: courseBottom, failSummary: failSummary, courseInQuestion: courseInQuestion,
    decodeCsvBytes: decodeCsvBytes, buildImport: buildImport, runImport: runImport,
    exportBackup: exportBackup, parseBackup: parseBackup,
    auditData: auditData, repairData: repairData, isDataShape: isDataShape,
    STUDENT_PAGES: STUDENT_PAGES, PERSONAL_PAGES: PERSONAL_PAGES, isQueryPage: isQueryPage, isPersonalPage: isPersonalPage
  };

  root.GSLCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);