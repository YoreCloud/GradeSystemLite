/* =========================================================================
 * GradeSystemLite Web v0.0.2 · ui.js
 * 公共界面组件：徽章、统计卡、表格包裹、空状态、学生查找面板。
 * 暴露为 window.GSLUI，供 pages-query.js / pages-manage.js 共用。
 * ========================================================================= */
(function () {
  "use strict";
  const App = window.GSLApp;
  const C = App.C;
  const esc = App.esc;

  const GRADE_CLS = { "优秀": "g-excellent", "良好": "g-good", "中等": "g-mid", "及格": "g-pass", "不及格": "g-fail" };

  function gradeBadge(s) {
    const g = C.gradeText(s);
    return '<span class="badge ' + GRADE_CLS[g] + '">' + g + "</span>";
  }
  function stateBadge(st, sid, cid, exam) {
    const s = C.scoreState(st, sid, cid, exam);
    if (s === C.ST_ABSENT) return '<span class="badge g-absent">缺考</span>';
    if (s === C.ST_NONE) return '<span class="badge g-none">未录入</span>';
    return gradeBadge(C.getScore(st, sid, cid, exam));
  }
  function masteryBar(s) {
    let bars = Math.floor(s / 8.34);
    if (bars > 12) bars = 12;
    if (bars < 0) bars = 0;
    const cls = s < C.PASS ? " bad" : s < 70 ? " warn" : "";
    let html = '<span class="mastery' + cls + '" title="掌握度 ' + C.f1(s) + ' / 100" aria-label="掌握度 ' + C.f1(s) + '">';
    for (let i = 0; i < 12; i++) html += "<i" + (i < bars ? ' class="on"' : "") + "></i>";
    return html + "</span>";
  }
  function starsHtml(wt) {
    const s = C.ratingStars(wt);
    let html = '<span class="stars" title="评级 ' + s + '">';
    for (const ch of s) html += ch === "*" ? "★" : '<span class="off">★</span>';
    return html + "</span>";
  }
  function statCard(o) {
    return '<div class="stat-card ' + (o.tone || "") + '">' +
      '<div class="stat-top">' + (o.icon ? '<span class="stat-ico">' + o.icon + "</span>" : "") +
      '<span class="label">' + o.label + "</span></div>" +
      '<div class="value">' + o.value + (o.unit ? "<small> " + o.unit + "</small>" : "") + "</div>" +
      (o.foot ? '<div class="foot">' + o.foot + "</div>" : "") + "</div>";
  }
  function tableWrap(headHtml, bodyHtml, cls) {
    return '<div class="table-wrap"><table class="tbl ' + (cls || "") + '"><thead><tr>' + headHtml + "</tr></thead><tbody>" + bodyHtml + "</tbody></table></div>";
  }
  function emptyState(icon, title, desc, action) {
    return '<div class="empty"><div class="empty-icon">' + icon + "</div><h3>" + title + "</h3><p>" + desc + "</p>" + (action || "") + "</div>";
  }
  function alertBox(kind, html) {
    return '<div class="alert ' + kind + '">' + html + "</div>";
  }

  function pickerHtml() {
    const st = App.state;
    let opts = "";
    for (const s of st.students) opts += '<option value="' + esc(s.name) + '">' + esc(s.id + " · " + s.cls) + "</option>";
    const rec = (App.ui.recent || []).map(function (id) {
      const i = C.findStudentById(st, id);
      if (i < 0) return "";
      const s = st.students[i];
      return '<button class="recent-chip" data-recent="' + esc(s.id) + '"><b>' + esc(s.name) + "</b><span>" + esc(s.id) + "</span></button>";
    }).join("");
    return '<div class="card search-card">' +
      '<div class="search-head"><div><h3>🔎 查找学生</h3>' +
      '<p class="muted">输入完整学号、完整姓名或姓名片段（例如 ' + esc(st.students[0].id) + " 或 " + esc(st.students[0].name) + "），按回车即可查询。</p></div></div>" +
      '<div class="search-row">' +
      '<div class="field"><label for="stu-key">学号 / 姓名</label>' +
      '<input class="input" id="stu-key" list="student-options" placeholder="例如 ' + esc(st.students[0].id) + " 或 " + esc(st.students[0].name) + '" autocomplete="off"></div>' +
      '<button class="btn lg" id="stu-search">🔍 查询</button></div>' +
      '<datalist id="student-options">' + opts + "</datalist>" +
      '<div class="err-msg" id="stu-err" style="display:none"></div>' +
      (rec ? '<div class="recent-row"><span class="recent-label">最近查看</span>' + rec + "</div>" : "") +
      '<p class="foot-note">支持学号、完整姓名与姓名片段；有同名同学时按学生表顺序取第一位。</p></div>';
  }

  function bindPicker(root, onPick) {
    const inp = root.querySelector("#stu-key");
    const btn = root.querySelector("#stu-search");
    if (!inp || !btn) return;
    const go = function () {
      const key = C.cleanText(inp.value);
      const err = root.querySelector("#stu-err");
      if (!key) {
        if (err) { err.textContent = "请输入学号或姓名"; err.style.display = "block"; }
        inp.classList.add("err"); inp.focus(); return;
      }
      const idx = C.findStudent(App.state, key);
      if (idx < 0) {
        if (err) { err.textContent = "未找到「" + key + "」：请检查学号/姓名，或试试姓名中的片段。"; err.style.display = "block"; }
        inp.classList.add("err"); inp.focus(); inp.select();
        return;
      }
      onPick(idx);
    };
    btn.onclick = go;
    inp.oninput = function () {
      inp.classList.remove("err");
      const err = root.querySelector("#stu-err");
      if (err) err.style.display = "none";
    };
    inp.onkeydown = function (e) { if (e.key === "Enter") go(); };
    App.$all("[data-recent]", root).forEach(function (el) {
      el.onclick = function () { const i = C.findStudentById(App.state, el.dataset.recent); if (i >= 0) onPick(i); };
    });
  }

  /* 个人页通用入口：学生直接用本人；老师先查找（记住上次选择，可“换一个学生”清空） */
  function withStudent(pageKey, content, renderFound) {
    const st = App.state;
    if (!st.students.length) {
      content.innerHTML = '<div class="card">' + emptyState("👥", "还没有学生",
        "请先到「学生管理」新增学生，或到「报表导出」恢复样例数据。",
        st.role === C.ROLE_TEACHER ? '<button class="btn" data-go="9">去新增学生</button>' : "") + "</div>";
      return;
    }
    if (st.role === C.ROLE_STUDENT) { renderFound(st.selfIdx, true); return; }
    const rec = App.ui[pageKey];
    const idx = rec && rec.sid ? C.findStudentById(st, rec.sid) : -1;
    if (idx >= 0) { renderFound(idx, false); return; }
    content.innerHTML = pickerHtml();
    bindPicker(content, function (i) {
      App.ui[pageKey] = { sid: st.students[i].id };
      App.touchRecent(st.students[i].id);
      App.render();
    });
  }

  /* 三场考试概况卡片；clickable 时点击切换当前考试 */
  function examTiles(st, sidx, active, clickable) {
    const stu = st.students[sidx];
    let html = '<div class="grid c3 exam-tiles">';
    for (let k = 0; k < C.MAX_EXAMS; k++) {
      const ex = st.exams[k], valid = C.countValid(st, stu.id, k);
      const isActive = active === k;
      let val, sub;
      if (valid === 0) {
        const ab = C.countStudentState(st, sidx, k, C.ST_ABSENT), un = C.countStudentState(st, sidx, k, C.ST_NONE);
        val = '<span class="no-score">' + (ab === 0 ? "未录入" : "缺考 " + ab + " 门") + "</span>";
        sub = ab === 0 ? "未录入 " + un + " 门" : "缺考 " + ab + " 门 · 未录入 " + un + " 门";
      } else {
        val = C.f2(C.weighted(st, stu.id, k)) + "<small> 分</small>";
        const ready = C.rankReady(st, stu.id, k);
        sub = "有效 " + valid + "/" + st.courses.length + " 门 · GPA " + C.f2(C.gpa(st, stu.id, k)) +
          (active != null && active === k ? " · <b>当前查看</b>" : ready ? " · 可排名" : " · 未排名");
      }
      const tag = clickable ? "button" : "div";
      html += "<" + tag + ' class="exam-tile' + (isActive ? " active" : "") + '"' +
        (clickable ? ' type="button" data-set-exam="' + k + '"' : "") + ">" +
        '<div class="et-top"><span class="et-name">' + esc(ex.name) + '</span><span class="et-date">' + esc(ex.date) + "</span></div>" +
        '<div class="et-val">' + val + "</div>" +
        '<div class="et-sub">' + sub + "</div>" +
        (isActive ? '<span class="et-badge">当前</span>' : "") +
        "</" + tag + ">";
    }
    return html + "</div>";
  }

  window.GSLUI = {
    gradeBadge: gradeBadge, stateBadge: stateBadge, masteryBar: masteryBar, starsHtml: starsHtml,
    statCard: statCard, tableWrap: tableWrap, emptyState: emptyState, alertBox: alertBox,
    withStudent: withStudent, examTiles: examTiles
  };
})();
