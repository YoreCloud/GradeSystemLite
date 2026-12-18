/* =========================================================================
 * GradeSystemLite Web · app.js
 * 应用框架：状态、持久化、身份与权限、路由、侧边栏/顶栏、弹窗与提示。
 * 页面渲染器在 pages.js 中注册到 GSLApp.pages。
 * ========================================================================= */
(function () {
  "use strict";
  const C = window.GSLCore;
  const SAVE_KEY = "gsl_web_save_v1";

  const PAGES = [
    { id: 1, name: "成绩查询", icon: "🔍" },
    { id: 2, name: "数据总览", icon: "📊" },
    { id: 3, name: "学生名单", icon: "📋" },
    { id: 4, name: "学生档案", icon: "🗂️" },
    { id: 5, name: "成绩排名", icon: "🏅" },
    { id: 6, name: "课程分析", icon: "📈" },
    { id: 7, name: "不及格预警", icon: "⚠️" },
    { id: 8, name: "成绩录入", icon: "✏️" },
    { id: 9, name: "学生管理", icon: "👥" },
    { id: 10, name: "报表导出", icon: "📤" },
    { id: 11, name: "AI 助手", icon: "🤖" },
    { id: 12, name: "切换考试", icon: "🔁" },
    { id: 13, name: "趋势预测", icon: "📉" },
    { id: 14, name: "课程管理", icon: "📚" }
  ];

  const App = {
    C: C,
    pages: {},          // pages.js 注册
    state: null,
    page: 1,
    aiLog: [],          // AI 问答记录（会话内）
    ui: {},             // 各页面的临时 UI 状态

    /* ---------- 工具 ---------- */
    esc(s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    },
    $(sel, root) { return (root || document).querySelector(sel); },
    $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },

    toast(msg, kind) {
      const box = document.getElementById("toasts");
      const el = document.createElement("div");
      el.className = "toast " + (kind || "");
      el.textContent = msg;
      box.appendChild(el);
      setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .3s"; }, 2600);
      setTimeout(() => el.remove(), 3000);
    },

    modal(html, onMount) {
      const mask = document.createElement("div");
      mask.className = "modal-mask";
      mask.innerHTML = '<div class="modal">' + html + "</div>";
      document.body.appendChild(mask);
      const close = () => mask.remove();
      mask.addEventListener("click", e => { if (e.target === mask) close(); });
      if (onMount) onMount(mask.querySelector(".modal"), close);
      return close;
    },

    confirm(title, body, onYes, yesLabel) {
      App.modal(
        "<h3>" + App.esc(title) + "</h3><p>" + body + "</p>" +
        '<div class="actions"><button class="btn gray" data-act="no">取消</button>' +
        '<button class="btn danger" data-act="yes">' + App.esc(yesLabel || "确定") + "</button></div>",
        (m, close) => {
          m.querySelector('[data-act="no"]').onclick = close;
          m.querySelector('[data-act="yes"]').onclick = () => { close(); onYes(); };
        });
    },

    /* ---------- 持久化（老师保存才写；学生只读） ---------- */
    save(silent) {
      const st = App.state;
      if (st.role !== C.ROLE_TEACHER) return false;
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({
          v: 1, savedAt: new Date().toISOString(),
          students: st.students, courses: st.courses, exams: st.exams,
          scores: st.scores, curexam: st.curexam
        }));
        st.dirty = false;
        if (!silent) App.toast("已保存到浏览器本地存储", "ok");
        App.renderSidebarFoot();
        return true;
      } catch (e) {
        if (!silent) App.toast("保存失败：" + e.message, "err");
        return false;
      }
    },
    loadSaved() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (d && d.v === 1 && Array.isArray(d.students) && Array.isArray(d.scores)) return d;
      } catch (e) { /* 损坏的存档忽略 */ }
      return null;
    },
    resetData() {
      App.confirm("重置数据", "将丢弃所有修改，恢复到内置的 40 人样例数据。确定吗？", () => {
        localStorage.removeItem(SAVE_KEY);
        const role = App.state.role, self = App.state.selfIdx;
        App.state = C.createState(window.GSL_DATA);
        App.state.role = role; App.state.selfIdx = self;
        App.ui = {};
        App.toast("已恢复样例数据", "ok");
        App.render();
      }, "重置");
    },

    /* ---------- 身份与权限 ---------- */
    chooseRole(role) {
      App.state.role = role;
      App.state.selfIdx = -1;
      App.page = role === C.ROLE_STUDENT ? 1 : 2;
      App.ui = {};
      App.render();
      if (role === C.ROLE_STUDENT) App.bindSelf(() => App.render());
    },
    leaveRole() {
      const st = App.state;
      if (st.role === C.ROLE_TEACHER && st.dirty) App.save(true);
      st.role = C.ROLE_NONE;
      st.selfIdx = -1;
      App.ui = {};
      App.aiLog = [];
      App.render();
    },
    exitApp() {
      const st = App.state;
      const wasTeacher = st.role === C.ROLE_TEACHER;
      if (wasTeacher && st.dirty) App.save(true);
      st.role = C.ROLE_NONE;
      st.selfIdx = -1;
      App.ui = {};
      App.aiLog = [];
      App.toast(wasTeacher ? "已保存，再见" : "已退出，再见");
      App.render();
    },
    canOpen(pageId) {
      const st = App.state;
      if (st.role === C.ROLE_TEACHER) return true;
      if (st.role === C.ROLE_STUDENT) return C.isQueryPage(pageId);
      return false;
    },
    nav(pageId) {
      const st = App.state;
      if (!App.canOpen(pageId)) {
        App.toast("学生身份只能使用查询功能", "warn");
        return;
      }
      if (st.role === C.ROLE_STUDENT && C.isPersonalPage(pageId) && st.selfIdx < 0) {
        App.bindSelf(() => { App.page = pageId; App.render(); });
        return;
      }
      App.page = pageId;
      App.render();
    },
    bindSelf(onDone) {
      App.modal(
        "<h3>绑定本人学号</h3>" +
        '<p class="muted mb">学生身份查看个人数据前，请输入本人学号（例如 2023010101）。本次会话绑定后只显示该生信息。</p>' +
        '<div class="field"><input class="input" id="bind-id" placeholder="学号" autocomplete="off"></div>' +
        '<div class="err-msg" id="bind-err" style="display:none"></div>' +
        '<div class="actions"><button class="btn gray" data-act="cancel">返回菜单</button>' +
        '<button class="btn" data-act="ok">绑定</button></div>',
        (m, close) => {
          const inp = m.querySelector("#bind-id"), err = m.querySelector("#bind-err");
          inp.focus();
          const tryBind = () => {
            const key = C.cleanText(inp.value);
            if (key === "0" || key === "") { close(); return; }
            const idx = C.findStudentById(App.state, key);
            if (idx < 0) {
              err.textContent = "未找到该学号，请重新输入（输入 0 返回）";
              err.style.display = "block";
              inp.classList.add("err");
              inp.select();
              return;
            }
            App.state.selfIdx = idx;
            close();
            App.toast("已绑定：" + App.state.students[idx].name, "ok");
            if (onDone) onDone();
          };
          m.querySelector('[data-act="ok"]').onclick = tryBind;
          m.querySelector('[data-act="cancel"]').onclick = close;
          inp.onkeydown = e => { if (e.key === "Enter") tryBind(); };
        });
    },

    /* ---------- 渲染框架 ---------- */
    render() {
      const st = App.state;
      const root = document.getElementById("app");
      if (st.role === C.ROLE_NONE) { root.innerHTML = App.roleScreen(); App.mountRoleScreen(); return; }
      root.innerHTML =
        '<aside class="sidebar">' + App.sidebar() + "</aside>" +
        '<div class="main"><header class="topbar">' + App.topbar() + "</header>" +
        '<div class="content" id="content"></div></div>';
      App.mountSidebar();
      App.mountTopbar();
      const renderer = App.pages[App.page];
      const content = document.getElementById("content");
      if (st.role === C.ROLE_STUDENT && C.isPersonalPage(App.page) && st.selfIdx < 0) {
        content.innerHTML = '<div class="card"><div class="empty">学生身份查看个人数据前，请先绑定本人学号。<br>' +
          '<button class="btn mt" id="need-bind">绑定本人学号</button></div></div>';
        document.getElementById("need-bind").onclick = () => App.bindSelf(() => App.render());
      } else if (renderer) renderer(content, App);
      else content.innerHTML = '<div class="empty">页面不存在</div>';
    },

    roleScreen() {
      return '<div class="role-screen"><div class="role-box">' +
        '<div class="logo">🎓</div><h1>学生成绩管理系统</h1>' +
        '<div class="ver">大一上学期版 · Web v0.0.1 · 本地离线运行</div>' +
        '<div class="role-cards">' +
        '<div class="role-card" data-role="1"><div class="icon">🧑‍🎓</div><h2>学生</h2>' +
        "<p>仅查询功能 · 绑定本人学号后只看本人数据</p></div>" +
        '<div class="role-card" data-role="2"><div class="icon">🧑‍🏫</div><h2>老师</h2>' +
        "<p>全部 14 项功能 · 可录入、管理并保存数据</p></div>" +
        "</div>" +
        '<div class="role-note">身份选择不设密码，用于区分页面范围，不是账号级安全认证。<br>' +
        "数据保存在浏览器本地（localStorage），老师保存时写回；学生退出不会保存。</div>" +
        "</div></div>";
    },
    mountRoleScreen() {
      App.$all(".role-card").forEach(el => {
        el.onclick = () => App.chooseRole(+el.dataset.role);
      });
    },

    sidebar() {
      const st = App.state;
      const isT = st.role === C.ROLE_TEACHER;
      let html = '<div class="brand"><h1>🎓 成绩管理系统</h1><div class="sub">大一上学期版 · Web v0.0.1</div></div>';
      html += '<div class="role-badge ' + (isT ? "teacher" : "student") + '">' +
        (isT ? "🧑‍🏫 老师（全部功能）" : "🧑‍🎓 学生（仅查询）") +
        (!isT && st.selfIdx >= 0 ? '<span class="who">本人：' + App.esc(st.students[st.selfIdx].name) + "（" + App.esc(st.students[st.selfIdx].id) + "）</span>" : "") +
        "</div>";
      html += '<nav class="nav">';
      for (const p of PAGES) {
        if (!isT && !C.isQueryPage(p.id)) continue;
        html += '<button class="nav-item' + (App.page === p.id ? " active" : "") + '" data-page="' + p.id + '">' +
          '<span class="num">' + p.id + "</span>" + App.esc(p.name) + "</button>";
      }
      html += "</nav>";
      html += '<div class="sidebar-foot"><div class="save-state" id="save-state"></div>' +
        (isT ? '<button class="side-btn primary" id="btn-save">💾 保存数据</button>' +
               '<button class="side-btn" id="btn-import">📥 导入 CSV</button>' : "") +
        '<button class="side-btn" id="btn-leave">🔄 退出当前身份 [15]</button>' +
        '<button class="side-btn danger" id="btn-exit">⏻ 退出系统 [0]</button>' +
        (isT ? '<button class="side-btn danger" id="btn-reset">♻️ 重置样例数据</button>' : "") +
        "</div>";
      return html;
    },
    renderSidebarFoot() {
      const el = document.getElementById("save-state");
      if (!el) return;
      const st = App.state;
      if (st.role !== C.ROLE_TEACHER) { el.textContent = "学生身份 · 只读不保存"; el.className = "save-state"; return; }
      if (st.dirty) { el.textContent = "● 有未保存的修改"; el.className = "save-state dirty"; }
      else { el.textContent = "√ 数据已保存"; el.className = "save-state"; }
    },
    mountSidebar() {
      App.$all(".nav-item").forEach(el => { el.onclick = () => App.nav(+el.dataset.page); });
      const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
      on("btn-save", () => { App.save(); App.render(); });
      on("btn-leave", () => App.leaveRole());
      on("btn-exit", () => App.exitApp());
      on("btn-reset", () => App.resetData());
      on("btn-import", () => App.importDialog());
      App.renderSidebarFoot();
    },

    topbar() {
      const st = App.state;
      const p = PAGES.find(x => x.id === App.page);
      let html = "<h2>" + App.esc(p ? p.name : "") + "</h2>" +
        '<span class="stats">学生 ' + st.students.length + " 人 · 课程 " + st.courses.length +
        " 门 · 成绩 " + st.scores.length + " 条</span>" +
        '<div class="exam-switch">';
      for (let e = 0; e < C.MAX_EXAMS; e++) {
        html += '<button class="exam-btn' + (st.curexam === e ? " active" : "") + '" data-exam="' + e + '">' +
          App.esc(st.exams[e].name) + "</button>";
      }
      html += "</div>";
      return html;
    },
    mountTopbar() {
      App.$all(".exam-btn").forEach(el => {
        el.onclick = () => {
          App.state.curexam = +el.dataset.exam;
          App.render();
        };
      });
    },

    /* ---------- CSV 导入（老师） ---------- */
    importDialog() {
      App.modal(
        "<h3>导入 CSV 数据</h3>" +
        '<p class="muted mb">选择要替换的表（可多选）。文件需为 CSV 格式，编码 UTF-8 或 ANSI 均可尝试；导入后需点「保存数据」写回本地。</p>' +
        '<div class="field"><label>学生表 students.csv</label><input type="file" accept=".csv" class="input" data-t="students"></div>' +
        '<div class="field"><label>课程表 courses.csv</label><input type="file" accept=".csv" class="input" data-t="courses"></div>' +
        '<div class="field"><label>成绩表 scores.csv</label><input type="file" accept=".csv" class="input" data-t="scores"></div>' +
        '<div class="field"><label>考试表 exams.csv</label><input type="file" accept=".csv" class="input" data-t="exams"></div>' +
        '<div class="err-msg" id="imp-warn"></div>' +
        '<div class="actions"><button class="btn gray" data-act="cancel">取消</button>' +
        '<button class="btn" data-act="ok">导入</button></div>',
        (m, close) => {
          m.querySelector('[data-act="cancel"]').onclick = close;
          m.querySelector('[data-act="ok"]').onclick = async () => {
            const files = {};
            for (const inp of App.$all("input[type=file]", m)) {
              if (inp.files && inp.files[0]) files[inp.dataset.t] = await inp.files[0].text();
            }
            if (!Object.keys(files).length) { App.toast("请先选择文件", "warn"); return; }
            const st = App.state;
            let warns = [];
            if (files.students) { st.students = []; C.importStudents(st, files.students); }
            if (files.courses) { st.courses = []; C.importCourses(st, files.courses); }
            if (files.scores) { st.scores = []; warns = warns.concat(C.importScores(st, files.scores)); }
            if (files.exams) { C.importExams(st, files.exams); }
            st.dirty = true;
            st.selfIdx = -1;
            close();
            if (warns.length) App.toast(warns.length + " 行非法成绩已跳过", "warn");
            App.toast("导入完成，记得保存", "ok");
            App.render();
          };
        });
    },

    /* ---------- 下载 ---------- */
    download(filename, text, mime) {
      const blob = new Blob(["\uFEFF" + text], { type: (mime || "text/csv") + ";charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },

    /* ---------- 启动 ---------- */
    init() {
      const saved = App.loadSaved();
      App.state = C.createState(saved || window.GSL_DATA);
      if (saved && typeof saved.curexam === "number") App.state.curexam = saved.curexam;
      window.addEventListener("beforeunload", () => {
        if (App.state.role === C.ROLE_TEACHER && App.state.dirty) App.save(true);
      });
      App.render();
    }
  };

  window.GSLApp = App;
  document.addEventListener("DOMContentLoaded", App.init);
})();