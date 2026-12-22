/* =========================================================================
 * GradeSystemLite Web v0.0.2 · pages-manage.js
 * 数据维护与智能页：[8] 成绩录入 [9] 学生管理 [10] 报表导出 [11] AI 助手
 *                  [12] 切换考试 [13] 趋势预测 [14] 课程管理
 * ========================================================================= */
(function () {
  "use strict";
  const App = window.GSLApp;
  const C = App.C;
  const Ch = window.GSLCharts;
  const UI = window.GSLUI;
  const esc = App.esc;

  function validField(v, label, required, max) {
    if (required && !v) return label + "不能为空";
    if (v && !C.textIsValid(v)) return label + "含非法字符（英文逗号 / 竖线 / 控制字符）";
    if (v && v.length > max) return label + "过长（最多 " + max + " 字符）";
    return null;
  }
  function clamp100(x) { return Math.max(0, Math.min(100, x)); }

  /* ================= [8] 成绩录入 ================= */
  App.pages[8] = function (content) {
    const st = App.state, e = st.curexam;
    if (!st.students.length) {
      content.innerHTML = '<div class="card">' + UI.emptyState("👥", "还没有学生", "成绩需要挂到学生名下，请先新增学生。",
        '<button class="btn" data-go="9">去学生管理</button>') + "</div>";
      return;
    }
    if (!st.courses.length) {
      content.innerHTML = '<div class="card">' + UI.emptyState("📚", "还没有课程", "成绩需要挂到课程名下，请先新增课程。",
        '<button class="btn" data-go="14">去课程管理</button>') + "</div>";
      return;
    }
    const u = App.ui.entry || (App.ui.entry = { sidx: 0 });
    if (typeof u.sidx !== "number" || u.sidx < 0) u.sidx = 0;
    if (u.sidx >= st.students.length) u.sidx = st.students.length - 1;
    const sidx = u.sidx, stu = st.students[sidx];
    const valid = C.countValid(st, stu.id, e);
    const absent = C.countStudentState(st, sidx, e, C.ST_ABSENT);
    const un = C.countStudentState(st, sidx, e, C.ST_NONE);

    let html = '<div class="card"><div class="toolbar">' +
      '<div class="field grow"><label for="entry-stu">学生（第 ' + (sidx + 1) + " / " + st.students.length + ' 位）</label>' +
      '<div class="select-with-btns"><button class="btn gray sm" id="entry-prev" title="上一位学生"' + (sidx <= 0 ? " disabled" : "") + '>←</button>' +
      '<select class="input" id="entry-stu">' +
      st.students.map(function (s, i) { return '<option value="' + i + '"' + (i === sidx ? " selected" : "") + ">" + esc(s.name) + "（" + esc(s.id) + " · " + esc(s.cls || "未填班级") + "）</option>"; }).join("") +
      '</select><button class="btn gray sm" id="entry-next" title="下一位学生"' + (sidx >= st.students.length - 1 ? " disabled" : "") + '>→</button></div></div>' +
      '<div class="field"><label for="entry-exam">考试</label><select class="input" id="entry-exam">' +
      st.exams.map(function (x, k) { return '<option value="' + k + '"' + (e === k ? " selected" : "") + ">" + esc(x.name) + "（" + esc(x.date) + "）</option>"; }).join("") +
      "</select></div>" +
      '<div class="entry-progress"><div class="ep-num"><b>' + valid + "</b> / " + st.courses.length + " 已录</div>" +
      '<span class="mini-track"><span class="mini-fill accent" style="width:' + (st.courses.length ? valid / st.courses.length * 100 : 0) + '%"></span></span>' +
      '<div class="ep-sub">缺考 ' + absent + " · 未录入 " + un + "</div></div>" +
      "</div>" +
      '<p class="foot-note">规则：<b>0-100</b> 为有效成绩（0 分也算有效）；<b>-1</b> 表示缺考；留空点「录入」表示跳过不改。小数四舍五入保留一位；非法输入只提示，不会猜成 0 / 100 / -1。</p></div>';

    html += '<div class="card"><div class="card-h"><div><h3>' + esc(stu.name) + " · " + esc(st.exams[e].name) +
      ' <span class="tag">' + esc(stu.id) + " · " + esc(stu.cls || "未填班级") + "</span></h3>" +
      '<p class="card-sub">在输入框中填分数后按 <kbd>Enter</kbd> 可直接保存并跳到下一门；每门录入后都会记入撤销栈（Ctrl+Z 撤销）。</p></div>' +
      '<div class="card-actions">' + (valid > 0 ? '<span class="badge ' + (valid === st.courses.length ? "g-excellent" : "g-mid") + '">' +
        (valid === st.courses.length ? "本场全科有效" : "本场已有 " + valid + " 门有效") + "</span>" : '<span class="badge g-none">本场尚未录入</span>') + "</div></div>" +
      '<div class="entry-list">';
    for (let i = 0; i < st.courses.length; i++) {
      const crs = st.courses[i], state = C.scoreState(st, stu.id, crs.id, e);
      const curTxt = state === C.ST_VALUE ? C.f1(C.getScore(st, stu.id, crs.id, e)) : state === C.ST_ABSENT ? "缺考" : "未录入";
      html += '<div class="entry-row" data-cidx="' + i + '">' +
        '<div class="er-name"><b>' + esc(crs.name) + '</b><span class="sub">' + esc(crs.id) + " · " + C.f1(crs.credit) + " 学分</span></div>" +
        '<div class="er-cur">' + UI.stateBadge(st, stu.id, crs.id, e) + ' <span class="mono cur-val">' + curTxt + "</span></div>" +
        '<div class="er-input"><input class="input entry-inp" id="entry-inp-' + i + '" data-cidx="' + i + '" placeholder="0-100 / -1" inputmode="decimal" autocomplete="off" aria-label="' + esc(crs.name) + ' 成绩"></div>' +
        '<button class="btn sm entry-go" data-cidx="' + i + '">录入</button>' +
        '<button class="btn sm gray entry-del" data-cidx="' + i + '"' + (state === C.ST_NONE ? " disabled title=\"尚无记录可清除\"" : ' title="删除该门记录，恢复为未录入"') + ">清除</button>" +
        '<span class="msg err-msg" style="display:none"></span></div>';
    }
    html += "</div></div>";
    content.innerHTML = html;

    const setMsg = function (i, text, isErr) {
      const row = content.querySelector('.entry-row[data-cidx="' + i + '"]');
      if (!row) return;
      const msg = row.querySelector(".msg"), inp = row.querySelector(".entry-inp");
      msg.textContent = text; msg.style.display = "inline";
      msg.className = "msg err-msg" + (isErr ? "" : " info-msg");
      if (isErr) inp.classList.add("err"); else inp.classList.remove("err");
    };

    const doEntry = function (i) {
      const row = content.querySelector('.entry-row[data-cidx="' + i + '"]');
      if (!row) return;
      const inp = row.querySelector(".entry-inp");
      const pr = C.parseScore(inp.value);
      const crs = st.courses[i];
      if (pr.state === "invalid") {
        setMsg(i, "非法成绩：请输入 0-100 的数字，或 -1（缺考），留空跳过。", true);
        inp.focus(); inp.select();
        return;
      }
      if (pr.state === "none") {
        setMsg(i, "已跳过（未改动）", false);
        return;
      }
      const beforeValid = C.countValid(st, stu.id, e);
      const ok = App.change("录入 " + crs.name + (pr.value < 0 ? " 缺考" : " " + C.f1(pr.value)), function () {
        return C.setScore(st, stu.id, crs.id, e, pr.value);
      });
      const nextId = i + 1 < st.courses.length ? "entry-inp-" + (i + 1) : "entry-inp-" + i;
      if (!ok) {
        App.render({ focusId: nextId });
        App.toast(crs.name + " 成绩未变化", "info");
        return;
      }
      App.render({ focusId: nextId });
      const afterValid = C.countValid(st, stu.id, e);
      if (afterValid === st.courses.length && beforeValid < st.courses.length)
        App.toast("已录完 " + stu.name + " 的 " + st.exams[e].name + " 全部 " + st.courses.length + " 门（Ctrl+Z 可撤销）", "ok");
      else App.toast(crs.name + "：已记录 " + (pr.value < 0 ? "缺考" : C.f1(pr.value) + " 分"), "ok");
    };

    document.getElementById("entry-stu").onchange = function (ev) { u.sidx = +ev.target.value; App.render(); };
    document.getElementById("entry-exam").onchange = function (ev) { App.setExam(+ev.target.value, true); };
    document.getElementById("entry-prev").onclick = function () { if (u.sidx > 0) { u.sidx--; App.render(); } };
    document.getElementById("entry-next").onclick = function () { if (u.sidx < st.students.length - 1) { u.sidx++; App.render(); } };

    App.$all(".entry-go", content).forEach(function (btn) {
      btn.onclick = function () { doEntry(+btn.dataset.cidx); };
    });
    App.$all(".entry-del", content).forEach(function (btn) {
      btn.onclick = function () {
        const i = +btn.dataset.cidx, crs = st.courses[i];
        if (C.scoreState(st, stu.id, crs.id, e) === C.ST_NONE) return;
        const ok = App.change("清除 " + crs.name + " 成绩", function () {
          const before = st.scores.length;
          st.scores = st.scores.filter(function (r) { return !(r.sid === stu.id && r.cid === crs.id && r.exam === e); });
          return st.scores.length !== before;
        });
        App.render({ focusId: "entry-inp-" + i });
        if (ok) App.toast(crs.name + "：已清除，恢复为未录入（Ctrl+Z 可撤销）", "ok");
      };
    });
    App.$all(".entry-inp", content).forEach(function (inp) {
      inp.onkeydown = function (ev) {
        if (ev.key === "Enter") { ev.preventDefault(); doEntry(+inp.dataset.cidx); }
      };
      inp.oninput = function () {
        const i = +inp.dataset.cidx;
        inp.classList.remove("err");
        const row = content.querySelector('.entry-row[data-cidx="' + i + '"]');
        if (row) { const msg = row.querySelector(".msg"); if (msg) msg.style.display = "none"; }
      };
    });
  };

  /* ================= [9] 学生管理 ================= */
  App.pages[9] = function (content) {
    const st = App.state;
    const u = App.ui.sadmin || (App.ui.sadmin = { tab: "add" });
    if (!u.draft) u.draft = { sex: "男", year: "2026", major: "", cls: "" };
    if (!u.tab) u.tab = "add";

    let html = '<div class="card tab-card"><div class="seg big" role="tablist">' +
      [["add", "➕ 新增学生"], ["del", "🗑 删除学生"], ["edit", "✏️ 修改资料"]].map(function (t) {
        return '<button class="seg-btn' + (u.tab === t[0] ? " active" : "") + '" data-tab="' + t[0] + '" role="tab">' + t[1] + "</button>";
      }).join("") + "</div>" +
      '<span class="muted small" style="margin-left:auto">当前共 <b>' + st.students.length + "</b> 名学生（上限 " + C.MAX_STUDENTS + "）</span></div>";

    if (u.tab === "add") {
      const d = u.draft;
      html += '<div class="card"><h3>新增学生 <span class="tag">带 * 为必填</span></h3>' +
        '<div class="form-grid c3">' +
        '<div class="field"><label for="a-id">学号 *</label><input class="input" id="a-id" placeholder="完整学号，如 2023010141" autocomplete="off"><span class="hint">只与完整学号比对查重</span></div>' +
        '<div class="field"><label for="a-name">姓名 *</label><input class="input" id="a-name" autocomplete="off"></div>' +
        '<div class="field"><label for="a-sex">性别</label><select class="input" id="a-sex"><option' + (d.sex !== "女" ? " selected" : "") + ">男</option><option" + (d.sex === "女" ? " selected" : "") + ">女</option></select></div>" +
        '<div class="field"><label for="a-year">入学年份 *</label><input class="input" id="a-year" value="' + esc(d.year) + '" placeholder="四位年份，如 2023"></div>' +
        '<div class="field"><label for="a-major">专业</label><input class="input" id="a-major" value="' + esc(d.major) + '" placeholder="如 计算机科学与技术"></div>' +
        '<div class="field"><label for="a-cls">班级</label><input class="input" id="a-cls" value="' + esc(d.cls) + '" placeholder="如 计算机2301"></div>' +
        '</div><div class="err-msg" id="a-err" style="display:none"></div>' +
        '<div class="form-actions"><button class="btn" id="a-go">➕ 新增学生</button><span class="muted small">新增后会自动记住专业/班级/年份，方便连续录入</span></div></div>';
    } else if (u.tab === "del") {
      if (!st.students.length) {
        html += '<div class="card">' + UI.emptyState("👥", "没有可删除的学生", "当前学生表为空。", '<button class="btn" data-go="9">去新增学生</button>') + "</div>";
      } else {
        const di = Math.max(0, Math.min(typeof u.delIdx === "number" ? u.delIdx : 0, st.students.length - 1));
        u.delIdx = di;
        const stu = st.students[di];
        let scoreN = 0;
        for (const r of st.scores) if (r.sid === stu.id) scoreN++;
        html += '<div class="card"><h3>删除学生 <span class="tag">不可恢复，但可 Ctrl+Z 撤销</span></h3>' +
          '<div class="form-grid c2"><div class="field"><label for="d-sel">选择要删除的学生</label><select class="input" id="d-sel">' +
          st.students.map(function (s, i) { return '<option value="' + i + '"' + (i === di ? " selected" : "") + ">" + esc(s.name) + "（" + esc(s.id) + " · " + esc(s.cls || "未填班级") + "）</option>"; }).join("") +
          '</select></div><div class="field"><label>该生资料</label><div class="readonly-box"><b>' + esc(stu.name) + "</b> · " + esc(stu.sex || "性别未填") + " · " +
          esc(stu.major || "专业未填") + " · " + esc(stu.cls || "班级未填") + " · " + (stu.year || "年份未填") + " 级</div></div></div>" +
          UI.alertBox("warn", "▲ 将同时删除该生的 <b>" + scoreN + "</b> 条成绩记录（其中当前考试 " + C.countValid(st, stu.id, st.curexam) + " 条有效）。其他学生的成绩不受影响。") +
          '<div class="form-actions"><button class="btn danger" id="d-go">🗑 删除该学生及全部成绩</button></div></div>';
      }
    } else {
      if (!st.students.length) {
        html += '<div class="card">' + UI.emptyState("👥", "没有可修改的学生", "当前学生表为空。", '<button class="btn" data-go="9">去新增学生</button>') + "</div>";
      } else {
        const ei = Math.max(0, Math.min(typeof u.editIdx === "number" ? u.editIdx : 0, st.students.length - 1));
        u.editIdx = ei;
        const stu = st.students[ei];
        html += '<div class="card"><h3>修改资料 <span class="tag">学号不可改 · 留空保留原值 · 输入 - 可清空性别/专业/班级</span></h3>' +
          '<div class="field" style="max-width:420px"><label for="e-sel">选择学生</label><select class="input" id="e-sel">' +
          st.students.map(function (s, i) { return '<option value="' + i + '"' + (i === ei ? " selected" : "") + ">" + esc(s.name) + "（" + esc(s.id) + "）</option>"; }).join("") +
          '</select></div><div class="form-grid c3">' +
          '<div class="field"><label>学号（只读）</label><input class="input" value="' + esc(stu.id) + '" disabled></div>' +
          '<div class="field"><label for="e-name">姓名（当前：' + esc(stu.name) + '）</label><input class="input" id="e-name" placeholder="留空保留" autocomplete="off"></div>' +
          '<div class="field"><label for="e-sex">性别（当前：' + esc(stu.sex || "空") + '）</label><input class="input" id="e-sex" placeholder="男 / 女，留空保留，- 清空" autocomplete="off"></div>' +
          '<div class="field"><label for="e-major">专业（当前：' + esc(stu.major || "空") + '）</label><input class="input" id="e-major" placeholder="留空保留，- 清空" autocomplete="off"></div>' +
          '<div class="field"><label for="e-cls">班级（当前：' + esc(stu.cls || "空") + '）</label><input class="input" id="e-cls" placeholder="留空保留，- 清空" autocomplete="off"></div>' +
          '<div class="field"><label for="e-year">入学年份（当前：' + (stu.year || "空") + '）</label><input class="input" id="e-year" placeholder="四位年份，留空保留" autocomplete="off"></div>' +
          '</div><div class="err-msg" id="e-err" style="display:none"></div>' +
          '<div class="form-actions"><button class="btn" id="e-go">确认修改</button><span class="muted small">修改先在临时副本上校验，确认无误且确有变化才替换原记录</span></div></div>';
      }
    }
    content.innerHTML = html;

    App.$all("[data-tab]", content).forEach(function (el) {
      el.onclick = function () { u.tab = el.dataset.tab; App.render(); };
    });

    function fieldErr(id, msg) {
      const err = document.getElementById(id);
      if (!err) return;
      err.textContent = msg; err.style.display = "block";
    }

    if (u.tab === "add") {
      document.getElementById("a-go").onclick = function () {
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
        if (st.students.length >= C.MAX_STUDENTS) { fieldErr("a-err", "学生数已达上限 " + C.MAX_STUDENTS); return; }
        const ok = App.change("新增学生 " + name, function () {
          st.students.push({ id: id, name: name, sex: sex, major: major, cls: cls, year: +yearRaw });
          return true;
        });
        if (!ok) { fieldErr("a-err", "新增失败，请重试"); return; }
        u.draft = { sex: sex, year: yearRaw, major: major, cls: cls };
        App.toast("已新增学生：" + name + "（" + id + "）", "ok");
        App.render();
      };
      ["a-id", "a-name", "a-year", "a-major", "a-cls"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.onkeydown = function (e) { if (e.key === "Enter") document.getElementById("a-go").click(); };
      });
    } else if (u.tab === "del") {
      const sel = document.getElementById("d-sel");
      if (sel) sel.onchange = function (ev) { u.delIdx = +ev.target.value; App.render(); };
      const btn = document.getElementById("d-go");
      if (btn) btn.onclick = function () {
        const i = Math.min(u.delIdx || 0, st.students.length - 1);
        const stu = st.students[i];
        if (!stu) return;
        let scoreN = 0;
        for (const r of st.scores) if (r.sid === stu.id) scoreN++;
        App.confirm("删除学生", "将删除 <b>" + esc(stu.name) + "（" + esc(stu.id) + "）</b> 及其全部 <b>" + scoreN +
          "</b> 条成绩记录。<br>删除后可按 Ctrl+Z 撤销。", function () {
          let idx = -1;
          App.change("删除学生 " + stu.name, function () {
            idx = -1;
            for (let k = 0; k < st.students.length; k++) if (st.students[k].id === stu.id) { idx = k; break; }
            if (idx < 0) return false;
            st.students.splice(idx, 1);
            st.scores = st.scores.filter(function (r) { return r.sid !== stu.id; });
            return true;
          });
          App.ui.sadmin.delIdx = Math.max(0, Math.min(idx, st.students.length - 1));
          if (App.ui.entry && App.ui.entry.sidx >= st.students.length) App.ui.entry.sidx = Math.max(0, st.students.length - 1);
          App.toast("已删除：" + stu.name + "（Ctrl+Z 可撤销）", "ok");
          App.render();
        }, "删除", "danger");
      };
    } else {
      const sel = document.getElementById("e-sel");
      if (sel) sel.onchange = function (ev) { u.editIdx = +ev.target.value; App.render(); };
      const go = document.getElementById("e-go");
      if (go) go.onclick = function () {
        const i = Math.min(u.editIdx || 0, st.students.length - 1);
        const orig = st.students[i];
        if (!orig) return;
        const tmp = Object.assign({}, orig);
        const name = C.cleanText(document.getElementById("e-name").value);
        const sex = C.cleanText(document.getElementById("e-sex").value);
        const major = C.cleanText(document.getElementById("e-major").value);
        const cls = C.cleanText(document.getElementById("e-cls").value);
        const yearRaw = C.cleanText(document.getElementById("e-year").value);
        let m = null;
        if (name) m = validField(name, "姓名", true, 32);
        if (!m && name === "-") m = "姓名不能清空为 -";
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
        const changed = ["name", "sex", "major", "cls", "year"].some(function (k) { return tmp[k] !== orig[k]; });
        if (!changed) { fieldErr("e-err", "没有任何改动（所有已填字段都与当前值相同）"); return; }
        App.change("修改学生 " + orig.name, function () {
          for (let k = 0; k < st.students.length; k++) if (st.students[k].id === orig.id) { st.students[k] = tmp; return true; }
          return false;
        });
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
      { title: "成绩总表_" + en + ".csv", icon: "📄", desc: "一行一个学生：各科成绩（缺考 / 未录入分开标注）+ 加权均分 + GPA。",
        fn: function () { return C.exportGradeTable(st, e); }, mime: "text/csv", file: "成绩总表_" + en + ".csv" },
      { title: "三次考试对比.csv", icon: "📊", desc: "三场加权均分 + 期末−开学变化 + 期末各科成绩。",
        fn: function () { return C.exportExamComparison(st); }, mime: "text/csv", file: "三次考试对比.csv" },
      { title: "成绩分析报告_" + en + ".txt", icon: "📝", desc: "纯文本报告：总体统计、三次考试、各课程、不及格名单，可直接打印。",
        fn: function () { return C.exportAnalysisReport(st, e); }, mime: "text/plain", file: "成绩分析报告_" + en + ".txt" }
    ];
    let html = UI.alertBox("info", "当前考试：<b>" + esc(en) + "</b>。导出的 CSV / TXT 均为 UTF-8（带 BOM），Excel 可直接打开；下载由浏览器保存到默认下载目录。");

    html += '<div class="card"><h3>📤 报表下载 <span class="tag">当前考试 · 3 个文件</span></h3><div class="grid c3 report-grid">';
    items.forEach(function (it, i) {
      html += '<div class="report-card"><div class="rc-ico">' + it.icon + '</div><h4>' + esc(it.title) + "</h4><p>" + esc(it.desc) + "</p>" +
        '<button class="btn sm" data-exp="' + i + '">📥 下载</button></div>';
    });
    html += "</div></div>";

    /* 数据体检 */
    const audit = C.auditData(st);
    html += '<div class="card"><div class="card-h"><div><h3>🩺 数据体检 <span class="tag">重复 / 孤立 / 非法取值</span></h3>' +
      '<p class="card-sub">只读检查学生、课程、考试、成绩四张表的一致性。修复只处理确定性问题（去重、清理孤立记录、非法取值），不会猜测业务数据。</p></div>';
    if (audit.issues.length) html += '<button class="btn sm" id="audit-fix">🔧 一键修复</button>';
    html += "</div>";
    if (!audit.issues.length) {
      html += UI.alertBox("ok", "✅ 体检通过：学生 " + st.students.length + " 人、课程 " + st.courses.length + " 门、成绩 " + st.scores.length + " 条，无重复、无孤立记录、字段合法。");
    } else {
      html += '<div class="issue-list">';
      audit.issues.forEach(function (it) {
        html += '<div class="issue ' + it.level + '"><span class="issue-dot"></span><span class="issue-msg">' + esc(it.msg) + "</span></div>";
      });
      html += "</div>";
    }
    html += "</div>";

    /* 本地存档历史 */
    const hist = App.getHistory();
    html += '<div class="card"><div class="card-h"><div><h3>🗂 本地存档历史 <span class="tag">最近 ' + hist.length + " / " + 6 + " 个版本</span></h3>" +
      '<p class="card-sub">每次老师保存、恢复前、重置前都会自动保留一个版本（存于本浏览器 localStorage，最多 6 个）。</p></div></div>';
    if (!hist.length) {
      html += '<div class="empty small-empty"><div class="empty-icon">🗂</div><h3>还没有历史版本</h3><p>点左侧「保存数据」一次，就会生成第一个可恢复的版本。</p></div>';
    } else {
      html += '<div class="history-list">';
      hist.forEach(function (h, i) {
        const d = h.data;
        html += '<div class="history-item"><div class="hi-main"><div class="hi-title"><b>' + esc(App.fmtDateTime(h.at)) + '</b><span class="badge g-mid">' + esc(h.note) +
          '</span>' + (i === 0 ? '<span class="badge g-good">最新</span>' : "") + '</div><div class="hi-meta">' + d.students.length + " 人 · " + d.courses.length + " 课 · " +
          d.scores.length + " 条成绩 · 当前考试 " + esc((d.exams[Math.max(0, Math.min(2, d.curexam || 0))] || {}).name || "-") + "</div></div>" +
          '<div class="hi-actions"><button class="btn sm" data-hist-restore="' + i + '">恢复</button>' +
          '<button class="btn sm gray" data-hist-dl="' + i + '">下载 JSON</button>' +
          '<button class="btn sm gray" data-hist-del="' + i + '">删除</button></div></div>';
      });
      html += "</div>";
    }
    html += "</div>";

    /* 备份导出 */
    html += '<div class="grid c2">' +
      '<div class="card"><h3>🧾 JSON 完整备份</h3><p class="muted mb">包含全部学生、课程、考试、成绩与当前考试，适合跨浏览器迁移或长期留底；可在「导入 CSV / 恢复 JSON」中恢复。</p>' +
      '<div class="card-actions"><button class="btn" id="backup-json">📥 下载 JSON 备份</button><button class="btn gray" id="go-import">📥 导入 / 恢复…</button></div></div>' +
      '<div class="card"><h3>📚 四张 CSV 表</h3><p class="muted mb">与 C 版 data-lite 目录格式一致的四张表，可用于 Excel 编辑后再导入。</p>' +
      '<div class="csv-btns"><button class="btn sm gray" data-csv="students">students.csv</button><button class="btn sm gray" data-csv="courses">courses.csv</button>' +
      '<button class="btn sm gray" data-csv="scores">scores.csv</button><button class="btn sm gray" data-csv="exams">exams.csv</button></div></div></div>';

    content.innerHTML = html;

    App.$all("[data-exp]", content).forEach(function (el) {
      el.onclick = function () {
        const it = items[+el.dataset.exp];
        App.download(it.file, it.fn(), it.mime);
        App.toast("已生成：" + it.file, "ok");
      };
    });
    const fix = document.getElementById("audit-fix");
    if (fix) fix.onclick = function () {
      const rep = C.repairData(st);
      if (!rep.fixed.length) { App.toast("没有可以自动修复的问题", "info"); return; }
      App.confirm("修复数据问题", "将执行以下修复（执行后仍可按 Ctrl+Z 撤销）：<br>· " + rep.fixed.map(esc).join("<br>· "), function () {
        App.change("数据体检修复", function () {
          st.students = rep.data.students; st.courses = rep.data.courses; st.exams = rep.data.exams; st.scores = rep.data.scores;
        });
        st.selfIdx = -1;
        App.toast("已修复 " + rep.fixed.length + " 类问题", "ok");
        App.render();
      }, "修复", "primary");
    };
    App.$all("[data-hist-restore]", content).forEach(function (el) { el.onclick = function () { App.restoreHistory(+el.dataset.histRestore); }; });
    App.$all("[data-hist-dl]", content).forEach(function (el) {
      el.onclick = function () {
        const h = App.getHistory()[+el.dataset.histDl];
        if (!h) return;
        const payload = JSON.stringify({ app: "GradeSystemLite-Web", version: App.VERSION, exportedAt: h.at, curexam: h.data.curexam,
          exams: h.data.exams, courses: h.data.courses, students: h.data.students, scores: h.data.scores });
        App.download("成绩系统备份_" + App.fmtStamp(h.at) + ".json", payload, "application/json");
      };
    });
    App.$all("[data-hist-del]", content).forEach(function (el) { el.onclick = function () { App.deleteHistory(+el.dataset.histDel); }; });
    const bj = document.getElementById("backup-json");
    if (bj) bj.onclick = function () {
      App.download("成绩系统备份_" + App.fmtStamp() + ".json", C.exportBackup(st), "application/json");
      App.toast("已生成 JSON 备份", "ok");
    };
    const gi = document.getElementById("go-import");
    if (gi) gi.onclick = function () { App.importDialog(); };
    const csvMap = {
      students: ["students.csv", function () { return C.saveStudentsCsv(st); }],
      courses: ["courses.csv", function () { return C.saveCoursesCsv(st); }],
      scores: ["scores.csv", function () { return C.saveScoresCsv(st); }],
      exams: ["exams.csv", function () { return C.saveExamsCsv(st); }]
    };
    App.$all("[data-csv]", content).forEach(function (el) {
      el.onclick = function () {
        const ent = csvMap[el.dataset.csv];
        if (!ent) return;
        App.download(ent[0], ent[1](), "text/csv");
        App.toast("已生成：" + ent[0], "ok");
      };
    });
  };

  /* ================= [11] AI 助手 ================= */
  App.pages[11] = function (content) {
    const st = App.state, e = st.curexam, en = st.exams[e].name;
    const isSelf = st.role === C.ROLE_STUDENT;
    let sample = null;
    for (const s of st.students) if (s.name === "田清扬") { sample = s; break; }
    if (!sample && st.students.length) sample = st.students[0];
    const nm = sample ? sample.name : "某同学";
    let chips;
    if (isSelf) {
      chips = ["我的" + en + "考得怎么样", "我的排名", "我的趋势", "我的GPA", "我挂了几科", "我的补考建议", "全班及格率多少", "哪门课最难", "帮助"];
    } else if (st.students.length) {
      chips = [nm + en + "考得怎么样", nm + "排第几", "预测" + nm + "下次考多少分", "谁不及格", "全班及格率多少", "哪门课最难",
        "各班级均分对比", "谁缺考", "进步最大的是谁", "谁需要补考", "前10名", "帮助"];
      if (st.courses.length) chips.splice(10, 0, st.courses[0].name + "怎么样");
    } else {
      chips = ["全班及格率多少", "哪门课最难", "各班级均分对比", "谁缺考", "帮助"];
    }

    let logHtml = "";
    if (!App.aiLog.length) {
      logHtml = '<div class="ai-row bot"><div class="ai-avatar">🤖</div><div class="ai-a ai-welcome">你好！我是离线规则助手，不联网、不调大模型，每个数字都由系统按 C 版算法现算。<br>' +
        (isSelf ? "学生身份可以问本人成绩、排名、趋势、GPA 与补考建议，也可以问班级统计（不会显示其他同学的个人信息）。"
          : "可以问某位同学的成绩 / 排名 / 预测 / 挂科，也可以问全班及格率、不及格名单、缺考、班级对比、单科情况、进步榜、前 N 名与补考建议。") +
        "<br>支持追问：问完某位同学后可直接问「他排第几」，问完后问「期末呢」可切换场次重算。输入「帮助」查看全部问法。</div></div>";
    } else {
      App.aiLog.forEach(function (m, mi) {
        if (m.q) logHtml += '<div class="ai-row me"><div class="ai-q">' + esc(m.q) + "</div></div>";
        else {
          const inner = (m.note ? '<span class="ai-note">↳ ' + esc(m.note) + "</span>\n" : "") + esc(m.a);
          logHtml += '<div class="ai-row bot"><div class="ai-avatar">🤖</div><div class="ai-a">' + inner + "</div></div>";
          if (mi === App.aiLog.length - 1 && m.follow && m.follow.length) {
            logHtml += '<div class="ai-row bot"><div class="ai-avatar"></div><div class="ai-follow">' +
              m.follow.map(function (f) { return '<button class="chip" data-q="' + esc(f) + '">↳ ' + esc(f) + "</button>"; }).join("") + "</div></div>";
          }
        }
      });
    }

    const hasAnswer = App.aiLog.some(function (m) { return !m.q; });
    let html = '<div class="card ai-card"><div class="card-h"><div><h3>🤖 AI 助手 <span class="tag">本地规则版 · 不联网 · 数字由 core.js 现算</span></h3>' +
      '<p class="card-sub">当前考试：<b>' + esc(en) + "</b>（" + esc(st.exams[e].date) + "）。回答跟随顶栏切换的考试；学生身份自动限制为本人数据与班级汇总。</p></div>" +
      '<div class="card-actions">' + (hasAnswer ? '<button class="btn gray sm" id="ai-copy">📋 复制回答</button>' : "") +
      (App.aiLog.length ? '<button class="btn gray sm" id="ai-clear">🧹 清空对话</button>' : "") + "</div></div>" +
      '<div class="ai-chips">' + chips.map(function (c) { return '<button class="chip" data-q="' + esc(c) + '">' + esc(c) + "</button>"; }).join("") + "</div>" +
      '<div class="ai-log" id="ai-log" aria-live="polite">' + logHtml + "</div>" +
      '<div class="ai-input-row"><input class="input" id="ai-inp" placeholder="输入问题，例如：' + esc(isSelf ? "我的排名" : nm + en + "考得怎么样") + '（Enter 发送）" autocomplete="off" aria-label="向 AI 助手提问">' +
      '<button class="btn" id="ai-send">发送</button></div>' +
      '<p class="foot-note">离线规则助手只回答成绩、排名、统计、预警、趋势这几类问题；支持追问「他排第几」「期末呢」，输入「帮助」查看全部问法。</p></div>';
    content.innerHTML = html;

    const log = document.getElementById("ai-log");
    if (log) log.scrollTop = log.scrollHeight;

    /* 追问解析：场次切换 / 代词沿用上次学生 / 课程指代 */
    const resolveQ = function (raw) {
      const ctx = App.aiCtx || {};
      let q = raw, forceExam = -1, note = "";
      const mExam = q.match(/^(那|换成|切换到|看看|再看)?\s*(开学考?|期中考?|期末考?|第\s*[123一二三]\s*[次场])\s*(呢|怎么样|的情况|成绩|如何)?\s*[?？]?$/);
      if (mExam && ctx.lastQ) {
        let k = -1;
        if (mExam[2].indexOf("开学") >= 0) k = 0;
        else if (mExam[2].indexOf("期中") >= 0) k = 1;
        else if (mExam[2].indexOf("期末") >= 0) k = 2;
        else { const mm = mExam[2].match(/[123一二三]/); k = { "1": 0, "2": 1, "3": 2, "一": 0, "二": 1, "三": 2 }[mm[0]]; }
        forceExam = k; q = ctx.lastQ;
        note = "沿用上一个问题，按「" + st.exams[k].name + "」重新计算";
      } else if (ctx.lastSid && /(他|她|TA|ta|Ta|这个人|这位同学|该生)/.test(q) && !/(其他|他们|她们)/.test(q)) {
        const si = C.findStudentById(st, ctx.lastSid);
        const hasName = st.students.some(function (s) { return q.indexOf(s.name) >= 0 || q.indexOf(s.id) >= 0; });
        if (si >= 0 && !hasName) {
          const pname = st.students[si].name;
          q = q.replace(/他|她|TA|ta|Ta|这个人|这位同学|该生/g, pname);
          note = "沿用上次提到的学生：" + pname;
        }
      } else if (ctx.lastCidx != null && /(这门课|那门课|该课程|这门课程)/.test(q) && st.courses[ctx.lastCidx]) {
        const cname = st.courses[ctx.lastCidx].name;
        q = q.replace(/这门课|那门课|该课程|这门课程/g, cname);
        note = "沿用上次提到的课程：" + cname;
      }
      return { q: q, forceExam: forceExam, note: note };
    };
    const send = function (raw) {
      const q0 = C.cleanText(raw);
      if (!q0) { App.toast("请输入问题", "warn"); return; }
      const r = resolveQ(q0);
      const ans = C.aiAnswer(st, r.q, st.role, st.selfIdx, st.curexam, { forceExam: r.forceExam });
      App.aiLog.push({ q: q0 }, { a: ans.lines.join("\n"), note: r.note, follow: ans.followUps || [] });
      if (App.aiLog.length > 80) App.aiLog = App.aiLog.slice(-80);
      const ctx = App.aiCtx || {};
      App.aiCtx = {
        lastQ: r.q,
        lastSid: ans.studentIdx >= 0 ? st.students[ans.studentIdx].id : (ctx.lastSid || null),
        lastCidx: ans.courseIdx >= 0 ? ans.courseIdx : (ctx.lastCidx != null ? ctx.lastCidx : null),
        lastIntent: ans.intent
      };
      App.render({ focusId: "ai-inp" });
      const lg = document.getElementById("ai-log");
      if (lg) lg.scrollTop = lg.scrollHeight;
    };
    document.getElementById("ai-send").onclick = function () { send(document.getElementById("ai-inp").value); };
    document.getElementById("ai-inp").onkeydown = function (ev) {
      if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); send(ev.target.value); }
    };
    App.$all(".chip", content).forEach(function (el) { el.onclick = function () { send(el.dataset.q); }; });
    const clr = document.getElementById("ai-clear");
    if (clr) clr.onclick = function () { App.aiLog = []; App.aiCtx = null; App.render({ focusId: "ai-inp" }); };
    const cp = document.getElementById("ai-copy");
    if (cp) cp.onclick = function () {
      let last = null;
      for (let i = App.aiLog.length - 1; i >= 0; i--) if (!App.aiLog[i].q) { last = App.aiLog[i]; break; }
      if (!last) { App.toast("还没有可复制的回答", "info"); return; }
      const text = last.a;
      const done = function () { App.toast("已复制最后一条回答", "ok"); };
      const fallback = function () {
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); done(); } catch (e2) { App.toast("复制失败，请手动选择文本", "warn"); }
        ta.remove();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
      else fallback();
    };
  };  /* ================= [12] 切换考试 ================= */
  App.pages[12] = function (content) {
    const st = App.state;
    let html = UI.alertBox("info", "切换考试只改变「当前看哪一场」，<b>不改成绩、不写文件</b>；总览、排名、预警、分析、录入等所有页面都会跟随。");
    html += '<div class="grid c3 exam-pick-grid">';
    for (let e = 0; e < C.MAX_EXAMS; e++) {
      const es = C.statExam(st, e), cur = st.curexam === e;
      const ab = C.countExamState(st, e, C.ST_ABSENT), un = C.countExamState(st, e, C.ST_NONE);
      html += '<button class="exam-pick' + (cur ? " active" : "") + '" data-pick-exam="' + e + '" type="button">' +
        '<div class="ep-head"><span class="ep-order">第 ' + (e + 1) + ' 场</span>' + (cur ? '<span class="badge rank">当前</span>' : '<span class="muted small">点击切换</span>') + "</div>" +
        '<h3>' + esc(st.exams[e].name) + "</h3>" +
        '<div class="ep-date">📅 ' + esc(st.exams[e].date) + "</div>" +
        '<div class="kv">' +
        '<div class="item"><div class="k">参评</div><div class="v">' + es.cnt + ' <small>人</small></div></div>' +
        '<div class="item"><div class="k">均分</div><div class="v">' + (es.cnt ? C.f2(es.avg) : "-") + "</div></div>" +
        '<div class="item"><div class="k">及格率</div><div class="v">' + (es.cnt ? C.f1(es.passrate) + "<small>%</small>" : "-") + "</div></div>" +
        "</div>" +
        '<div class="ep-foot"><span>不及格 <b>' + es.fail + "</b> 人次</span><span>缺考 <b>" + ab + "</b> · 未录入 <b>" + un + "</b></span></div>" +
        "</button>";
    }
    html += "</div>";
    content.innerHTML = html;

    App.$all("[data-pick-exam]", content).forEach(function (el) {
      el.onclick = function () {
        const k = +el.dataset.pickExam;
        if (st.curexam === k) { App.toast("当前已经是「" + st.exams[k].name + "」", "info"); return; }
        st.curexam = k;
        App.toast("已切换到：" + st.exams[k].name + "（" + st.exams[k].date + "）", "ok");
        App.render();
      };
    });
  };

  /* ================= [13] 趋势预测 ================= */
  App.pages[13] = function (content) {
    const st = App.state;
    UI.withStudent("trend", content, function (idx, isSelf) {
      const stu = st.students[idx];
      const ft = C.fitStudentTrend(st, idx);
      let html = "";
      if (isSelf) html += UI.alertBox("info", "🧑‍🎓 学生身份：仅显示本人趋势。");

      html += '<div class="card"><div class="card-h"><div><h3>' + esc(stu.name) + ' <span class="tag">' + esc(stu.id) + " · " + esc(stu.cls || "未填班级") + " · 三场考试加权均分拟合</span></h3>" +
        '<p class="card-sub">方法：对三次考试的加权均分做最小二乘直线拟合 y = a + b·x（x = 1, 2, 3 对应三场考试），并外推第 4 次。</p></div>' +
        '<div class="card-actions"><button class="btn gray sm" data-print>🖨 打印</button>' +
        (!isSelf ? '<button class="btn gray sm" data-profile="' + esc(stu.id) + '">🗂 档案</button>' : "") +
        (isSelf ? "" : '<button class="btn gray sm" data-back="trend">← 换一个学生</button>') + "</div></div>";

      if (ft.n < 2) {
        let one = "";
        for (let k = 0; k < C.MAX_EXAMS; k++) if (C.countValid(st, stu.id, k) > 0) one = st.exams[k].name + " " + C.f2(C.weighted(st, stu.id, k)) + " 分";
        html += UI.alertBox("warn", "▲ " + esc(stu.name) + " 只有 <b>" + ft.n + "</b> 场有有效成绩" + (one ? "（" + one + "）" : "") + "，至少 2 场才能拟合直线、外推到第 4 次。");
        html += '<p class="foot-note">可到「成绩录入」补录其他场次的成绩，或查看「学生档案」了解现有三场情况。</p>';
        html += "</div>";
        content.innerHTML = html;
        return;
      }

      const pred = C.predictNext(ft), half = 1.96 * ft.rmse;
      const lo2 = Math.max(0, pred - half), hi2 = Math.min(100, pred + half);
      html += '<p class="fit-eq">y = ' + C.f2(ft.a) + (ft.b >= 0 ? " + " : " − ") + C.f2(Math.abs(ft.b)) + "·x　<span class=\"muted\">（x = 1, 2, 3 分别对应 " +
        esc(st.exams.map(function (x) { return x.name; }).join(" / ")) + "）</span></p>" +
        '<div class="grid c4">' +
        UI.statCard({ icon: "📈", label: "斜率 b（每场变化）", value: C.p2(ft.b), unit: "分/场", tone: ft.b >= 0.5 ? "green" : ft.b <= -0.5 ? "red" : "amber", foot: C.trendWord(ft.b) }) +
        UI.statCard({ icon: "🎯", label: "拟合优度 R²", value: C.f3(ft.r2), foot: ft.r2 >= 0.8 ? "拟合度高" : ft.r2 >= 0.5 ? "拟合度中" : "拟合度低" }) +
        UI.statCard({ icon: "📏", label: "残差 RMSE", value: C.f2(ft.rmse), unit: "分", foot: ft.rmse > 0.05 ? "±1.96×RMSE = ±" + C.f2(half) + " 分" : "三点完全共线" }) +
        UI.statCard({ icon: "🔮", label: "预测第 4 次", value: C.f2(pred), unit: "分", tone: "accent", foot: ft.rmse > 0.05 ? "参考区间 " + C.f1(lo2) + " ~ " + C.f1(hi2) : "无残差，无区间" }) +
        "</div>" +
        '<div class="alert ' + (ft.r2 >= 0.5 ? "info" : "warn") + ' mt">' + C.fitQuality(ft.r2) + "；趋势判定：<b>" + C.trendWord(ft.b) + "</b>（每场平均 " + C.p2(ft.b) + " 分）。</div>" +
        Ch.predict(ft, pred, st.exams.map(function (x) { return x.name; })) +
        '<p class="foot-note">说明：样本仅 ' + ft.n + " 场，属小样本外推，仅供教学参考；阴影为预测点的 ±1.96 倍残差参考区间（截断到 0-100）。</p></div>";

      /* 逐科趋势 */
      let rows = "";
      for (let i = 0; i < st.courses.length; i++) {
        const crs = st.courses[i], cf = C.fitCourseTrend(st, idx, i);
        rows += "<tr><td><b>" + esc(crs.name) + '</b></td>';
        for (let k = 0; k < C.MAX_EXAMS; k++) rows += "<td>" + C.scoreStateText(st, stu.id, crs.id, k) + "</td>";
        if (cf.n >= 2) {
          rows += '<td class="num">' + C.p1(cf.b) + '</td><td class="num">' + C.f2(cf.r2) + "</td><td>" + C.trendWord(cf.b) +
            (cf.r2 < 0.3 ? ' <span class="muted" title="R² 低于 0.3，方向仅供参考">*</span>' : "") + '</td><td class="num"><b>' + C.f2(clamp100(cf.a + cf.b * 4)) + "</b></td></tr>";
        } else {
          rows += '<td class="num">-</td><td class="num">-</td><td><span class="muted">数据不足</span></td><td class="num">-</td></tr>';
        }
      }
      html += '<div class="card"><div class="card-h"><h3>各科趋势 <span class="tag">同一套拟合法，逐科拟合</span></h3><span class="muted small">斜率 &gt; 0 表示逐场进步，&lt; 0 表示退步；带 * 的科目 R² &lt; 0.3，方向仅供参考</span></div>' +
        UI.tableWrap("<th>课程</th>" + st.exams.map(function (x) { return "<th>" + esc(x.name) + "</th>"; }).join("") +
          '<th class="num">斜率</th><th class="num">R²</th><th>趋势</th><th class="num">预测第 4 次</th>', rows) +
        (st.courses.length ? "" : UI.alertBox("warn", "还没有课程数据。")) + "</div>";
      content.innerHTML = html;
    });
  };

  /* ================= [14] 课程管理 ================= */
  App.pages[14] = function (content) {
    const st = App.state, e = st.curexam;

    let html = '<div class="card"><div class="card-h"><div><h3>课程列表 <span class="tag">' + st.courses.length + " 门课程 · 成绩按课号关联，改名不影响成绩</span></h3>" +
      '<p class="card-sub">可修改课程名 / 学分 / 任课教师，新增课程并当场批量补录本场成绩，或删除课程（连带其成绩）。</p></div>' +
      '<div class="card-actions"><button class="btn" id="add-course">＋ 新增课程</button></div></div>';
    if (!st.courses.length) {
      html += UI.emptyState("📚", "还没有课程", "点右上角「新增课程」添加第一门课，成绩、排名与统计都依赖课程表。");
    } else {
      let rows = "";
      for (let i = 0; i < st.courses.length; i++) {
        const crs = st.courses[i];
        rows += "<tr><td class='mono'>" + esc(crs.id) + "</td><td><b>" + esc(crs.name) + '</b></td><td class="num">' + C.f1(crs.credit) + "</td><td>" + esc(crs.teacher || "—") + "</td>";
        for (let k = 0; k < C.MAX_EXAMS; k++) {
          let cnt = 0;
          for (const r of st.scores) if (r.exam === k && r.cid === crs.id && r.sc >= 0) cnt++;
          rows += '<td class="num">' + (k === e ? "<b>" + cnt + "</b>" : cnt) + "</td>";
        }
        rows += '<td class="num"><div class="row-actions"><button class="btn sm gray" data-cedit="' + i + '">编辑</button>' +
          '<button class="btn sm" data-cbatch="' + esc(crs.id) + '">补录成绩</button>' +
          '<button class="btn sm gray danger-text" data-cdel="' + i + '">删除</button></div></td></tr>';
      }
      html += UI.tableWrap("<th>课号</th><th>课程名</th><th class=\"num\">学分</th><th>任课教师</th>" +
        st.exams.map(function (x, k) { return '<th class="num">' + esc(x.name) + "有效" + (k === e ? "●" : "") + "</th>"; }).join("") +
        '<th class="num">操作</th>', rows);
      html += '<p class="foot-note">● 表示当前考试；「补录成绩」会在当前考试（' + esc(st.exams[e].name) + "）下为该课逐生录入。</p>";
    }
    html += "</div>";
    content.innerHTML = html;

    /* 新增课程 */
    document.getElementById("add-course").onclick = function () {
      App.modal('<div class="modal-head"><h3>新增课程</h3><button class="icon-btn modal-x" data-close>✕</button></div>' +
        '<p class="muted small mb">新增后可以当场为该课批量补录当前考试（' + esc(st.exams[e].name) + "）的成绩，也可以稍后再录。</p>" +
        '<div class="form-grid c2">' +
        '<div class="field"><label for="nc-id">课号 *</label><input class="input" id="nc-id" placeholder="例如 C07" autocomplete="off"></div>' +
        '<div class="field"><label for="nc-name">课程名 *</label><input class="input" id="nc-name" autocomplete="off"></div>' +
        '<div class="field"><label for="nc-credit">学分 *</label><input class="input" id="nc-credit" placeholder="正数，例如 3.0" autocomplete="off"></div>' +
        '<div class="field"><label for="nc-teacher">任课教师</label><input class="input" id="nc-teacher" autocomplete="off"></div>' +
        '</div><div class="err-msg" id="nc-err" style="display:none"></div>' +
        '<div class="actions"><button class="btn gray" data-close>取消</button><button class="btn" id="nc-ok">新增并补录成绩</button></div>',
        function (m, close) {
          const fail = function (msg) { const el = m.querySelector("#nc-err"); el.textContent = msg; el.style.display = "block"; };
          m.querySelector("#nc-ok").onclick = function () {
            const id = C.cleanText(m.querySelector("#nc-id").value);
            const name = C.cleanText(m.querySelector("#nc-name").value);
            const creditRaw = C.cleanText(m.querySelector("#nc-credit").value);
            const teacher = C.cleanText(m.querySelector("#nc-teacher").value);
            if (!id || !C.textIsValid(id) || id.length > 8) return fail("课号不能为空，不能含逗号/竖线/控制字符，最多 8 字符");
            if (st.courses.some(function (c) { return c.id === id; })) return fail("课号已存在：" + id);
            if (!name || !C.textIsValid(name) || name.length > 64) return fail("课程名不能为空，不能含逗号/竖线/控制字符，最多 64 字符");
            if (!/^[0-9]+(\.[0-9]+)?$/.test(creditRaw) || +creditRaw <= 0) return fail("学分必须是正数，例如 3 或 2.5");
            if (teacher && (!C.textIsValid(teacher) || teacher.length > 32)) return fail("任课教师含非法字符或过长（最多 32 字符）");
            if (st.courses.length >= C.MAX_COURSES) return fail("课程数已达上限 " + C.MAX_COURSES);
            const ok = App.change("新增课程 " + name, function () {
              st.courses.push({ id: id, name: name, credit: +creditRaw, teacher: teacher });
              return true;
            });
            if (!ok) return fail("新增失败，请重试");
            close();
            App.toast("已新增课程：" + name + "，可补录本场成绩", "ok");
            App.render();
            if (st.students.length) openBatch(id);
            else App.toast("当前没有学生，稍后可到课程列表点「补录成绩」", "info");
          };
        });
    };

    /* 编辑课程 */
    App.$all("[data-cedit]", content).forEach(function (el) {
      el.onclick = function () {
        const i = +el.dataset.cedit, crs = st.courses[i];
        App.modal('<div class="modal-head"><h3>编辑课程</h3><button class="icon-btn modal-x" data-close>✕</button></div>' +
          '<div class="form-grid c2">' +
          '<div class="field"><label>课号（不可改）</label><input class="input" value="' + esc(crs.id) + '" disabled></div>' +
          '<div class="field"><label for="ce-name">课程名 *</label><input class="input" id="ce-name" value="' + esc(crs.name) + '"></div>' +
          '<div class="field"><label for="ce-credit">学分 *</label><input class="input" id="ce-credit" value="' + C.f1(crs.credit) + '"></div>' +
          '<div class="field"><label for="ce-teacher">任课教师</label><input class="input" id="ce-teacher" value="' + esc(crs.teacher || "") + '"></div>' +
          '</div><div class="err-msg" id="ce-err" style="display:none"></div>' +
          '<div class="actions"><button class="btn gray" data-close>取消</button><button class="btn" id="ce-ok">保存修改</button></div>',
          function (m, close) {
            const fail = function (msg) { const x = m.querySelector("#ce-err"); x.textContent = msg; x.style.display = "block"; };
            m.querySelector("#ce-ok").onclick = function () {
              const name = C.cleanText(m.querySelector("#ce-name").value);
              const creditRaw = C.cleanText(m.querySelector("#ce-credit").value);
              const teacher = C.cleanText(m.querySelector("#ce-teacher").value);
              if (!name || !C.textIsValid(name) || name.length > 64) return fail("课程名不能为空，不能含逗号/竖线/控制字符，最多 64 字符");
              if (!/^[0-9]+(\.[0-9]+)?$/.test(creditRaw) || +creditRaw <= 0) return fail("学分必须是正数，例如 3 或 2.5");
              if (teacher && (!C.textIsValid(teacher) || teacher.length > 32)) return fail("任课教师含非法字符或过长（最多 32 字符）");
              const nc = { id: crs.id, name: name, credit: +creditRaw, teacher: teacher };
              if (nc.name === crs.name && nc.credit === crs.credit && nc.teacher === (crs.teacher || "")) return fail("没有任何改动");
              App.change("编辑课程 " + crs.name, function () {
                for (let k = 0; k < st.courses.length; k++) if (st.courses[k].id === nc.id) { st.courses[k] = nc; return true; }
                return false;
              });
              close();
              App.toast("已更新课程：" + name, "ok");
              App.render();
            };
          });
      };
    });

    /* 删除课程 */
    App.$all("[data-cdel]", content).forEach(function (el) {
      el.onclick = function () {
        const i = +el.dataset.cdel, crs = st.courses[i];
        if (st.courses.length <= 1) { App.toast("至少保留一门课程，无法删除最后一门", "warn"); return; }
        let cnt = 0;
        for (const r of st.scores) if (r.cid === crs.id) cnt++;
        App.confirm("删除课程", "将删除课程 <b>" + esc(crs.name) + "（" + esc(crs.id) + "）</b> 及其 <b>" + cnt +
          "</b> 条成绩记录，该课将从所有统计、排名、成绩单中消失。<br>删除后可按 Ctrl+Z 撤销。", function () {
          const ok = App.change("删除课程 " + crs.name, function () {
            let idx = -1;
            for (let k = 0; k < st.courses.length; k++) if (st.courses[k].id === crs.id) { idx = k; break; }
            if (idx < 0) return false;
            st.courses.splice(idx, 1);
            st.scores = st.scores.filter(function (r) { return r.cid !== crs.id; });
            return true;
          });
          if (App.ui.course && App.ui.course.cidx >= st.courses.length) App.ui.course.cidx = Math.max(0, st.courses.length - 1);
          if (ok) App.toast("已删除课程：" + crs.name + "（Ctrl+Z 可撤销）", "ok");
          App.render();
        }, "删除", "danger");
      };
    });

    /* 批量补录 */
    App.$all("[data-cbatch]", content).forEach(function (el) {
      el.onclick = function () { openBatch(el.dataset.cbatch); };
    });

    function openBatch(cid) {
      const crs = st.courses.find(function (c) { return c.id === cid; });
      if (!crs) { App.toast("课程不存在", "err"); return; }
      if (!st.students.length) { App.toast("当前没有学生，无法补录", "warn"); return; }
      let rows = "";
      for (let i = 0; i < st.students.length; i++) {
        const s = st.students[i], state = C.scoreState(st, s.id, crs.id, e), sc = C.getScore(st, s.id, crs.id, e);
        const curTxt = state === C.ST_VALUE ? "当前 " + C.f1(sc) : state === C.ST_ABSENT ? "当前 缺考" : "未录入";
        rows += '<div class="batch-row"><span class="br-name"><b>' + esc(s.name) + '</b><em>' + esc(s.id) + '</em></span>' +
          '<span class="br-cur">' + curTxt + "</span>" +
          '<input class="input batch-inp" data-id="' + esc(s.id) + '" placeholder="0-100 / -1 / 留空跳过" inputmode="decimal" autocomplete="off"></div>';
      }
      App.modal('<div class="modal-head"><h3>批量补录：' + esc(crs.name) + '</h3><button class="icon-btn modal-x" data-close>✕</button></div>' +
        '<p class="muted small mb">当前考试：<b>' + esc(st.exams[e].name) + "</b> · 共 " + st.students.length + " 名学生。留空表示不改动；非法输入会跳过并在结果里列出，不会猜成 0 / 100 / -1。</p>" +
        '<div class="batch-list">' + rows + "</div>" +
        '<div class="err-msg" id="batch-err" style="display:none"></div>' +
        '<div class="actions"><button class="btn gray" data-act="cancel">稍后再录</button><button class="btn" data-act="ok">提交本场成绩</button></div>',
        function (m, close) {
          m.querySelector('[data-act="cancel"]').onclick = close;
          m.querySelector('[data-act="ok"]').onclick = function () {
            const inputs = App.$all(".batch-inp", m);
            let okN = 0, tried = 0; const skip = [];
            let any = false, ok = false;
            ok = App.change("批量补录 " + crs.name, function () {
              for (const inp of inputs) {
                if (C.cleanText(inp.value) === "") continue;
                const sid = inp.dataset.id, pr = C.parseScore(inp.value);
                if (pr.state === "invalid") { const si = C.findStudentById(st, sid); skip.push((si >= 0 ? st.students[si].name : sid) + "（" + C.cleanText(inp.value) + "）"); continue; }
                if (pr.state === "none") continue;
                tried++;
                if (C.setScore(st, sid, crs.id, e, pr.value)) { okN++; any = true; }
              }
              return any;
            });
            close();
            if (!ok) {
              if (skip.length) App.toast(skip.length + " 项非法已跳过：" + skip.slice(0, 3).join("、") + (skip.length > 3 ? "…" : "") + "；没有有效改动", "warn");
              else if (tried > 0) App.toast("所填成绩与现有记录相同，未做改动", "info");
              else App.toast("没有填写任何成绩，未做改动", "info");
              return;
            }
            if (skip.length) App.toast(skip.length + " 项非法已跳过：" + skip.slice(0, 3).join("、") + (skip.length > 3 ? "…" : ""), "warn");
            App.toast("已补录 " + okN + " 条成绩（Ctrl+Z 可整体撤销）", "ok");
            App.render();
          };
        });
    }
  };
})();
