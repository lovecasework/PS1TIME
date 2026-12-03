const app = document.querySelector("#app");

const ADMIN_ID = "admin-ps1time";
const ADMIN_USER = {
  id: ADMIN_ID,
  name: "PS1",
  password: "10041005",
  role: "admin",
  status: "approved",
  department: "사회복지학과",
  createdAt: "2026-06-09T00:00:00.000Z",
};

const STORAGE_KEY = "ps1time-local-database";
const SESSION_KEY = "ps1time-current-user";
const CONFIG = window.PS1TIME_CONFIG || {};
const DB_URL = String(CONFIG.databaseURL || "").replace(/\/+$/, "");
const QUERY = new URLSearchParams(window.location.search);
const FORCE_LOCAL = QUERY.get("local") === "1";
const USE_REMOTE = !FORCE_LOCAL && CONFIG.useRemoteDatabase !== false && Boolean(DB_URL);

const DEFAULT_TERM_ID = "2026-2";
const DEFAULT_TERM_NAME = "2026학년도 2학기";
const SCHEDULE_STEP_MINUTES = 60;
const SCHEDULE_SLOT_HEIGHT = 96;
const SCHEDULE_HEADER_HEIGHT = 36;
const SCHEDULE_TIME_WIDTH = 44;
const SCHEDULE_ENTRY_WIDTH = 144;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_LABELS = {
  mon: "월요일",
  tue: "화요일",
  wed: "수요일",
  thu: "목요일",
  fri: "금요일",
  sat: "토요일",
};
const CATEGORIES = ["학부", "교양", "일반 대학원", "글로벌정책대학원"];
const PROFESSOR_ORDER = ["김은정", "오영삼", "허원빈", "노법래", "조윤호"];

const PROFESSOR_COLORS = {
  "김은정": "#5b6470",
  "오영삼": "#b42373",
  "허원빈": "#165db4",
  "노법래": "#806000",
  "조윤호": "#7541ad",
};
const COLOR_PALETTE = ["#33665a", "#9b461e", "#315f8c", "#6c4b94", "#893b55", "#536128", "#474f78"];

function professorColor(name) {
  const key = normalizeName(name);
  if (!key) return "#5b6470";
  if (PROFESSOR_COLORS[key]) return PROFESSOR_COLORS[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) & 0xffffffff;
  return COLOR_PALETTE[Math.abs(hash) % COLOR_PALETTE.length];
}

function renderTeacherName(name, className = "") {
  return `<span class="teacher-name ${escapeAttr(className)}" style="--teacher-color:${professorColor(name)}">${escapeHtml(name)}</span>`;
}
const TERM_LIST = (() => {
  const list = [];
  for (let year = 2022; year <= 2031; year++) {
    list.push({ id: `${year}-1`, name: `${year}학년도 1학기` });
    list.push({ id: `${year}-2`, name: `${year}학년도 2학기` });
  }
  return list;
})();
const ROLES = {
  admin: "관리자",
  professor: "교수",
  lecturer: "강사",
};
const STATUS_LABELS = {
  pending: "승인 대기",
  approved: "승인 완료",
  rejected: "승인 반려",
};

let state = createEmptyState();
let currentUser = null;
let ui = {
  authMode: "login",
  view: "schedule",
  remoteMode: "loading",
  remoteMessage: "데이터 연결 확인 중",
  filters: {
    category: "all",
    userId: "all",
    keyword: "",
  },
  pendingSubjectId: "",
  editingSubjectId: "",
  editingEntryId: "",
  adminEntryOpen: false,
  viewTermId: "",
  historyTermId: "",
  passwordQuery: "",
  visiblePasswordIds: [],
  showAllPasswords: false,
  busy: false,
};

document.addEventListener("DOMContentLoaded", init);
document.addEventListener("click", handleClick);
document.addEventListener("change", handleChange);
document.addEventListener("submit", handleSubmit);
window.addEventListener("resize", () => requestAnimationFrame(layoutTimetables));
document.fonts?.ready.then(() => layoutTimetables());

async function init() {
  renderLoading();
  await refreshData();
  await ensureBaseData();
  restoreSession();
  render();
}

function createEmptyState() {
  return {
    users: {},
    passwordRequests: {},
    terms: {},
    settings: {
      currentTermId: DEFAULT_TERM_ID,
    },
  };
}

async function ensureBaseData() {
  const admin = state.users[ADMIN_ID];
  if (!admin) {
    await saveNode(`users/${ADMIN_ID}`, ADMIN_USER);
  } else {
    await patchNode(`users/${ADMIN_ID}`, {
      name: ADMIN_USER.name,
      password: admin.password || ADMIN_USER.password,
      role: ADMIN_USER.role,
      status: ADMIN_USER.status,
      department: admin.department || ADMIN_USER.department,
      updatedAt: new Date().toISOString(),
    });
  }

  const currentTermId = state.settings.currentTermId || DEFAULT_TERM_ID;
  if (!state.settings.currentTermId) {
    await patchNode("settings", { currentTermId });
  }
  if (!state.terms[currentTermId]) {
    await saveNode(`terms/${currentTermId}`, {
      id: currentTermId,
      name: currentTermId === DEFAULT_TERM_ID ? DEFAULT_TERM_NAME : currentTermId,
      subjects: {},
      schedule: {},
      createdAt: new Date().toISOString(),
    });
  }
}

function restoreSession() {
  const id = sessionStorage.getItem(SESSION_KEY);
  currentUser = id ? state.users[id] || null : null;
  if (!currentUser) sessionStorage.removeItem(SESSION_KEY);
}

function renderLoading() {
  app.innerHTML = `
    <main class="loading-screen">
      <img src="./assets/ps1-logo.png" alt="PS1TIME" />
      <strong>PS1TIME</strong>
    </main>
  `;
}

function render() {
  syncCurrentUser();

  if (!currentUser) {
    app.innerHTML = renderAuth();
    return;
  }

  if (!isApprovedUser(currentUser)) {
    app.innerHTML = renderApprovalGate();
    return;
  }

  app.innerHTML = renderDashboard();
  layoutTimetables();
}

function renderAuth() {
  return `
    <main class="auth-layout">
      <section class="brand-panel">
        <div class="newsletter-rule">
          <span>국립부경대학교 사회복지학과(전공) 교원 시간표</span>
          <b>Vol. TIME</b>
        </div>
        <div class="brand-wordmark">PS1TIME</div>
        <img src="./assets/ps1-logo.png" alt="PS1 로고" class="brand-logo" />
      </section>

      <section class="auth-card">
        <div class="app-kicker">교원 시간표 작성</div>
        <h1>PS1TIME</h1>
        <div class="segmented" role="tablist" aria-label="인증 메뉴">
          ${authTab("login", "로그인")}
          ${authTab("signup", "신규가입")}
          ${authTab("forgot", "비번 요청")}
        </div>
        ${renderAuthForm()}
      </section>
    </main>
  `;
}

function authTab(mode, label) {
  return `
    <button class="${ui.authMode === mode ? "active" : ""}" type="button" data-action="auth-mode" data-mode="${mode}" role="tab">
      ${label}
    </button>
  `;
}

function renderAuthForm() {
  if (ui.authMode === "signup") {
    return `
      <form class="stack" data-form="signup">
        <div class="notice">비밀번호는 숫자 8자리로 입력합니다.</div>
        <label>
          <span>이름</span>
          <input name="name" autocomplete="name" maxlength="24" required />
        </label>
        <label>
          <span>소속</span>
          <input name="department" value="사회복지학과" maxlength="40" />
        </label>
        <label>
          <span>비밀번호</span>
          ${passwordField("signup-password", "password", "숫자 8자리", "new-password")}
        </label>
        <label>
          <span>비밀번호 확인</span>
          ${passwordField("signup-confirm", "confirmPassword", "한 번 더 입력", "new-password")}
        </label>
        <button class="primary-btn" type="submit">${icon("userPlus")} 가입 신청</button>
      </form>
    `;
  }

  if (ui.authMode === "forgot") {
    return `
      <form class="stack" data-form="forgot">
        <label>
          <span>이름</span>
          <input name="name" autocomplete="name" maxlength="24" required />
        </label>
        <label>
          <span>관리자에게 남길 말</span>
          <textarea name="message" rows="4" maxlength="120"></textarea>
        </label>
        <button class="primary-btn" type="submit">${icon("mail")} 비밀번호 확인 요청</button>
      </form>
    `;
  }

  return `
    <form class="stack" data-form="login">
      <div class="notice">교원/강사 비밀번호는 숫자 8자리입니다.</div>
      <label>
        <span>이름 또는 관리자 ID</span>
        <input name="name" autocomplete="username" maxlength="24" required />
      </label>
      <label>
        <span>비밀번호</span>
        ${passwordField("login-password", "password", "숫자 8자리", "current-password")}
      </label>
      <button class="primary-btn" type="submit">${icon("login")} 입장</button>
    </form>
  `;
}

function passwordField(id, name, placeholder, autocomplete) {
  return `
    <div class="password-field">
      <input id="${id}" name="${name}" type="password" inputmode="numeric" pattern="\\d{8}" autocomplete="${autocomplete}" placeholder="${placeholder}" required />
      <button class="icon-btn" type="button" data-action="toggle-password" data-target="${id}" aria-label="비밀번호 보기" title="비밀번호 보기">
        ${icon("eye")}
      </button>
    </div>
  `;
}

function renderApprovalGate() {
  const status = currentUser.status || "pending";
  return `
    <main class="center-screen">
      <section class="status-panel">
        <img src="./assets/ps1-logo.png" alt="PS1TIME" />
        <p class="app-kicker">PS1TIME</p>
        <h1>${renderTeacherName(currentUser.name)}님</h1>
        <div class="status-badge ${status}">${STATUS_LABELS[status] || "확인 필요"}</div>
        <div class="button-row">
          <button class="secondary-btn" type="button" data-action="refresh">${icon("refresh")} 새로고침</button>
          <button class="ghost-btn" type="button" data-action="logout">${icon("logout")} 로그아웃</button>
        </div>
      </section>
    </main>
  `;
}

function renderDashboard() {
  const navItems = getNavItems();
  if (!navItems.some((item) => item.id === ui.view)) ui.view = navItems[0].id;

  return `
    <div class="dashboard">
      <aside class="sidebar">
        <div class="side-brand">
          <img src="./assets/ps1-logo.png" alt="PS1TIME" />
          <div>
            <strong>PS1TIME</strong>
            <span>교원 시간표</span>
          </div>
        </div>
        <nav class="side-nav" aria-label="주요 메뉴">
          ${navItems
            .map(
              (item) => `
                <button class="${ui.view === item.id ? "active" : ""}" type="button" data-action="nav" data-view="${item.id}">
                  ${icon(item.icon)}
                  <span>${item.label}</span>
                  ${item.badge ? `<b>${item.badge}</b>` : ""}
                </button>
              `,
            )
            .join("")}
        </nav>
      </aside>

      <main class="workspace">
        <header class="topbar">
          <div>
            <p class="app-kicker">${ROLES[currentUser.role] || "사용자"}</p>
            <h1>${isAdmin() ? escapeHtml(currentUser.name) : renderTeacherName(currentUser.name)}</h1>
          </div>
          <div class="top-actions">
            <span class="sync-badge ${ui.remoteMode}">${escapeHtml(ui.remoteMessage)}</span>
            <button class="secondary-btn" type="button" data-action="refresh">${icon("refresh")} 새로고침</button>
            <button class="ghost-btn" type="button" data-action="logout">${icon("logout")} 로그아웃</button>
          </div>
        </header>
        ${renderCurrentView()}
      </main>
    </div>
  `;
}

function getNavItems() {
  if (isAdmin()) {
    const pendingUsers = userList().filter((user) => user.status === "pending").length;
    const openRequests = passwordRequestList().filter((request) => request.status === "open").length;
    return [
      { id: "admin-overview", label: "현황", icon: "chart" },
      { id: "schedule", label: "전체 시간표", icon: "calendar" },
      { id: "schedule-history", label: "이전 학기 기록", icon: "calendar" },
      { id: "subjects", label: "과목 관리", icon: "book" },
      { id: "approvals", label: "가입 승인", icon: "check", badge: navBadge(pendingUsers) },
      { id: "users", label: "사용자", icon: "users" },
      { id: "all-passwords", label: "전체 비밀번호", icon: "key" },
      { id: "password-requests", label: "비번 요청", icon: "key", badge: navBadge(openRequests) },
      { id: "change-password", label: "비번 변경", icon: "lock" },
    ];
  }

  return [
    { id: "schedule", label: "전체 시간표", icon: "calendar" },
    { id: "schedule-history", label: "이전 학기 기록", icon: "calendar" },
    { id: "my-schedule", label: "내 과목", icon: "edit" },
    { id: "change-password", label: "비번 변경", icon: "lock" },
  ];
}

function navBadge(count) {
  return count ? String(Math.min(count, 99)) : "";
}

function renderCurrentView() {
  const adminViews = ["admin-overview", "subjects", "approvals", "users", "all-passwords", "password-requests"];
  if (adminViews.includes(ui.view)) requireAdmin();
  switch (ui.view) {
    case "admin-overview":
      return renderAdminOverview();
    case "subjects":
      return renderSubjectManager();
    case "approvals":
      return renderApprovals();
    case "users":
      return renderUsers();
    case "all-passwords":
      return renderAllPasswords();
    case "schedule-history":
      return renderScheduleHistory();
    case "password-requests":
      return renderPasswordRequests();
    case "my-schedule":
      return renderMySchedule();
    case "change-password":
      return renderChangePassword();
    default:
      return renderSchedule();
  }
}

