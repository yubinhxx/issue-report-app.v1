const CATEGORY_MAP = {
  기술: ["화면", "실행", "접속", "사운드", "AI"],
  아동: ["수업 거부", "흥미 없음", "수업 환경", "지각", "목소리"],
  진행: [],
  기타: [],
};

const CATEGORY_ORDER = ["기술", "아동", "진행", "기타"];
const ACTIVE_SESSION_KEY = "issue-recorder-active-sessions-v1";
const SESSION_RESULT_KEY = "issue-recorder-result-history-v3";
const UNFINISHED_SESSION_KEY = "issue-recorder-unfinished-sessions-v1";
const currentSessionId = getSessionIdFromUrl();
const windowId = getWindowId();
const ACTIVE_SESSION_TIMEOUT_MS = 60000;
const ACTIVE_SESSION_HEARTBEAT_MS = 2000;

const sessionGrid = document.getElementById("sessionGrid");

const sessions = [];
let addSessionButton = null;
let activeSessionTimerId = null;

initialize();

function initialize() {
  if (currentSessionId === 1 && !hasSessionIdInUrl()) {
    resetActiveSessions();
    localStorage.removeItem(SESSION_RESULT_KEY);
  }

  registerCurrentWindow();
  const storedSession = loadStoredSession(currentSessionId);
  const unfinishedSession = loadUnfinishedSession(currentSessionId);
  sessions.push(createSessionState(currentSessionId, {
    ...storedSession,
    ...(unfinishedSession || {}),
  }));

  renderSessionGrid();
  addSessionButton = document.getElementById("addSessionButton");
  addSessionButton.addEventListener("click", addSession);
  updateSessionToolbar();
  if (sessions[0].state === "running") {
    restoreIssueComposer(sessions[0]);
    startTimer(sessions[0]);
    showStatus(sessions[0], "종료되지 않은 이전 세션을 복구했습니다.");
  }
  activeSessionTimerId = window.setInterval(registerCurrentWindow, ACTIVE_SESSION_HEARTBEAT_MS);
  window.addEventListener("pagehide", () => persistUnfinishedSession(sessions[0]));
  window.addEventListener("pagehide", unregisterCurrentWindow);
  window.addEventListener("beforeunload", unregisterCurrentWindow);
}

function loadUnfinishedSession(sessionId) {
  try {
    const unfinishedSessions = JSON.parse(localStorage.getItem(UNFINISHED_SESSION_KEY) || "{}");
    const savedSession = unfinishedSessions[sessionId];

    if (
      !savedSession ||
      savedSession.state !== "running" ||
      !Number.isFinite(savedSession.startTime) ||
      !Array.isArray(savedSession.issues)
    ) {
      return null;
    }

    const shouldRestore = window.confirm(
      "종료되지 않은 이전 세션이 있습니다. 기록을 복구하시겠습니까?",
    );

    if (!shouldRestore) {
      removeUnfinishedSession(sessionId);
      return null;
    }

    return {
      state: "running",
      startTime: savedSession.startTime,
      issues: savedSession.issues,
      sessionTitle: typeof savedSession.sessionTitle === "string" ? savedSession.sessionTitle : "",
      currentDraft: isValidStoredDraft(savedSession.currentDraft) ? savedSession.currentDraft : null,
      draftNote: typeof savedSession.draftNote === "string" ? savedSession.draftNote : "",
    };
  } catch (error) {
    return null;
  }
}

function isValidStoredDraft(draft) {
  return (
    draft &&
    Number.isFinite(draft.timestampMs) &&
    CATEGORY_ORDER.includes(draft.parentCategory) &&
    typeof draft.subCategory === "string"
  );
}

function persistUnfinishedSession(session) {
  if (!session || session.state !== "running") {
    return;
  }

  const unfinishedSessions = loadUnfinishedSessions();
  unfinishedSessions[session.id] = {
    state: "running",
    startTime: session.startTime,
    issues: session.issues,
    sessionTitle: session.elements.sessionTitle?.value.trim() || "",
    currentDraft: session.currentDraft,
    draftNote: session.elements.noteInput?.value || "",
    updatedAt: Date.now(),
  };
  localStorage.setItem(UNFINISHED_SESSION_KEY, JSON.stringify(unfinishedSessions));
}

