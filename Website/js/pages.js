/* =========================================================================
 * GradeSystemLite Web · pages.js
 * 十四个功能页渲染器。所有数字来自 core.js（与 C 程序同一套算法）。
 * ========================================================================= */
(function () {
  "use strict";
  const App = window.GSLApp;
  const C = App.C;
  const esc = App.esc;

  /* ---------- 公共组件 ---------- */
  function gradeBadge(s) {
    const g = C.gradeText(s);
    const cls = { "优秀": "g-excellent", "良好": "g-good", "中等": "g-mid", "及格": "g-pass", "不及格": "g-fail" }[g];
    return '<span class="badge ' + cls + '">' + g + "</span>";
  }
  function stateBadge(st, sid, cid, exam) {
    const s = C.scoreState(st, sid, cid, exam);
    if (s === C.ST_ABSENT) return '<span class="badge g-absent">缺考</span>';
    if (s === C.ST_NONE) return '<span class="badge g-none">未录入</span>';
    return gradeBadge(C.getScore(st, sid, cid, exam));
  }
  function bar(pct, cls) {
    const w = Math.max(0, Math.min(100, pct));
    return '<span class="bar-track"><span class="bar-fill ' + (cls || "") + '" style="width:' + w + '%"></span></span>';
  }
  function masteryBar(s) {
    let bars = Math.floor(s / 8.34);
    if (bars > 12) bars = 12;
    if (bars < 0) bars = 0;
    let html = '<span class="mono" style="letter-spacing:1px">';
    for (let i = 0; i < 12; i++)
      html += i < bars ? '<span style="color:var(--accent)">#</span>' : '<span style="color:#dee2e6">-</span>';
    return html + "</span>";
  }
  function starsHtml(wt) {
    const s = C.ratingStars(wt);
    let html = '<span class="stars">';
    for (const ch of s) html += ch === "*" ? "★" : '<span class="off">·</span>';
    return html + "</span>";
  }
  function examSummary(st, sid) {
    let html = '<div class="grid c3">';
    for (let e = 0; e < C.MAX_EXAMS; e++) {
      const ex = st.exams[e];
      if (C.countValid(st, sid, e) === 0) {
        const ab = C.countStudentState(st, C.findStudentById(st, sid), e, C.ST_ABSENT);
        const un = C.countStudentState(st, C.findStudentById(st, sid), e, C.ST_NONE);
        html += '<div class="stat-card"><div class="label">' + esc(ex.name) + " · " + esc(ex.date) + "</div>" +
          '<div class="value" style="font-size:15px">' + (ab === 0 ? "未录入 " + un + " 门" : "缺考 " + ab + " · 未录入 " + un) + "</div></div>";
      } else {
        html += '<div class="stat-card accent"><div class="label">' + esc(ex.name) + " · " + esc(ex.date) + "</div>" +
          '<div class="value">' + C.f2(C.weighted(st, sid, e)) + "<small> 加权均分</small></div></div>";
      }
    }
    return html + "</div>";
  }
  /* 老师用学生搜索框；返回 idx 或 -1 */
  function searchStudent(st, key) {
    key = C.cleanText(key);
    if (!key) return -1;
    return C.findStudent(st, key);
  }
  function studentSearchBar(value, placeholder) {
    return '<div class="inline-form mb">' +
      '<div class="field"><label>学号或姓名</label>' +
      '<input class="input" id="stu-key" value="' + esc(value || "") + '" placeholder="' + esc(placeholder || "例如 2023010102 或 田清扬") + '"></div>' +
      '<button class="btn" id="stu-search">查询</button></div>';
  }
  function bindStudentSearch(onFound) {
    const inp = document.getElementById("stu-key");
    const btn = document.getElementById("stu-search");
    const go = () => {
      const idx = searchStudent(App.state, inp.value);
      if (idx < 0) {
        App.toast("未找到「" + C.cleanText(inp.value) + "」", "err");
        return;
      }
      onFound(idx);
    };
    btn.onclick = go;
    inp.onkeydown = e => { if (e.key === "Enter") go(); };
  }
  function selfOrSearch(pageKey, renderFound) {
    const st = App.state;
    if (!st.students.length) {
      document.getElementById("content").innerHTML = '<div class="empty">暂无学生，请先新增学生或重置数据。</div>';
      return;
    }
    if (st.role === C.ROLE_STUDENT) { renderFound(st.selfIdx, true); return; }
    const saved = App.ui[pageKey];
    if (saved && saved.idx >= 0 && saved.idx < st.students.length) { renderFound(saved.idx, false); return; }
    const content = document.getElementById("content");
    content.innerHTML = '<div class="card">' + studentSearchBar("") +
      '<div class="foot-note">支持完整学号、完整姓名或姓名片段。学号示例：' + esc(st.students[0].id) + "，姓名示例：" + esc(st.students[0].name) + "</div></div>";
    bindStudentSearch(idx => { App.ui[pageKey] = { idx: idx }; App.render(); });
  }

  /* ================= [1] 成绩查询 ================= */
  App.pages[1] = function (content) {
    const st = App.state;
    selfOrSearch("query", (idx, isSelf) => {
      const stu = st.students[idx];
      const u = App.ui.query || (App.ui.query = {});
      const e = typeof u.exam === "number" ? u.exam : st.curexam;
      let html = "";
      if (isSelf) html += '<div class="alert info">学生身份：仅显示本人成绩</div>';
      html += '<div class="card"><h3>' + esc(stu.name) + ' <span class="tag">' + esc(stu.id) + " · " + esc(stu.cls) + "</span></h3>" +
        examSummary(st, stu.id) + "</div>";
      html += '<div class="card"><h3>成绩单 <span class="tag">选择考试</span></h3><div class="flex mb">';
      for (let k = 0; k < C.MAX_EXAMS; k++)
        html += '<button class="exam-btn' + (e === k ? " active" : "") + '" data-qexam="' + k + '">' + esc(st.exams[k].name) + "</button>";
      html += "</div>";
      if (C.countValid(st, stu.id, e) === 0) {
        const ab = C.countStudentState(st, idx, e, C.ST_ABSENT), un = C.countStudentState(st, idx, e, C.ST_NONE);
        html += '<div class="alert warn">' + esc(stu.name) + " 在「" + esc(st.exams[e].name) + "」没有有效成绩（缺考 " + ab + " 门，未录入 " + un + " 门）</div>";
      } else {
        const wt = C.weighted(st, stu.id, e);
        let head;
        if (C.rankReady(st, stu.id, e)) {
          const rc = C.rankInClass(st, idx, e), rk = C.buildRank(st, e);
          head = "总评 <b>" + C.f2(wt) + "</b> · 班内 <b>" + rc.rank + "/" + rc.total + "</b> · 年级 <b>" + rk.rankv[idx] + "/" + st.students.length + "</b>";
        } else {
          head = "已录 " + C.countValid(st, stu.id, e) + "/" + st.courses.length + " 门有效成绩，加权均分 <b>" + C.f2(wt) + "</b>（未排名）";
        }
        html += '<p class="mb">' + head + "</p>";
        html += '<table class="tbl"><thead><tr><th>课程</th><th class="num">学分</th><th class="num">成绩</th><th>等级</th><th class="num">课程均分</th><th class="num">相对</th><th>掌握情况</th></tr></thead><tbody>';
        let fail = 0, missing = 0, ungraded = 0, earned = 0;
        for (let i = 0; i < st.courses.length; i++) {
          const crs = st.courses[i];
          const s = C.getScore(st, stu.id, crs.id, e);
          html += "<tr><td>" + esc(crs.name) + '</td><td class="num">' + C.f1(crs.credit) + "</td>";
          if (s < 0) {
            const absent = C.scoreState(st, stu.id, crs.id, e) === C.ST_ABSENT;
            if (absent) missing++; else ungraded++;
            html += '<td class="num">' + (absent ? '<span class="badge g-absent">缺考</span>' : '<span class="badge g-none">未录入</span>') +
              '</td><td>-</td><td class="num">-</td><td class="num">-</td><td></td>';
          } else {
            const cs = C.statCourse(st, i, e);
            if (s < C.PASS) fail++; else earned += crs.credit;
            html += '<td class="num"><b>' + C.f1(s) + "</b></td><td>" + gradeBadge(s) +
              '</td><td class="num">' + C.f1(cs.avg) + '</td><td class="num">' + C.p1(s - cs.avg) +
              "</td><td>" + masteryBar(s) + "</td>";
          }
          html += "</tr>";
        }
        html += "</tbody></table>";
        if (fail > 0) {
          html += '<div class="alert error mt">▲ 本场有 ' + fail + " 门不及格" +
            (missing ? " · 缺考 " + missing + " 门" : "") + (ungraded ? " · 未录入 " + ungraded + " 门" : "") + "</div>";
        } else if (missing || ungraded) {
          html += '<div class="alert warn mt">▲ 无不及格，但' + (missing ? " 缺考 " + missing + " 门" : "") +
            (ungraded ? " 未录入 " + ungraded + " 门" : "") + "</div>";
        } else {
          html += '<div class="alert ok mt">√ 全部课程及格，已获学分 ' + C.f1(earned) + " / " + C.f1(C.creditTotal(st)) + "</div>";
        }
      }
      html += "</div>";
      if (!isSelf) html += '<button class="btn gray" id="q-back">← 换一个学生</button>';
      content.innerHTML = html;
      App.$all("[data-qexam]").forEach(el => {
        el.onclick = () => { u.exam = +el.dataset.qexam; App.render(); };
      });
      const back = document.getElementById("q-back");
      if (back) back.onclick = () => { App.ui.query = null; App.render(); };
    });
  };

  /* ================= [2] 数据总览 ================= */
  App.pages[2] = function (content) {
    const st = App.state, e = st.curexam;
    const se = C.statExam(st, e);
    const ab = C.countExamState(st, e, C.ST_ABSENT), un = C.countExamState(st, e, C.ST_NONE);
    let html = '<div class="grid c4">' +
      '<div class="stat-card"><div class="label">在校学生</div><div class="value">' + st.students.length + "<small> 人</small></div></div>" +
      '<div class="stat-card"><div class="label">开设课程</div><div class="value">' + st.courses.length + "<small> 门</small></div></div>" +
      '<div class="stat-card accent"><div class="label">总体均分（' + esc(st.exams[e].name) + '）</div><div class="value">' + (se.cnt ? C.f2(se.avg) : "-") + "</div></div>" +
      '<div class="stat-card green"><div class="label">及格率</div><div class="value">' + (se.cnt ? C.f1(se.passrate) + "<small>%</small>" : "-") + "</div></div></div>";
    html += '<div class="card mt">本场有效记录 <b>' + se.cnt + "</b> 条（缺考 <b>" + ab + "</b> 条，未录入 <b>" + un +
      "</b> 条） · 不及格 <b>" + se.fail + "</b> 人次 · 优秀 <b>" + se.excellent + "</b> 人次 · 标准差 <b>" +
      (se.cnt ? C.f2(se.stddev) : "-") + "</b></div>";

    html += '<div class="card"><h3>三次考试走势</h3><table class="tbl"><thead><tr><th>考试</th><th class="num">参评</th><th class="num">均分</th><th class="num">及格率</th><th class="num">不及格</th><th>走势</th></tr></thead><tbody>';
    for (let k = 0; k < C.MAX_EXAMS; k++) {
      const es = C.statExam(st, k);
      html += "<tr><td>" + esc(st.exams[k].name) + ' <span class="muted">' + esc(st.exams[k].date.slice(5)) + "</span></td>";
      if (es.cnt === 0) {
        const a2 = C.countExamState(st, k, C.ST_ABSENT), u2 = C.countExamState(st, k, C.ST_NONE);
        html += '<td class="num">0</td><td class="num">-</td><td class="num">-</td><td class="num">-</td><td>' +
          (a2 === 0 ? '<span class="badge g-none">未开考</span>' : a2 && u2 === 0 ? '<span class="badge g-absent">全部缺考</span>' : "缺考" + a2 + " 未录入" + u2) + "</td>";
      } else {
        let bars = Math.floor((es.avg - 50) / 2);
        bars = Math.max(0, Math.min(18, bars));
        html += '<td class="num">' + es.cnt + '</td><td class="num"><b>' + C.f2(es.avg) + '</b></td><td class="num">' +
          C.f1(es.passrate) + '%</td><td class="num">' + es.fail + '</td><td><span class="mono" style="color:var(--accent)">' +
          "#".repeat(bars) + "</span></td>";
      }
      html += "</tr>";
    }
    html += "</tbody></table>";
    const o = C.statExam(st, 0), f = C.statExam(st, 2);
    html += o.cnt && f.cnt
      ? '<p class="foot-note">' + esc(st.exams[0].name) + " " + C.f2(o.avg) + " → " + esc(st.exams[2].name) + " " + C.f2(f.avg) + "，整体 <b>" + C.p2(f.avg - o.avg) + "</b> 分</p>"
      : '<p class="foot-note">（三次考试还没凑齐成绩，暂时算不出整体变化）</p>';
    html += "</div>";

    html += '<div class="card"><h3>课程统计 <span class="tag">' + esc(st.exams[e].name) + '</span></h3><table class="tbl"><thead><tr><th>课程名称</th><th class="num">学分</th><th class="num">均分</th><th class="num">最高</th><th class="num">最低</th><th class="num">及格率</th><th class="num">不及格</th></tr></thead><tbody>';
    for (let i = 0; i < st.courses.length; i++) {
      const cs = C.statCourse(st, i, e);
      html += "<tr><td>" + esc(st.courses[i].name) + '</td><td class="num">' + C.f1(st.courses[i].credit) + "</td>";
      if (cs.cnt === 0) {
        const a2 = C.countCourseState(st, i, e, C.ST_ABSENT), u2 = C.countCourseState(st, i, e, C.ST_NONE);
        html += '<td class="num">-</td><td class="num">-</td><td class="num">-</td><td class="num">-</td><td class="num">' +
          (a2 === 0 ? "未录入" : "缺考" + a2 + " 未录入" + u2) + "</td>";
      } else {
        html += '<td class="num"><b>' + C.f2(cs.avg) + '</b></td><td class="num">' + C.f1(cs.max) + '</td><td class="num">' +
          C.f1(cs.min) + '</td><td class="num">' + C.f1(cs.passrate) + '%</td><td class="num">' + cs.fail + " 人</td>";
      }
      html += "</tr>";
    }
    html += "</tbody></table></div>";

    const classes = [];
    for (const s of st.students) if (!classes.includes(s.cls)) classes.push(s.cls);
    html += '<div class="card"><h3>班级对比</h3><table class="tbl"><thead><tr><th>班级</th><th class="num">人数</th><th class="num">加权均分</th></tr></thead><tbody>';
    for (const cls of classes) {
      let ccnt = 0, vcnt = 0, sum = 0;
      for (const s of st.students) {
        if (s.cls !== cls) continue;
        ccnt++;
        if (C.countValid(st, s.id, e) > 0) { sum += C.weighted(st, s.id, e); vcnt++; }
      }
      html += "<tr><td>" + esc(cls) + '</td><td class="num">' + ccnt + '</td><td class="num">' +
        (vcnt ? C.f2(sum / vcnt) : "-") + "</td></tr>";
    }
    html += "</tbody></table></div>";
    html += '<div class="alert warn">▲ 共有 ' + se.fail + " 人次不及格，可查看 [7] 不及格预警</div>";
    content.innerHTML = html;
  };

  /* ================= [3] 学生名单 ================= */
  App.pages[3] = function (content) {
    const st = App.state, e = st.curexam;
    const rk = C.buildRank(st, e);
    let html = '<div class="card"><h3>学生名单 <span class="tag">' + st.students.length + " 人 · 当前考试 " + esc(st.exams[e].name) + "</span></h3>" +
      '<table class="tbl"><thead><tr><th>学号</th><th>姓名</th><th>性别</th><th>专业</th><th>班级</th><th class="num">入学年份</th><th class="num">加权均分</th><th class="num">名次</th></tr></thead><tbody>';
    for (let i = 0; i < st.students.length; i++) {
      const s = st.students[i];
      const has = C.countValid(st, s.id, e) > 0;
      html += "<tr><td class='mono'>" + esc(s.id) + "</td><td><b>" + esc(s.name) + "</b></td><td>" + esc(s.sex) +
        "</td><td>" + esc(s.major) + "</td><td>" + esc(s.cls) + '</td><td class="num">' + s.year + "</td>" +
        '<td class="num">' + (has ? C.f1(C.weighted(st, s.id, e)) : '<span class="muted">无有效成绩</span>') + "</td>" +
        '<td class="num">' + (rk.rankv[i] ? '<span class="badge rank">' + rk.rankv[i] + "</span>" : '<span class="badge unranked">未排名</span>') + "</td></tr>";
    }
    html += "</tbody></table></div>";
    content.innerHTML = html;
  };

  /* ================= [4] 学生档案 ================= */
  App.pages[4] = function (content) {
    const st = App.state;
    selfOrSearch("profile", (idx, isSelf) => {
      const stu = st.students[idx];
      let html = "";
      if (isSelf) html += '<div class="alert info">学生身份：仅显示本人档案</div>';
      html += '<div class="card"><h3>' + esc(stu.name) + ' <span class="tag">' + esc(stu.id) + "</span></h3>" +
        '<div class="kv">' +
        '<div class="item"><div class="k">性别</div><div class="v">' + esc(stu.sex || "-") + "</div></div>" +
        '<div class="item"><div class="k">专业</div><div class="v" style="font-size:14px">' + esc(stu.major || "-") + "</div></div>" +
        '<div class="item"><div class="k">班级</div><div class="v" style="font-size:14px">' + esc(stu.cls || "-") + "</div></div>" +
        '<div class="item"><div class="k">入学年份</div><div class="v">' + stu.year + "</div></div>" +
        "</div></div>";
      html += '<div class="card"><h3>各场考试概况</h3><div class="grid c3">';
      for (let e = 0; e < C.MAX_EXAMS; e++) {
        const has = C.countValid(st, stu.id, e) > 0;
        html += '<div class="stat-card' + (has ? " accent" : "") + '"><div class="label">' + esc(st.exams[e].name) + " · " + esc(st.exams[e].date) + "</div>";
        if (!has) {
          html += '<div class="value" style="font-size:15px">无有效成绩</div>';
        } else {
          const ready = C.rankReady(st, stu.id, e);
          const rk = ready ? C.buildRank(st, e) : null;
          const rc = ready ? C.rankInClass(st, idx, e) : null;
          html += '<div class="value">' + C.f2(C.weighted(st, stu.id, e)) + "<small> 加权均分</small></div>" +
            '<div class="foot-note">GPA ' + C.f2(C.gpa(st, stu.id, e)) + " · 已获学分 " + C.f1(C.creditEarned(st, stu.id, e)) + " / " + C.f1(C.creditTotal(st)) +
            (ready ? "<br>年级 " + rk.rankv[idx] + "/" + st.students.length + " · 班内 " + rc.rank + "/" + rc.total : "<br>未排名（需全科有效）") + "</div>";
        }
        html += "</div>";
      }
      html += "</div></div>";
      html += '<div class="card"><h3>各科成绩一览 <span class="tag">三场考试</span></h3><table class="tbl"><thead><tr><th>课程</th><th class="num">学分</th>';
      for (let e = 0; e < C.MAX_EXAMS; e++) html += "<th>" + esc(st.exams[e].name) + "</th>";
      html += "</tr></thead><tbody>";
      for (let i = 0; i < st.courses.length; i++) {
        html += "<tr><td>" + esc(st.courses[i].name) + '</td><td class="num">' + C.f1(st.courses[i].credit) + "</td>";
        for (let e = 0; e < C.MAX_EXAMS; e++) {
          const s = C.getScore(st, stu.id, st.courses[i].id, e);
          const state = C.scoreState(st, stu.id, st.courses[i].id, e);
          html += "<td>" + (state === C.ST_VALUE ? "<b>" + C.f1(s) + "</b> " + gradeBadge(s)
            : state === C.ST_ABSENT ? '<span class="badge g-absent">缺考</span>' : '<span class="badge g-none">未录入</span>') + "</td>";
        }
        html += "</tr>";
      }
      html += "</tbody></table></div>";
      if (!isSelf) html += '<button class="btn gray" id="p-back">← 换一个学生</button>';
      content.innerHTML = html;
      const back = document.getElementById("p-back");
      if (back) back.onclick = () => { App.ui.profile = null; App.render(); };
    });
  };

  /* ================= [5] 成绩排名 ================= */
  App.pages[5] = function (content) {
    const st = App.state, e = st.curexam;
    const rk = C.buildRank(st, e);
    const isSelf = st.role === C.ROLE_STUDENT;
    let html = "";
    let order = rk.order, top = order.length;
    if (isSelf) {
      html += '<div class="alert info">学生身份：仅显示本人排名，不显示其他同学。</div>';
      order = [st.selfIdx]; top = 1;
    } else {
      const u = App.ui.rank || (App.ui.rank = {});
      html += '<div class="card"><div class="inline-form">' +
        '<div class="field"><label>显示前多少名？（留空显示全部 ' + st.students.length + " 人）</label>" +
        '<input class="input" id="rank-top" value="' + esc(u.topInput || "") + '" placeholder="1-' + st.students.length + ' 的整数"></div>' +
        '<button class="btn" id="rank-go">显示</button></div>' +
        '<div class="err-msg" id="rank-err" style="display:none"></div></div>';
      if (typeof u.top === "number") top = u.top;
    }
    html += '<div class="card"><h3>排名表 <span class="tag">' + esc(st.exams[e].name) + " · 全科有效才参评</span></h3>" +
      '<table class="tbl"><thead><tr><th class="num">名次</th><th>学号</th><th>姓名</th><th>班级</th><th class="num">均分</th><th class="num">GPA</th><th>评级</th></tr></thead><tbody>';
    for (let i = 0; i < top && i < order.length; i++) {
      const sidx = order[i], stu = st.students[sidx];
      const has = C.countValid(st, stu.id, e) > 0;
      let rankCell, avgCell, gpaCell, rateCell;
      if (!has) {
        rankCell = "-"; avgCell = '<span class="muted">无有效成绩</span>'; gpaCell = "-"; rateCell = '<span class="badge unranked">不评级</span>';
      } else if (rk.rankv[sidx] === 0) {
        rankCell = "-"; avgCell = C.f1(C.weighted(st, stu.id, e)); gpaCell = C.f2(C.gpa(st, stu.id, e));
        rateCell = '<span class="badge unranked">未排名</span>';
      } else {
        const wt = C.weighted(st, stu.id, e);
        rankCell = '<span class="badge rank">' + rk.rankv[sidx] + "</span>";
        avgCell = C.f1(wt); gpaCell = C.f2(C.gpa(st, stu.id, e)); rateCell = starsHtml(wt);
      }
      html += "<tr><td class='num'>" + rankCell + "</td><td class='mono'>" + esc(stu.id) + "</td><td><b>" + esc(stu.name) +
        "</b></td><td>" + esc(stu.cls) + '</td><td class="num">' + avgCell + '</td><td class="num">' + gpaCell +
        "</td><td>" + rateCell + "</td></tr>";
    }
    html += "</tbody></table>";
    if (!isSelf) html += '<p class="foot-note">同分同名次，下一名跳号；缺考或未录入哪怕一门都显示「未排名」，排在末尾不占数字名次。</p>';
    html += "</div>";
    content.innerHTML = html;
    if (!isSelf) {
      const go = () => {
        const inp = document.getElementById("rank-top");
        const err = document.getElementById("rank-err");
        const raw = C.cleanText(inp.value);
        const u = App.ui.rank;
        u.topInput = inp.value;
        if (raw === "") { u.top = st.students.length; App.render(); return; }
        const n = C.parseChoiceInt(raw, 1, st.students.length);
        if (n < 0) {
          err.textContent = "请输入 1-" + st.students.length + " 的整数，或直接留空显示全部。";
          err.style.display = "block";
          inp.classList.add("err");
          return;
        }
        u.top = n;
        App.render();
      };
      document.getElementById("rank-go").onclick = go;
      document.getElementById("rank-top").onkeydown = ev => { if (ev.key === "Enter") go(); };
    }
  };

  /* ================= [6] 课程分析 ================= */
  App.pages[6] = function (content) {
    const st = App.state, e = st.curexam;
    const u = App.ui.course || (App.ui.course = {});
    const cidx = typeof u.cidx === "number" ? u.cidx : 0;
    const crs = st.courses[cidx];
    let html = '<div class="card"><div class="field"><label>选择课程</label><select class="input" id="course-sel">';
    for (let i = 0; i < st.courses.length; i++)
      html += '<option value="' + i + '"' + (i === cidx ? " selected" : "") + ">" + esc(st.courses[i].name) + "（" + esc(st.courses[i].id) + "）</option>";
    html += "</select></div></div>";
    const cs = C.statCourse(st, cidx, e);
    if (cs.cnt === 0) {
      const ab = C.countCourseState(st, cidx, e, C.ST_ABSENT), un = C.countCourseState(st, cidx, e, C.ST_NONE);
      html += '<div class="card"><div class="alert warn">《' + esc(crs.name) + "》在" + esc(st.exams[e].name) +
        (ab === 0 ? "没有成绩记录（未录入 " + un + " 条）" : "没有有效成绩（缺考 " + ab + " 条，未录入 " + un + " 条）") + "</div>";
      let total = 0, parts = [];
      for (let k = 0; k < C.MAX_EXAMS; k++) {
        let cnt = 0;
        for (const r of st.scores) if (r.exam === k && r.cid === crs.id && r.sc >= 0) cnt++;
        total += cnt;
        parts.push(esc(st.exams[k].name) + " " + cnt + " 条");
      }
      html += '<p class="muted">该科各场有效成绩条数：' + parts.join(" · ") + (total === 0 ? "（尚无任何有效成绩）" : "") + "</p>" +
        '<p class="foot-note">可用 [12] 切换考试查看，或到 [8] 成绩录入补录。</p></div>';
    } else {
      html += '<div class="card"><h3>' + esc(crs.name) + ' <span class="tag">' + esc(crs.id) + " · " + C.f1(crs.credit) + " 学分 · " + esc(crs.teacher) + "</span></h3>" +
        '<div class="grid c4">' +
        '<div class="stat-card accent"><div class="label">平均分</div><div class="value">' + C.f2(cs.avg) + "</div></div>" +
        '<div class="stat-card"><div class="label">参评人数</div><div class="value">' + cs.cnt + "</div></div>" +
        '<div class="stat-card green"><div class="label">及格率</div><div class="value">' + C.f1(cs.passrate) + "<small>%</small></div></div>" +
        '<div class="stat-card amber"><div class="label">优秀率</div><div class="value">' + C.f1(cs.excellentrate) + "<small>%</small></div></div></div>" +
        '<div class="kv mt">' +
        '<div class="item"><div class="k">中位数</div><div class="v">' + C.f1(cs.median) + "</div></div>" +
        '<div class="item"><div class="k">最高分</div><div class="v">' + C.f1(cs.max) + "</div></div>" +
        '<div class="item"><div class="k">最低分</div><div class="v">' + C.f1(cs.min) + "</div></div>" +
        '<div class="item"><div class="k">标准差</div><div class="v">' + C.f2(cs.stddev) + "</div></div>" +
        '<div class="item"><div class="k">不及格</div><div class="v">' + cs.fail + " 人</div></div>" +
        '<div class="item"><div class="k">缺考 / 未录入</div><div class="v" style="font-size:14px">' +
        C.countCourseState(st, cidx, e, C.ST_ABSENT) + " / " + C.countCourseState(st, cidx, e, C.ST_NONE) + "</div></div></div></div>";
      const segs = [0, 0, 0, 0, 0];
      for (const r of st.scores) {
        if (r.exam !== e || r.cid !== crs.id || r.sc < 0) continue;
        if (r.sc >= 90) segs[0]++; else if (r.sc >= 80) segs[1]++; else if (r.sc >= 70) segs[2]++;
        else if (r.sc >= 60) segs[3]++; else segs[4]++;
      }
      const names = ["90-100 优秀", "80-89 良好", "70-79 中等", "60-69 及格", "0-59 不及格"];
      const colors = ["var(--green)", "#1971c2", "var(--accent)", "var(--amber)", "var(--red)"];
      html += '<div class="card"><h3>分数段分布</h3>';
      const maxSeg = Math.max.apply(null, segs.concat([1]));
      for (let i = 0; i < 5; i++) {
        html += '<div class="dist-row"><span class="name">' + names[i] + '</span>' +
          '<span class="track"><span class="fill" style="width:' + (segs[i] / maxSeg * 100) + "%;background:" + colors[i] + '"></span></span>' +
          '<span class="cnt">' + segs[i] + " 人（" + C.f1(cs.cnt ? segs[i] * 100 / cs.cnt : 0) + "%）</span></div>";
      }
      html += "</div>";
      if (st.role === C.ROLE_TEACHER) {
        const order = st.students.map((s, i) => i).sort((a, b) =>
          C.getScore(st, st.students[b].id, crs.id, e) - C.getScore(st, st.students[a].id, crs.id, e) || a - b);
        let top5 = [];
        for (let i = 0; i < order.length && top5.length < 5; i++) {
          const s = C.getScore(st, st.students[order[i]].id, crs.id, e);
          if (s < 0) continue;
          top5.push(esc(st.students[order[i]].name) + "（" + C.f1(s) + "）");
        }
        html += '<div class="card"><h3>本课程前 5 名</h3><p>' + (top5.join(" · ") || "无") + "</p></div>";
      } else {
        html += '<div class="alert info">学生身份仅看课程统计，不显示其他同学的个人名单。</div>';
      }
    }
    content.innerHTML = html;
    document.getElementById("course-sel").onchange = ev => { u.cidx = +ev.target.value; App.render(); };
  };

  /* ================= [7] 不及格预警 ================= */
  App.pages[7] = function (content) {
    const st = App.state, e = st.curexam;
    let rows = [], n = 0;
    for (const stu of st.students)
      for (const crs of st.courses) {
        const s = C.getScore(st, stu.id, crs.id, e);
        if (s >= 0 && s < C.PASS) { rows.push({ stu: stu, crs: crs, s: s }); n++; }
      }
    let html = '<div class="alert ' + (n ? "error" : "ok") + '">' + esc(st.exams[e].name) + "：共 <b>" + n + "</b> 人次不及格" +
      (n ? "，建议安排补考或辅导" : "，全员及格") + "</div>";
    if (n) {
      html += '<div class="card"><table class="tbl"><thead><tr><th>学号</th><th>姓名</th><th>班级</th><th>课程</th><th class="num">分数</th><th>等级</th></tr></thead><tbody>';
      for (const r of rows)
        html += "<tr><td class='mono'>" + esc(r.stu.id) + "</td><td><b>" + esc(r.stu.name) + "</b></td><td>" + esc(r.stu.cls) +
          "</td><td>" + esc(r.crs.name) + '</td><td class="num"><b style="color:var(--red)">' + C.f1(r.s) + "</b></td><td>" + gradeBadge(r.s) + "</td></tr>";
      html += "</tbody></table></div>";
    }
    content.innerHTML = html;
  };

  /* ================= [8] 成绩录入 ================= */
  App.pages[8] = function (content) {
    const st = App.state;
    const u = App.ui.entry || (App.ui.entry = {});
    const e = typeof u.exam === "number" ? u.exam : st.curexam;
    let html = '<div class="card"><div class="inline-form">' +
      '<div class="field"><label>学生</label><select class="input" id="entry-stu">';
    for (let i = 0; i < st.students.length; i++)
      html += '<option value="' + i + '"' + (u.sidx === i ? " selected" : "") + ">" + esc(st.students[i].name) + "（" + esc(st.students[i].id) + "）</option>";
    html += '</select></div><div class="field"><label>考试</label><select class="input" id="entry-exam">';
    for (let k = 0; k < C.MAX_EXAMS; k++)
      html += '<option value="' + k + '"' + (e === k ? " selected" : "") + ">" + esc(st.exams[k].name) + "</option>";
    html += "</select></div></div>" +
      '<p class="foot-note">规则：0-100 为有效成绩（0 分也算）；-1 为缺考；留空跳过不改。小数四舍五入保留一位。非法输入会提示并重问同一门。</p></div>';
    const sidx = Math.min(typeof u.sidx === "number" ? u.sidx : 0, st.students.length - 1);
    if (sidx < 0) { content.innerHTML = '<div class="empty">暂无学生，请先新增学生或重置数据。</div>'; return; }
    const stu = st.students[sidx];
    html += '<div class="card"><h3>' + esc(stu.name) + " · " + esc(st.exams[e].name) + '</h3><div id="entry-rows">';
    for (let i = 0; i < st.courses.length; i++) {
      const crs = st.courses[i];
      const state = C.scoreState(st, stu.id, crs.id, e);
      const cur = state === C.ST_VALUE ? C.f1(C.getScore(st, stu.id, crs.id, e))
        : state === C.ST_ABSENT ? "缺考" : "未录入";
      html += '<div class="entry-row" data-cidx="' + i + '">' +
        '<span class="cname">' + esc(crs.name) + '</span>' +
        '<span class="cur">' + stateBadge(st, stu.id, crs.id, e) + ' <span class="muted mono">' + cur + "</span></span>" +
        '<input class="input entry-inp" placeholder="0-100 / -1" data-cidx="' + i + '">' +
        '<button class="btn sm entry-go" data-cidx="' + i + '">录入</button>' +
        '<button class="btn sm gray entry-del" data-cidx="' + i + '" title="删除记录，恢复为未录入">清除</button>' +
        '<span class="msg err-msg" style="display:none"></span></div>';
    }
    html += "</div></div>";
    content.innerHTML = html;
    document.getElementById("entry-stu").onchange = ev => { u.sidx = +ev.target.value; App.render(); };
    document.getElementById("entry-exam").onchange = ev => { u.exam = +ev.target.value; App.render(); };
    App.$all(".entry-go").forEach(btn => {
      btn.onclick = () => {
        const i = +btn.dataset.cidx;
        const row = btn.closest(".entry-row");
        const inp = row.querySelector(".entry-inp");
        const msg = row.querySelector(".msg");
        const pr = C.parseScore(inp.value);
        if (pr.state === "invalid") {
          msg.textContent = "非法成绩：请输入 0-100 的数字或 -1（缺考），留空跳过。";
          msg.style.display = "inline";
          inp.classList.add("err");
          inp.focus(); inp.select();
          return;
        }
        if (pr.state === "none") {
          msg.textContent = "已跳过（未改动）";
          msg.style.display = "inline";
          msg.style.color = "var(--muted)";
          return;
        }
        C.setScore(st, stu.id, st.courses[i].id, e, pr.value);
        App.toast(st.courses[i].name + "：已记录 " + (pr.value < 0 ? "缺考" : C.f1(pr.value)), "ok");
        App.render();
      };
    });
    App.$all(".entry-del").forEach(btn => {
      btn.onclick = () => {
        const i = +btn.dataset.cidx;
        const cid = st.courses[i].id;
        const before = st.scores.length;
        st.scores = st.scores.filter(r => !(r.sid === stu.id && r.cid === cid && r.exam === e));
        if (st.scores.length !== before) { st.dirty = true; App.toast("已清除，恢复为未录入", "ok"); }
        App.render();
      };
    });
    App.$all(".entry-inp").forEach(inp => {
      inp.onkeydown = ev => {
        if (ev.key === "Enter") inp.closest(".entry-row").querySelector(".entry-go").click();
      };
    });
  };

  /* ================= [9] 学生管理 ================= */
  App.pages[9] = function (content) {
    const st = App.state;
    const u = App.ui.sadmin || (App.ui.sadmin = { tab: "add" });
    let html = '<div class="card"><div class="flex">' +
      [["add", "新增学生"], ["del", "删除学生"], ["edit", "修改资料"]].map(t =>
        '<button class="exam-btn' + (u.tab === t[0] ? " active" : "") + '" data-tab="' + t[0] + '">' + t[1] + "</button>").join("") +
      "</div></div>";
    if (u.tab === "add") {
      html += '<div class="card"><h3>新增学生</h3>' +
        '<div class="grid c2">' +
        '<div class="field"><label>学号 *</label><input class="input" id="a-id" placeholder="完整学号，精确查重"></div>' +
        '<div class="field"><label>姓名 *</label><input class="input" id="a-name"></div>' +
        '<div class="field"><label>性别</label><select class="input" id="a-sex"><option>男</option><option>女</option></select></div>' +
        '<div class="field"><label>入学年份</label><input class="input" id="a-year" value="2026"></div>' +
        '<div class="field"><label>专业</label><input class="input" id="a-major"></div>' +
        '<div class="field"><label>班级</label><input class="input" id="a-cls"></div>' +
        '</div><div class="err-msg" id="a-err" style="display:none"></div>' +
        '<button class="btn mt" id="a-go">新增</button>' +
        '<p class="foot-note">必填项不能为空；不能含英文逗号、竖线或控制字符；学号只与完整学号比对查重。</p></div>';
    } else if (u.tab === "del") {
      html += '<div class="card"><h3>删除学生</h3>' +
        '<div class="field"><label>选择学生</label><select class="input" id="d-sel">' +
        st.students.map((s, i) => '<option value="' + i + '">' + esc(s.name) + "（" + esc(s.id) + "）</option>").join("") +
        '</select></div><div class="alert warn">删除会同时清除该生的全部成绩记录，且不可撤销（除非重置数据）。</div>' +
        '<button class="btn danger" id="d-go">删除</button></div>';
    } else {
      const sidx = Math.min(typeof u.editIdx === "number" ? u.editIdx : 0, st.students.length - 1);
      if (sidx < 0) { content.innerHTML = '<div class="empty">暂无学生。</div>'; return; }
      const stu = st.students[sidx];
      html += '<div class="card"><h3>修改资料 <span class="tag">学号不可改 · 留空保留原值 · 输入 - 清空可空项</span></h3>' +
        '<div class="field"><label>选择学生</label><select class="input" id="e-sel">' +
        st.students.map((s, i) => '<option value="' + i + '"' + (i === sidx ? " selected" : "") + ">" + esc(s.name) + "（" + esc(s.id) + "）</option>").join("") +
        "</select></div>" +
        '<div class="grid c2">' +
        '<div class="field"><label>学号（只读）</label><input class="input" value="' + esc(stu.id) + '" disabled></div>' +
        '<div class="field"><label>姓名（当前：' + esc(stu.name) + '）</label><input class="input" id="e-name" placeholder="留空保留"></div>' +
        '<div class="field"><label>性别（当前：' + esc(stu.sex || "空") + '）</label><input class="input" id="e-sex" placeholder="留空保留，- 清空"></div>' +
        '<div class="field"><label>专业（当前：' + esc(stu.major || "空") + '）</label><input class="input" id="e-major" placeholder="留空保留，- 清空"></div>' +
        '<div class="field"><label>班级（当前：' + esc(stu.cls || "空") + '）</label><input class="input" id="e-cls" placeholder="留空保留，- 清空"></div>' +
        '<div class="field"><label>入学年份（当前：' + stu.year + '）</label><input class="input" id="e-year" placeholder="留空保留"></div>' +
        '</div><div class="err-msg" id="e-err" style="display:none"></div>' +
        '<button class="btn mt" id="e-go">确认修改</button>' +
        '<p class="foot-note">修改在临时副本上进行，全部字段确认无误且确有变化时才替换原记录。</p></div>';
    }
    content.innerHTML = html;
    App.$all("[data-tab]").forEach(el => { el.onclick = () => { u.tab = el.dataset.tab; App.render(); }; });

    function fieldErr(id, msg) {
      const err = document.getElementById(id);
      err.textContent = msg; err.style.display = "block";
    }
    function validField(v, label, required, max) {
      if (required && !v) return label + "不能为空";
      if (v && !C.textIsValid(v)) return label + "含非法字符（逗号/竖线/控制字符）";
      if (v && v.length > max) return label + "过长（最多 " + max + " 字符）";
      return null;
    }
    if (u.tab === "add") {
      document.getElementById("a-go").onclick = () => {
        const id = C.cleanText(document.getElementById("a-id").value);
        const name = C.cleanText(document.getElementById("a-name").value);
        const sex = C.cleanText(document.getElementById("a-sex").value);
        const major = C.cleanText(document.getElementById("a-major").value);
        const cls = C.cleanText(document.getElementById("a-cls").value);
        const yearRaw = C.cleanText(document.getElementById("a-year").value);
        let m = validField(id, "学号", true, 16) || validField(name, "姓名", true, 32) ||
          validField(sex, "性别", false, 8) || validField(major, "专业", false, 64) || validField(cls, "班级", false, 64);
        if (m) { fieldErr("a-err", m); return; }
        if (C.findStudentById(st, id) >= 0) { fieldErr("a-err", "学号已存在：" + id); return; }
        if (!/^[0-9]{4}$/.test(yearRaw) || +yearRaw < 1900 || +yearRaw > 2999) { fieldErr("a-err", "入学年份需为 1900-2999 的四位数字"); return; }
        if (st.students.length >= C.MAX_STUDENTS) { fieldErr("a-err", "学生数已达上限"); return; }
        st.students.push({ id: id, name: name, sex: sex, major: major, cls: cls, year: +yearRaw });
        st.dirty = true;
        App.toast("已新增学生：" + name, "ok");
        App.render();
      };
    } else if (u.tab === "del") {
      document.getElementById("d-go").onclick = () => {
        const i = +document.getElementById("d-sel").value;
        const stu = st.students[i];
        App.confirm("删除学生", "将删除 <b>" + esc(stu.name) + "（" + esc(stu.id) + "）</b> 及其全部成绩记录。确定吗？", () => {
          st.students.splice(i, 1);
          st.scores = st.scores.filter(r => r.sid !== stu.id);
          st.dirty = true;
          if (st.selfIdx === i) st.selfIdx = -1;
          else if (st.selfIdx > i) st.selfIdx--;
          App.ui.sadmin = { tab: "del" };
          App.toast("已删除：" + stu.name, "ok");
          App.render();
        }, "删除");
      };
    } else {
      document.getElementById("e-sel").onchange = ev => { u.editIdx = +ev.target.value; App.render(); };
      document.getElementById("e-go").onclick = () => {
        const i = typeof u.editIdx === "number" ? u.editIdx : 0;
        const orig = st.students[i];
        const tmp = Object.assign({}, orig);
        const name = C.cleanText(document.getElementById("e-name").value);
        const sex = C.cleanText(document.getElementById("e-sex").value);
        const major = C.cleanText(document.getElementById("e-major").value);
        const cls = C.cleanText(document.getElementById("e-cls").value);
        const yearRaw = C.cleanText(document.getElementById("e-year").value);
        let m = null;
        if (name) m = validField(name, "姓名", true, 32);
        if (!m && sex && sex !== "-") m = validField(sex, "性别", false, 8);
        if (!m && major && major !== "-") m = validField(major, "专业", false, 64);
        if (!m && cls && cls !== "-") m = validField(cls, "班级", false, 64);
        if (m) { fieldErr("e-err", m); return; }
        if (yearRaw && (!/^[0-9]{4}$/.test(yearRaw) || +yearRaw < 1900 || +yearRaw > 2999)) {
          fieldErr("e-err", "入学年份需为 1900-2999 的四位数字"); return;
        }
        if (name) tmp.name = name;
        if (sex) tmp.sex = sex === "-" ? "" : sex;
        if (major) tmp.major = major === "-" ? "" : major;
        if (cls) tmp.cls = cls === "-" ? "" : cls;
        if (yearRaw) tmp.year = +yearRaw;
        const changed = ["name", "sex", "major", "cls", "year"].some(k => tmp[k] !== orig[k]);
        if (!changed) { fieldErr("e-err", "没有任何改动"); return; }
        st.students[i] = tmp;
        st.dirty = true;
        App.toast("已修改：" + tmp.name, "ok");
        App.render();
      };
    }
  };

  /* ================= [10] 报表导出 ================= */
  App.pages[10] = function (content) {
    const st = App.state, e = st.curexam;
    const en = st.exams[e].name;
    const items = [
      { title: "成绩总表_" + en + ".csv", desc: "一行一个学生：各科成绩（缺考/未录入分开）+ 加权均分 + GPA。",
        fn: () => C.exportGradeTable(st, e), mime: "text/csv" },
      { title: "三次考试对比.csv", desc: "三场加权均分 + 期末-开学变化 + 期末各科成绩。",
        fn: () => C.exportExamComparison(st), mime: "text/csv" },
      { title: "成绩分析报告_" + en + ".txt", desc: "纯文本报告：总体统计、三次考试、各课程、不及格名单，可直接打印。",
        fn: () => C.exportAnalysisReport(st, e), mime: "text/plain" }
    ];
    let html = '<div class="alert info">当前考试：<b>' + esc(en) + "</b>。导出的文件为 UTF-8（带 BOM），Excel 可直接打开；下载由浏览器保存到你的下载目录。</div>";
    for (let i = 0; i < items.length; i++) {
      html += '<div class="card flex spread"><div><h3 style="margin-bottom:4px">' + esc(items[i].title) + "</h3>" +
        '<p class="muted">' + items[i].desc + '</p></div><button class="btn" data-exp="' + i + '">📥 下载</button></div>';
    }
    content.innerHTML = html;
    App.$all("[data-exp]").forEach(el => {
      el.onclick = () => {
        const it = items[+el.dataset.exp];
        App.download(it.title, it.fn(), it.mime);
        App.toast("已生成：" + it.title, "ok");
      };
    });
  };

  /* ================= [11] AI 助手 ================= */
  App.pages[11] = function (content) {
    const st = App.state;
    const isSelf = st.role === C.ROLE_STUDENT;
    const chips = isSelf
      ? ["我的期中考考得怎么样", "我的排名", "我的趋势", "全班及格率多少", "哪门课最难"]
      : ["田清扬期中考考得怎么样", "田清扬排第几", "谁不及格", "全班及格率多少", "预测田清扬下次考多少分", "哪门课最难"];
    let html = '<div class="card"><h3>AI 助手 <span class="tag">本地规则版 · 不联网 · 每个数字都由 C 算法现算</span></h3>' +
      '<div class="ai-chips">' + chips.map(c => '<button class="chip" data-q="' + esc(c) + '">' + esc(c) + "</button>").join("") + "</div>" +
      '<div class="ai-log" id="ai-log">';
    if (!App.aiLog.length)
      html += '<div class="ai-a">你好！我是离线规则助手。' + (isSelf ? "学生身份可以问本人或班级统计。" : "可以问学生成绩、排名、统计和预测。") + "点上面的示例或直接输入问题。</div>";
    for (const m of App.aiLog)
      html += m.q ? '<div class="ai-q">' + esc(m.q) + "</div>" : '<div class="ai-a">' + esc(m.a) + "</div>";
    html += '</div><div class="ai-input-row"><input class="input" id="ai-inp" placeholder="输入问题，回车发送">' +
      '<button class="btn" id="ai-send">发送</button></div></div>';
    content.innerHTML = html;
    const send = (q) => {
      q = C.cleanText(q);
      if (!q) return;
      const ans = C.aiAnswer(st, q, st.role, st.selfIdx, st.curexam);
      App.aiLog.push({ q: q }, { a: ans.lines.join("\n") });
      App.render();
      const log = document.getElementById("ai-log");
      if (log) log.scrollIntoView({ block: "end" });
    };
    document.getElementById("ai-send").onclick = () => send(document.getElementById("ai-inp").value);
    document.getElementById("ai-inp").onkeydown = ev => { if (ev.key === "Enter") send(ev.target.value); };
    App.$all(".chip").forEach(el => { el.onclick = () => send(el.dataset.q); });
  };

  /* ================= [12] 切换考试 ================= */
  App.pages[12] = function (content) {
    const st = App.state;
    let html = '<div class="alert info">切换考试只改变「当前看哪一场」，不改成绩也不写文件。</div><div class="grid c3">';
    for (let e = 0; e < C.MAX_EXAMS; e++) {
      const es = C.statExam(st, e);
      html += '<div class="card" style="cursor:pointer;margin-bottom:0' + (st.curexam === e ? ";border-color:var(--accent);border-width:2px" : "") + '" data-ex="' + e + '">' +
        "<h3>" + esc(st.exams[e].name) + (st.curexam === e ? ' <span class="badge rank">当前</span>' : "") + "</h3>" +
        '<p class="muted mb">考期：' + esc(st.exams[e].date) + "</p>" +
        '<div class="kv"><div class="item"><div class="k">参评</div><div class="v">' + es.cnt + "</div></div>" +
        '<div class="item"><div class="k">均分</div><div class="v">' + (es.cnt ? C.f2(es.avg) : "-") + "</div></div>" +
        '<div class="item"><div class="k">及格率</div><div class="v">' + (es.cnt ? C.f1(es.passrate) + "%" : "-") + "</div></div></div></div>";
    }
    html += "</div>";
    content.innerHTML = html;
    App.$all("[data-ex]").forEach(el => {
      el.onclick = () => {
        st.curexam = +el.dataset.ex;
        App.toast("已切换到：" + st.exams[st.curexam].name, "ok");
        App.render();
      };
    });
  };

  /* ================= [13] 趋势预测 ================= */
  function trendSVG(ft, pred, examNames) {
    const W = 680, H = 280, padL = 46, padR = 30, padT = 24, padB = 40;
    const vals = [];
    for (let e = 0; e < 3; e++) if (ft.has[e]) vals.push(ft.y[e]);
    vals.push(pred);
    let lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    const span = Math.max(hi - lo, 4);
    lo = Math.max(0, lo - span * 0.2); hi = Math.min(100, hi + span * 0.2);
    if (hi - lo < 4) { hi = Math.min(100, lo + 4); }
    const X = i => padL + (i - 1) * (W - padL - padR) / 3;
    const Y = v => padT + (hi - v) * (H - padT - padB) / (hi - lo);
    let s = '<svg class="trend-svg" viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg">';
    for (let g = 0; g <= 4; g++) {
      const v = lo + (hi - lo) * g / 4, y = Y(v);
      s += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="#e3e8f0" stroke-width="1"/>';
      s += '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="#6b7280">' + v.toFixed(0) + "</text>";
    }
    const labels = [examNames[0], examNames[1], examNames[2], "预测"];
    for (let i = 1; i <= 4; i++)
      s += '<text x="' + X(i) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="12" fill="#6b7280">' + labels[i - 1] + "</text>";
    if (ft.n >= 2)
      s += '<line x1="' + X(1) + '" y1="' + Y(ft.a + ft.b) + '" x2="' + X(4) + '" y2="' + Y(ft.a + ft.b * 4) + '" stroke="#3b5bdb" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.6"/>';
    for (let e = 0; e < 3; e++) {
      if (!ft.has[e]) continue;
      s += '<circle cx="' + X(e + 1) + '" cy="' + Y(ft.y[e]) + '" r="5" fill="#3b5bdb"/>';
      s += '<text x="' + X(e + 1) + '" y="' + (Y(ft.y[e]) - 10) + '" text-anchor="middle" font-size="11" fill="#1f2937">' + ft.y[e].toFixed(2) + "</text>";
    }
    s += '<circle cx="' + X(4) + '" cy="' + Y(pred) + '" r="6" fill="#fff" stroke="#e8590c" stroke-width="2.5"/>';
    s += '<text x="' + X(4) + '" y="' + (Y(pred) - 12) + '" text-anchor="middle" font-size="11" fill="#e8590c" font-weight="bold">' + pred.toFixed(2) + "</text>";
    s += '<text x="' + padL + '" y="14" font-size="11" fill="#6b7280">● 实际分数　○ 预测值　--- 拟合直线</text>';
    return s + "</svg>";
  }
  App.pages[13] = function (content) {
    const st = App.state;
    selfOrSearch("trend", (idx, isSelf) => {
      const stu = st.students[idx];
      const ft = C.fitStudentTrend(st, idx);
      let html = "";
      if (isSelf) html += '<div class="alert info">学生身份：仅显示本人趋势</div>';
      html += '<div class="card"><h3>' + esc(stu.name) + " <span class='tag'>" + esc(stu.id) + " · " + esc(stu.cls) + " · 三次考试加权均分拟合</span></h3>";
      if (ft.n < 2) {
        html += '<div class="alert warn">▲ ' + esc(stu.name) + " 只有 " + ft.n + " 场有成绩，至少 2 场才能拟合。</div></div>";
        if (!isSelf) html += '<button class="btn gray" id="t-back">← 换一个学生</button>';
        content.innerHTML = html;
        const back = document.getElementById("t-back");
        if (back) back.onclick = () => { App.ui.trend = null; App.render(); };
        return;
      }
      const pred = C.predictNext(ft), half = 1.96 * ft.rmse;
      let lo2 = Math.max(0, pred - half), hi2 = Math.min(100, pred + half);
      html += '<p class="fit-eq mb">y = ' + C.f2(ft.a) + " " + (ft.b >= 0 ? "+" : "-") + " " + C.f2(Math.abs(ft.b)) + "*x　（x = 1,2,3 对应三次考试）</p>" +
        '<div class="kv mb">' +
        '<div class="item"><div class="k">斜率 b</div><div class="v">' + C.p2(ft.b) + " 分/场</div></div>" +
        '<div class="item"><div class="k">R²</div><div class="v">' + C.f3(ft.r2) + "</div></div>" +
        '<div class="item"><div class="k">残差 RMSE</div><div class="v">' + C.f2(ft.rmse) + "</div></div>" +
        '<div class="item"><div class="k">预测第 4 次</div><div class="v" style="color:var(--amber)">' + C.f2(pred) + " 分</div></div></div>" +
        '<div class="alert info">' + C.fitQuality(ft.r2) + "</div>" +
        '<p class="mb">趋势判定：<b>' + C.trendWord(ft.b) + "</b>（每场平均 " + C.p2(ft.b) + " 分）" +
        (ft.rmse > 0.05 ? " · 参考区间 <b>" + C.f1(lo2) + " ~ " + C.f1(hi2) + "</b>（±1.96 倍残差）" : " · 三点完全共线，残差为 0") + "</p>" +
        trendSVG(ft, pred, st.exams.map(x => x.name)) +
        '<p class="foot-note">说明：样本仅 ' + ft.n + " 场，属小样本外推，仅供教学参考。</p></div>";
      html += '<div class="card"><h3>各科趋势 <span class="tag">同一套拟合法，逐科拟合</span></h3>' +
        '<table class="tbl"><thead><tr><th>课程</th><th>' + esc(st.exams[0].name) + "</th><th>" + esc(st.exams[1].name) + "</th><th>" + esc(st.exams[2].name) + '</th><th class="num">斜率</th><th class="num">R²</th><th>趋势</th></tr></thead><tbody>';
      for (let i = 0; i < st.courses.length; i++) {
        const cf = C.fitCourseTrend(st, idx, i);
        html += "<tr><td>" + esc(st.courses[i].name) + "</td>";
        for (let e = 0; e < 3; e++) html += "<td>" + C.scoreStateText(st, stu.id, st.courses[i].id, e) + "</td>";
        if (cf.n >= 2) {
          html += '<td class="num">' + C.p1(cf.b) + '</td><td class="num">' + C.f2(cf.r2) + "</td><td>" +
            C.trendWord(cf.b) + (cf.r2 < 0.3 ? " <span class='muted'>*</span>" : "") + "</td>";
        } else {
          html += '<td class="num">-</td><td class="num">-</td><td><span class="muted">数据不足</span></td>';
        }
        html += "</tr>";
      }
      html += "</tbody></table><p class='foot-note'>斜率 &gt; 0 表示逐场进步，&lt; 0 表示退步；带 * 的科目 R² &lt; 0.3，方向仅供参考。</p></div>";
      if (!isSelf) html += '<button class="btn gray" id="t-back">← 换一个学生</button>';
      content.innerHTML = html;
      const back = document.getElementById("t-back");
      if (back) back.onclick = () => { App.ui.trend = null; App.render(); };
    });
  };

  /* ================= [14] 课程管理 ================= */
  App.pages[14] = function (content) {
    const st = App.state, e = st.curexam;
    let html = '<div class="card"><h3>课程列表 <span class="tag">成绩按课号关联，改名不影响成绩</span></h3>' +
      '<table class="tbl"><thead><tr><th>课号</th><th>课程名</th><th class="num">学分</th><th>任课教师</th>';
    for (let k = 0; k < C.MAX_EXAMS; k++) html += '<th class="num">' + esc(st.exams[k].name) + "有效</th>";
    html += '<th>操作</th></tr></thead><tbody>';
    for (let i = 0; i < st.courses.length; i++) {
      const crs = st.courses[i];
      html += "<tr><td class='mono'>" + esc(crs.id) + "</td><td><b>" + esc(crs.name) + '</b></td><td class="num">' + C.f1(crs.credit) +
        "</td><td>" + esc(crs.teacher) + "</td>";
      for (let k = 0; k < C.MAX_EXAMS; k++) {
        let cnt = 0;
        for (const r of st.scores) if (r.exam === k && r.cid === crs.id && r.sc >= 0) cnt++;
        html += '<td class="num">' + cnt + "</td>";
      }
      html += '<td><button class="btn sm gray" data-ren="' + i + '">改名</button></td></tr>';
    }
    html += '</tbody></table><button class="btn mt" id="add-course">＋ 新增课程</button></div>';
    content.innerHTML = html;
    App.$all("[data-ren]").forEach(el => {
      el.onclick = () => {
        const i = +el.dataset.ren, crs = st.courses[i];
        App.modal("<h3>课程改名</h3><div class='field'><label>新课程名</label>" +
          "<input class='input' id='ren-name' value='" + esc(crs.name) + "'></div>" +
          "<div class='err-msg' id='ren-err' style='display:none'></div>" +
          "<div class='actions'><button class='btn gray' data-act='cancel'>取消</button><button class='btn' data-act='ok'>保存</button></div>",
          (m, close) => {
            m.querySelector("[data-act=cancel]").onclick = close;
            m.querySelector("[data-act=ok]").onclick = () => {
              const v = C.cleanText(m.querySelector("#ren-name").value);
              const errEl = m.querySelector("#ren-err");
              if (!v || !C.textIsValid(v) || v.length > 64) {
                errEl.textContent = "课程名不能为空，且不能含逗号/竖线/控制字符"; errEl.style.display = "block"; return;
              }
              crs.name = v; st.dirty = true; close();
              App.toast("已改名：" + v, "ok"); App.render();
            };
          });
      };
    });
    document.getElementById("add-course").onclick = () => {
      App.modal("<h3>新增课程</h3>" +
        "<div class='field'><label>课号 *</label><input class='input' id='nc-id' placeholder='例如 C07'></div>" +
        "<div class='field'><label>课程名 *</label><input class='input' id='nc-name'></div>" +
        "<div class='field'><label>学分 *</label><input class='input' id='nc-credit' placeholder='正数，例如 3.0'></div>" +
        "<div class='field'><label>任课教师</label><input class='input' id='nc-teacher'></div>" +
        "<div class='err-msg' id='nc-err' style='display:none'></div>" +
        "<div class='actions'><button class='btn gray' data-act='cancel'>取消</button><button class='btn' data-act='ok'>新增并补录成绩</button></div>",
        (m, close) => {
          m.querySelector("[data-act=cancel]").onclick = close;
          m.querySelector("[data-act=ok]").onclick = () => {
            const id = C.cleanText(m.querySelector("#nc-id").value);
            const name = C.cleanText(m.querySelector("#nc-name").value);
            const creditRaw = C.cleanText(m.querySelector("#nc-credit").value);
            const teacher = C.cleanText(m.querySelector("#nc-teacher").value);
            const errEl = m.querySelector("#nc-err");
            const fail = msg => { errEl.textContent = msg; errEl.style.display = "block"; };
            if (!id || !C.textIsValid(id) || id.length > 8) return fail("课号不能为空且需合法");
            if (st.courses.some(c => c.id === id)) return fail("课号已存在：" + id);
            if (!name || !C.textIsValid(name) || name.length > 64) return fail("课程名不能为空且需合法");
            if (!/^[0-9]+(\.[0-9]+)?$/.test(creditRaw) || +creditRaw <= 0) return fail("学分必须是正数");
            if (teacher && (!C.textIsValid(teacher) || teacher.length > 32)) return fail("教师名含非法字符");
            if (st.courses.length >= C.MAX_COURSES) return fail("课程数已达上限");
            st.courses.push({ id: id, name: name, credit: +creditRaw, teacher: teacher });
            st.dirty = true;
            close();
            App.toast("已新增课程：" + name + "，请补录本场成绩", "ok");
            App.ui.batch = { cidx: st.courses.length - 1 };
            App.page = 14;
            App.render();
            batchEntry();
          };
        });
    };
    function batchEntry() {
      const u = App.ui.batch;
      if (!u) return;
      const crs = st.courses[u.cidx];
      let rows = "";
      for (let i = 0; i < st.students.length; i++) {
        rows += '<div class="entry-row"><span class="cname">' + esc(st.students[i].name) +
          " <span class='muted mono'>" + esc(st.students[i].id) + "</span></span>" +
          '<input class="input batch-inp" data-sidx="' + i + '" placeholder="0-100 / -1 / 留空跳过"></div>';
      }
      App.modal("<h3>补录成绩：" + esc(crs.name) + " · " + esc(st.exams[e].name) + "</h3>" +
        "<p class='muted mb'>非法项会说明并跳过，不会猜成 0/100/-1。留空表示不录。</p>" +
        "<div style='max-height:50vh;overflow-y:auto'>" + rows + "</div>" +
        "<div class='err-msg' id='batch-err' style='display:none'></div>" +
        "<div class='actions'><button class='btn gray' data-act='cancel'>稍后再录</button><button class='btn' data-act='ok'>提交</button></div>",
        (m, close) => {
          m.querySelector("[data-act=cancel]").onclick = () => { App.ui.batch = null; close(); };
          m.querySelector("[data-act=ok]").onclick = () => {
            let okN = 0, skip = [];
            App.$all(".batch-inp", m).forEach(inp => {
              const raw = inp.value;
              if (C.cleanText(raw) === "") return;
              const pr = C.parseScore(raw);
              const stu = st.students[+inp.dataset.sidx];
              if (pr.state === "invalid") { skip.push(stu.name + "（" + raw + "）"); return; }
              if (pr.state === "none") return;
              C.setScore(st, stu.id, crs.id, e, pr.value);
              okN++;
            });
            App.ui.batch = null;
            close();
            if (skip.length) App.toast(skip.length + " 项非法已跳过：" + skip.slice(0, 3).join("、") + (skip.length > 3 ? "…" : ""), "warn");
            App.toast("已补录 " + okN + " 条成绩", "ok");
            App.render();
          };
        });
    }
    if (App.ui.batch) batchEntry();
  };
})();