function renderAdminOverview() {
  const users = userList().filter((user) => user.id !== ADMIN_ID);
  const approved = users.filter((user) => user.status === "approved");
  const term = currentTerm();
  return `
    <section class="metrics-grid">
      ${metric("승인 사용자", approved.length)}
      ${metric("승인 대기", users.filter((user) => user.status === "pending").length)}
      ${metric("등록 과목", subjectList(term).length)}
      ${metric("시간표 항목", scheduleList(term).length)}
      ${metric("비번 요청", passwordRequestList().filter((request) => request.status === "open").length)}
      ${metric("현재 학기", escapeHtml(term.name))}
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">전체 공유</p>
          <h2>오늘의 시간표 입력 현황</h2>
        </div>
        <button class="secondary-btn" type="button" data-action="nav" data-view="schedule">${icon("calendar")} 보기</button>
      </div>
      ${renderCompactScheduleSummary(term)}
    </section>
  `;
}

function metric(label, value) {
  return `
    <article class="metric-tile">
      <span>${label}</span>
      <strong>${value}</strong>
    </article>
  `;
}

function renderCompactScheduleSummary(term) {
  const byUser = groupBy(scheduleList(term), (entry) => entry.userId);
  const approvedUsers = approvedTeacherList();
  if (!approvedUsers.length) return emptyState("승인된 사용자가 없습니다.");
  return `
    <div class="summary-grid">
      ${approvedUsers
        .map((user) => {
          const count = (byUser[user.id] || []).length;
          return `
            <div class="summary-item">
              <strong>${renderTeacherName(user.name)}</strong>
              <span>${ROLES[user.role] || "사용자"}</span>
              <b>${count}개</b>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderSchedule(term = viewedTerm(), options = {}) {
  const entries = filteredScheduleEntries(term);
  const canManage = isAdmin() && !options.readOnly && isViewingCurrentTerm();
  return `
    <section class="panel schedule-panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">${escapeHtml(term.name)}</p>
          <h2>${options.readOnly ? "이전 학기 시간표" : "전체 시간표"}</h2>
        </div>
        <div class="row-actions">
          ${canManage ? `<button class="primary-btn" type="button" data-action="toggle-admin-entry" aria-expanded="${ui.adminEntryOpen}">${icon(ui.adminEntryOpen ? "x" : "plus")} ${ui.adminEntryOpen ? "등록 취소" : "교원 시간표 등록"}</button>` : ""}
          <button class="secondary-btn" type="button" data-action="download-schedule" data-term-id="${escapeAttr(term.id)}">${icon("download")} 엑셀 저장</button>
        </div>
      </div>
      ${options.readOnly ? `<span class="past-term-badge">${icon("lock")} 읽기 전용</span>` : renderTermSelector()}
      ${renderScheduleFilters(term)}
      ${renderTimetable(entries, term.id)}
    </section>
    ${canManage && ui.adminEntryOpen ? renderAddEntryPanel(subjectList(term), { admin: true }) : ""}
    <section class="panel">
      <div class="panel-head compact">
        <h2>등록 목록</h2>
        <span class="count-pill">${entries.length}개</span>
      </div>
      ${entries.length ? renderEntryTable(entries, !options.readOnly && isViewingCurrentTerm()) : emptyState("등록된 시간이 없습니다.")}
    </section>
  `;
}

function savedHistoryTerms() {
  const activeId = state.settings.currentTermId || DEFAULT_TERM_ID;
  return termList()
    .filter((term) => term.id !== activeId)
    .sort((a, b) => b.name.localeCompare(a.name, "ko", { numeric: true }));
}

function renderScheduleHistory() {
  const terms = savedHistoryTerms();
  const term = terms.find((item) => item.id === ui.historyTermId) || terms[0];
  if (term) ui.historyTermId = term.id;
  return `
    <section class="panel">
      <div class="panel-head">
        <div><p class="app-kicker">학기별 보관함</p><h2>이전 학기 기록</h2></div>
        <span class="count-pill">${terms.length}개 학기</span>
      </div>
      ${terms.length ? `
        <label class="history-select"><span>조회 학기</span>
          <select data-action="history-term">
            ${terms.map((item) => `<option value="${escapeAttr(item.id)}" ${item.id === term.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}
          </select>
        </label>
        <div class="history-list">
          ${terms.map((item) => `
            <button class="history-row ${item.id === term.id ? "selected" : ""}" type="button" data-action="open-history-term" data-id="${escapeAttr(item.id)}" aria-pressed="${item.id === term.id}">
              <strong>${escapeHtml(item.name)}</strong>
              <span>과목 ${subjectList(item).length}개 · 시간표 ${scheduleList(item).length}개 · 교원/강사 ${new Set(scheduleList(item).map((entry) => entry.userId)).size}명</span>
              <small>${item.updatedAt || item.createdAt ? `저장 ${formatDate(item.updatedAt || item.createdAt)}` : "저장된 학기"}</small>
            </button>
          `).join("")}
        </div>
      ` : emptyState("저장된 이전 학기 기록이 없습니다.")}
    </section>
    ${term ? renderSchedule(term, { readOnly: true }) : ""}
    ${term ? `<section class="panel">
      <div class="panel-head compact"><h2>학기 과목 목록</h2><span class="count-pill">${subjectList(term).length}개</span></div>
      ${subjectList(term).length ? renderSubjectReadOnly(subjectList(term)) : emptyState("이 학기에 등록된 과목이 없습니다.")}
    </section>` : ""}
  `;
}

function renderTermSelector() {
  const activeId = state.settings.currentTermId || DEFAULT_TERM_ID;
  const viewId = ui.viewTermId || activeId;
  return `
    <div class="term-selector-bar">
      <label>
        <span>학기 선택</span>
        <select data-action="view-term">
          ${selectableTerms().map((t) => `
            <option value="${escapeAttr(t.id)}" ${t.id === viewId ? "selected" : ""}>
              ${escapeHtml(t.name)}${t.id === activeId ? " ★ 현재" : ""}
            </option>
          `).join("")}
        </select>
      </label>
      ${!isViewingCurrentTerm() ? `<span class="past-term-badge">${icon("calendar")} 과거 학기 (읽기 전용)</span>` : ""}
    </div>
  `;
}

function selectableTerms() {
  const terms = new Map(TERM_LIST.map((term) => [term.id, term]));
  for (const term of termList()) terms.set(term.id, term);
  return [...terms.values()].sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
}

function renderScheduleFilters(term) {
  const usersById = new Map(approvedTeacherList().map((user) => [user.id, user]));
  for (const entry of scheduleList(term)) {
    if (!usersById.has(entry.userId)) usersById.set(entry.userId, { id: entry.userId, name: entry.userName || userName(entry.userId) });
  }
  const users = [...usersById.values()].sort(compareTeachers);
  return `
    <div class="filterbar">
      <label>
        <span>구분</span>
        <select data-filter="category">
          <option value="all">전체</option>
          ${CATEGORIES.map((category) => `<option value="${category}" ${ui.filters.category === category ? "selected" : ""}>${category}</option>`).join("")}
        </select>
      </label>
      <label>
        <span>교원/강사</span>
        <select data-filter="userId">
          <option value="all">전체</option>
          ${renderTeacherOptions(users, ui.filters.userId)}
        </select>
      </label>
      <label class="wide-filter">
        <span>검색</span>
        <input data-filter="keyword" value="${escapeAttr(ui.filters.keyword)}" placeholder="과목명, 강의실, 이름" />
      </label>
      <button class="ghost-btn" type="button" data-action="clear-filters">${icon("x")} 초기화</button>
    </div>
    <div class="term-strip">
      <strong>${escapeHtml(term.name)}</strong>
      <span>월요일-토요일 · 09:00-23:00</span>
    </div>
  `;
}

function assignEntryColumns(entries) {
  if (!entries.length) return [];
  const sorted = sortSchedule(entries);
  const groups = [];
  let group = [];
  let groupEnd = -Infinity;
  for (const entry of sorted) {
    const start = minutesOf(entry.start);
    if (group.length && start >= groupEnd) {
      groups.push(group);
      group = [];
      groupEnd = -Infinity;
    }
    group.push(entry);
    groupEnd = Math.max(groupEnd, minutesOf(entry.end));
  }
  groups.push(group);
  return groups.flatMap((items) => {
    const columnEnds = [];
    const assigned = items.map((entry) => {
      let colIndex = columnEnds.findIndex((end) => end <= minutesOf(entry.start));
      if (colIndex < 0) colIndex = columnEnds.length;
      columnEnds[colIndex] = minutesOf(entry.end);
      return { entry, colIndex };
    });
    return assigned.map((item) => ({ ...item, totalCols: columnEnds.length }));
  });
}

function renderTimetable(entries, termId = viewedTerm().id) {
  const slots = timeSlots(false);
  const SLOT_H = SCHEDULE_SLOT_HEIGHT;
  const BASE_MIN = 9 * 60;
  const totalH = slots.length * SLOT_H;
  const dayLayouts = DAYS.map((day) => assignEntryColumns(entries.filter((entry) => entry.day === day)));
  const dayWidths = dayLayouts.map((items) => Math.max(1, ...items.map((item) => item.totalCols)) * SCHEDULE_ENTRY_WIDTH);
  const minWidth = SCHEDULE_TIME_WIDTH + dayWidths.reduce((sum, width) => sum + width, 0);
  const columns = `${SCHEDULE_TIME_WIDTH}px ${dayWidths.map((width) => `minmax(${width}px, 1fr)`).join(" ")}`;

  const headers = [
    `<div class="time-head" style="grid-row:1;grid-column:1">시간</div>`,
    ...DAYS.map((day, i) => `<div class="day-head" data-day="${day}" style="grid-row:1;grid-column:${i + 2}"><span>${DAY_LABELS[day]}</span></div>`),
  ].join("");

  const timeCells = slots
    .map((slot, i) => `<div class="time-cell" style="grid-row:${i + 2};grid-column:1">${slot}</div>`)
    .join("");

  const bgCells = slots
    .map((_, i) => DAYS.map((_, j) => `<div class="schedule-cell" style="grid-row:${i + 2};grid-column:${j + 2}"></div>`).join(""))
    .join("");

  const dayCols = DAYS.map((day, j) => {
    const assigned = dayLayouts[j];
    const chips = assigned
      .map(({ entry, colIndex, totalCols }) => {
        const top = ((minutesOf(entry.start) - BASE_MIN) / SCHEDULE_STEP_MINUTES) * SLOT_H;
        const height = Math.max(((minutesOf(entry.end) - minutesOf(entry.start)) / SCHEDULE_STEP_MINUTES) * SLOT_H - 6, 22);
        const pct = 100 / totalCols;
        const name = entry.userName || userName(entry.userId);
        const fill = scheduleEntryFill(entry);
        return `
          <button type="button" class="entry-chip ${categoryClass(entry.category)}" data-action="show-entry-detail"
            data-id="${escapeAttr(entry.id)}" data-term-id="${escapeAttr(termId)}" data-start="${escapeAttr(entry.start)}" data-end="${escapeAttr(entry.end)}"
            aria-label="${escapeAttr(`${entry.subjectTitle}, ${name}, ${DAY_LABELS[day]} ${entry.start}-${entry.end}`)}"
            style="--entry-fill:${fill};top:${top + 3}px;height:${height}px;left:calc(${colIndex * pct}% + 3px);width:calc(${pct}% - 6px);">
            <span class="entry-content">
              <strong>${escapeHtml(entry.subjectTitle)}</strong>
              ${renderTeacherName(name, "chip-name")}
              <span class="chip-time">${entry.start}-${entry.end}</span>
              <span class="chip-meta">${escapeHtml([entry.category, entry.room].filter(Boolean).join(" · "))}</span>
            </span>
          </button>
        `;
      })
      .join("");
    return `<div class="day-col-wrap" style="grid-row:2/span ${slots.length};grid-column:${j + 2};height:${totalH}px">${chips}</div>`;
  }).join("");

  return `
    <nav class="weekday-nav" aria-label="시간표 요일 이동">
      ${DAYS.map((day) => `<button type="button" data-action="jump-schedule-day" data-day="${day}" aria-label="${DAY_LABELS[day]}로 이동">${DAY_LABELS[day].slice(0, 1)}</button>`).join("")}
    </nav>
    <div class="timetable-shell" role="region" aria-label="요일별 전체 시간표" tabindex="0">
      <div class="timetable" role="table" aria-label="전체 시간표" style="--slot-count:${slots.length};--slot-height:${SLOT_H}px;--header-height:${SCHEDULE_HEADER_HEIGHT}px;--timetable-min-width:${minWidth}px;--timetable-columns:${columns}">
        ${headers}${timeCells}${bgCells}${dayCols}
      </div>
    </div>
  `;
}

function scheduleEntryFill(entry) {
  const colors = ["#d9eee7", "#e3edf8", "#f7e2e8", "#f9eccf", "#e9e4f5", "#e5edda"];
  const key = `${entry.subjectTitle || ""}|${entry.category || ""}`;
  const hash = Array.from(key).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
  return colors[hash % colors.length];
}

function layoutTimetables() {
  for (const table of document.querySelectorAll(".timetable")) {
    const heights = timeSlots(false).map(() => SCHEDULE_SLOT_HEIGHT);
    const chips = [...table.querySelectorAll(".entry-chip[data-start]")];
    // Expand only the affected hour rows to keep every event's wrapped text visible.
    for (const chip of chips) {
      const start = minutesOf(chip.dataset.start) - 9 * 60;
      const end = minutesOf(chip.dataset.end) - 9 * 60;
      const portions = heights.map((_, index) => Math.max(0, Math.min(end, (index + 1) * 60) - Math.max(start, index * 60)) / 60);
      const duration = portions.reduce((sum, part) => sum + part, 0);
      if (!duration) continue;
      const available = portions.reduce((sum, part, index) => sum + part * heights[index], 0);
      const required = Math.ceil(chip.querySelector(".entry-content").getBoundingClientRect().height) + 24;
      if (required > available) {
        const extra = (required - available) / duration;
        portions.forEach((part, index) => { if (part) heights[index] += extra; });
      }
    }
    const rows = heights.map(Math.ceil);
    const offsets = [0];
    rows.forEach((height) => offsets.push(offsets[offsets.length - 1] + height));
    const position = (time) => {
      const hour = Math.max(0, Math.min(rows.length, (minutesOf(time) - 9 * 60) / 60));
      const index = Math.floor(hour);
      return offsets[index] + (rows[index] || 0) * (hour - index);
    };
    table.style.gridTemplateRows = `${SCHEDULE_HEADER_HEIGHT}px ${rows.map((height) => `${height}px`).join(" ")}`;
    table.querySelectorAll(".day-col-wrap").forEach((column) => { column.style.height = `${offsets[offsets.length - 1]}px`; });
    chips.forEach((chip) => {
      const start = position(chip.dataset.start);
      chip.style.top = `${start + 3}px`;
      chip.style.height = `${position(chip.dataset.end) - start - 6}px`;
    });
  }
}

function jumpScheduleDay(button) {
  const panel = button.closest(".schedule-panel");
  const shell = panel?.querySelector(".timetable-shell");
  const header = shell?.querySelector(`.day-head[data-day="${button.dataset.day}"]`);
  if (!header) return;
  const left = shell.scrollLeft + header.getBoundingClientRect().left - shell.getBoundingClientRect().left - SCHEDULE_TIME_WIDTH - 1;
  shell.scrollTo({ left, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

function openEntryDetails(id, termId) {
  const term = state.terms[termId];
  const entry = term?.schedule?.[id];
  if (!entry) throw new Error("시간표 항목을 찾을 수 없습니다.");
  const previous = document.querySelector(".entry-details");
  if (previous) {
    previous.close();
    previous.remove();
  }
  const fields = [
    ["교원/강사", entry.userName || userName(entry.userId)],
    ["시간", `${DAY_LABELS[entry.day]} ${entry.start}-${entry.end}`],
    ["구분", entry.category], ["강의실", entry.room], ["학년", entry.grade],
    ["과목코드", entry.code], ["분반", entry.section], ["메모", entry.memo],
  ].filter(([, value]) => value);
  app.insertAdjacentHTML("beforeend", `<dialog class="entry-details" aria-labelledby="entry-detail-title">
    <div class="entry-detail-head"><p>${escapeHtml(term.name)}</p>
      <button class="icon-btn" type="button" data-action="close-entry-detail" aria-label="상세 정보 닫기" title="닫기">${icon("x")}</button>
    </div>
    <h2 id="entry-detail-title">${escapeHtml(entry.subjectTitle)}</h2>
    <dl>${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${label === "교원/강사" ? renderTeacherName(value) : escapeHtml(value)}</dd></div>`).join("")}</dl>
  </dialog>`);
  const dialog = document.querySelector(".entry-details");
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", (event) => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
  dialog.showModal();
}

function renderTimetableCell(entries, day, slot) {
  const items = entries.filter((entry) => entry.day === day && entry.start === slot);
  return `
    <div class="schedule-cell">
      ${items
        .map(
          (entry) => `
            <article class="entry-chip ${categoryClass(entry.category)}">
              <strong>${escapeHtml(entry.subjectTitle)}</strong>
              <span>${entry.start}-${entry.end} · ${renderTeacherName(entry.userName || userName(entry.userId))}</span>
              ${entry.room ? `<em>${escapeHtml(entry.room)}</em>` : ""}
            </article>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderEntryTable(entries, isCurrent = true) {
  return `
    <div class="data-list">
      ${entries
        .map((entry) => {
          const isEditing = ui.editingEntryId === entry.id;
          return `
            <div class="data-row${isEditing ? " editing-row" : ""}">
              <div>
                <strong>${escapeHtml(entry.subjectTitle)}</strong>
                <span>${renderTeacherName(entry.userName || userName(entry.userId))} · ${DAY_LABELS[entry.day]} ${entry.start}-${entry.end} · ${escapeHtml(entryMetaLabel(entry))}</span>
                ${entry.room || entry.memo ? `<small>${escapeHtml([entry.room, entry.memo].filter(Boolean).join(" · "))}</small>` : ""}
              </div>
              ${isCurrent && canDeleteEntry(entry) ? `
              <div class="row-actions">
                <button class="${isEditing ? "ghost-btn" : "secondary-btn"}" type="button"
                  data-action="edit-entry-toggle" data-id="${isEditing ? "" : entry.id}">
                  ${isEditing ? icon("x") + " 취소" : icon("edit") + " 수정"}
                </button>
                <button class="danger-btn" type="button" data-action="delete-entry" data-id="${entry.id}">${icon("trash")} 삭제</button>
              </div>` : ""}
            </div>
            ${isCurrent && isEditing ? renderEditEntryForm(entry, { subjectEdit: isAdmin(), teacherEdit: isAdmin() }) : ""}
          `;
        })
        .join("")}
    </div>
  `;
}

function renderMySchedule() {
  const term = viewedTerm();
  const isCurrent = isViewingCurrentTerm();
  const subjects = subjectList(term);
  const ownEntries = scheduleList(term).filter((entry) => entry.userId === currentUser.id);
  return `
    ${renderTermSelector()}
    <section class="panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">${escapeHtml(term.name)}</p>
          <h2>과목 목록</h2>
        </div>
        <span class="count-pill">${subjects.length}개</span>
      </div>
      ${!isCurrent ? `<div class="past-term-notice">${icon("calendar")} 과거 학기는 읽기 전용입니다.</div>` : ""}
      ${isCurrent && subjects.length ? renderSubjectPicker(subjects, ownEntries) : ""}
      ${isCurrent && !subjects.length ? emptyState("관리자가 과목 리스트를 업로드하면 선택할 수 있습니다.") : ""}
      ${!isCurrent && subjects.length ? renderSubjectReadOnly(subjects) : ""}
      ${!isCurrent && !subjects.length ? emptyState("이 학기에 등록된 과목이 없습니다.") : ""}
    </section>
    ${isCurrent && ui.pendingSubjectId ? renderAddEntryPanel(subjects) : ""}
    <section class="panel">
      <div class="panel-head compact">
        <h2>내 시간표</h2>
        <span class="count-pill">${ownEntries.length}개</span>
      </div>
      ${ownEntries.length ? renderMyEntryList(sortSchedule(ownEntries), isCurrent) : emptyState("선택한 과목 시간이 없습니다.")}
    </section>
  `;
}

function renderSubjectPicker(subjects, ownEntries) {
  const registeredIds = new Set((ownEntries || []).map((e) => e.subjectId));
  const grouped = groupBy(subjects, (s) => s.category);
  return CATEGORIES.filter((cat) => grouped[cat])
    .map(
      (cat) => `
        <div class="subject-group">
          <div class="subject-group-label ${categoryClass(cat)}">${escapeHtml(cat)}</div>
          <div class="subject-pick-list">
            ${grouped[cat]
              .map((subject) => {
                const isSelected = ui.pendingSubjectId === subject.id;
                const registered = registeredIds.has(subject.id);
                return `
                  <div class="subject-pick-row${isSelected ? " selected" : ""}">
                    <div class="subject-pick-info">
                      <strong>${escapeHtml(subject.title)}</strong>
                      ${subjectMetaLabel(subject, { includeCategory: false }) ? `<span>${escapeHtml(subjectMetaLabel(subject, { includeCategory: false }))}</span>` : ""}
                    </div>
                    <div class="row-actions">
                      ${registered ? `<span class="reg-badge">${icon("check")} 등록됨</span>` : ""}
                      <button class="${isSelected ? "ghost-btn" : "secondary-btn"}" type="button"
                        data-action="select-subject" data-id="${isSelected ? "" : subject.id}">
                        ${isSelected ? icon("x") + " 취소" : icon("plus") + " 시간 등록"}
                      </button>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `,
    )
    .join("");
}

function renderAddEntryPanel(subjects, options = {}) {
  const admin = options.admin === true;
  if (admin) requireAdmin();
  const users = admin ? approvedTeacherList() : [];
  if (admin && (!subjects.length || !users.length)) {
    return `<section class="panel entry-form-panel">
      <div class="panel-head"><h2>교원 시간표 등록</h2></div>
      ${emptyState(!subjects.length ? "등록된 과목이 없습니다." : "승인된 교원/강사가 없습니다.")}
      <button class="secondary-btn" type="button" data-action="nav" data-view="${!subjects.length ? "subjects" : "users"}">${icon(!subjects.length ? "book" : "users")} ${!subjects.length ? "과목 관리" : "사용자 관리"}</button>
    </section>`;
  }
  const subject = subjects.find((s) => s.id === ui.pendingSubjectId);
  if (!admin && !subject) return "";
  return `
    <section class="panel entry-form-panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">${admin ? "관리자" : escapeHtml(subject.category)}</p>
          <h2>${admin ? "교원 시간표 등록" : escapeHtml(subject.title)}</h2>
        </div>
      </div>
      <form class="form-grid" data-form="save-schedule">
        ${admin ? `
        <label>
          <span>교원/강사</span>
          <select name="userId" required>
            <option value="">교원/강사 선택</option>
            ${renderTeacherOptions(users)}
          </select>
        </label>
        <label class="span-2">
          <span>과목</span>
          <select name="subjectId" required>
            <option value="">과목 선택</option>
            ${subjects.map((item) => `<option value="${escapeAttr(item.id)}">${escapeHtml(`${item.title} · ${subjectMetaLabel(item)}`)}</option>`).join("")}
          </select>
        </label>` : `<input type="hidden" name="subjectId" value="${escapeAttr(subject.id)}" />`}
        <label>
          <span>요일</span>
          <select name="day" required>
            ${DAYS.map((day) => `<option value="${day}">${DAY_LABELS[day]}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>시작</span>
          <select name="start" required>
            ${renderTimeOptions(false, "09:00")}
          </select>
        </label>
        <label>
          <span>종료</span>
          <select name="end" required>
            ${renderTimeOptions(true, "10:00")}
          </select>
        </label>
        <label>
          <span>강의실</span>
          <input name="room" maxlength="30" />
        </label>
        <label class="span-2">
          <span>메모</span>
          <input name="memo" maxlength="80" />
        </label>
        <button class="primary-btn" type="submit">${icon("save")} 저장</button>
        ${admin ? `<button class="ghost-btn" type="button" data-action="toggle-admin-entry">${icon("x")} 취소</button>` : ""}
      </form>
    </section>
  `;
}

function renderSubjectReadOnly(subjects) {
  const grouped = groupBy(subjects, (s) => s.category);
  return CATEGORIES.filter((cat) => grouped[cat])
    .map((cat) => `
      <div class="subject-group">
        <div class="subject-group-label ${categoryClass(cat)}">${escapeHtml(cat)}</div>
        <div class="subject-pick-list">
          ${grouped[cat].map((s) => `
            <div class="subject-pick-row">
              <div class="subject-pick-info">
                <strong>${escapeHtml(s.title)}</strong>
                ${subjectMetaLabel(s, { includeCategory: false }) ? `<span>${escapeHtml(subjectMetaLabel(s, { includeCategory: false }))}</span>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    `).join("");
}

function renderMyEntryList(entries, isCurrent = true) {
  return `
    <div class="data-list">
      ${entries
        .map((entry) => {
          const isEditing = ui.editingEntryId === entry.id;
          return `
            <div class="data-row${isEditing ? " editing-row" : ""}">
              <div>
                <strong>${escapeHtml(entry.subjectTitle)}</strong>
                <span>${renderTeacherName(entry.userName || userName(entry.userId))} · ${DAY_LABELS[entry.day]} ${entry.start}-${entry.end} · ${escapeHtml(entryMetaLabel(entry))}</span>
                ${entry.room || entry.memo ? `<small>${escapeHtml([entry.room, entry.memo].filter(Boolean).join(" · "))}</small>` : ""}
              </div>
              ${isCurrent ? `
              <div class="row-actions">
                <button class="${isEditing ? "ghost-btn" : "secondary-btn"}" type="button"
                  data-action="edit-entry-toggle" data-id="${isEditing ? "" : entry.id}">
                  ${isEditing ? icon("x") + " 취소" : icon("edit") + " 수정"}
                </button>
                <button class="danger-btn" type="button" data-action="delete-entry" data-id="${entry.id}">${icon("trash")} 삭제</button>
              </div>` : ""}
            </div>
            ${isCurrent && isEditing ? renderEditEntryForm(entry) : ""}
          `;
        })
        .join("")}
    </div>
  `;
}

function renderEditEntryForm(entry, options = {}) {
  const canEditSubject = options.subjectEdit === true;
  const canEditTeacher = options.teacherEdit === true;
  const users = approvedTeacherList();
  return `
    <div class="edit-entry-form">
      <form class="form-grid" data-form="edit-schedule" data-entry-id="${entry.id}">
        ${canEditSubject ? `
        <label class="span-2">
          <span>과목명</span>
          <input name="subjectTitle" value="${escapeAttr(entry.subjectTitle || "")}" required maxlength="80" />
        </label>
        <label>
          <span>구분</span>
          <select name="category" required>
            ${CATEGORIES.map((category) => `<option value="${category}" ${entry.category === category ? "selected" : ""}>${category}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>학년</span>
          <input name="grade" value="${escapeAttr(entry.grade || "")}" maxlength="20" placeholder="예: 2" />
        </label>
        <label>
          <span>과목코드</span>
          <input name="code" value="${escapeAttr(entry.code || "")}" maxlength="30" />
        </label>
        <label>
          <span>분반</span>
          <input name="section" value="${escapeAttr(entry.section || "")}" maxlength="20" />
        </label>
        ` : ""}
        ${canEditTeacher ? `
        <label>
          <span>교원/강사</span>
          <select name="userId" required>
            <option value="" ${users.some((user) => user.id === entry.userId) ? "" : "selected"}>교원/강사 선택</option>
            ${renderTeacherOptions(users, entry.userId)}
          </select>
        </label>
        ` : ""}
        <label>
          <span>요일</span>
          <select name="day" required>
            ${DAYS.map((day) => `<option value="${day}" ${entry.day === day ? "selected" : ""}>${DAY_LABELS[day]}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>시작</span>
          <select name="start" required>
            ${renderTimeOptions(false, entry.start, true)}
          </select>
        </label>
        <label>
          <span>종료</span>
          <select name="end" required>
            ${renderTimeOptions(true, entry.end, true)}
          </select>
        </label>
        <label>
          <span>강의실</span>
          <input name="room" value="${escapeAttr(entry.room || "")}" maxlength="30" />
        </label>
        <label class="span-2">
          <span>메모</span>
          <input name="memo" value="${escapeAttr(entry.memo || "")}" maxlength="80" />
        </label>
        <button class="primary-btn" type="submit">${icon("save")} 수정 저장</button>
      </form>
    </div>
  `;
}

function renderSubjectManager() {
  const term = currentTerm();
  const subjects = subjectList(term);
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">관리자</p>
          <h2>학기 설정</h2>
        </div>
      </div>
      <form class="form-grid" data-form="save-term">
        <label>
          <span>학기명</span>
          <input name="termName" value="${escapeAttr(term.name)}" required maxlength="40" />
        </label>
        <label>
          <span>학기 ID</span>
          <input name="termId" value="${escapeAttr(term.id)}" required maxlength="30" />
        </label>
        <button class="primary-btn" type="submit">${icon("save")} 저장</button>
      </form>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">${escapeHtml(term.name)}</p>
          <h2>엑셀 과목/시간표 업로드</h2>
        </div>
      </div>
      <form class="form-grid" data-form="upload-subjects">
        <label class="span-2 file-input">
          <span>엑셀 파일</span>
          <input name="file" type="file" accept=".xlsx,.xls,.csv" required />
        </label>
        <label>
          <span>저장 방식</span>
          <select name="mode">
            <option value="replace">기존 과목/시간표 교체</option>
            <option value="append">기존 자료에 추가</option>
          </select>
        </label>
        <button class="primary-btn" type="submit">${icon("upload")} 업로드</button>
      </form>
    </section>

    <section class="panel">
      <div class="panel-head compact">
        <h2>과목 직접 추가</h2>
      </div>
      <form class="form-grid" data-form="add-subject">
        <label class="span-2">
          <span>과목명</span>
          <input name="title" required maxlength="80" />
        </label>
        <label>
          <span>구분</span>
          <select name="category" required>
            ${CATEGORIES.map((category) => `<option value="${category}">${category}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>학년</span>
          <input name="grade" maxlength="20" placeholder="예: 2" />
        </label>
        <label>
          <span>과목코드</span>
          <input name="code" maxlength="30" />
        </label>
        <label>
          <span>분반</span>
          <input name="section" maxlength="20" />
        </label>
        <label class="span-2">
          <span>메모</span>
          <input name="memo" maxlength="80" />
        </label>
        <button class="primary-btn" type="submit">${icon("plus")} 추가</button>
      </form>
    </section>

    <section class="panel">
      <div class="panel-head compact">
        <h2>과목 리스트</h2>
        <div class="row-actions">
          <span class="count-pill">${subjects.length}개</span>
          ${subjects.length ? `<button class="danger-btn" type="button" data-action="clear-subjects">${icon("trash")} 과목 전체 삭제</button>` : ""}
        </div>
      </div>
      ${subjects.length ? renderSubjectList(subjects) : emptyState("등록된 과목이 없습니다.")}
    </section>

    <section class="panel">
      <div class="panel-head compact">
        <h2>시간표 초기화</h2>
      </div>
      <div class="panel-actions">
        <p class="muted-text">현재 학기의 모든 교원 시간표 항목을 한 번에 삭제합니다.</p>
        <button class="danger-btn" type="button" data-action="clear-schedule">${icon("trash")} 시간표 전체 삭제</button>
      </div>
    </section>
  `;
}

function renderSubjectList(subjects) {
  return `
    <div class="data-list">
      ${subjects
        .map((subject) => {
          const isEditing = ui.editingSubjectId === subject.id;
          return `
            <div class="data-row${isEditing ? " editing-row" : ""}">
              <div>
                <strong>${escapeHtml(subject.title)}</strong>
                <span>${escapeHtml(subjectMetaLabel(subject))}</span>
                ${subject.memo ? `<small>${escapeHtml(subject.memo)}</small>` : ""}
              </div>
              <div class="row-actions">
                <button class="${isEditing ? "ghost-btn" : "secondary-btn"}" type="button"
                  data-action="edit-subject-toggle" data-id="${isEditing ? "" : subject.id}">
                  ${isEditing ? icon("x") + " 취소" : icon("edit") + " 수정"}
                </button>
                <button class="danger-btn" type="button" data-action="delete-subject" data-id="${subject.id}">${icon("trash")} 삭제</button>
              </div>
            </div>
            ${isEditing ? renderEditSubjectForm(subject) : ""}
          `;
        })
        .join("")}
    </div>
  `;
}

function renderEditSubjectForm(subject) {
  return `
    <div class="edit-entry-form edit-subject-form">
      <form class="form-grid" data-form="edit-subject" data-subject-id="${subject.id}">
        <label class="span-2">
          <span>과목명</span>
          <input name="title" value="${escapeAttr(subject.title)}" required maxlength="80" />
        </label>
        <label>
          <span>구분</span>
          <select name="category" required>
            ${CATEGORIES.map((category) => `<option value="${category}" ${subject.category === category ? "selected" : ""}>${category}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>학년</span>
          <input name="grade" value="${escapeAttr(subject.grade || "")}" maxlength="20" placeholder="예: 2" />
        </label>
        <label>
          <span>과목코드</span>
          <input name="code" value="${escapeAttr(subject.code || "")}" maxlength="30" />
        </label>
        <label>
          <span>분반</span>
          <input name="section" value="${escapeAttr(subject.section || "")}" maxlength="20" />
        </label>
        <label class="span-2">
          <span>메모</span>
          <input name="memo" value="${escapeAttr(subject.memo || "")}" maxlength="80" />
        </label>
        <button class="primary-btn" type="submit">${icon("save")} 수정 저장</button>
      </form>
    </div>
  `;
}

function renderApprovals() {
  const pending = userList().filter((user) => user.status === "pending");
  return `
    <section class="panel">
      <div class="panel-head compact">
        <h2>가입 승인</h2>
        <span class="count-pill">${pending.length}명</span>
      </div>
      ${
        pending.length
          ? `<div class="data-list">${pending.map(renderApprovalRow).join("")}</div>`
          : emptyState("승인 대기 사용자가 없습니다.")
      }
    </section>
  `;
}

function renderApprovalRow(user) {
  return `
    <div class="data-row">
      <div>
        <strong>${renderTeacherName(user.name)}</strong>
        <span>${ROLES[user.role] || "사용자"} · ${escapeHtml(user.department || "")} · ${formatDate(user.createdAt)}</span>
      </div>
      <div class="row-actions">
        <button class="secondary-btn" type="button" data-action="approve-user" data-id="${user.id}">${icon("check")} 승인</button>
        <button class="danger-btn" type="button" data-action="reject-user" data-id="${user.id}">${icon("x")} 반려</button>
      </div>
    </div>
  `;
}

function renderUsers() {
  const users = userList();
  return `
    <section class="panel">
      <div class="panel-head compact">
        <h2>사용자 관리</h2>
        <span class="count-pill">${users.length}명</span>
      </div>
      <div class="data-list">
        ${users.map(renderUserRow).join("")}
      </div>
    </section>
  `;
}

function renderUserRow(user) {
  const isRoot = user.id === ADMIN_ID;
  return `
    <div class="data-row">
      <div>
        <strong>${isRoot ? escapeHtml(user.name) : renderTeacherName(user.name)}</strong>
        <span>${ROLES[user.role] || "사용자"} · ${STATUS_LABELS[user.status] || user.status} · ${escapeHtml(user.department || "")}</span>
        <small>가입일 ${formatDate(user.createdAt)}${user.updatedAt ? ` · 수정 ${formatDate(user.updatedAt)}` : ""}</small>
      </div>
      <div class="row-actions">
        ${user.status !== "approved" && !isRoot ? `<button class="secondary-btn" type="button" data-action="approve-user" data-id="${user.id}">${icon("check")} 승인</button>` : ""}
        ${user.status === "pending" && !isRoot ? `<button class="danger-btn" type="button" data-action="reject-user" data-id="${user.id}">${icon("x")} 반려</button>` : ""}
        ${!isRoot ? `<button class="danger-btn" type="button" data-action="delete-user" data-id="${user.id}">${icon("trash")} 강제 탈퇴</button>` : ""}
      </div>
    </div>
  `;
}

function renderPasswordRequests() {
  requireAdmin();
  const requests = passwordRequestList();
  return `
    <section class="panel">
      <div class="panel-head compact">
        <h2>비밀번호 요청</h2>
        <span class="count-pill">${requests.length}건</span>
      </div>
      ${
        requests.length
          ? `<div class="data-list">${requests.map(renderPasswordRequestRow).join("")}</div>`
          : emptyState("요청이 없습니다.")
      }
    </section>
  `;
}

function resetPasswordVisibility() {
  ui.visiblePasswordIds = [];
  ui.showAllPasswords = false;
}

function renderAllPasswords() {
  requireAdmin();
  const query = normalizeName(ui.passwordQuery);
  const users = userList().filter((user) => !query || [user.name, user.department, ROLES[user.role], STATUS_LABELS[user.status]]
    .some((value) => normalizeName(value).includes(query)));
  return `
    <section class="panel">
      <div class="panel-head">
        <div><p class="app-kicker">관리자</p><h2>전체 비밀번호</h2></div>
        <div class="row-actions">
          <span class="count-pill">${users.length}명</span>
          <button class="secondary-btn" type="button" data-action="toggle-all-passwords" aria-pressed="${ui.showAllPasswords}">
            ${icon(ui.showAllPasswords ? "lock" : "eye")} ${ui.showAllPasswords ? "전체 숨기기" : "전체 보기"}
          </button>
        </div>
      </div>
      <label class="password-search"><span>사용자 검색</span>
        <input type="search" value="${escapeAttr(ui.passwordQuery)}" data-action="password-search" placeholder="이름, 소속, 승인 상태" />
      </label>
      ${users.length ? `<div class="password-list">
        ${users.map((user) => {
          const visible = ui.showAllPasswords || ui.visiblePasswordIds.includes(user.id);
          return `<div class="password-row">
            <div class="password-user"><strong>${user.id === ADMIN_ID ? escapeHtml(user.name) : renderTeacherName(user.name)}</strong>
              <span>${escapeHtml([ROLES[user.role] || "사용자", STATUS_LABELS[user.status] || user.status, user.department].filter(Boolean).join(" · "))}</span>
            </div>
            <div class="password-value">
              <code class="password-code" aria-label="${visible ? "비밀번호" : "숨겨진 비밀번호"}">${visible ? escapeHtml(user.password || "등록 없음") : "********"}</code>
              <button class="icon-btn" type="button" data-action="toggle-user-password" data-id="${escapeAttr(user.id)}" aria-label="${escapeAttr(user.name)} 비밀번호 ${visible ? "숨기기" : "보기"}" title="비밀번호 ${visible ? "숨기기" : "보기"}" aria-pressed="${visible}">${icon(visible ? "lock" : "eye")}</button>
            </div>
          </div>`;
        }).join("")}
      </div>` : emptyState("검색 결과가 없습니다.")}
    </section>
  `;
}

function renderPasswordRequestRow(request) {
  const user = request.matchedUserId ? state.users[request.matchedUserId] : findUserByName(request.name);
  const password = user?.password || "일치 사용자 없음";
  return `
    <div class="data-row">
      <div>
        <strong>${renderTeacherName(request.name)}</strong>
        <span>${request.status === "open" ? "요청 중" : "확인 완료"} · ${formatDateTime(request.createdAt)}</span>
        ${request.message ? `<small>${escapeHtml(request.message)}</small>` : ""}
        <code class="password-code">${escapeHtml(password)}</code>
      </div>
      <div class="row-actions">
        ${request.status === "open" ? `<button class="secondary-btn" type="button" data-action="close-password-request" data-id="${request.id}">${icon("check")} 완료</button>` : ""}
        <button class="danger-btn" type="button" data-action="delete-password-request" data-id="${request.id}">${icon("trash")} 삭제</button>
      </div>
    </div>
  `;
}

function renderChangePassword() {
  return `
    <section class="panel slim-panel">
      <div class="panel-head">
        <div>
          <p class="app-kicker">숫자 8자리</p>
          <h2>비밀번호 변경</h2>
        </div>
      </div>
      <form class="stack" data-form="change-password">
        <label>
          <span>기존 비밀번호</span>
          ${passwordField("current-password", "currentPassword", "현재 비밀번호", "current-password")}
        </label>
        <label>
          <span>새 비밀번호</span>
          ${passwordField("new-password", "newPassword", "숫자 8자리", "new-password")}
        </label>
        <label>
          <span>새 비밀번호 확인</span>
          ${passwordField("confirm-new-password", "confirmPassword", "한 번 더 입력", "new-password")}
        </label>
        <button class="primary-btn" type="submit">${icon("save")} 변경</button>
      </form>
    </section>
  `;
}

function emptyState(text) {
  return `<div class="empty-state">${escapeHtml(text)}</div>`;
}

async function handleClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const action = button.dataset.action;
  const id = button.dataset.id;

  try {
    switch (action) {
      case "jump-schedule-day":
        jumpScheduleDay(button);
        break;
      case "show-entry-detail":
        openEntryDetails(id, button.dataset.termId);
        break;
      case "close-entry-detail":
        button.closest("dialog")?.close();
        break;
      case "auth-mode":
        ui.authMode = button.dataset.mode || "login";
        render();
        break;
      case "toggle-password":
        togglePasswordInput(button);
        break;
      case "nav":
        resetPasswordVisibility();
        ui.adminEntryOpen = false;
        if (button.dataset.view === "schedule") ui.viewTermId = "";
        if (button.dataset.view === "schedule-history") ui.filters = { category: "all", userId: "all", keyword: "" };
        ui.view = button.dataset.view || "schedule";
        render();
        break;
      case "toggle-all-passwords":
        requireAdmin();
        ui.showAllPasswords = !ui.showAllPasswords;
        ui.visiblePasswordIds = [];
        render();
        break;
      case "toggle-user-password": {
        requireAdmin();
        if (!state.users[id]) throw new Error("사용자를 찾을 수 없습니다.");
        if (ui.showAllPasswords) {
          ui.visiblePasswordIds = userList().filter((user) => user.id !== id).map((user) => user.id);
          ui.showAllPasswords = false;
        } else {
          ui.visiblePasswordIds = ui.visiblePasswordIds.includes(id)
            ? ui.visiblePasswordIds.filter((value) => value !== id)
            : [...ui.visiblePasswordIds, id];
        }
        render();
        break;
      }
      case "open-history-term":
        selectHistoryTerm(id);
        render();
        break;
      case "logout":
        logout();
        break;
      case "refresh":
        await refreshData();
        await ensureBaseData();
        render();
        break;
      case "select-subject":
        ui.pendingSubjectId = id || "";
        render();
        if (id) document.querySelector(".entry-form-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      case "toggle-admin-entry":
        requireAdmin();
        if (!isViewingCurrentTerm()) throw new Error("현재 학기에서 시간표를 등록해 주세요.");
        ui.adminEntryOpen = !ui.adminEntryOpen;
        ui.editingEntryId = "";
        render();
        if (ui.adminEntryOpen) document.querySelector(".entry-form-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      case "edit-entry-toggle":
        ui.adminEntryOpen = false;
        ui.editingEntryId = id || "";
        render();
        break;
      case "edit-subject-toggle":
        ui.editingSubjectId = id || "";
        render();
        break;
      case "clear-filters":
        ui.filters = { category: "all", userId: "all", keyword: "" };
        render();
        break;
      case "clear-subjects":
        await clearAllSubjects();
        render();
        break;
      case "clear-schedule":
        await clearAllSchedule();
        render();
        break;
      case "approve-user":
        await approveUser(id);
        render();
        break;
      case "reject-user":
        await rejectUser(id);
        render();
        break;
      case "delete-user":
        await deleteUser(id);
        render();
        break;
      case "delete-subject":
        await deleteSubject(id);
        render();
        break;
      case "delete-entry":
        await deleteScheduleEntry(id);
        render();
        break;
      case "close-password-request":
        await closePasswordRequest(id);
        render();
        break;
      case "delete-password-request":
        await deletePasswordRequest(id);
        render();
        break;
      case "download-schedule":
        await downloadScheduleExcel(button.dataset.termId ? normalizeTerm(state.terms[button.dataset.termId], button.dataset.termId) : viewedTerm());
        break;
      default:
        break;
    }
  } catch (error) {
    alert(friendlyError(error));
    render();
  }
}

function handleChange(event) {
  const entryForm = event.target.closest('form[data-form="save-schedule"], form[data-form="edit-schedule"]');
  if (entryForm && event.target.name === "start") {
    if (minutesOf(entryForm.elements.end.value) <= minutesOf(event.target.value)) {
      entryForm.elements.end.value = formatTime(Math.min(23 * 60, minutesOf(event.target.value) + SCHEDULE_STEP_MINUTES));
    }
    return;
  }
  const action = event.target.dataset.action;
  if (action === "password-search") {
    requireAdmin();
    ui.passwordQuery = event.target.value;
    render();
    return;
  }
  if (action === "history-term") {
    selectHistoryTerm(event.target.value);
    render();
    return;
  }
  if (action === "view-term") {
    ui.viewTermId = event.target.value;
    ui.pendingSubjectId = "";
    ui.editingSubjectId = "";
    ui.editingEntryId = "";
    ui.adminEntryOpen = false;
    render();
    return;
  }
  const filter = event.target.dataset.filter;
  if (!filter) return;
  ui.filters[filter] = event.target.value;
  render();
}

function selectHistoryTerm(id) {
  if (!savedHistoryTerms().some((term) => term.id === id)) throw new Error("저장된 이전 학기를 선택해 주세요.");
  ui.historyTermId = id;
  ui.filters = { category: "all", userId: "all", keyword: "" };
  ui.editingEntryId = "";
}

async function handleSubmit(event) {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();

  try {
    const data = Object.fromEntries(new FormData(form).entries());
    switch (form.dataset.form) {
      case "login":
        await login(data);
        break;
      case "signup":
        await signup(data);
        break;
      case "forgot":
        await requestPassword(data);
        break;
      case "save-term":
        requireAdmin();
        await saveTerm(data);
        break;
      case "upload-subjects":
        requireAdmin();
        await uploadSubjects(form);
        break;
      case "add-subject":
        requireAdmin();
        await addSubject(data);
        break;
      case "edit-subject":
        requireAdmin();
        await editSubject(form.dataset.subjectId, data);
        ui.editingSubjectId = "";
        break;
      case "save-schedule": {
        const saved = await saveScheduleEntry(data);
        if (!saved) return;
        ui.pendingSubjectId = "";
        ui.adminEntryOpen = false;
        if (isAdmin()) ui.filters = { category: "all", userId: "all", keyword: "" };
        break;
      }
      case "edit-schedule":
        if (!await editScheduleEntry(form.dataset.entryId, data)) return;
        ui.editingEntryId = "";
        break;
      case "change-password":
        await changePassword(data);
        break;
      default:
        break;
    }
    render();
  } catch (error) {
    alert(friendlyError(error));
    render();
  }
}

async function login({ name, password }) {
  resetPasswordVisibility();
  const cleanName = String(name || "").trim();
  const cleanPassword = String(password || "").trim();
  const user =
    normalizeName(cleanName) === "ps1"
      ? state.users[ADMIN_ID]
      : userList().find((item) => normalizeName(item.name) === normalizeName(cleanName));

  if (!user || user.password !== cleanPassword) {
    throw new Error("이름 또는 비밀번호를 확인해 주세요.");
  }

  currentUser = user;
  sessionStorage.setItem(SESSION_KEY, user.id);
  ui.view = isAdmin(user) ? "admin-overview" : "schedule";
}

async function signup({ name, department, password, confirmPassword }) {
  const cleanName = String(name || "").trim();
  const cleanPassword = String(password || "").trim();
  const cleanDepartment = String(department || "사회복지학과").trim();

  if (!cleanName) throw new Error("이름을 입력해 주세요.");
  if (!isEightDigitPin(cleanPassword)) throw new Error("비밀번호는 숫자 8자리입니다.");
  if (cleanPassword !== String(confirmPassword || "").trim()) throw new Error("비밀번호 확인이 다릅니다.");
  if (findUserByName(cleanName)) throw new Error("이미 등록된 이름입니다.");

  const id = createId("user");
  await saveNode(`users/${id}`, {
    id,
    name: cleanName,
    password: cleanPassword,
    role: teacherRole(cleanName),
    status: "pending",
    department: cleanDepartment.slice(0, 40),
    createdAt: new Date().toISOString(),
  });

  ui.authMode = "login";
  alert("가입 신청이 접수되었습니다. 관리자 승인 후 로그인할 수 있습니다.");
}

async function requestPassword({ name, message }) {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("이름을 입력해 주세요.");

  const matchedUser = findUserByName(cleanName);
  const id = createId("request");
  await saveNode(`passwordRequests/${id}`, {
    id,
    name: cleanName,
    message: String(message || "").trim().slice(0, 120),
    matchedUserId: matchedUser?.id || "",
    status: "open",
    createdAt: new Date().toISOString(),
  });

  ui.authMode = "login";
  alert("관리자에게 요청을 보냈습니다.");
}

async function approveUser(id) {
  requireAdmin();
  if (!state.users[id]) throw new Error("사용자를 찾을 수 없습니다.");
  await patchNode(`users/${id}`, {
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: currentUser.id,
  });
}

async function rejectUser(id) {
  requireAdmin();
  if (!state.users[id]) throw new Error("사용자를 찾을 수 없습니다.");
  await patchNode(`users/${id}`, {
    status: "rejected",
    rejectedAt: new Date().toISOString(),
    rejectedBy: currentUser.id,
  });
}

async function deleteUser(id) {
  requireAdmin();
  const user = state.users[id];
  if (!user || user.id === ADMIN_ID) throw new Error("삭제할 수 없는 사용자입니다.");
  if (!confirm(`${user.name} 사용자를 강제 탈퇴시킬까요? 등록된 시간표도 함께 삭제됩니다.`)) return;

  for (const term of termList()) {
    const entries = scheduleList(term).filter((entry) => entry.userId === id);
    for (const entry of entries) {
      await deleteNode(`terms/${term.id}/schedule/${entry.id}`);
    }
  }
  await deleteNode(`users/${id}`);
}

async function saveTerm({ termName, termId }) {
  const cleanName = String(termName || "").trim();
  const cleanId = sanitizeFirebaseKey(termId || cleanName || DEFAULT_TERM_ID);
  if (!cleanName) throw new Error("학기명을 입력해 주세요.");
  if (!cleanId) throw new Error("학기 ID를 입력해 주세요.");

  const existing = state.terms[cleanId] || {};
  await saveNode(`terms/${cleanId}`, {
    ...existing,
    id: cleanId,
    name: cleanName,
    subjects: existing.subjects || {},
    schedule: existing.schedule || {},
    updatedAt: new Date().toISOString(),
  });
  await patchNode("settings", { currentTermId: cleanId });
}

async function addSubject({ title, category, grade, code, section, memo }) {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("과목명을 입력해 주세요.");

  const term = currentTerm();
  const id = createId("subject");
  await saveNode(`terms/${term.id}/subjects/${id}`, {
    id,
    title: cleanTitle.slice(0, 80),
    category: normalizeCategory(category),
    grade: normalizeGrade(grade),
    code: String(code || "").trim().slice(0, 30),
    section: String(section || "").trim().slice(0, 20),
    memo: String(memo || "").trim().slice(0, 80),
    createdAt: new Date().toISOString(),
  });
}

async function editSubject(id, { title, category, grade, code, section, memo }) {
  requireAdmin();
  const term = currentTerm();
  const subject = term.subjects?.[id];
  const cleanTitle = String(title || "").trim();
  if (!subject) throw new Error("과목을 찾을 수 없습니다.");
  if (!cleanTitle) throw new Error("과목명을 입력해 주세요.");

  const updated = {
    ...subject,
    title: cleanTitle.slice(0, 80),
    category: normalizeCategory(category),
    grade: normalizeGrade(grade),
    code: String(code || "").trim().slice(0, 30),
    section: String(section || "").trim().slice(0, 20),
    memo: String(memo || "").trim().slice(0, 80),
    updatedAt: new Date().toISOString(),
  };

  await saveNode(`terms/${term.id}/subjects/${id}`, updated);

  const linkedEntries = scheduleList(term).filter((entry) => entry.subjectId === id);
  for (const entry of linkedEntries) {
    await patchNode(`terms/${term.id}/schedule/${entry.id}`, {
      subjectTitle: updated.title,
      category: updated.category,
      grade: updated.grade,
      code: updated.code,
      section: updated.section,
      updatedAt: new Date().toISOString(),
    });
  }
}

function normalizeSubjectRows(rows) {
  if (!rows.length) return rows;
  const keys = Object.keys(rows[0]);
  const WIDE_CATEGORY_MAP = {
    "학부": "학부",
    "교양": "교양",
    "일반대": "일반 대학원",
    "일반대학원": "일반 대학원",
    "글정대": "글로벌정책대학원",
    "글로벌": "글로벌정책대학원",
    "글로벌정책대학원": "글로벌정책대학원",
  };
  const titleKeys = ["과목명", "교과목명", "subject", "title", "name"];
  const hasTitleColumn = keys.some((k) => titleKeys.includes(normalizeColumnName(k)));
  const categoryKeys = keys.filter((k) => WIDE_CATEGORY_MAP[k.trim()]);
  if (!hasTitleColumn && categoryKeys.length > 0) {
    const result = [];
    for (const row of rows) {
      for (const key of categoryKeys) {
        const title = String(row[key] || "").trim();
        if (title) result.push({ 과목명: title, 구분: WIDE_CATEGORY_MAP[key.trim()] });
      }
    }
    return result;
  }
  return rows;
}

async function uploadSubjects(form) {
  const file = form.elements.file.files[0];
  const mode = form.elements.mode.value;
  if (!file) throw new Error("엑셀 파일을 선택해 주세요.");

  const rawRows = await readSubjectRows(file);
  if (looksLikeScheduleRows(rawRows)) {
    const result = await importScheduleRows(rawRows, mode);
    const userText = result.userCount ? ` 교원/강사 ${result.userCount}명을 자동 추가했고,` : "";
    alert(`시간표 파일로 인식했습니다.${userText} 과목 ${result.subjectCount}개와 시간표 ${result.entryCount}개를 저장했습니다.`);
    return;
  }

  const rows = normalizeSubjectRows(rawRows);
  const subjects = rows.map(rowToSubject).filter(Boolean);
  if (!subjects.length) throw new Error("과목명을 가진 행을 찾지 못했습니다.");

  const term = currentTerm();
  const nextSubjects = mode === "append" ? { ...(term.subjects || {}) } : {};
  for (const subject of subjects) {
    nextSubjects[subject.id] = subject;
  }

  await saveNode(`terms/${term.id}/subjects`, nextSubjects);
  alert(`${subjects.length}개 과목을 저장했습니다.`);
}

function looksLikeScheduleRows(rows) {
  const keys = rows.flatMap((row) => Object.keys(row || {}));
  const hasColumn = (names) =>
    keys.some((key) => names.some((name) => normalizeColumnName(key) === normalizeColumnName(name)));

  return (
    hasColumn(["과목명", "교과목명", "subject", "title", "name"]) &&
    hasColumn(["교원/강사", "교원", "교수", "강사", "담당교수", "teacher", "professor", "instructor"]) &&
    hasColumn(["요일", "day"]) &&
    hasColumn(["시작", "시작시간", "start", "starttime"]) &&
    hasColumn(["종료", "종료시간", "end", "endtime"])
  );
}

async function importScheduleRows(rows, mode) {
  const parsedRows = rows.map(rowToScheduleImport).filter(Boolean);
  if (!parsedRows.length) throw new Error("시간표로 저장할 행을 찾지 못했습니다.");

  const term = currentTerm();
  const now = new Date().toISOString();
  const nextSubjects = mode === "append" ? { ...(term.subjects || {}) } : {};
  const nextSchedule = mode === "append" ? { ...(term.schedule || {}) } : {};
  const users = { ...(state.users || {}) };
  const usersByName = new Map(Object.values(users).map((user) => [normalizeName(user.name), user]));
  const newUsers = {};
  const subjectKeyToId = new Map(
    Object.values(nextSubjects).map((subject) => [subjectImportKey(subject), subject.id]),
  );
  const importedSubjectIds = new Set();

  for (const row of parsedRows) {
    const teacher = getOrCreateImportedTeacher(row.userName, users, usersByName, newUsers, now);
    const subjectDraft = {
      title: row.subjectTitle,
      category: row.category,
      grade: row.grade,
      code: row.code,
      section: row.section,
      memo: row.memo,
      updatedAt: now,
    };
    const subjectKey = subjectImportKey(subjectDraft);
    let subjectId = subjectKeyToId.get(subjectKey);

    if (!subjectId) {
      subjectId = createSubjectId(subjectDraft);
      while (nextSubjects[subjectId]) subjectId = createId("subject");
      subjectKeyToId.set(subjectKey, subjectId);
      nextSubjects[subjectId] = {
        id: subjectId,
        ...subjectDraft,
        createdAt: now,
      };
    } else {
      nextSubjects[subjectId] = {
        ...nextSubjects[subjectId],
        ...subjectDraft,
        id: subjectId,
      };
    }

    importedSubjectIds.add(subjectId);
    const subject = nextSubjects[subjectId];
    const entryId = createId("entry");
    nextSchedule[entryId] = {
      id: entryId,
      userId: teacher.id,
      userName: teacher.name,
      subjectId,
      subjectTitle: subject.title,
      category: subject.category,
      grade: subject.grade || "",
      code: subject.code || "",
      section: subject.section || "",
      day: row.day,
      start: row.start,
      end: row.end,
      room: row.room,
      memo: row.memo,
      createdAt: now,
    };
  }

  if (Object.keys(newUsers).length) {
    await patchNode("users", newUsers);
  }

  const importedTermName = parsedRows.find((row) => row.termName)?.termName;
  await patchNode(`terms/${term.id}`, {
    name: importedTermName || term.name,
    subjects: nextSubjects,
    schedule: nextSchedule,
    updatedAt: now,
  });

  return {
    subjectCount: importedSubjectIds.size,
    entryCount: parsedRows.length,
    userCount: Object.keys(newUsers).length,
  };
}

function rowToScheduleImport(row, index) {
  const subjectTitle = cleanImportText(pickValue(row, ["과목명", "교과목명", "subject", "title", "name"]), 80);
  const userNameValue = pickValue(row, [
    "교원/강사",
    "교원",
    "교수",
    "강사",
    "담당교수",
    "teacher",
    "professor",
    "instructor",
  ]);
  const userName = cleanImportText(userNameValue, 24);
  const rawDay = pickValue(row, ["요일", "day"]);
  const rawStart = pickValue(row, ["시작", "시작시간", "start", "starttime"]);
  const rawEnd = pickValue(row, ["종료", "종료시간", "end", "endtime"]);
  const hasAny = [subjectTitle, userName, rawDay, rawStart, rawEnd].some((value) => String(value || "").trim());

  if (!hasAny) return null;
  if (!subjectTitle) throw new Error(`${index + 2}행의 과목명을 확인해 주세요.`);
  if (!userName) throw new Error(`${index + 2}행의 교원/강사 이름을 확인해 주세요.`);

  const day = normalizeDay(rawDay);
  if (!day) throw new Error(`${index + 2}행의 요일은 월요일부터 토요일 사이여야 합니다.`);

  const start = normalizeTimeForImport(rawStart);
  const end = normalizeTimeForImport(rawEnd);
  if (!start || !end) throw new Error(`${index + 2}행의 시작/종료 시간을 확인해 주세요.`);
  if (minutesOf(end) <= minutesOf(start)) throw new Error(`${index + 2}행의 종료 시간은 시작 시간보다 늦어야 합니다.`);
  if (minutesOf(start) < 9 * 60 || minutesOf(end) > 23 * 60) {
    throw new Error(`${index + 2}행의 시간은 09:00부터 23:00 사이여야 합니다.`);
  }

  return {
    termName: cleanImportText(pickValue(row, ["학기", "term", "semester"]), 40),
    category: normalizeCategory(pickValue(row, ["구분", "과정", "category", "type"])),
    userName,
    grade: normalizeGrade(pickValue(row, ["학년", "grade", "year"])),
    subjectTitle,
    code: cleanImportText(pickValue(row, ["과목코드", "코드", "code"]), 30),
    section: cleanImportText(pickValue(row, ["분반", "section"]), 20),
    day,
    start,
    end,
    room: cleanImportText(pickValue(row, ["강의실", "강의실명", "room", "classroom"]), 30),
    memo: cleanImportText(pickValue(row, ["메모", "비고", "memo", "note"]), 80),
  };
}

function cleanImportText(value, limit) {
  return String(value || "").trim().replace(/\.0$/, "").slice(0, limit);
}

function getOrCreateImportedTeacher(name, users, usersByName, newUsers, now) {
  const key = normalizeName(name);
  const existing = usersByName.get(key);
  if (existing) return existing;

  const cleanId = sanitizeFirebaseKey(name);
  let id = cleanId ? `teacher-${cleanId}` : createId("teacher");
  if (users[id]) id = createId("teacher");

  const user = {
    id,
    name,
    password: createRandomPin(),
    role: teacherRole(name),
    status: "approved",
    department: "사회복지학과",
    createdAt: now,
    importedAt: now,
  };
  users[id] = user;
  usersByName.set(key, user);
  newUsers[id] = user;
  return user;
}

function subjectImportKey(subject) {
  return [subject.category, subject.grade, subject.code, subject.section, subject.title]
    .map((value) => normalizeName(value))
    .join("|");
}

function createSubjectId(subject) {
  const baseKey = [subject.category, subject.grade, subject.code, subject.section, subject.title].filter(Boolean).join("-");
  return `subject-${sanitizeFirebaseKey(baseKey) || createId("subject")}`;
}

function normalizeDay(value) {
  const text = normalizeColumnName(value);
  const direct = {
    "1": "mon",
    "2": "tue",
    "3": "wed",
    "4": "thu",
    "5": "fri",
    "6": "sat",
    mon: "mon",
    monday: "mon",
    tue: "tue",
    tues: "tue",
    tuesday: "tue",
    wed: "wed",
    wednesday: "wed",
    thu: "thu",
    thur: "thu",
    thurs: "thu",
    thursday: "thu",
    fri: "fri",
    friday: "fri",
    sat: "sat",
    saturday: "sat",
  };
  if (direct[text]) return direct[text];
  if (text.startsWith("월")) return "mon";
  if (text.startsWith("화")) return "tue";
  if (text.startsWith("수")) return "wed";
  if (text.startsWith("목")) return "thu";
  if (text.startsWith("금")) return "fri";
  if (text.startsWith("토")) return "sat";
  return "";
}

function normalizeTimeForImport(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatTime(value.getHours() * 60 + value.getMinutes());
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const fraction = value >= 1 ? value % 1 : value;
    if (fraction >= 0 && fraction < 1) {
      return formatTime(Math.round(fraction * 24 * 60));
    }
  }

  const text = String(value || "").trim();
  if (!text) return "";

  const clock = text.match(/(\d{1,2})\s*:\s*(\d{1,2})(?:\s*:\s*\d{1,2})?/);
  if (clock) return normalizeHourMinute(clock[1], clock[2]);

  const korean = text.match(/(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분?)?/);
  if (korean) return normalizeHourMinute(korean[1], korean[2] || "0");

  const compact = text.match(/^(\d{3,4})$/);
  if (compact) {
    const digits = compact[1];
    return normalizeHourMinute(digits.slice(0, -2), digits.slice(-2));
  }

  const hourOnly = text.match(/^(\d{1,2})$/);
  if (hourOnly) return normalizeHourMinute(hourOnly[1], "0");

  return "";
}

function normalizeHourMinute(hourValue, minuteValue) {
  const hour = Number(hourValue);
  const minute = Number(minuteValue || 0);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return "";
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return "";
  return formatTime(hour * 60 + minute);
}

function createRandomPin() {
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

async function clearAllSubjects() {
  requireAdmin();
  const term = currentTerm();
  const subjects = subjectList(term);
  if (!subjects.length) throw new Error("삭제할 과목이 없습니다.");
  if (!confirm(`${term.name}의 과목 ${subjects.length}개를 모두 삭제할까요? 시간표 기록은 유지됩니다.`)) return;
  await saveNode(`terms/${term.id}/subjects`, {});
  ui.editingSubjectId = "";
}

async function clearAllSchedule() {
  requireAdmin();
  const term = currentTerm();
  const entries = scheduleList(term);
  if (!entries.length) throw new Error("삭제할 시간표가 없습니다.");
  if (!confirm(`${term.name}의 시간표 ${entries.length}개를 모두 삭제할까요?`)) return;
  await saveNode(`terms/${term.id}/schedule`, {});
}

async function deleteSubject(id) {
  requireAdmin();
  const term = currentTerm();
  const subject = term.subjects?.[id];
  if (!subject) throw new Error("과목을 찾을 수 없습니다.");
  if (!confirm(`${subject.title} 과목을 삭제할까요? 이미 등록된 시간표 기록은 유지됩니다.`)) return;
  await deleteNode(`terms/${term.id}/subjects/${id}`);
  if (ui.editingSubjectId === id) ui.editingSubjectId = "";
}

async function saveScheduleEntry({ userId, subjectId, day, start, end, room, memo }) {
  if (!isApprovedUser(currentUser)) throw new Error("승인된 사용자만 등록할 수 있습니다.");
  if (!isViewingCurrentTerm()) throw new Error("현재 학기에서 시간표를 등록해 주세요.");

  const teacher = isAdmin() ? state.users[String(userId || "")] : currentUser;
  if (!isApprovedUser(teacher) || !["professor", "lecturer"].includes(teacher.role)) {
    throw new Error("승인된 교원/강사를 선택해 주세요.");
  }

  const term = currentTerm();
  const subject = term.subjects?.[subjectId];
  if (!subject) throw new Error("과목을 선택해 주세요.");
  validateScheduleTime(day, start, end);

  const overlap = scheduleList(term).some(
    (entry) =>
      entry.userId === teacher.id &&
      entry.day === day &&
      rangesOverlap(minutesOf(start), minutesOf(end), minutesOf(entry.start), minutesOf(entry.end)),
  );
  if (overlap && !confirm(`${teacher.name} 교원/강사의 시간표에 겹치는 시간이 있습니다. 그래도 저장할까요?`)) return false;

  const id = createId("entry");
  await saveNode(`terms/${term.id}/schedule/${id}`, {
    id,
    userId: teacher.id,
    userName: teacher.name,
    subjectId,
    subjectTitle: subject.title,
    category: subject.category,
    grade: subject.grade || "",
    code: subject.code || "",
    section: subject.section || "",
    day,
    start,
    end,
    room: String(room || "").trim().slice(0, 30),
    memo: String(memo || "").trim().slice(0, 80),
    createdAt: new Date().toISOString(),
  });
  return true;
}

async function editScheduleEntry(id, { userId, subjectTitle, category, grade, code, section, day, start, end, room, memo }) {
  const term = currentTerm();
  const entry = term.schedule?.[id];
  if (!entry) throw new Error("시간표 항목을 찾을 수 없습니다.");
  if (!canDeleteEntry(entry)) throw new Error("수정 권한이 없습니다.");
  validateScheduleTime(day, start, end, entry);

  const targetUserId = isAdmin() && userId ? String(userId) : entry.userId;
  const targetUser = state.users[targetUserId];
  if (!isApprovedUser(targetUser) || !["professor", "lecturer"].includes(targetUser.role)) {
    throw new Error("승인된 교원/강사를 선택해 주세요.");
  }

  const overlap = scheduleList(term).some(
    (e) =>
      e.id !== id &&
      e.userId === targetUserId &&
      e.day === day &&
      rangesOverlap(minutesOf(start), minutesOf(end), minutesOf(e.start), minutesOf(e.end)),
  );
  if (overlap && !confirm("해당 교원/강사의 시간표에 겹치는 시간이 있습니다. 그래도 저장할까요?")) return false;

  const patch = {
    userId: targetUserId,
    userName: targetUser.name,
    day,
    start,
    end,
    room: String(room || "").trim().slice(0, 30),
    memo: String(memo || "").trim().slice(0, 80),
    updatedAt: new Date().toISOString(),
  };

  if (isAdmin() && subjectTitle !== undefined) {
    const cleanTitle = String(subjectTitle || "").trim();
    if (!cleanTitle) throw new Error("과목명을 입력해 주세요.");
    const subjectPatch = {
      title: cleanTitle.slice(0, 80),
      category: normalizeCategory(category || entry.category),
      grade: normalizeGrade(grade),
      code: String(code || "").trim().slice(0, 30),
      section: String(section || "").trim().slice(0, 20),
      updatedAt: new Date().toISOString(),
    };
    Object.assign(patch, {
      subjectTitle: subjectPatch.title,
      category: subjectPatch.category,
      grade: subjectPatch.grade,
      code: subjectPatch.code,
      section: subjectPatch.section,
    });

    if (entry.subjectId && term.subjects?.[entry.subjectId]) {
      await patchNode(`terms/${term.id}/subjects/${entry.subjectId}`, subjectPatch);
      const linkedEntries = scheduleList(term).filter((item) => item.subjectId === entry.subjectId);
      for (const linkedEntry of linkedEntries) {
        await patchNode(`terms/${term.id}/schedule/${linkedEntry.id}`, {
          subjectTitle: subjectPatch.title,
          category: subjectPatch.category,
          grade: subjectPatch.grade,
          code: subjectPatch.code,
          section: subjectPatch.section,
          updatedAt: subjectPatch.updatedAt,
        });
      }
    }
  }

  await patchNode(`terms/${term.id}/schedule/${id}`, patch);
  return true;
}

async function deleteScheduleEntry(id) {
  const term = currentTerm();
  const entry = term.schedule?.[id];
  if (!entry) throw new Error("시간표 항목을 찾을 수 없습니다.");
  if (!canDeleteEntry(entry)) throw new Error("삭제 권한이 없습니다.");
  if (!confirm(`${entry.subjectTitle} 시간을 삭제할까요?`)) return;
  await deleteNode(`terms/${term.id}/schedule/${id}`);
}

async function closePasswordRequest(id) {
  requireAdmin();
  if (!state.passwordRequests[id]) throw new Error("요청을 찾을 수 없습니다.");
  await patchNode(`passwordRequests/${id}`, {
    status: "closed",
    resolvedAt: new Date().toISOString(),
    resolvedBy: currentUser.id,
  });
}

async function deletePasswordRequest(id) {
  requireAdmin();
  if (!state.passwordRequests[id]) throw new Error("요청을 찾을 수 없습니다.");
  if (!confirm("비밀번호 요청을 삭제할까요?")) return;
  await deleteNode(`passwordRequests/${id}`);
}

async function changePassword({ currentPassword, newPassword, confirmPassword }) {
  const oldPin = String(currentPassword || "").trim();
  const nextPin = String(newPassword || "").trim();
  if (currentUser.password !== oldPin) throw new Error("기존 비밀번호가 다릅니다.");
  if (!isEightDigitPin(nextPin)) throw new Error("새 비밀번호는 숫자 8자리입니다.");
  if (nextPin !== String(confirmPassword || "").trim()) throw new Error("새 비밀번호 확인이 다릅니다.");

  await patchNode(`users/${currentUser.id}`, {
    password: nextPin,
    updatedAt: new Date().toISOString(),
  });
  alert("비밀번호를 변경했습니다.");
}

function logout() {
  resetPasswordVisibility();
  ui.adminEntryOpen = false;
  ui.passwordQuery = "";
  currentUser = null;
  sessionStorage.removeItem(SESSION_KEY);
  ui.view = "schedule";
  render();
}

function canDeleteEntry(entry) {
  return isAdmin() || entry.userId === currentUser?.id;
}

function currentTerm() {
  const id = state.settings.currentTermId || DEFAULT_TERM_ID;
  return normalizeTerm(state.terms[id], id);
}

function viewedTerm() {
  const id = ui.viewTermId || state.settings.currentTermId || DEFAULT_TERM_ID;
  return normalizeTerm(state.terms[id], id);
}

function isViewingCurrentTerm() {
  const activeId = state.settings.currentTermId || DEFAULT_TERM_ID;
  const viewId = ui.viewTermId || activeId;
  return viewId === activeId;
}

function termList() {
  return Object.entries(state.terms || {})
    .map(([id, term]) => normalizeTerm(term, id))
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
}

function normalizeTerm(term, id) {
  const clean = isPlainObject(term) ? term : {};
  return {
    ...clean,
    id: clean.id || id || DEFAULT_TERM_ID,
    name: clean.name || id || DEFAULT_TERM_NAME,
    subjects: isPlainObject(clean.subjects) ? clean.subjects : {},
    schedule: isPlainObject(clean.schedule) ? clean.schedule : {},
  };
}

function subjectList(term = currentTerm()) {
  return Object.values(term.subjects || {}).sort((a, b) => {
    const byCategory = CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category);
    if (byCategory) return byCategory;
    return String(a.title || "").localeCompare(String(b.title || ""), "ko");
  });
}

function scheduleList(term = currentTerm()) {
  return sortSchedule(Object.values(term.schedule || {}));
}

function sortSchedule(entries) {
  return [...entries].sort((a, b) => {
    const byDay = DAYS.indexOf(a.day) - DAYS.indexOf(b.day);
    if (byDay) return byDay;
    const byTime = minutesOf(a.start) - minutesOf(b.start);
    if (byTime) return byTime;
    const byTeacher = compareTeachers(
      { id: a.userId, name: state.users[a.userId]?.name || a.userName },
      { id: b.userId, name: state.users[b.userId]?.name || b.userName },
    );
    if (byTeacher) return byTeacher;
    return String(a.subjectTitle || "").localeCompare(String(b.subjectTitle || ""), "ko");
  });
}

function filteredScheduleEntries(term) {
  const keyword = normalizeName(ui.filters.keyword);
  return scheduleList(term).filter((entry) => {
    if (ui.filters.category !== "all" && entry.category !== ui.filters.category) return false;
    if (ui.filters.userId !== "all" && entry.userId !== ui.filters.userId) return false;
    if (!keyword) return true;
    return [entry.subjectTitle, entry.userName, userName(entry.userId), entry.room, entry.memo, entry.code]
      .map(normalizeName)
      .some((value) => value.includes(keyword));
  });
}

function userList() {
  return Object.values(state.users || {}).sort(compareTeachers);
}

function teacherRole(name) {
  return PROFESSOR_ORDER.includes(normalizeName(name)) ? "professor" : "lecturer";
}

function compareTeachers(a, b) {
  const byAdmin = Number(b.id === ADMIN_ID) - Number(a.id === ADMIN_ID);
  if (byAdmin) return byAdmin;
  const aIndex = PROFESSOR_ORDER.indexOf(normalizeName(a.name));
  const bIndex = PROFESSOR_ORDER.indexOf(normalizeName(b.name));
  const byProfessor = (aIndex < 0 ? PROFESSOR_ORDER.length : aIndex) - (bIndex < 0 ? PROFESSOR_ORDER.length : bIndex);
  if (byProfessor) return byProfessor;
  return String(a.name || "").localeCompare(String(b.name || ""), "ko") ||
    String(a.id || "").localeCompare(String(b.id || ""), "ko");
}

function renderTeacherOptions(users, selectedId = "") {
  return ["professor", "lecturer"].map((role) => {
    const group = users.filter((user) => teacherRole(user.name) === role).sort(compareTeachers);
    if (!group.length) return "";
    return `<optgroup label="${ROLES[role]}">${group.map((user) =>
      `<option value="${escapeAttr(user.id)}" style="color:${professorColor(user.name)}" ${selectedId === user.id ? "selected" : ""}>${escapeHtml(user.name)}</option>`,
    ).join("")}</optgroup>`;
  }).join("");
}

function approvedTeacherList() {
  return userList().filter((user) => ["professor", "lecturer"].includes(user.role) && user.status === "approved");
}

function passwordRequestList() {
  return Object.values(state.passwordRequests || {}).sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
  );
}

function findUserByName(name) {
  return userList().find((user) => normalizeName(user.name) === normalizeName(name));
}

function userName(id) {
  return state.users[id]?.name || "이름 없음";
}

function isAdmin(user = currentUser) {
  return Boolean(user && user.id === ADMIN_ID && user.role === "admin");
}

function isApprovedUser(user) {
  return Boolean(user && user.status === "approved");
}

function requireAdmin() {
  if (!isAdmin()) throw new Error("관리자 권한이 필요합니다.");
}

function isEightDigitPin(value) {
  return /^\d{8}$/.test(String(value || ""));
}

function timeSlots(includeEnd) {
  const start = 9 * 60;
  const end = 23 * 60;
  const slots = [];
  for (let minutes = start; minutes <= end; minutes += SCHEDULE_STEP_MINUTES) {
    if (!includeEnd && minutes === end) break;
    slots.push(formatTime(minutes));
  }
  return slots;
}

function renderTimeOptions(isEnd, selectedTime, preserveExisting = false) {
  const slots = timeSlots(isEnd).filter((time) => !isEnd || time !== "09:00");
  const legacy = preserveExisting && isScheduleClock(selectedTime) && !slots.includes(selectedTime);
  if (legacy) slots.push(selectedTime);
  return slots.sort((a, b) => minutesOf(a) - minutesOf(b))
    .map((time) => `<option value="${time}" ${time === selectedTime ? "selected" : ""}>${time}${legacy && time === selectedTime ? " (기존 시간)" : ""}</option>`)
    .join("");
}

function isScheduleClock(time) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(time || ""));
}

function validateScheduleTime(day, start, end, existingEntry = {}) {
  if (!DAYS.includes(day)) throw new Error("요일을 선택해 주세요.");
  if (!isScheduleClock(start) || !isScheduleClock(end)) throw new Error("시작과 종료 시간을 확인해 주세요.");
  if (minutesOf(end) <= minutesOf(start)) throw new Error("종료 시간은 시작 시간보다 늦어야 합니다.");
  if (minutesOf(start) < 9 * 60 || minutesOf(end) > 23 * 60) throw new Error("시간은 09:00부터 23:00 사이여야 합니다.");
  if (!isAdmin() && day === "wed" && rangesOverlap(minutesOf(start), minutesOf(end), 11 * 60, 13 * 60)) {
    throw new Error("수요일 11:00~13:00과 겹치는 수업은 관리자만 등록하거나 수정할 수 있습니다.");
  }
  if ((minutesOf(start) % SCHEDULE_STEP_MINUTES && start !== existingEntry.start) ||
      (minutesOf(end) % SCHEDULE_STEP_MINUTES && end !== existingEntry.end)) {
    throw new Error("새로 선택하는 시간은 1시간 단위로 입력해 주세요.");
  }
}

function minutesOf(time) {
  const [hour, minute] = String(time || "00:00").split(":").map(Number);
  return hour * 60 + minute;
}

function formatTime(minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function normalizeCategory(value) {
  const text = normalizeName(value);
  if (text.includes("글로벌") || text.includes("global")) return "글로벌정책대학원";
  if (text.includes("일반") || text.includes("대학원") || text.includes("graduate")) return "일반 대학원";
  if (text.includes("교양") || text.includes("general")) return "교양";
  return "학부";
}

function normalizeGrade(value) {
  return String(value || "").trim().replace(/\.0$/, "").slice(0, 20);
}

function gradeLabel(value) {
  const grade = normalizeGrade(value);
  if (!grade) return "";
  if (/^\d+$/.test(grade)) return `${grade}학년`;
  return grade;
}

function subjectMetaLabel(subject, options = {}) {
  const includeCategory = options.includeCategory !== false;
  return [
    includeCategory ? subject.category : "",
    gradeLabel(subject.grade),
    subject.code,
    subject.section,
  ]
    .filter(Boolean)
    .join(" · ");
}

function entryMetaLabel(entry) {
  return subjectMetaLabel(entry);
}

function categoryClass(category) {
  if (category === "일반 대학원") return "graduate";
  if (category === "글로벌정책대학원") return "global";
  if (category === "교양") return "liberal";
  return "undergrad";
}

async function readSubjectRows(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const text = await file.text();
    return parseCsv(text);
  }

  await ensureXlsx();
  const buffer = await file.arrayBuffer();
  const workbook = window.XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  return window.XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
}

function rowToSubject(row, index) {
  const title = pickValue(row, ["과목명", "교과목명", "subject", "title", "name"]);
  if (!String(title || "").trim()) return null;

  const code = pickValue(row, ["과목코드", "코드", "code"]);
  const section = pickValue(row, ["분반", "section"]);
  const grade = pickValue(row, ["학년", "grade", "year"]);
  const category = pickValue(row, ["구분", "과정", "category", "type"]);
  const memo = pickValue(row, ["메모", "비고", "memo", "note"]);
  const baseKey = [category, grade, code, section, title].filter(Boolean).join("-");
  const id = `subject-${sanitizeFirebaseKey(baseKey) || createId(String(index || "row"))}`;

  return {
    id,
    title: String(title).trim().slice(0, 80),
    category: normalizeCategory(category),
    grade: normalizeGrade(grade),
    code: String(code || "").trim().slice(0, 30),
    section: String(section || "").trim().slice(0, 20),
    memo: String(memo || "").trim().slice(0, 80),
    updatedAt: new Date().toISOString(),
  };
}

function pickValue(row, names) {
  const entries = Object.entries(row || {});
  for (const name of names) {
    const found = entries.find(([key]) => normalizeColumnName(key) === normalizeColumnName(name));
    if (found) return found[1];
  }
  return "";
}

function normalizeColumnName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function parseCsv(text) {
  const rows = [];
  let cell = "";
  let row = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);

  const headers = rows.shift()?.map((header) => header.trim()) || [];
  return rows
    .filter((items) => items.some((item) => String(item || "").trim()))
    .map((items) =>
      headers.reduce((object, header, index) => {
        object[header] = items[index] || "";
        return object;
      }, {}),
    );
}

async function ensureXlsx() {
  if (window.XLSX) return;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("엑셀 파서를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."));
    document.head.appendChild(script);
  });
}

async function downloadScheduleExcel(term = viewedTerm()) {
  const entries = scheduleList(term);
  const gridRows = scheduleGridRows(entries);
  const listRows = scheduleExportRows(term, entries);
  const fileBase = `PS1TIME_${safeFileName(term.name)}_확정시간표`;

  try {
    await ensureXlsx();
    const workbook = window.XLSX.utils.book_new();
    const gridSheet = window.XLSX.utils.aoa_to_sheet(gridRows);
    const listSheet = window.XLSX.utils.aoa_to_sheet(listRows);
    gridSheet["!cols"] = [{ wch: 10 }, ...DAYS.map(() => ({ wch: 34 }))];
    listSheet["!cols"] = [
      { wch: 18 },
      { wch: 18 },
      { wch: 16 },
      { wch: 10 },
      { wch: 28 },
      { wch: 12 },
      { wch: 10 },
      { wch: 10 },
      { wch: 16 },
      { wch: 28 },
    ];
    window.XLSX.utils.book_append_sheet(workbook, gridSheet, "시간표표");
    window.XLSX.utils.book_append_sheet(workbook, listSheet, "등록목록");
    window.XLSX.writeFile(workbook, `${fileBase}.xlsx`);
  } catch (error) {
    downloadScheduleXlsFallback(fileBase, gridRows, listRows);
  }
}

function scheduleExportRows(term, entries) {
  return [
    ["학기", "구분", "교원/강사", "학년", "과목명", "요일", "시작", "종료", "강의실", "메모"],
    ...sortSchedule(entries).map((entry) => [
      term.name,
      entry.category,
      entry.userName || userName(entry.userId),
      entry.grade || "",
      entry.subjectTitle,
      DAY_LABELS[entry.day],
      entry.start,
      entry.end,
      entry.room || "",
      entry.memo || "",
    ]),
  ];
}

function scheduleGridRows(entries) {
  return [
    ["시간", ...DAYS.map((day) => DAY_LABELS[day])],
    ...timeSlots(false).map((slot) => [
      slot,
      ...DAYS.map((day) => scheduleGridCellText(entries, day, slot)),
    ]),
  ];
}

function scheduleGridCellText(entries, day, slot) {
  const slotStart = minutesOf(slot);
  const slotEnd = slotStart + SCHEDULE_STEP_MINUTES;
  return sortSchedule(entries.filter((entry) => {
    const entryStart = minutesOf(entry.start);
    return entry.day === day && entryStart >= slotStart && entryStart < slotEnd;
  }))
    .map((entry) => {
      const teacher = entry.userName || userName(entry.userId);
      const room = entry.room ? ` / ${entry.room}` : "";
      return `${entry.start}-${entry.end} ${entry.subjectTitle} / ${teacher}${room}`;
    })
    .join("\n");
}

function downloadScheduleXlsFallback(fileBase, gridRows, listRows) {
  const html = `
    <!doctype html>
    <html lang="ko">
      <head><meta charset="UTF-8" /></head>
      <body>
        <h2>시간표표</h2>
        ${rowsToHtmlTable(gridRows)}
        <h2>등록목록</h2>
        ${rowsToHtmlTable(listRows)}
      </body>
    </html>
  `;
  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileBase}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function rowsToHtmlTable(rows) {
  return `
    <table border="1" cellspacing="0" cellpadding="6">
      ${rows
        .map((row, rowIndex) => `
          <tr>
            ${row
              .map((cell) => {
                const tag = rowIndex === 0 ? "th" : "td";
                return `<${tag}>${escapeHtml(cell).replace(/\n/g, "<br/>")}</${tag}>`;
              })
              .join("")}
          </tr>
        `)
        .join("")}
    </table>
  `;
}

async function refreshData() {
  if (USE_REMOTE) {
    try {
      const data = await readRemote("");
      state = normalizeDatabase(data || {});
      writeLocalCache();
      ui.remoteMode = "remote";
      ui.remoteMessage = "Firebase 연결";
      return;
    } catch (error) {
      state = readLocalCache();
      ui.remoteMode = "local";
      ui.remoteMessage = `로컬 캐시 · ${friendlyError(error)}`;
      return;
    }
  }

  state = readLocalCache();
  ui.remoteMode = "local";
  ui.remoteMessage = "로컬 모드";
}

async function saveNode(path, value) {
  setLocalPath(path, value);
  await writeRemoteIfAvailable(path, value, "PUT");
}

async function patchNode(path, value) {
  patchLocalPath(path, value);
  await writeRemoteIfAvailable(path, value, "PATCH");
}

async function deleteNode(path) {
  setLocalPath(path, null);
  await writeRemoteIfAvailable(path, null, "DELETE");
}

async function writeRemoteIfAvailable(path, value, method) {
  writeLocalCache();
  if (ui.remoteMode !== "remote") return;

  try {
    await remoteRequest(path, {
      method,
      body: method === "DELETE" ? undefined : JSON.stringify(value),
    });
  } catch (error) {
    ui.remoteMode = "local";
    ui.remoteMessage = `로컬 캐시 · ${friendlyError(error)}`;
    writeLocalCache();
  }
}

async function readRemote(path) {
  return remoteRequest(path, { method: "GET" });
}

async function remoteRequest(path, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(`${DB_URL}/${encodePath(path)}.json`, {
      ...options,
      signal: controller.signal,
      headers: options.body ? { "Content-Type": "application/json" } : undefined,
    });
    if (!response.ok) throw new Error(`Firebase ${response.status}`);
    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function encodePath(path) {
  if (!path) return "";
  return path
    .split("/")
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function normalizeDatabase(data) {
  const clean = createEmptyState();
  if (!isPlainObject(data)) return clean;

  clean.users = Object.fromEntries(
    Object.entries(isPlainObject(data.users) ? data.users : {})
      .filter(([, user]) => isPlainObject(user))
      .map(([id, user]) => [id, {
        ...user,
        id,
        role: id === ADMIN_ID ? user.role : teacherRole(user.name),
      }]),
  );
  clean.passwordRequests = isPlainObject(data.passwordRequests) ? data.passwordRequests : {};
  clean.settings = {
    ...clean.settings,
    ...(isPlainObject(data.settings) ? data.settings : {}),
  };
  clean.terms = Object.fromEntries(
    Object.entries(isPlainObject(data.terms) ? data.terms : {}).map(([id, term]) => [id, normalizeTerm(term, id)]),
  );
  return clean;
}

function readLocalCache() {
  try {
    return normalizeDatabase(JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"));
  } catch {
    return createEmptyState();
  }
}

function writeLocalCache() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function setLocalPath(path, value) {
  const parts = path.split("/").filter(Boolean);
  const last = parts.pop();
  let target = state;
  for (const part of parts) {
    if (!isPlainObject(target[part])) target[part] = {};
    target = target[part];
  }
  if (value === null) {
    delete target[last];
  } else {
    target[last] = value;
  }
  syncCurrentUser();
  writeLocalCache();
}

function patchLocalPath(path, value) {
  const parts = path.split("/").filter(Boolean);
  const last = parts.pop();
  let target = state;
  for (const part of parts) {
    if (!isPlainObject(target[part])) target[part] = {};
    target = target[part];
  }
  target[last] = { ...(isPlainObject(target[last]) ? target[last] : {}), ...value };
  syncCurrentUser();
  writeLocalCache();
}

function syncCurrentUser() {
  if (!currentUser) return;
  currentUser = state.users[currentUser.id] || null;
  if (!currentUser) sessionStorage.removeItem(SESSION_KEY);
}

function togglePasswordInput(button) {
  const input = document.getElementById(button.dataset.target);
  if (!input) return;
  const shouldShow = input.type === "password";
  input.type = shouldShow ? "text" : "password";
  button.setAttribute("aria-label", shouldShow ? "비밀번호 숨기기" : "비밀번호 보기");
  button.setAttribute("title", shouldShow ? "비밀번호 숨기기" : "비밀번호 보기");
}

function groupBy(items, getKey) {
  return items.reduce((groups, item) => {
    const key = getKey(item);
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
    return groups;
  }, {});
}

function normalizeName(value) {
  return String(value || "").trim().toLocaleLowerCase("ko-KR");
}

function sanitizeFirebaseKey(value) {
  return String(value || "")
    .trim()
    .replace(/[.#$/[\]]/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

function createId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function safeFileName(value) {
  return String(value || "schedule").replace(/[\\/:*?"<>|]/g, "_").slice(0, 50);
}

function formatDate(value) {
  if (!value) return "날짜 없음";
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium" }).format(new Date(value));
}

function formatDateTime(value) {
  if (!value) return "날짜 없음";
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function friendlyError(error) {
  if (error?.name === "AbortError") return "연결 시간 초과";
  return String(error?.message || error || "작업 실패").replace(/^TypeError:\s*/i, "");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function icon(name) {
  const icons = {
    eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="3"/>',
    login: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M14 4h5v16h-5"/>',
    logout: '<path d="M14 7l5 5-5 5"/><path d="M19 12H8"/><path d="M10 4H5v16h5"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
    mail: '<path d="M4 5h16v14H4z"/><path d="M4 7l8 6 8-6"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v6h-6"/>',
    calendar: '<path d="M5 4h14v16H5z"/><path d="M8 2v4"/><path d="M16 2v4"/><path d="M5 9h14"/>',
    edit: '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13 6l4 4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    chart: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 16v-5"/><path d="M12 16V8"/><path d="M16 16v-3"/>',
    book: '<path d="M4 5a3 3 0 0 1 3-3h13v18H7a3 3 0 0 0-3 3z"/><path d="M4 5v18"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
    key: '<circle cx="7.5" cy="14.5" r="4.5"/><path d="M11 11l9-9"/><path d="M16 6l2 2"/><path d="M14 8l2 2"/>',
    download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    save: '<path d="M5 3h12l2 2v16H5z"/><path d="M8 3v6h8"/><path d="M8 21v-7h8v7"/>',
    upload: '<path d="M12 21V9"/><path d="M7 14l5-5 5 5"/><path d="M5 3h14"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/>',
    x: '<path d="M18 6L6 18"/><path d="M6 6l12 12"/>',
  };
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.plus}</svg>`;
}