function loadUnfinishedSessions() {
  try {
    const savedSessions = JSON.parse(localStorage.getItem(UNFINISHED_SESSION_KEY) || "{}");
    return savedSessions && typeof savedSessions === "object" && !Array.isArray(savedSessions)
      ? savedSessions
      : {};
  } catch (error) {
    return {};
  }
}

function removeUnfinishedSession(sessionId) {
  const unfinishedSessions = loadUnfinishedSessions();
  delete unfinishedSessions[sessionId];
  localStorage.setItem(UNFINISHED_SESSION_KEY, JSON.stringify(unfinishedSessions));
}

function getSessionIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = Number(params.get("session"));

  return Number.isInteger(sessionId) && sessionId >= 1 ? sessionId : 1;
}

function hasSessionIdInUrl() {
  return new URLSearchParams(window.location.search).has("session");
}

function getWindowId() {
  const params = new URLSearchParams(window.location.search);
  const urlWindowId = params.get("window");

  if (urlWindowId) {
    sessionStorage.setItem("issue-recorder-window-id", urlWindowId);
    return urlWindowId;
  }

  const savedWindowId = sessionStorage.getItem("issue-recorder-window-id");

  if (savedWindowId) {
    return savedWindowId;
  }

  const nextWindowId = crypto.randomUUID();
  sessionStorage.setItem("issue-recorder-window-id", nextWindowId);

  return nextWindowId;
}

function loadStoredSession(sessionId) {
  try {
    const results = loadStoredResults();

    return {
      archivedResults: Array.isArray(results[sessionId - 1]) ? results[sessionId - 1] : [],
    };
  } catch (error) {
    return { archivedResults: [] };
  }
}

function persistSessions() {
  const results = loadStoredResults();

  sessions.forEach((session) => {
    results[session.id - 1] = session.archivedResults;
  });

  localStorage.setItem(SESSION_RESULT_KEY, JSON.stringify(results));
}

function loadStoredResults() {
  try {
    const savedResults = JSON.parse(localStorage.getItem(SESSION_RESULT_KEY) || "[]");

    return Array.isArray(savedResults) ? savedResults : [];
  } catch (error) {
    return [];
  }
}


function createSessionState(id, stored = {}) {
  return {
    id,
    state: stored.state === "running" ? "running" : "idle",
    startTime: Number.isFinite(stored.startTime) ? stored.startTime : null,
    stopTime: null,
    timerId: null,
    issues: Array.isArray(stored.issues) ? stored.issues : [],
    currentDraft: isValidStoredDraft(stored.currentDraft) ? stored.currentDraft : null,
    archivedResults: Array.isArray(stored.archivedResults) ? stored.archivedResults : [],
    sessionTitle: typeof stored.sessionTitle === "string" ? stored.sessionTitle : "",
    draftNote: typeof stored.draftNote === "string" ? stored.draftNote : "",
    elements: {},
  };
}

function addSession() {
  registerCurrentWindow();
  const nextSessionId = getNextSessionId();
  const nextWindowId = crypto.randomUUID();
  reserveSession(nextWindowId, nextSessionId);
  openSessionWindow(nextSessionId, nextWindowId);
  updateSessionToolbar();
}

function removeSession(targetId) {
  const index = sessions.findIndex((session) => session.id === targetId);

  if (index === -1) {
    return;
  }

  const [removedSession] = sessions.splice(index, 1);
  clearInterval(removedSession.timerId);
  sessions.forEach((session, sessionIndex) => {
    session.id = sessionIndex + 1;
  });

  persistSessions();
  renderSessionGrid();
  updateSessionToolbar();
}

function updateSessionToolbar() {
  addSessionButton.disabled = false;
  addSessionButton.textContent = "세션 추가";
}

function openSessionWindow(sessionId, nextWindowId) {
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set("session", String(sessionId));
  nextUrl.searchParams.set("window", nextWindowId);
  const width = Math.round(window.innerWidth || document.documentElement.clientWidth || 1100);
  const height = Math.round(window.innerHeight || document.documentElement.clientHeight || 820);

  window.open(nextUrl.href, `issue-recorder-session-${sessionId}-${nextWindowId}`, `width=${width},height=${height}`);
}

function resetActiveSessions() {
  localStorage.removeItem(ACTIVE_SESSION_KEY);
}

function registerCurrentWindow() {
  const activeSessions = readActiveSessions();
  activeSessions[windowId] = {
    sessionId: currentSessionId,
    updatedAt: Date.now(),
  };
  writeActiveSessions(activeSessions);
}

