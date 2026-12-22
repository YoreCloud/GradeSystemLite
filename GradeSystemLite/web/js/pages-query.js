/* =========================================================================
 * GradeSystemLite Web v0.0.2 · pages-query.js
 * 查询与分析页：[1] 成绩查询 [2] 数据总览 [3] 学生名单 [4] 学生档案
 *              [5] 成绩排名 [6] 课程分析 [7] 不及格预警
 * ========================================================================= */
(function () {
  "use strict";
  const App = window.GSLApp;
  const C = App.C;
  const Ch = window.GSLCharts;
  const UI = window.GSLUI;
  const esc = App.esc;

  function pct(v) { return Math.max(0, Math.min(100, v)); }

  /* ================= [1] 成绩查询 ================= */
  App.pages[1] = function (content) {
    const st = App.state;
    UI.withStudent("query", content, function (idx, isSelf) {
      const stu = st.students[idx], e = st.curexam;
      const valid = C.countValid(st, stu.id, e);
      let html = "";
      if (isSelf) html += UI.alertBox("info", "🧑‍🎓 学生身份：仅显示本人成绩、排名与档案。");

      html += '<div class="card"><div class="card-h"><div>' +
        "<h3>" + esc(stu.name) + ' <span class="tag">' + esc(stu.id) + " · " + esc(stu.cls) + (stu.major ? " · " + esc(stu.major) : "") + "</span></h3>" +
        '<p class="card-sub">下方三张卡片对应三场考试，点击任意一张即可切换要查看的成绩单。</p></div>' +
        '<div class="card-actions"><button class="btn gray sm" data-print>🖨 打印成绩单</button>' +
        (isSelf ? "" : '<button class="btn gray sm" data-back="query">← 换一个学生</button>') + "</div></div>" +
        UI.examTiles(st, idx, e, true) + "</div>";

      html += '<div class="card"><div class="card-h"><h3>成绩单 <span class="tag">' + esc(st.exams[e].name) + " · " + esc(st.exams[e].date) + "</span></h3>" +
        '<div class="seg" role="group" aria-label="选择考试">';
      for (let k = 0; k < C.MAX_EXAMS; k++)
        html += '<button class="seg-btn' + (e === k ? " active" : "") + '" data-set-exam="' + k + '">' + esc(st.exams[k].name) + "</button>";
      html += "</div></div>";

      if (valid === 0) {
        const ab = C.countStudentState(st, idx, e, C.ST_ABSENT), un = C.countStudentState(st, idx, e, C.ST_NONE);
        html += UI.alertBox("warn", "▲ " + esc(stu.name) + " 在「" + esc(st.exams[e].name) + "」没有有效成绩（缺考 " + ab + " 门，未录入 " + un + " 门）。" +
          (st.role === C.ROLE_TEACHER ? ' <button class="link-btn" data-go="8">去成绩录入 →</button>' : ""));
      } else {
        const wt = C.weighted(st, stu.id, e), ready = C.rankReady(st, stu.id, e);
        let rankHtml;
        if (ready) {
          const rc = C.rankInClass(st, idx, e), rk = C.buildRank(st, e);
          rankHtml = "年级 <b>" + rk.rankv[idx] + " / " + st.students.length + "</b> · 班内 <b>" + rc.rank + " / " + rc.total + "</b>";
        } else {
          rankHtml = '<span class="badge unranked">未排名</span> <span class="muted">全科有效才参评</span>';
        }
        html += '<div class="result-strip">' +
          '<div class="rs-item"><span class="rs-k">加权总评</span><span class="rs-v accent">' + C.f2(wt) + "</span></div>" +
          '<div class="rs-item"><span class="rs-k">GPA（4.0 制）</span><span class="rs-v">' + C.f2(C.gpa(st, stu.id, e)) + "</span></div>" +
          '<div class="rs-item"><span class="rs-k">已获学分</span><span class="rs-v">' + C.f1(C.creditEarned(st, stu.id, e)) + '<small> / ' + C.f1(C.creditTotal(st)) + "</small></span></div>" +
          '<div class="rs-item rs-wide"><span class="rs-k">排名</span><span class="rs-v rs-rank">' + rankHtml + "</span></div></div>";
      }

      if (!st.courses.length) {
        html += UI.alertBox("warn", "还没有课程，无法生成成绩单。");
      } else {
        let body = "", fail = 0, missing = 0, ungraded = 0, earned = 0, failNames = [];
        for (let i = 0; i < st.courses.length; i++) {
          const crs = st.courses[i], s = C.getScore(st, stu.id, crs.id, e);
          body += "<tr" + (s >= 0 && s < C.PASS ? ' class="row-fail"' : "") + '><td><b>' + esc(crs.name) + '</b><span class="sub">' + esc(crs.id) + " · " + esc(crs.teacher || "未填教师") + '</span></td><td class="num">' + C.f1(crs.credit) + "</td>";
          if (s < 0) {
            const absent = C.scoreState(st, stu.id, crs.id, e) === C.ST_ABSENT;
            if (absent) missing++; else ungraded++;
            body += '<td class="num">' + (absent ? '<span class="badge g-absent">缺考</span>' : '<span class="badge g-none">未录入</span>') +
              '</td><td>-</td><td class="num">-</td><td class="num">-</td><td class="muted">—</td></tr>';
          } else {
            const cs = C.statCourse(st, i, e);
            if (s < C.PASS) { fail++; failNames.push(crs.name + " " + C.f1(s)); } else earned += crs.credit;
            body += '<td class="num"><b class="score-num' + (s < C.PASS ? " fail" : "") + '">' + C.f1(s) + "</b></td><td>" + UI.gradeBadge(s) +
              '</td><td class="num">' + C.f1(cs.avg) + '</td><td class="num delta ' + (s - cs.avg >= 0 ? "up" : "down") + '">' + C.p1(s - cs.avg) +
              "</td><td>" + UI.masteryBar(s) + "</td></tr>";
          }
        }
        html += UI.tableWrap('<th>课程</th><th class="num">学分</th><th class="num">成绩</th><th>等级</th><th class="num">课程均分</th><th class="num">相对均分</th><th>掌握情况</th>', body);
        html += '<div class="legend-row"><span><i class="lg lg-fail"></i>不及格（&lt;60）</span><span><i class="lg lg-warn"></i>70 分以下</span><span><i class="lg lg-ok"></i>70 分及以上</span><span class="muted">掌握情况按成绩线性折算为 12 格；相对均分 = 本人成绩 − 该科全体均分</span></div>';
        if (valid === 0) {
          /* 上方已给出提示 */
        } else if (fail > 0) {
          html += UI.alertBox("error", "▲ 本场有 <b>" + fail + "</b> 门不及格（" + esc(failNames.join("、")) + "）" +
            (missing ? " · 缺考 " + missing + " 门" : "") + (ungraded ? " · 未录入 " + ungraded + " 门" : ""));
        } else if (missing || ungraded) {
          html += UI.alertBox("warn", "▲ 无不及格，但" + (missing ? "缺考 " + missing + " 门" : "") + (missing && ungraded ? "、" : "") +
            (ungraded ? "未录入 " + ungraded + " 门" : "") + "；缺考与未录入都会让学生无法参与本场排名。");
        } else {
          html += UI.alertBox("ok", "√ 全部课程及格，已获学分 " + C.f1(earned) + " / " + C.f1(C.creditTotal(st)));
        }
      }
      html += "</div>";
      content.innerHTML = html;
    });
  };

  /* ================= [2] 数据总览 ================= */
  App.pages[2] = function (content) {
    const st = App.state, e = st.curexam;
    if (!st.students.length && !st.courses.length) {
      content.innerHTML = '<div class="card">' + UI.emptyState("📊", "暂无数据", "请先新增或导入学生与课程。",
        '<button class="btn" data-go="9">学生管理</button> <button class="btn gray" data-go="14">课程管理</button>') + "</div>";
      return;
    }
    const se = C.statExam(st, e);
    const ab = C.countExamState(st, e, C.ST_ABSENT), un = C.countExamState(st, e, C.ST_NONE);
    const cls = C.classStats(st, e);

    let html = '<div class="grid c4">' +
      UI.statCard({ icon: "👥", label: "在校学生", value: st.students.length, unit: "人", foot: cls.length + " 个班级" }) +
      UI.statCard({ icon: "📚", label: "开设课程", value: st.courses.length, unit: "门", foot: "总学分 " + C.f1(C.creditTotal(st)) }) +
      UI.statCard({ icon: "🎯", label: "总体均分 · " + esc(st.exams[e].name), value: se.cnt ? C.f2(se.avg) : "-", unit: se.cnt ? "分" : "", tone: "accent",
        foot: se.cnt ? "中位数 " + C.f1(se.median) + " · 标准差 " + C.f2(se.stddev) : "本场暂无有效成绩" }) +
      UI.statCard({ icon: "✅", label: "及格率", value: se.cnt ? C.f1(se.passrate) : "-", unit: se.cnt ? "%" : "", tone: "green",
        foot: se.cnt ? "及格 " + (se.cnt - se.fail) + " / " + se.cnt + " 人次" : "—" }) +
      "</div>";

    html += '<div class="card summary-line"><span>本场有效记录 <b>' + se.cnt + "</b> 条</span><span>缺考 <b>" + ab +
      "</b> 条</span><span>未录入 <b>" + un + '</b> 条</span><span>不及格 <b class="t-red">' + se.fail +
      '</b> 人次</span><span>优秀 <b class="t-green">' + se.excellent + "</b> 人次</span><span>当前考试 <b>" + esc(st.exams[e].name) + "</b></span></div>";

    /* 走势 */
    const series = st.exams.map(function (x, k) {
      const s = C.statExam(st, k);
      return { label: x.name, sub: x.date.slice(5), value: s.cnt ? s.avg : null };
    });
    html += '<div class="card"><div class="card-h"><div><h3>三次考试走势</h3><p class="card-sub">纵轴为各场全体有效成绩均分；高亮列为当前考试。</p></div><div class="seg">';
    for (let k = 0; k < C.MAX_EXAMS; k++)
      html += '<button class="seg-btn' + (e === k ? " active" : "") + '" data-set-exam="' + k + '">' + esc(st.exams[k].name) + "</button>";
    html += "</div></div>" + Ch.trend(series, { active: e, unit: " 分", digit: 2 });

    let rows = "";
    for (let k = 0; k < C.MAX_EXAMS; k++) {
      const es = C.statExam(st, k), a2 = C.countExamState(st, k, C.ST_ABSENT), u2 = C.countExamState(st, k, C.ST_NONE);
      rows += "<tr" + (k === e ? ' class="row-active"' : "") + "><td><b>" + esc(st.exams[k].name) + '</b><span class="sub">' + esc(st.exams[k].date) + "</span></td>";
      if (es.cnt === 0) {
        rows += '<td class="num">0</td><td class="num">-</td><td>-</td><td class="num">-</td><td>' +
          (a2 === 0 ? '<span class="badge g-none">未开考</span>' : a2 && u2 === 0 ? '<span class="badge g-absent">全部缺考</span>' :
            '<span class="badge g-none">缺考 ' + a2 + " · 未录入 " + u2 + "</span>") + "</td></tr>";
      } else {
        const tone = es.passrate >= 85 ? "green" : es.passrate >= 70 ? "amber" : "red";
        rows += '<td class="num">' + es.cnt + '</td><td class="num"><b>' + C.f2(es.avg) + '</b></td><td><div class="cell-bar"><span class="mini-track"><span class="mini-fill ' + tone +
          '" style="width:' + pct(es.passrate) + '%"></span></span><span class="num">' + C.f1(es.passrate) + "%</span></div></td>" +
          '<td class="num">' + es.fail + "</td><td>" + (es.fail === 0 ? '<span class="badge g-excellent">全员及格</span>' :
            es.passrate >= 85 ? '<span class="badge g-good">整体良好</span>' : '<span class="badge g-pass">需关注</span>') + "</td></tr>";
      }
    }
    html += UI.tableWrap('<th>考试</th><th class="num">参评</th><th class="num">均分</th><th>及格率</th><th class="num">不及格</th><th>状态</th>', rows);
    const o = C.statExam(st, 0), f = C.statExam(st, 2);
    html += o.cnt && f.cnt
      ? '<p class="foot-note">' + esc(st.exams[0].name) + " " + C.f2(o.avg) + " → " + esc(st.exams[2].name) + " " + C.f2(f.avg) +
        "，整体变化 <b>" + C.p2(f.avg - o.avg) + "</b> 分（" + C.trendWord((f.avg - o.avg) / 2) + "）</p>"
      : '<p class="foot-note">（三次考试还没凑齐成绩，暂时算不出整体变化）</p>';
    html += "</div>";

    /* 课程统计 */
    if (st.courses.length) {
      let crows = "";
      for (let i = 0; i < st.courses.length; i++) {
        const crs = st.courses[i], cs = C.statCourse(st, i, e);
        crows += "<tr><td><b>" + esc(crs.name) + '</b><span class="sub">' + esc(crs.id) + " · " + esc(crs.teacher || "未填教师") + '</span></td><td class="num">' + C.f1(crs.credit) + "</td>";
        if (cs.cnt === 0) {
          const a2 = C.countCourseState(st, i, e, C.ST_ABSENT), u2 = C.countCourseState(st, i, e, C.ST_NONE);
          crows += '<td class="num">-</td><td class="num">-</td><td class="num">-</td><td>-</td><td class="num">-</td><td class="num">' +
            (a2 === 0 ? '<span class="badge g-none">未录入</span>' : '<span class="badge g-none">缺考 ' + a2 + " · 未录入 " + u2 + "</span>") + "</td></tr>";
        } else {
          const tone = cs.passrate >= 85 ? "green" : cs.passrate >= 70 ? "amber" : "red";
          crows += '<td class="num"><b>' + C.f2(cs.avg) + '</b></td><td class="num">' + C.f1(cs.max) + '</td><td class="num">' + C.f1(cs.min) +
            '</td><td><div class="cell-bar"><span class="mini-track"><span class="mini-fill ' + tone + '" style="width:' + pct(cs.passrate) + '%"></span></span><span class="num">' +
            C.f1(cs.passrate) + '%</span></div></td><td class="num">' + cs.fail + " 人</td><td>" +
            (cs.fail === 0 ? '<span class="badge g-excellent">全员及格</span>' : '<span class="badge g-pass">' + cs.fail + " 人不及格</span>") + "</td></tr>";
        }
      }
      html += '<div class="card"><div class="card-h"><h3>课程统计 <span class="tag">' + esc(st.exams[e].name) + '</span></h3><button class="btn gray sm" data-go="6">课程分析 →</button></div>' +
        UI.tableWrap('<th>课程名称</th><th class="num">学分</th><th class="num">均分</th><th class="num">最高</th><th class="num">最低</th><th>及格率</th><th class="num">不及格</th><th>状态</th>', crows) + "</div>";
    }

    /* 班级对比 */
    if (cls.length) {
      let brows = "";
      const maxAvg = Math.max.apply(null, cls.map(function (c) { return c.avg || 0; }).concat([1]));
      for (const c of cls) {
        const has = c.validCnt > 0;
        brows += "<tr><td><b>" + esc(c.cls) + '</b></td><td class="num">' + c.cnt + '</td><td class="num">' + c.validCnt + '</td><td class="num"><b>' + (has ? C.f2(c.avg) : "-") +
          '</b></td><td style="min-width:180px"><div class="cell-bar"><span class="mini-track"><span class="mini-fill accent" style="width:' + (has ? pct(c.avg / Math.max(100, maxAvg) * 100) : 0) +
          '%"></span></span></div></td><td class="num">' + (c.scoreCnt ? C.f1(c.minSc) + " / " + C.f1(c.maxSc) : "-") + "</td></tr>";
      }
      html += '<div class="card"><h3>班级对比 <span class="tag">按加权均分从高到低</span></h3>' +
        UI.tableWrap('<th>班级</th><th class="num">人数</th><th class="num">有成绩</th><th class="num">加权均分</th><th>均分水平</th><th class="num">单科最低 / 最高</th>', brows) + "</div>";
    }

    html += '<div class="card cta-card"><div><b>' + (se.fail ? "▲ 当前考试共有 " + se.fail + " 人次不及格" : "√ 当前考试没有不及格记录") + "</b>" +
      '<p class="muted small">不及格预警可按课程、班级筛选并查看具体名单。</p></div>' +
      '<button class="btn" data-go="7">查看不及格预警 →</button></div>';
    content.innerHTML = html;
  };

  /* ================= [3] 学生名单 ================= */
  App.pages[3] = function (content) {
    const st = App.state, e = st.curexam;
    if (!st.students.length) {
      content.innerHTML = '<div class="card">' + UI.emptyState("👥", "还没有学生", "请先到「学生管理」新增学生，或重置为样例数据。",
        '<button class="btn" data-go="9">去新增学生</button>') + "</div>";
      return;
    }
    const u = App.ui.roster || (App.ui.roster = { q: "", cls: "", sort: "id", onlyUnranked: false });
    const rk = C.buildRank(st, e);
    const classes = [];
    for (const s of st.students) if (s.cls && classes.indexOf(s.cls) < 0) classes.push(s.cls);
    const q = String(u.q || "").trim().toLowerCase();
    const list = [];
    for (let i = 0; i < st.students.length; i++) {
      const s = st.students[i];
      if (u.cls && s.cls !== u.cls) continue;
      if (u.onlyUnranked && rk.rankv[i] !== 0) continue;
      if (q) {
        const hay = (s.id + " " + s.name + " " + (s.major || "") + " " + (s.cls || "")).toLowerCase();
        if (hay.indexOf(q) < 0) continue;
      }
      list.push(i);
    }
    const wtCache = {};
    const wtOf = function (i) {
      if (!(i in wtCache)) wtCache[i] = C.countValid(st, st.students[i].id, e) > 0 ? C.weighted(st, st.students[i].id, e) : -1;
      return wtCache[i];
    };
    const byId = function (a, b) { const x = st.students[a].id, y = st.students[b].id; return x < y ? -1 : x > y ? 1 : a - b; };
    const sorters = {
      id: byId,
      name: function (a, b) { return String(st.students[a].name).localeCompare(st.students[b].name, "zh-Hans-CN") || a - b; },
      avgDesc: function (a, b) { return wtOf(b) - wtOf(a) || a - b; },
      rankAsc: function (a, b) { return (rk.rankv[a] || 9999) - (rk.rankv[b] || 9999) || a - b; },
      cls: function (a, b) { return String(st.students[a].cls || "").localeCompare(st.students[b].cls || "", "zh-Hans-CN") || byId(a, b); }
    };
    list.sort(sorters[u.sort] || sorters.id);

    let html = '<div class="card toolbar-card"><div class="toolbar">' +
      '<div class="field grow"><label for="roster-q">搜索</label><input class="input" id="roster-q" value="' + esc(u.q) + '" placeholder="学号 / 姓名 / 专业 / 班级" autocomplete="off"></div>' +
      '<div class="field"><label for="roster-cls">班级</label><select class="input" id="roster-cls"><option value="">全部班级</option>' +
      classes.map(function (c) { return '<option value="' + esc(c) + '"' + (u.cls === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="roster-sort">排序</label><select class="input" id="roster-sort">' +
      [["id", "学号升序"], ["name", "姓名"], ["avgDesc", "加权均分从高到低"], ["rankAsc", "名次从高到低"], ["cls", "按班级"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (u.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select></div>" +
      '<label class="check"><input type="checkbox" id="roster-unranked"' + (u.onlyUnranked ? " checked" : "") + "><span>只看未排名</span></label>" +
      '<button class="btn gray sm" id="roster-clear">重置筛选</button>' +
      "</div></div>";

    let rows = "";
    for (const i of list) {
      const s = st.students[i], has = C.countValid(st, s.id, e) > 0, rank = rk.rankv[i];
      rows += "<tr><td class='mono'>" + esc(s.id) + "</td><td><b>" + esc(s.name) + "</b></td><td>" + esc(s.sex || "-") + "</td><td>" + esc(s.major || "-") +
        "</td><td>" + esc(s.cls || "-") + '</td><td class="num">' + (s.year || "-") + '</td><td class="num">' +
        (has ? "<b>" + C.f1(C.weighted(st, s.id, e)) + "</b>" : '<span class="muted">无有效成绩</span>') + '</td><td class="num">' +
        (rank ? '<span class="badge rank">' + rank + "</span>" : '<span class="badge unranked">未排名</span>') + '</td><td class="num">' +
        '<button class="btn gray sm" data-profile="' + esc(s.id) + '">档案 →</button></td></tr>';
    }
    if (!list.length) rows = '<tr><td colspan="9"><div class="empty small-empty"><div class="empty-icon">🔍</div><h3>没有符合条件的学生</h3><p>试试清空搜索词或重置筛选。</p></div></td></tr>';

    html += '<div class="card"><div class="card-h"><h3>学生名单 <span class="tag">显示 ' + list.length + " / " + st.students.length + " 人 · 当前考试 " + esc(st.exams[e].name) + "</span></h3>" +
      '<span class="muted small">点击「档案」查看该生完整档案</span></div>' +
      UI.tableWrap('<th>学号</th><th>姓名</th><th>性别</th><th>专业</th><th>班级</th><th class="num">入学年份</th><th class="num">加权均分</th><th class="num">名次</th><th class="num">操作</th>', rows) + "</div>";
    content.innerHTML = html;

    const qEl = document.getElementById("roster-q");
    let composing = false;
    if (qEl) {
      qEl.addEventListener("compositionstart", function () { composing = true; });
      qEl.addEventListener("compositionend", function () { composing = false; u.q = qEl.value; App.render(); });
      qEl.addEventListener("input", function () { if (!composing) { u.q = qEl.value; App.render(); } });
    }
    document.getElementById("roster-cls").onchange = function (ev) { u.cls = ev.target.value; App.render(); };
    document.getElementById("roster-sort").onchange = function (ev) { u.sort = ev.target.value; App.render(); };
    document.getElementById("roster-unranked").onchange = function (ev) { u.onlyUnranked = ev.target.checked; App.render(); };
    document.getElementById("roster-clear").onclick = function () {
      App.ui.roster = { q: "", cls: "", sort: "id", onlyUnranked: false };
      App.render();
    };
  };

  /* ================= [4] 学生档案 ================= */
  App.pages[4] = function (content) {
    const st = App.state, e = st.curexam;
    UI.withStudent("profile", content, function (idx, isSelf) {
      const stu = st.students[idx];
      const initial = (stu.name || "?").trim().charAt(0);
      let html = "";
      if (isSelf) html += UI.alertBox("info", "🧑‍🎓 学生身份：仅显示本人档案。");

      html += '<div class="card profile-card"><div class="profile-hero">' +
        '<div class="avatar">' + esc(initial) + "</div>" +
        '<div class="profile-main"><h3>' + esc(stu.name) + ' <span class="tag">' + esc(stu.id) + "</span></h3>" +
        '<div class="profile-tags"><span class="ptag">' + esc(stu.sex || "性别未填") + "</span><span class=\"ptag\">" + esc(stu.major || "专业未填") +
        '</span><span class="ptag">' + esc(stu.cls || "班级未填") + '</span><span class="ptag">' + (stu.year || "年份未填") + ' 级</span></div></div>' +
        '<div class="card-actions"><button class="btn gray sm" data-profile-trend="' + esc(stu.id) + '">📉 趋势预测</button>' +
        '<button class="btn gray sm" data-print>🖨 打印档案</button>' +
        (isSelf ? "" : '<button class="btn gray sm" data-back="profile">← 换一个学生</button>') + "</div></div>";

      /* 三场概况 */
      html += '<div class="exam-tiles-wrap"><div class="section-label">各场考试概况</div><div class="grid c3">';
      for (let k = 0; k < C.MAX_EXAMS; k++) {
        const ex = st.exams[k], has = C.countValid(st, stu.id, k) > 0;
        if (!has) {
          const ab = C.countStudentState(st, idx, k, C.ST_ABSENT), un = C.countStudentState(st, idx, k, C.ST_NONE);
          html += '<div class="stat-card"><div class="stat-top"><span class="label">' + esc(ex.name) + " · " + esc(ex.date) + '</span></div><div class="value" style="font-size:18px">无有效成绩</div>' +
            '<div class="foot">' + (ab === 0 ? "未录入 " + un + " 门" : "缺考 " + ab + " 门 · 未录入 " + un + " 门") + "</div></div>";
        } else {
          const w = C.weighted(st, stu.id, k), ready = C.rankReady(st, stu.id, k);
          let rankTxt = "未排名（需全科有效）";
          if (ready) {
            const rk = C.buildRank(st, k), rc = C.rankInClass(st, idx, k);
            rankTxt = "年级 " + rk.rankv[idx] + "/" + st.students.length + " · 班内 " + rc.rank + "/" + rc.total;
          }
          html += '<div class="stat-card accent"><div class="stat-top"><span class="label">' + esc(ex.name) + " · " + esc(ex.date) + '</span></div>' +
            '<div class="value">' + C.f2(w) + "<small> 加权均分</small></div>" +
            '<div class="foot">GPA ' + C.f2(C.gpa(st, stu.id, k)) + " · 已获学分 " + C.f1(C.creditEarned(st, stu.id, k)) + " / " + C.f1(C.creditTotal(st)) + "<br>" + rankTxt + "</div></div>";
        }
      }
      html += "</div></div></div>";

      /* 各科成绩一览 */
      let failCur = [], curValid = 0;
      if (st.courses.length) {
        let rows = "";
        for (let i = 0; i < st.courses.length; i++) {
          const crs = st.courses[i];
          rows += "<tr><td><b>" + esc(crs.name) + '</b><span class="sub">' + esc(crs.id) + " · " + C.f1(crs.credit) + " 学分</span></td>";
          for (let k = 0; k < C.MAX_EXAMS; k++) {
            const stt = C.scoreState(st, stu.id, crs.id, k), s = C.getScore(st, stu.id, crs.id, k);
            rows += "<td>" + (stt === C.ST_VALUE ? "<b>" + C.f1(s) + "</b> " + UI.gradeBadge(s)
              : stt === C.ST_ABSENT ? '<span class="badge g-absent">缺考</span>' : '<span class="badge g-none">未录入</span>') + "</td>";
            if (k === e && stt === C.ST_VALUE) { curValid++; if (s < C.PASS) failCur.push(crs.name + " " + C.f1(s)); }
          }
          const s0 = C.getScore(st, stu.id, crs.id, 0), s2 = C.getScore(st, stu.id, crs.id, 2);
          rows += '<td class="num">' + (s0 >= 0 && s2 >= 0 ? '<span class="delta ' + (s2 - s0 >= 0 ? "up" : "down") + '">' + C.p1(s2 - s0) + "</span>" : '<span class="muted">-</span>') + "</td></tr>";
        }
        html += '<div class="card"><div class="card-h"><h3>各科成绩一览 <span class="tag">三场考试</span></h3><span class="muted small">变化 = 期末考 − 开学考（两场均有效时显示）</span></div>' +
          UI.tableWrap("<th>课程</th>" + st.exams.map(function (x) { return "<th>" + esc(x.name) + "</th>"; }).join("") + '<th class="num">变化</th>', rows) + "</div>";
      } else {
        html += '<div class="card">' + UI.alertBox("warn", "还没有课程数据，无法显示成绩一览。") + "</div>";
      }

      if (curValid > 0) {
        html += failCur.length
          ? UI.alertBox("error", "▲ 当前考试（" + esc(st.exams[e].name) + "）有 <b>" + failCur.length + "</b> 门不及格：" + esc(failCur.join("、")) + '。 <button class="link-btn" data-profile-trend="' + esc(stu.id) + '">查看趋势预测 →</button>')
          : UI.alertBox("ok", "√ 当前考试（" + esc(st.exams[e].name) + "）全部课程及格。");
      }
      content.innerHTML = html;

      App.$all("[data-profile-trend]", content).forEach(function (tb) {
        tb.onclick = function () {
          App.ui.trend = { sid: stu.id };
          App.page = 13;
          App._scrollTop = true;
          App.render();
        };
      });
    });
  };

  /* ================= [5] 成绩排名 ================= */
  App.pages[5] = function (content) {
    const st = App.state, e = st.curexam;
    const rk = C.buildRank(st, e);
    const isSelf = st.role === C.ROLE_STUDENT;
    const n = st.students.length;
    if (!n) {
      content.innerHTML = '<div class="card">' + UI.emptyState("🏅", "还没有学生", "请先新增学生或导入数据。",
        '<button class="btn" data-go="9">去新增学生</button>') + "</div>";
      return;
    }
    const u = App.ui.rank || (App.ui.rank = {});
    let top = n;
    if (!isSelf && typeof u.top === "number") top = Math.max(1, Math.min(u.top, n));
    if (!isSelf && u.top === undefined && u.topInput === undefined) u.topInput = "";
    let order = rk.order, count = top;
    if (isSelf) { order = [st.selfIdx]; count = 1; }

    let html = "";
    if (isSelf) {
      html += UI.alertBox("info", "🧑‍🎓 学生身份：仅显示本人排名，不显示其他同学。");
    } else {
      html += '<div class="card toolbar-card"><div class="card-h"><h3>显示范围 <span class="tag">共 ' + n + " 人 · 参评 " + rk.nok + " 人 · 未排名 " + (n - rk.nok) + " 人</span></h3></div>" +
        '<div class="search-row"><div class="field"><label for="rank-top">显示前多少名？（留空显示全部 ' + n + " 人）</label>" +
        '<input class="input" id="rank-top" value="' + esc(u.topInput || "") + '" placeholder="1-' + n + ' 的整数" autocomplete="off"></div>' +
        '<button class="btn" id="rank-go">显示</button>' +
        '<div class="chip-row"><button class="chip" data-rank-top="10">前 10</button><button class="chip" data-rank-top="20">前 20</button><button class="chip" data-rank-top="">全部</button></div></div>' +
        '<div class="err-msg" id="rank-err" style="display:none"></div></div>';
    }

    /* 领奖台（教师、前 3 且至少 3 人参评时显示） */
    if (!isSelf && top >= 3 && rk.nok >= 3) {
      const podium = [1, 0, 2]; // 第二名 / 第一名 / 第三名
      html += '<div class="podium">';
      for (const pos of podium) {
        const si = rk.order[pos], stu = st.students[si], rank = rk.rankv[si];
        html += '<div class="podium-item p' + (pos + 1) + '">' +
          '<div class="podium-medal">' + (pos === 0 ? "🥇" : pos === 1 ? "🥈" : "🥉") + "</div>" +
          '<div class="podium-name">' + esc(stu.name) + "</div>" +
          '<div class="podium-sub">' + esc(stu.cls || "—") + "</div>" +
          '<div class="podium-score">' + C.f1(C.weighted(st, stu.id, e)) + "<small> 分</small></div>" +
          '<div class="podium-rank">第 ' + rank + " 名</div></div>";
      }
      html += "</div>";
    }

    let rows = "";
    for (let p = 0; p < count && p < order.length; p++) {
      const si = order[p], stu = st.students[si];
      const has = C.countValid(st, stu.id, e) > 0, rank = rk.rankv[si];
      let rankCell, avgCell, gpaCell, rateCell;
      if (!has) {
        rankCell = '<span class="muted">-</span>'; avgCell = '<span class="muted">无有效成绩</span>'; gpaCell = '<span class="muted">-</span>'; rateCell = '<span class="badge unranked">不评级</span>';
      } else if (!rank) {
        rankCell = '<span class="muted">-</span>'; avgCell = C.f1(C.weighted(st, stu.id, e)); gpaCell = C.f2(C.gpa(st, stu.id, e));
        rateCell = '<span class="badge unranked">未排名</span>';
      } else {
        const wt = C.weighted(st, stu.id, e);
        rankCell = '<span class="rank-badge r' + (rank <= 3 ? rank : "n") + '">' + rank + "</span>";
        avgCell = "<b>" + C.f1(wt) + "</b>"; gpaCell = C.f2(C.gpa(st, stu.id, e)); rateCell = UI.starsHtml(wt);
      }
      rows += "<tr" + (isSelf ? ' class="row-me"' : rank && rank <= 3 ? ' class="row-top"' : "") + '><td class="num">' + rankCell + "</td><td class='mono'>" + esc(stu.id) +
        "</td><td><b>" + esc(stu.name) + '</b></td><td>' + esc(stu.cls || "-") + '</td><td class="num">' + avgCell + '</td><td class="num">' + gpaCell + "</td><td>" + rateCell + "</td></tr>";
    }
    if (!rows) rows = '<tr><td colspan="7"><div class="empty small-empty"><div class="empty-icon">🏅</div><h3>暂无排名数据</h3><p>当前考试还没有任何学生参评。</p></div></td></tr>';

    html += '<div class="card"><div class="card-h"><h3>排名表 <span class="tag">' + esc(st.exams[e].name) + " · " + esc(st.exams[e].date) + " · 全科有效才参评</span></h3>" +
      (isSelf ? '<span class="muted small">当前考试：' + esc(st.exams[e].name) + "</span>" : "") + "</div>" +
      UI.tableWrap('<th class="num">名次</th><th>学号</th><th>姓名</th><th>班级</th><th class="num">加权均分</th><th class="num">GPA</th><th>评级</th>', rows);
    html += '<p class="foot-note">规则：当前考试<strong>所有课程都有有效成绩</strong>才参与排名；缺考或未录入显示「未排名」并排在末尾，不占数字名次；同分同名次，下一名跳号（如 1、1、3）。</p></div>';
    content.innerHTML = html;

    if (!isSelf) {
      const go = function (val) {
        const err = document.getElementById("rank-err");
        const raw = C.cleanText(val == null ? document.getElementById("rank-top").value : val);
        u.topInput = raw;
        if (raw === "") { u.top = undefined; App.render(); return; }
        const num = C.parseChoiceInt(raw, 1, n);
        if (num < 0) {
          if (err) {
            err.textContent = "请输入 1-" + n + " 的整数，或直接留空显示全部。";
            err.style.display = "block";
            const inp = document.getElementById("rank-top");
            if (inp) { inp.classList.add("err"); inp.focus(); inp.select(); }
          }
          return;
        }
        u.top = num;
        App.render();
      };
      document.getElementById("rank-go").onclick = function () { go(null); };
      document.getElementById("rank-top").onkeydown = function (ev) { if (ev.key === "Enter") go(null); };
      App.$all("[data-rank-top]").forEach(function (el) {
        el.onclick = function () { go(el.dataset.rankTop); };
      });
    }
  };

  /* ================= [6] 课程分析 ================= */
  App.pages[6] = function (content) {
    const st = App.state, e = st.curexam;
    if (!st.courses.length) {
      content.innerHTML = '<div class="card">' + UI.emptyState("📈", "还没有课程", "请先到「课程管理」新增课程，或重置为样例数据。",
        st.role === C.ROLE_TEACHER ? '<button class="btn" data-go="14">去课程管理</button>' : "") + "</div>";
      return;
    }
    const u = App.ui.course || (App.ui.course = {});
    const cidx = Math.max(0, Math.min(typeof u.cidx === "number" ? u.cidx : 0, st.courses.length - 1));
    u.cidx = cidx;
    const crs = st.courses[cidx];
    const cs = C.statCourse(st, cidx, e);

    let html = '<div class="card toolbar-card"><div class="toolbar">' +
      '<div class="field grow"><label for="course-sel">选择课程</label><select class="input" id="course-sel">' +
      st.courses.map(function (c, i) { return '<option value="' + i + '"' + (i === cidx ? " selected" : "") + ">" + esc(c.name) + "（" + esc(c.id) + " · " + C.f1(c.credit) + " 学分）</option>"; }).join("") +
      "</select></div>" +
      '<div class="seg" role="group" aria-label="选择考试">';
    for (let k = 0; k < C.MAX_EXAMS; k++)
      html += '<button class="seg-btn' + (e === k ? " active" : "") + '" data-set-exam="' + k + '">' + esc(st.exams[k].name) + "</button>";
    html += "</div></div></div>";

    if (cs.cnt === 0) {
      const ab = C.countCourseState(st, cidx, e, C.ST_ABSENT), un = C.countCourseState(st, cidx, e, C.ST_NONE);
      let parts = [];
      for (let k = 0; k < C.MAX_EXAMS; k++) {
        let cnt = 0;
        for (const r of st.scores) if (r.exam === k && r.cid === crs.id && r.sc >= 0) cnt++;
        parts.push(esc(st.exams[k].name) + " <b>" + cnt + "</b> 条");
      }
      html += '<div class="card"><h3>' + esc(crs.name) + ' <span class="tag">' + esc(crs.id) + " · " + C.f1(crs.credit) + " 学分 · " + esc(crs.teacher || "未填教师") + "</span></h3>" +
        UI.alertBox("warn", "《" + esc(crs.name) + "》在" + esc(st.exams[e].name) +
          (ab === 0 ? "没有成绩记录（未录入 " + un + " 条）。" : "没有有效成绩（缺考 " + ab + " 条，未录入 " + un + " 条）。")) +
        '<p class="muted">该科各场有效成绩条数：' + parts.join(" · ") + "</p>" +
        '<div class="card-actions mt">' + (st.role === C.ROLE_TEACHER ? '<button class="btn" data-go="8">去成绩录入补录 →</button>' : "") + "</div>" +
        '<p class="foot-note">也可以点击右上角切换考试，查看该科其他场次。</p></div>';
      content.innerHTML = html;
      bindCourseSelect(cidx, u);
      return;
    }

    html += '<div class="card"><div class="card-h"><div><h3>' + esc(crs.name) + ' <span class="tag">' + esc(crs.id) + " · " + C.f1(crs.credit) + " 学分 · 任课教师 " + esc(crs.teacher || "未填") + "</span></h3>" +
      '<p class="card-sub">' + esc(st.exams[e].name) + " · " + esc(st.exams[e].date) + "</p></div>" +
      (st.role === C.ROLE_TEACHER ? '<div class="card-actions"><button class="btn gray sm" data-go="14">课程管理 →</button></div>' : "") + "</div>" +
      '<div class="grid c4">' +
      UI.statCard({ icon: "🎯", label: "平均分", value: C.f2(cs.avg), unit: "分", tone: "accent", foot: "中位数 " + C.f1(cs.median) }) +
      UI.statCard({ icon: "👥", label: "参评人数", value: cs.cnt, unit: "人", foot: "缺考 " + C.countCourseState(st, cidx, e, C.ST_ABSENT) + " · 未录入 " + C.countCourseState(st, cidx, e, C.ST_NONE) }) +
      UI.statCard({ icon: "✅", label: "及格率", value: C.f1(cs.passrate), unit: "%", tone: "green", foot: "不及格 " + cs.fail + " 人" }) +
      UI.statCard({ icon: "⭐", label: "优秀率", value: C.f1(cs.excellentrate), unit: "%", tone: "amber", foot: "优秀 " + cs.excellent + " 人（≥90）" }) +
      "</div>" +
      '<div class="kv mt">' +
      '<div class="item"><div class="k">最高分</div><div class="v">' + C.f1(cs.max) + "</div></div>" +
      '<div class="item"><div class="k">最低分</div><div class="v">' + C.f1(cs.min) + "</div></div>" +
      '<div class="item"><div class="k">标准差</div><div class="v">' + C.f2(cs.stddev) + "</div></div>" +
      '<div class="item"><div class="k">不及格</div><div class="v t-red">' + cs.fail + " 人</div></div>" +
      "</div></div>";

    /* 分数段分布 */
    const dist = C.courseDistribution(st, cidx, e);
    const tones = ["green", "blue", "accent", "amber", "red"];
    const maxSeg = Math.max.apply(null, dist.segs.concat([1]));
    html += '<div class="card"><h3>分数段分布 <span class="tag">共 ' + dist.total + " 条有效成绩</span></h3>";
    for (let i = 0; i < 5; i++) {
      html += '<div class="dist-row"><span class="name">' + esc(dist.names[i]) + '</span><span class="track"><span class="fill ' + tones[i] +
        '" style="width:' + (dist.segs[i] / maxSeg * 100) + '%"></span></span><span class="cnt"><b>' + dist.segs[i] + "</b> 人 · " + C.f1(dist.pcts[i]) + "%</span></div>";
    }
    html += "</div>";

    /* 班级在该科的表现 */
    const clsMap = C.classStats(st, e);
    let crows = "";
    for (const c of clsMap) {
      let cnt = 0, sum = 0, pass = 0;
      for (let i = 0; i < st.students.length; i++) {
        const s = st.students[i];
        if ((s.cls || "（未填班级）") !== c.cls) continue;
        const sc = C.getScore(st, s.id, crs.id, e);
        if (sc < 0) continue;
        cnt++; sum += sc; if (sc >= C.PASS) pass++;
      }
      if (cnt === 0) { crows += "<tr><td><b>" + esc(c.cls) + '</b></td><td class="num">0</td><td class="num">-</td><td class="num">-</td></tr>'; continue; }
      const avg = sum / cnt, pr = pass * 100 / cnt;
      crows += "<tr><td><b>" + esc(c.cls) + '</b></td><td class="num">' + cnt + '</td><td class="num"><b>' + C.f2(avg) + '</b></td><td><div class="cell-bar"><span class="mini-track"><span class="mini-fill ' +
        (pr >= 85 ? "green" : pr >= 70 ? "amber" : "red") + '" style="width:' + pct(pr) + '%"></span></span><span class="num">' + C.f1(pr) + "%</span></div></td></tr>";
    }
    html += '<div class="card"><h3>班级对比 <span class="tag">仅统计《' + esc(crs.name) + '》本场有效成绩</span></h3>' +
      UI.tableWrap('<th>班级</th><th class="num">有效人数</th><th class="num">平均分</th><th>及格率</th>', crows) + "</div>";

    if (st.role === C.ROLE_TEACHER) {
      const top = C.courseTop(st, cidx, e, 5);
      let tHtml = "";
      if (top.length) {
        tHtml = '<div class="top-list">';
        top.forEach(function (t, i) {
          const s = st.students[t.sidx];
          tHtml += '<div class="top-item"><span class="top-rank r' + (i < 3 ? (i + 1) : "n") + '">' + (i + 1) + '</span><span class="top-name"><b>' + esc(s.name) + "</b><em>" + esc(s.cls) + '</em></span><span class="top-score">' + C.f1(t.sc) + "<small> 分</small></span></div>";
        });
        tHtml += "</div>";
        tHtml += '<p class="foot-note">前 5 名（含第 5 名同分并列）；本名单仅老师可见。</p>';
      } else tHtml = '<p class="muted">暂无有效成绩。</p>';

      const bot = C.courseBottom(st, cidx, e, 5).filter(function (t) { return t.sc < C.PASS; });
      let bHtml = "";
      if (bot.length) {
        bHtml = '<div class="fail-chips">';
        bot.forEach(function (t) {
          const s = st.students[t.sidx];
          bHtml += '<span class="fail-chip" data-profile="' + esc(s.id) + '">' + esc(s.name) + " <b>" + C.f1(t.sc) + "</b></span>";
        });
        if (cs.fail > bot.length) bHtml += '<span class="muted">… 共 ' + cs.fail + " 人不及格</span>";
        bHtml += "</div>";
      }
      html += '<div class="grid c2 align-start">' +
        '<div class="card"><h3>本课程前 5 名 <span class="tag">同分并列</span></h3>' + tHtml + "</div>" +
        '<div class="card"><h3>需关注名单 <span class="tag">分数最低的不及格学生</span></h3>' + (bHtml || UI.alertBox("ok", "本课程没有不及格同学。")) + "</div>" +
        "</div>";
    } else {
      html += UI.alertBox("info", "🧑‍🎓 学生身份仅看课程统计，不显示其他同学的个人名单。");
    }
    content.innerHTML = html;
    bindCourseSelect(cidx, u);
  };

  function bindCourseSelect(cidx, u) {
    const sel = document.getElementById("course-sel");
    if (sel) sel.onchange = function (ev) { u.cidx = +ev.target.value; App.render(); };
  }

  /* ================= [7] 不及格预警 ================= */
  App.pages[7] = function (content) {
    const st = App.state, e = st.curexam;
    const fs = C.failSummary(st, e);
    const u = App.ui.warn || (App.ui.warn = { cid: "", cls: "" });
    const classes = [];
    for (const s of st.students) if (s.cls && classes.indexOf(s.cls) < 0) classes.push(s.cls);

    const filterRows = fs.rows.filter(function (r) {
      const stu = st.students[r.sidx], crs = st.courses[r.cidx];
      if (u.cid && crs.id !== u.cid) return false;
      if (u.cls && stu.cls !== u.cls) return false;
      return true;
    }).sort(function (a, b) { return a.cidx - b.cidx || a.sc - b.sc || st.students[a.sidx].id.localeCompare(st.students[b.sidx].id); });

    let html = "";
    if (fs.total === 0) {
      html += UI.alertBox("ok", "✅ " + esc(st.exams[e].name) + " 没有不及格记录，全员及格。");
    } else {
      html += UI.alertBox("error", "▲ " + esc(st.exams[e].name) + " 共 <b>" + fs.total + "</b> 人次不及格，涉及 <b>" + fs.students.length +
        "</b> 名学生、<b>" + fs.courses.length + "</b> 门课程，建议安排补考或集中辅导。");
    }

    html += '<div class="grid c4">' +
      UI.statCard({ icon: "⚠️", label: "不及格人次", value: fs.total, unit: "人次", tone: fs.total ? "red" : "green", foot: "当前考试：" + esc(st.exams[e].name) }) +
      UI.statCard({ icon: "🧑‍🎓", label: "涉及学生", value: fs.students.length, unit: "人", tone: "amber", foot: fs.students.length ? "最多一人 " + fs.students[0].cnt + " 门" : "—" }) +
      UI.statCard({ icon: "📚", label: "涉及课程", value: fs.courses.length, unit: "门", tone: "accent", foot: fs.courses.length ? "最严重：" + esc(fs.courses[0].name) + " " + fs.courses[0].cnt + " 人次" : "—" }) +
      UI.statCard({ icon: "🏫", label: "涉及班级", value: fs.classes.length, unit: "个", foot: fs.classes.length ? "最严重：" + esc(fs.classes[0].cls) + " " + fs.classes[0].cnt + " 人次" : "—" }) +
      "</div>";

    if (fs.total > 0) {
      html += '<div class="grid c2">';
      let crow = "";
      fs.courses.forEach(function (c) {
        const fb = Math.round(c.cnt / fs.courses[0].cnt * 100);
        crow += '<div class="dist-row"><span class="name">' + esc(c.name) + '</span><span class="track"><span class="fill red" style="width:' + Math.max(8, fb) +
          '%"></span></span><span class="cnt"><b>' + c.cnt + "</b> 人次</span></div>";
      });
      html += '<div class="card"><h3>按课程统计</h3>' + crow + "</div>";
      let srow = "";
      fs.students.slice(0, 8).forEach(function (s) {
        srow += '<div class="dist-row"><span class="name" title="' + esc(s.cls || "") + '">' + esc(s.name) + '</span><span class="track"><span class="fill amber" style="width:' +
          Math.max(8, Math.round(s.cnt / fs.students[0].cnt * 100)) + '%"></span></span><span class="cnt"><b>' + s.cnt + "</b> 门 · 最低 " + C.f1(s.min) + "</span></div>";
      });
      if (fs.students.length > 8) srow += '<p class="foot-note">仅显示不及格门数最多的前 8 名学生，共 ' + fs.students.length + " 人。</p>";
      html += '<div class="card"><h3>按学生统计 <span class="tag">不及格门数从多到少</span></h3>' + srow + "</div></div>";
    }

    html += '<div class="card toolbar-card"><div class="toolbar">' +
      '<div class="field"><label for="warn-cid">课程</label><select class="input" id="warn-cid"><option value="">全部课程</option>' +
      st.courses.map(function (c) { return '<option value="' + esc(c.id) + '"' + (u.cid === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="warn-cls">班级</label><select class="input" id="warn-cls"><option value="">全部班级</option>' +
      classes.map(function (c) { return '<option value="' + esc(c) + '"' + (u.cls === c ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></div>" +
      '<button class="btn gray sm" id="warn-reset">重置筛选</button>' +
      '<span class="muted small" style="margin-left:auto">当前筛选：<b>' + filterRows.length + "</b> 条</span></div></div>";

    let rows = "";
    for (const r of filterRows) {
      const stu = st.students[r.sidx], crs = st.courses[r.cidx];
      rows += "<tr><td class='mono'>" + esc(stu.id) + "</td><td><b>" + esc(stu.name) + "</b></td><td>" + esc(stu.cls || "-") + "</td><td>" + esc(crs.name) +
        '</td><td class="num"><b class="score-num fail">' + C.f1(r.sc) + "</b></td><td>" + UI.gradeBadge(r.sc) +
        '</td><td class="num"><button class="btn gray sm" data-profile="' + esc(stu.id) + '">档案</button></td></tr>';
    }
    if (!rows) rows = '<tr><td colspan="7"><div class="empty small-empty"><div class="empty-icon">✅</div><h3>' + (fs.total ? "当前筛选下没有不及格记录" : "全员及格") + "</h3><p>" + (fs.total ? "试试重置筛选。" : "本场考试没有需要预警的学生。") + "</p></div></td></tr>";
    html += '<div class="card"><div class="card-h"><h3>不及格明细 <span class="tag">按课程、分数从低到高</span></h3></div>' +
      UI.tableWrap('<th>学号</th><th>姓名</th><th>班级</th><th>课程</th><th class="num">分数</th><th>等级</th><th class="num">操作</th>', rows) + "</div>";

    content.innerHTML = html;
    document.getElementById("warn-cid").onchange = function (ev) { u.cid = ev.target.value; App.render(); };
    document.getElementById("warn-cls").onchange = function (ev) { u.cls = ev.target.value; App.render(); };
    document.getElementById("warn-reset").onclick = function () { App.ui.warn = { cid: "", cls: "" }; App.render(); };
  };
})();