function reserveSession(nextWindowId, sessionId) {
  const activeSessions = readActiveSessions();
  activeSessions[nextWindowId] = {
    sessionId,
    updatedAt: Date.now(),
  };
  writeActiveSessions(activeSessions);
}

function unregisterCurrentWindow() {
  if (activeSessionTimerId) {
    clearInterval(activeSessionTimerId);
    activeSessionTimerId = null;
  }

  const activeSessions = readActiveSessions();
  delete activeSessions[windowId];
  writeActiveSessions(activeSessions);
}

function getNextSessionId() {
  const highestSessionId = Object.values(readActiveSessions()).reduce(
    (highestId, session) => Math.max(highestId, session.sessionId),
    1,
  );

  return highestSessionId + 1;
}

function readActiveSessions() {
  const now = Date.now();

  try {
    const savedSessions = JSON.parse(localStorage.getItem(ACTIVE_SESSION_KEY) || "{}");

    if (!savedSessions || typeof savedSessions !== "object" || Array.isArray(savedSessions)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(savedSessions).filter(([, session]) =>
        session &&
        Number.isInteger(session.sessionId) &&
        session.sessionId >= 1 &&
        Number.isFinite(session.updatedAt) &&
        now - session.updatedAt < ACTIVE_SESSION_TIMEOUT_MS,
      ),
    );
  } catch (error) {
    return {};
  }
}

function writeActiveSessions(activeSessions) {
  localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(activeSessions));
}

function renderSessionGrid() {
  sessionGrid.innerHTML = "";

  sessions.forEach((session) => {
    sessionGrid.append(createSessionElement(session));
  });

  sessions.forEach((session) => {
    initializeSessionDom(session);
    renderSession(session);
  });
}

function createSessionElement(session) {
  const wrapper = document.createElement("article");
  wrapper.className = "session-card";
  wrapper.dataset.sessionId = String(session.id);
  wrapper.innerHTML = `
    <div class="session-card-header">
	      <button data-role="remove" class="remove-session-button" type="button" aria-label="세션 제거" hidden>-</button>
      <div class="session-header-main">
        <div>
	          <p class="panel-label">세션 ${session.id}</p>
          <input data-role="session-title" class="session-title-input" type="text" placeholder="아동 이름과 회기를 입력하세요." />
	        </div>
	        <button id="addSessionButton" class="primary-button add-session-button" type="button">
	          세션 추가
	        </button>
	      </div>
    </div>
    <div class="session-card-body">
      <section class="session-section">
        <div class="live-layout">
          <div class="live-main">
            <div class="session-actions">
              <button data-role="start" class="primary-button" type="button">시작</button>
              <button data-role="log" class="ghost-button" type="button" disabled>기록</button>
              <button data-role="end" class="danger-button" type="button" disabled>종료</button>
              <button data-role="reset" class="ghost-button" type="button">초기화</button>
            </div>
            <div>
              <p class="panel-label">Stopwatch</p>
              <div data-role="timer" class="timer-display">00:00</div>
            </div>
            <p data-role="status" class="status-message">시작 버튼을 누르면 기록 세션이 시작됩니다.</p>
            <section data-role="issue-composer" class="issue-composer" hidden>
              <div class="composer-header">
                <div>
                  <p class="panel-label">새 이슈</p>
                  <h3 data-role="draft-label">[00:00] 이슈 기록</h3>
                </div>
                <button data-role="cancel-draft" class="ghost-button" type="button">닫기</button>
              </div>
              <div class="composer-grid">
                <div class="field-group">
                  <div data-role="parent-buttons" class="button-group"></div>
                </div>
                <div data-role="sub-category-group" class="field-group sub-category-group">
                  <div data-role="sub-buttons" class="button-group"></div>
                </div>
                <label class="field-group">
                  <span class="field-title">직접 기록</span>
                  <textarea
                    data-role="note-input"
                    maxlength="300"
                    placeholder="이슈 내용을 직접 입력하세요."
                  ></textarea>
                </label>
                <button data-role="save-issue" class="primary-button save-button" type="button">저장</button>
              </div>
            </section>
          </div>
          <div class="field-group list-block">
            <div class="result-header">
              <div>
                <h3>저장된 이슈</h3>
              </div>
            </div>
            <ul data-role="issue-list" class="issue-list"></ul>
            <p data-role="issue-empty" class="empty-state">
              아직 저장된 이슈가 없습니다. 진행 중 기록 버튼을 눌러 기록을 남기세요.
            </p>
          </div>
        </div>
      </section>

      <section class="session-section results-section">
        <div class="result-header">
          <div>
            <h3>저장된 결과</h3>
          </div>
          <button data-role="clear-results" class="danger-button" type="button">결과 초기화</button>
        </div>
        <p data-role="result-empty" class="empty-state">
          종료 버튼을 누르면 결과가 수업 단위로 여기에 저장됩니다.
        </p>
        <div data-role="result-history" class="result-history"></div>
      </section>
    </div>
  `;

  return wrapper;
}

function initializeSessionDom(session) {
  const root = sessionGrid.querySelector(`[data-session-id="${session.id}"]`);

  session.elements = {
    root,
	    removeButton: root.querySelector('[data-role="remove"]'),
    sessionTitle: root.querySelector('[data-role="session-title"]'),
    startButton: root.querySelector('[data-role="start"]'),
    logButton: root.querySelector('[data-role="log"]'),
    endButton: root.querySelector('[data-role="end"]'),
    resetButton: root.querySelector('[data-role="reset"]'),
    clearResultsButton: root.querySelector('[data-role="clear-results"]'),
    timerDisplay: root.querySelector('[data-role="timer"]'),
    statusMessage: root.querySelector('[data-role="status"]'),
    issueComposer: root.querySelector('[data-role="issue-composer"]'),
    draftLabel: root.querySelector('[data-role="draft-label"]'),
    parentButtons: root.querySelector('[data-role="parent-buttons"]'),
    subCategoryGroup: root.querySelector('[data-role="sub-category-group"]'),
    subButtons: root.querySelector('[data-role="sub-buttons"]'),
    noteInput: root.querySelector('[data-role="note-input"]'),
    saveIssueButton: root.querySelector('[data-role="save-issue"]'),
    cancelDraftButton: root.querySelector('[data-role="cancel-draft"]'),
	    issueList: root.querySelector('[data-role="issue-list"]'),
	    issueEmptyState: root.querySelector('[data-role="issue-empty"]'),
		    resultHistory: root.querySelector('[data-role="result-history"]'),
    resultEmptyState: root.querySelector('[data-role="result-empty"]'),
  };

  session.elements.removeButton.addEventListener("click", () => removeSession(session.id));
  session.elements.startButton.addEventListener("click", () => startSession(session));
  session.elements.logButton.addEventListener("click", () => openIssueComposer(session));
  session.elements.endButton.addEventListener("click", () => endSession(session));
  session.elements.resetButton.addEventListener("click", () => resetSession(session));
  session.elements.clearResultsButton.addEventListener("click", () => clearArchivedResults(session));
  session.elements.saveIssueButton.addEventListener("click", () => saveIssue(session));
  session.elements.cancelDraftButton.addEventListener("click", () => closeIssueComposer(session));
  session.elements.noteInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      saveIssue(session);
    }
  });
  session.elements.noteInput.addEventListener("input", () => persistUnfinishedSession(session));
  session.elements.sessionTitle.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      session.elements.sessionTitle.blur();
    }
  });
  session.elements.sessionTitle.addEventListener("input", () => persistUnfinishedSession(session));
  session.elements.sessionTitle.value = session.sessionTitle;
}

function renderSession(session) {
  updateControls(session);
  updateTimerDisplay(session);
  renderParentCategoryButtons(session);
  renderSubCategoryButtons(session);
  renderIssues(session);
  renderArchivedResults(session);
}

function startSession(session) {
  if (session.state !== "idle") {
    return;
  }

  session.state = "running";
  session.startTime = Date.now();
  session.stopTime = null;
  persistUnfinishedSession(session);
  closeIssueComposer(session, { keepMessage: true });
  startTimer(session);
  updateControls(session);
  showStatus(session, "기록 세션이 시작되었습니다. 종료 전까지 스톱워치는 멈추지 않습니다.");
}

function resetSession(session) {
  if (
    session.state === "running" &&
    session.issues.length > 0 &&
    !window.confirm("진행 중인 세션의 저장된 이슈를 모두 초기화하시겠습니까?")
  ) {
    return;
  }

  clearInterval(session.timerId);
  session.state = "idle";
  session.startTime = null;
  session.stopTime = null;
  session.issues = [];
  session.currentDraft = null;
  closeIssueComposer(session, { keepMessage: true });
  session.elements.sessionTitle.value = "";
  removeUnfinishedSession(session.id);
  renderIssues(session);
  updateControls(session);
  updateTimerDisplay(session);
  showStatus(session, "현재 수업 이슈 기록이 초기화되었습니다. 다시 시작 버튼을 누르면 새 세션이 시작됩니다.");
}

function startTimer(session) {
  clearInterval(session.timerId);
  updateTimerDisplay(session);
  session.timerId = window.setInterval(() => updateTimerDisplay(session), 200);
}

function updateTimerDisplay(session) {
  session.elements.timerDisplay.textContent = formatElapsed(getElapsedMilliseconds(session));
}

function getElapsedMilliseconds(session) {
  if (!session.startTime) {
    return 0;
  }

  if (session.state === "ended" && session.stopTime) {
    return session.stopTime - session.startTime;
  }

  return Date.now() - session.startTime;
}

function openIssueComposer(session) {
  if (session.state !== "running") {
    return;
  }

  const elapsedMs = getElapsedMilliseconds(session);
  session.currentDraft = {
    timestampMs: elapsedMs,
    parentCategory: CATEGORY_ORDER[0],
    subCategory: getDefaultSubCategory(CATEGORY_ORDER[0]),
  };

  session.elements.draftLabel.textContent = `[${formatElapsed(elapsedMs)}] 이슈 기록`;
  session.elements.noteInput.value = "";
  session.elements.issueComposer.hidden = false;
  renderParentCategoryButtons(session);
  renderSubCategoryButtons(session);
  showStatus(session, `[${formatElapsed(elapsedMs)}] 시점의 이슈를 작성 중입니다.`);
  session.elements.noteInput.focus();
  persistUnfinishedSession(session);
}

function restoreIssueComposer(session) {
  if (!session.currentDraft) {
    return;
  }

  session.elements.draftLabel.textContent = `[${formatElapsed(session.currentDraft.timestampMs)}] 이슈 기록`;
  session.elements.noteInput.value = session.draftNote;
  session.elements.issueComposer.hidden = false;
  renderParentCategoryButtons(session);
  renderSubCategoryButtons(session);
}

function closeIssueComposer(session, options = {}) {
  session.currentDraft = null;
  session.elements.issueComposer.hidden = true;
  session.elements.noteInput.value = "";
  renderParentCategoryButtons(session);
  renderSubCategoryButtons(session);
  persistUnfinishedSession(session);

  if (!options.keepMessage) {
    showStatus(session, "이슈 입력 창을 닫았습니다.");
  }
}

function saveIssue(session) {
  if (!session.currentDraft) {
    return;
  }

  const note = session.elements.noteInput.value.trim();
  session.issues.push({
    id: crypto.randomUUID(),
    timestampMs: session.currentDraft.timestampMs,
    timestampLabel: formatElapsed(session.currentDraft.timestampMs),
    parentCategory: session.currentDraft.parentCategory,
    subCategory: session.currentDraft.subCategory || "",
    note,
  });

  session.issues.sort((a, b) => a.timestampMs - b.timestampMs);
  persistUnfinishedSession(session);
  renderIssues(session);
  showStatus(
    session,
    `${session.currentDraft.parentCategory} / ${session.currentDraft.subCategory} 이슈가 [${formatElapsed(
      session.currentDraft.timestampMs,
    )}]에 저장되었습니다.${note ? " 메모도 함께 기록했습니다." : ""}`,
  );
  closeIssueComposer(session, { keepMessage: true });
}

function endSession(session) {
  if (session.state !== "running") {
    return;
  }

  session.state = "ended";
  session.stopTime = Date.now();
  clearInterval(session.timerId);
  updateTimerDisplay(session);
  closeIssueComposer(session, { keepMessage: true });
  archiveCurrentSession(session);
  removeUnfinishedSession(session.id);
  updateControls(session);
  renderArchivedResults(session);
  showStatus(session, "세션이 종료되었습니다. 결과가 아래에 저장되었습니다.");
}

function archiveCurrentSession(session) {
  session.archivedResults.push({
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    durationLabel: formatElapsed(getElapsedMilliseconds(session)),
    lines: buildResultLines(session.issues),
    sessionTitle: session.elements.sessionTitle.value.trim(),
  });

  persistSessions();
}

function clearArchivedResults(session) {
  session.archivedResults = [];
  persistSessions();
  renderArchivedResults(session);
  showStatus(session, "저장된 종료 결과를 모두 삭제했습니다.");
}

function updateControls(session) {
  const isRunning = session.state === "running";
  const isEnded = session.state === "ended";

  session.elements.startButton.disabled = isRunning || isEnded;
  session.elements.logButton.disabled = !isRunning;
  session.elements.endButton.disabled = !isRunning;
}

function renderParentCategoryButtons(session) {
  session.elements.parentButtons.innerHTML = "";

  CATEGORY_ORDER.forEach((category) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `filter-button${session.currentDraft?.parentCategory === category ? " is-active" : ""}`;
    button.textContent = category;
    button.disabled = !session.currentDraft;
    button.addEventListener("click", () => selectParentCategory(session, category));
    session.elements.parentButtons.append(button);
  });
}

function renderSubCategoryButtons(session) {
  session.elements.subButtons.innerHTML = "";

  const selectedParent = session.currentDraft?.parentCategory;
  const subCategories = selectedParent ? CATEGORY_MAP[selectedParent] : [];
  session.elements.subCategoryGroup.hidden = !selectedParent || subCategories.length === 0;

  if (!selectedParent) {
    const hint = document.createElement("p");
    hint.className = "button-hint";
    hint.textContent = "기록 버튼을 누르면 선택지를 고를 수 있습니다.";
    session.elements.subButtons.append(hint);
    return;
  }

  subCategories.forEach((subCategory) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `filter-button${session.currentDraft?.subCategory === subCategory ? " is-active" : ""}`;
    button.textContent = subCategory;
    button.addEventListener("click", () => selectSubCategory(session, subCategory));
    session.elements.subButtons.append(button);
  });
}

function selectParentCategory(session, category) {
  if (!session.currentDraft) {
    return;
  }

  session.currentDraft.parentCategory = category;
  session.currentDraft.subCategory = getDefaultSubCategory(category);
  renderParentCategoryButtons(session);
  renderSubCategoryButtons(session);
  persistUnfinishedSession(session);
}

function selectSubCategory(session, subCategory) {
  if (!session.currentDraft) {
    return;
  }

  session.currentDraft.subCategory = subCategory;
  renderSubCategoryButtons(session);
  persistUnfinishedSession(session);
}

function renderIssues(session) {
  session.elements.issueList.innerHTML = "";
  session.elements.issueEmptyState.hidden = session.issues.length > 0;

  session.issues.forEach((issue) => {
    const item = document.createElement("li");
    item.className = "issue-item";

    const meta = document.createElement("div");
    meta.className = "issue-meta";
    meta.textContent = formatIssueCategory(issue);

    const title = document.createElement("strong");
    title.className = "issue-title";
    title.textContent = issue.note
      ? `[${issue.timestampLabel}] ${issue.note}`
      : `[${issue.timestampLabel}] 메모 없음`;

    item.addEventListener("dblclick", () => {
      if (item.querySelector(".issue-edit-input")) return;

      const input = document.createElement("input");
      input.type = "text";
      input.className = "issue-edit-input";
      input.value = `[${issue.timestampLabel}] ${issue.note}`;
      item.replaceChild(input, title);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);

      let done = false;

      const commit = () => {
        if (done) return;
        done = true;
        const val = input.value.trim();
        const match = val.match(/^\[(\d{2}):([0-5]\d)\]\s*([\s\S]*)/);
        if (match) {
          const minutes = parseInt(match[1], 10);
          const seconds = parseInt(match[2], 10);
          issue.timestampMs = (minutes * 60 + seconds) * 1000;
          issue.timestampLabel = `${match[1]}:${match[2]}`;
          issue.note = match[3].trim();
          session.issues.sort((a, b) => a.timestampMs - b.timestampMs);
          persistUnfinishedSession(session);
          if (session.state === "ended" && session.archivedResults.length > 0) {
            const last = session.archivedResults[session.archivedResults.length - 1];
            last.lines = buildResultLines(session.issues);
            persistSessions();
            renderArchivedResults(session);
          }
        } else {
          showStatus(session, "시간은 [분:초] 형식으로 입력하고 초는 00부터 59까지만 사용할 수 있습니다.");
        }
        renderIssues(session);
      };

      const cancel = () => {
        if (done) return;
        done = true;
        renderIssues(session);
      };

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
      });

      input.addEventListener("blur", commit);
    });

    item.append(meta, title);
    session.elements.issueList.append(item);
  });
}

function renderArchivedResults(session) {
  session.elements.resultHistory.innerHTML = "";
  session.elements.resultEmptyState.hidden = session.archivedResults.length > 0;

  let untitledCount = 0;
  session.archivedResults.forEach((result) => {
    const card = document.createElement("article");
    card.className = "result-card";

    const header = document.createElement("div");
    header.className = "result-card-header";

    const titleRow = document.createElement("div");
    titleRow.className = "result-title-row";

    const title = document.createElement("h3");
    title.textContent = result.sessionTitle || `수업 ${++untitledCount}`;

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "ghost-button copy-result-button";
    copyButton.textContent = "복사";
    copyButton.addEventListener("click", () => {
      const text = result.lines.length > 0 ? result.lines.join("\n") : "저장된 이슈가 없습니다.";
      navigator.clipboard.writeText(text).then(() => {
        copyButton.textContent = "복사됨!";
        setTimeout(() => { copyButton.textContent = "복사"; }, 1500);
      });
    });

    const meta = document.createElement("p");
    meta.className = "result-meta";
    meta.textContent = `${formatSavedAt(result.savedAt)} 종료 · 총 ${result.durationLabel}`;

    const output = document.createElement("pre");
    output.className = "result-output";
    if (result.lines.length > 0) {
      output.innerHTML = result.lines.map((line) =>
        CATEGORY_ORDER.includes(line)
          ? `<strong>${escapeHtml(line)}</strong>`
          : escapeHtml(line)
      ).join("\n");
    } else {
      output.textContent = "저장된 이슈가 없습니다.";
    }

    titleRow.append(title, copyButton);
    header.append(titleRow, meta);
    card.append(header, output);
    session.elements.resultHistory.append(card);
  });
}

function buildResultLines(issues) {
  const lines = [];

  CATEGORY_ORDER.forEach((parentCategory) => {
    const categoryIssues = issues
      .filter((issue) => issue.parentCategory === parentCategory)
      .sort((a, b) => a.timestampMs - b.timestampMs);

    if (categoryIssues.length === 0) return;

    lines.push(parentCategory);
    lines.push("");

    const predefinedSubs = CATEGORY_MAP[parentCategory] || [];
    const subGroups = {};
    categoryIssues.forEach((issue) => {
      const sub = issue.subCategory || "";
      if (!subGroups[sub]) subGroups[sub] = [];
      subGroups[sub].push(issue);
    });

    const subOrder = [...predefinedSubs, ""].filter((sub) => subGroups[sub]);
    subOrder.forEach((sub, subIdx) => {
      if (sub) {
        lines.push(sub);
        subGroups[sub].forEach((issue) => {
          lines.push(`[${issue.timestampLabel}]${issue.note ? ` ${issue.note}` : ""}`);
        });
      } else {
        subGroups[""].forEach((issue) => {
          lines.push(`[${issue.timestampLabel}]${issue.note ? ` ${issue.note}` : ""}`);
        });
      }
      if (subIdx < subOrder.length - 1) lines.push("");
    });

    lines.push("");
  });

  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function getDefaultSubCategory(category) {
  return CATEGORY_MAP[category]?.[0] || "";
}

function formatIssueCategory(issue) {
  return issue.subCategory && issue.subCategory !== issue.parentCategory
    ? `${issue.parentCategory} / ${issue.subCategory}`
    : issue.parentCategory;
}

function formatIssueDetail(issue) {
  return issue.subCategory && issue.subCategory !== issue.parentCategory ? issue.subCategory : "";
}

function formatResultLine(parentCategory, issue) {
  const details = [formatIssueDetail(issue), issue.note].filter(Boolean).join(" ");

  return `${parentCategory} - [${issue.timestampLabel}]${details ? ` ${details}` : ""}`;
}

function formatElapsed(elapsedMs) {
  const totalSeconds = Math.floor(elapsedMs / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function formatSavedAt(dateTimeString) {
  const date = new Date(dateTimeString);

  if (Number.isNaN(date.getTime())) {
    return "시간 정보 없음";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function showStatus(session, message) {
  session.elements.statusMessage.textContent = message;
}
