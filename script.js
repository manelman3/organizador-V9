// Organizador Pessoal v8 — Rotinas, Tarefas (com repetição unificada e múltiplas datas), Projetos com Subpastas e Atividades integrados ao Dia a dia
const STORAGE_KEY = 'organizador_pessoal_v1';

const defaultState = {
  theme: 'dark',
  shortcutName: 'Criar Alarme',
  selectedDate: getTodayISO(),
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(),
  activeTab: 'diario',
  routinesSubTab: 'routines',
  tasks: [],
  routines: [],
  projects: [],
  notes: [],
  workouts: [],
  finances: [],
  specialDates: [],
  recipeFolders: [],
  writingRoot: { folders: [], docs: [] },
  historySnapshots: {},
  monthlyAlarmsTriggered: {}
};

let projView = { mode: 'home', projectId: null };
let recView = { mode: 'home', folderId: null, recipeId: null };
let escView = { mode: 'folder', path: [], docId: null };
let autoSaveTimer = null;

let state = loadState();

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getCycleKey(item, dateISO = getTodayISO()) {
  if (item && item.repeatType === 'yearly') return `${item.id}_${dateISO.slice(0, 4)}`;
  return `${item.id}_${dateISO.slice(0, 7)}`;
}

function formatDateBR(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDayMonthBR(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function countStats(text) {
  const s = String(text || '');
  const words = s.trim() ? s.trim().split(/\s+/).length : 0;
  return `${s.length.toLocaleString('pt-BR')} caracteres • ${words.toLocaleString('pt-BR')} palavra${words === 1 ? '' : 's'}`;
}

function migrateProject(p) {
  return {
    id: p.id || uid('proj'),
    title: p.title || 'Projeto',
    description: p.description || p.notes || '',
    startDate: p.startDate || getTodayISO(),
    endDate: p.endDate || p.startDate || getTodayISO(),
    status: p.status || 'active',
    color: p.color || '#3b82f6',
    subfolders: Array.isArray(p.subfolders)
      ? p.subfolders.map(s => ({
          id: s.id || uid('sub'),
          title: s.title || 'Subpasta',
          description: s.description || '',
          startDate: s.startDate || '',
          endDate: s.endDate || '',
          activities: Array.isArray(s.activities)
            ? s.activities.map(a => ({
                id: a.id || uid('act'),
                title: a.title || 'Atividade',
                description: a.description || '',
                dates: Array.isArray(a.dates) ? [...new Set(a.dates.filter(Boolean))].sort() : [],
                completedDates: Array.isArray(a.completedDates) ? a.completedDates : []
              }))
            : []
        }))
      : [],
    updatedAt: p.updatedAt || Date.now()
  };
}

function migrateTask(t) {
  const repeatEnabled = typeof t.repeatEnabled === 'boolean'
    ? t.repeatEnabled
    : !!(t.repeatType && t.repeatType !== 'none');
  return {
    ...t,
    description: t.description || '',
    repeatEnabled,
    repeatType: t.repeatType || (repeatEnabled ? 'daily' : 'none'),
    weekdays: Array.isArray(t.weekdays) ? t.weekdays : [],
    customDates: Array.isArray(t.customDates) ? [...new Set(t.customDates.filter(Boolean))].sort() : [],
    completedDates: Array.isArray(t.completedDates) ? t.completedDates : [],
    paused: !!t.paused
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    const activeTab = parsed.activeTab === 'metas' ? 'projetos' : (parsed.activeTab || 'diario');
    return {
      ...structuredClone(defaultState),
      ...parsed,
      activeTab,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.map(migrateTask) : [],
      routines: Array.isArray(parsed.routines) ? parsed.routines : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects.map(migrateProject) : [],
      recipeFolders: Array.isArray(parsed.recipeFolders) ? parsed.recipeFolders : [],
      writingRoot: (parsed.writingRoot && typeof parsed.writingRoot === 'object')
        ? {
            folders: Array.isArray(parsed.writingRoot.folders) ? parsed.writingRoot.folders : [],
            docs: Array.isArray(parsed.writingRoot.docs) ? parsed.writingRoot.docs : []
          }
        : { folders: [], docs: [] },
      historySnapshots: parsed.historySnapshots || {},
      monthlyAlarmsTriggered: parsed.monthlyAlarmsTriggered || {}
    };
  } catch (e) {
    console.error('Erro ao carregar dados:', e);
    return structuredClone(defaultState);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.getElementById('metaThemeColor');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#1e2229' : theme === 'gray' ? '#323236' : '#2563eb');
  }
  document.querySelectorAll('[data-set-theme]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.setTheme === theme);
  });
  saveState();
}

/* ==========================================================================
   MOTOR UNIFICADO DE REPETIÇÃO (Rotinas + Tarefas + Repetir por data)
   ========================================================================== */
function doesScheduleApplyToDate(item, dateISO) {
  if (!item || !dateISO) return false;

  // Tarefa sem repetição ativada -> verifica apenas a data única
  if (item.repeatEnabled === false || item.repeatType === 'none') {
    return item.date === dateISO;
  }

  // Modalidade: Repetir por data (múltiplas datas específicas)
  if (item.repeatType === 'dates') {
    return Array.isArray(item.customDates) && item.customDates.includes(dateISO);
  }

  if (item.startDate && dateISO < item.startDate) return false;
  if (item.endDate && dateISO > item.endDate) return false;

  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = dt.getDay();

  if (item.repeatType === 'daily') return true;
  if (item.repeatType === 'monthly') {
    const refDay = item.startDate ? Number(item.startDate.split('-')[2]) : 1;
    return d === refDay;
  }
  if (item.repeatType === 'yearly') {
    if (!item.startDate) return false;
    const [, refMonth, refDay] = item.startDate.split('-').map(Number);
    return m === refMonth && d === refDay;
  }
  return (item.weekdays || []).includes(weekday);
}

function isProjectActiveOnDate(proj, dateISO) {
  if (!proj || !proj.startDate) return false;
  if (dateISO < proj.startDate) return false;
  if (proj.endDate && dateISO <= proj.endDate) return true;
  // Se passou da data limite e não foi concluído manualmente, continua aparecendo como atrasado
  if (proj.endDate && dateISO > proj.endDate && proj.status !== 'done') return true;
  return false;
}

function isProjectLateOnDate(proj, dateISO = getTodayISO()) {
  return !!(proj.endDate && dateISO > proj.endDate && proj.status !== 'done');
}

function isItemCompletedOnDate(item, dateISO) {
  if (Array.isArray(item.completedDates)) return item.completedDates.includes(dateISO);
  return !!item.completed;
}

function getTimeWindowStatus(startTime, endTime, isCompleted, isPaused) {
  if (isPaused) return { label: 'Pausada', css: 'pill-status-paused' };
  if (isCompleted) return { label: 'Concluída', css: 'pill-status-done' };
  if (!startTime && !endTime) return null;

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const parseMin = (t) => {
    if (!t) return null;
    const [hh, mm] = t.split(':').map(Number);
    return hh * 60 + mm;
  };
  const startMin = parseMin(startTime);
  const endMin = parseMin(endTime);

  if (startMin !== null && nowMinutes < startMin) return { label: 'Preparação', css: 'pill-status-prep' };
  if (endMin !== null && nowMinutes > endMin) return { label: 'Encerrado', css: 'pill-status-ended' };
  if ((startMin !== null && nowMinutes >= startMin) || (endMin !== null && nowMinutes <= endMin)) {
    return { label: 'Em andamento', css: 'pill-status-active' };
  }
  return null;
}

function getDayProjectActivities(proj, dateISO) {
  const result = [];
  (proj.subfolders || []).forEach(sub => {
    (sub.activities || []).forEach(act => {
      if (Array.isArray(act.dates) && act.dates.includes(dateISO)) {
        result.push({ project: proj, subfolder: sub, activity: act });
      }
    });
  });
  return result;
}

function updateDaySnapshot(dateISO) {
  const today = getTodayISO();
  const existing = state.historySnapshots[dateISO];
  if (dateISO < today && existing && existing.is100) return;

  const dayTasks = state.tasks.filter(t => !t.paused && doesScheduleApplyToDate(t, dateISO));
  const dayRoutines = state.routines.filter(r => !r.paused && doesScheduleApplyToDate(r, dateISO));
  let total = dayTasks.length + dayRoutines.length;
  let done = dayTasks.filter(t => isItemCompletedOnDate(t, dateISO)).length +
             dayRoutines.filter(r => isItemCompletedOnDate(r, dateISO)).length;

  state.projects.forEach(p => {
    const acts = getDayProjectActivities(p, dateISO);
    total += acts.length;
    done += acts.filter(x => isItemCompletedOnDate(x.activity, dateISO)).length;
  });

  state.historySnapshots[dateISO] = { total, done, is100: total > 0 && done === total };
}

function triggerIOSAlarm(item, dateISO = state.selectedDate) {
  if (!item.alarmTime) return;
  const shortcut = (state.shortcutName || 'Criar Alarme').trim();
  const payload = `${item.alarmTime}|${item.title}`;
  state.monthlyAlarmsTriggered[getCycleKey(item, dateISO)] = true;
  saveState();
  renderAll();
  window.location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(shortcut)}&input=text&text=${encodeURIComponent(payload)}`;
}

/* ==========================================================================
   PAINEL DE ALARMES E CALENDÁRIO
   ========================================================================== */
function renderAlarmInfoPanel() {
  const panel = document.getElementById('alarm-info-panel');
  const listEl = document.getElementById('alarm-info-list');
  const countEl = document.getElementById('alarm-info-count');
  if (state.activeTab !== 'diario' && state.activeTab !== 'rotinas') {
    panel.classList.add('hidden');
    return;
  }

  const pendingAlarms = [];
  const checkItem = (item) => {
    if (item.paused || !item.alarmTime) return;
    if (!doesScheduleApplyToDate(item, state.selectedDate)) return;
    if (!isItemCompletedOnDate(item, state.selectedDate) && !state.monthlyAlarmsTriggered[getCycleKey(item, state.selectedDate)]) {
      pendingAlarms.push({ title: item.title, alarmTime: item.alarmTime, item });
    }
  };
  state.routines.forEach(checkItem);
  state.tasks.forEach(checkItem);

  if (pendingAlarms.length === 0) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  countEl.textContent = pendingAlarms.length;
  listEl.innerHTML = '';
  pendingAlarms.forEach(entry => {
    const row = document.createElement('div');
    row.className = 'info-banner-item';
    row.innerHTML = `
      <div class="info-banner-item-meta">
        <strong>${escapeHtml(entry.title)}</strong>
        <span class="pill">Alarme ${entry.alarmTime}</span>
      </div>
      <button type="button" class="btn-alarm">Ativar ${entry.alarmTime}</button>
    `;
    row.querySelector('button').addEventListener('click', () => triggerIOSAlarm(entry.item, state.selectedDate));
    listEl.appendChild(row);
  });
}

const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function renderCalendar() {
  const calWrapper = document.getElementById('calendar-wrapper');
  if (state.activeTab !== 'diario' && state.activeTab !== 'rotinas') {
    calWrapper.classList.add('hidden');
    return;
  }
  calWrapper.classList.remove('hidden');
  document.getElementById('cal-month-label').textContent = `${MONTH_NAMES[state.calMonth]} ${state.calYear}`;
  const grid = document.getElementById('cal-grid');
  grid.innerHTML = '';

  const firstDay = new Date(state.calYear, state.calMonth, 1).getDay();
  const daysInMonth = new Date(state.calYear, state.calMonth + 1, 0).getDate();
  const todayISO = getTodayISO();

  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement('div');
    empty.className = 'cal-day empty';
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateISO = `${state.calYear}-${String(state.calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cal-day';
    if (dateISO === state.selectedDate) btn.classList.add('selected');

    const dayTasks = state.tasks.filter(t => !t.paused && doesScheduleApplyToDate(t, dateISO));
    const dayRoutines = state.routines.filter(r => !r.paused && doesScheduleApplyToDate(r, dateISO));
    let projActTotal = 0;
    let projActDone = 0;
    let hasActiveProj = false;
    state.projects.forEach(p => {
      if (isProjectActiveOnDate(p, dateISO)) hasActiveProj = true;
      const acts = getDayProjectActivities(p, dateISO);
      projActTotal += acts.length;
      projActDone += acts.filter(x => isItemCompletedOnDate(x.activity, dateISO)).length;
    });

    const activeCount = dayTasks.length + dayRoutines.length + projActTotal;
    const snap = state.historySnapshots[dateISO];
    let is100 = false;
    if (dateISO < todayISO && snap && snap.is100) is100 = true;
    else if (activeCount > 0) {
      const doneCount = dayTasks.filter(t => isItemCompletedOnDate(t, dateISO)).length +
                        dayRoutines.filter(r => isItemCompletedOnDate(r, dateISO)).length +
                        projActDone;
      is100 = doneCount === activeCount;
    }

    if (is100) btn.classList.add('status-done');
    else if (activeCount > 0) btn.classList.add(dateISO < todayISO ? 'status-late' : 'status-pending');

    const specials = state.specialDates.filter(s => s.date === dateISO);
    const dotsArr = specials.map(s => `<i class="dot ${s.type === 'holiday' ? 'dot-holiday' : 'dot-special'}"></i>`);
    if (hasActiveProj) dotsArr.push('<i class="dot dot-project"></i>');

    btn.innerHTML = `
      <span>${d}</span>
      ${activeCount > 0 ? `<span class="day-badge">${activeCount}</span>` : ''}
      ${dotsArr.length ? `<div class="day-dots">${dotsArr.join('')}</div>` : ''}
    `;
    btn.addEventListener('click', () => {
      state.selectedDate = dateISO;
      saveState();
      renderAll();
    });
    grid.appendChild(btn);
  }
}

/* ==========================================================================
   CARTÕES DE ROTINA E TAREFA
   ========================================================================== */
function moveItem(listName, id, direction) {
  const arr = state[listName];
  const idx = arr.findIndex(x => x.id === id);
  if (idx === -1) return;
  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= arr.length) return;
  [arr[idx], arr[targetIdx]] = [arr[targetIdx], arr[idx]];
  saveState();
  renderAll();
}

function duplicateItem(listName, id) {
  const arr = state[listName];
  const orig = arr.find(x => x.id === id);
  if (!orig) return;
  const copy = structuredClone(orig);
  copy.id = uid('id');
  copy.title = orig.title + ' (Cópia)';
  copy.completedDates = [];
  copy.updatedAt = Date.now();
  arr.unshift(copy);
  saveState();
  renderAll();
}

function deleteItem(listName, id) {
  state[listName] = state[listName].filter(x => x.id !== id);
  updateDaySnapshot(state.selectedDate);
  saveState();
  renderAll();
}

function toggleCompletion(listName, id, dateISO = state.selectedDate) {
  const item = state[listName].find(x => x.id === id);
  if (!item) return;
  if (!Array.isArray(item.completedDates)) item.completedDates = [];
  if (item.completedDates.includes(dateISO)) {
    item.completedDates = item.completedDates.filter(d => d !== dateISO);
  } else {
    item.completedDates.push(dateISO);
  }
  updateDaySnapshot(dateISO);
  saveState();
  renderAll();
}

function populateCategoryFilters() {
  const fillSelect = (id, cats) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML = '<option value="">Todas categorias</option>' + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    sel.value = current;
  };
  fillSelect('filter-task-category', [...new Set(state.tasks.map(t => t.category).filter(Boolean))]);
  fillSelect('filter-routine-category', [...new Set(state.routines.map(r => r.category).filter(Boolean))]);
}

function buildCardElement(item, listName, index, totalCount, isDailyView = false) {
  const dateISO = state.selectedDate;
  const todayISO = getTodayISO();
  const isDone = isItemCompletedOnDate(item, dateISO);
  const isPaused = !!item.paused;
  const timeStatus = getTimeWindowStatus(item.startTime, item.endTime, isDone, isPaused);

  const card = document.createElement('article');
  card.className = 'item-card';
  if (isPaused) card.classList.add('is-paused');
  if (isDone) card.classList.add('is-done');
  card.style.borderLeftColor = item.color || '#3b82f6';

  const pills = [];
  if (timeStatus) pills.push(`<span class="pill ${timeStatus.css}">${timeStatus.label}</span>`);
  if (!isDone && !isPaused && isDailyView && dateISO < todayISO) {
    pills.push('<span class="pill pill-late">Pendente</span>');
  }

  if (item.repeatType === 'dates' && item.repeatEnabled !== false) {
    pills.push(`<span class="pill">${(item.customDates || []).length} data(s)</span>`);
  } else if (item.repeatType === 'yearly' && item.repeatEnabled !== false) {
    pills.push(`<span class="pill">Todo ano${item.startDate ? ` (${formatDayMonthBR(item.startDate)})` : ''}</span>`);
  } else if (item.repeatType === 'monthly' && item.repeatEnabled !== false) {
    pills.push('<span class="pill">Todo mês</span>');
  } else if (item.repeatType === 'daily' && item.repeatEnabled !== false) {
    pills.push('<span class="pill">Todos os dias</span>');
  } else if (item.repeatType === 'weekly' && item.repeatEnabled !== false && item.weekdays?.length) {
    const names = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    pills.push(`<span class="pill">${item.weekdays.map(d => names[d]).join(', ')}</span>`);
  } else if (item.date) {
    pills.push(`<span class="pill">${formatDateBR(item.date)}</span>`);
  }

  if (item.startTime && item.endTime) pills.push(`<span class="pill">${item.startTime} às ${item.endTime}</span>`);
  else if (item.startTime) pills.push(`<span class="pill">Início ${item.startTime}</span>`);
  else if (item.endTime) pills.push(`<span class="pill">Fim ${item.endTime}</span>`);
  if (item.alarmTime) pills.push(`<span class="pill">Alarme ${item.alarmTime}</span>`);
  if (item.category) pills.push(`<span class="pill">${escapeHtml(item.category)}</span>`);

  // Chips de datas específicas no modo catálogo de tarefas
  let datesChipsHtml = '';
  if (!isDailyView && item.repeatType === 'dates' && (item.customDates || []).length > 0) {
    datesChipsHtml = `<div class="date-chip-row">${item.customDates.map(dt => {
      const doneOnDt = isItemCompletedOnDate(item, dt);
      const lateOnDt = !doneOnDt && dt < todayISO;
      return `<button type="button" class="date-toggle-chip ${doneOnDt ? 'is-done' : lateOnDt ? 'is-late' : ''}" data-toggle-date="${dt}" title="Marcar/desmarcar ${formatDateBR(dt)}">${doneOnDt ? '✓ ' : ''}${formatDateBR(dt)}</button>`;
    }).join('')}</div>`;
  }

  const alarmTriggered = !!state.monthlyAlarmsTriggered[getCycleKey(item, dateISO)];

  card.innerHTML = `
    <div class="card-top-row">
      <div class="card-title-group">
        <label class="switch" title="Marcar como concluída nesta data">
          <input type="checkbox" ${isDone ? 'checked' : ''} />
          <span class="slider"></span>
        </label>
        <span class="item-title-text">${escapeHtml(item.title)}</span>
      </div>
    </div>
    ${item.description ? `<p class="card-desc-text">${escapeHtml(item.description)}</p>` : ''}
    <div class="card-pills-row">${pills.join('')}</div>
    ${datesChipsHtml}
    <div class="card-actions-row">
      <div class="alarm-btn-group">
        ${item.alarmTime ? `<button type="button" class="btn-alarm ${alarmTriggered ? 'alarm-sent' : ''}" data-action="alarm">${alarmTriggered ? 'Alarme ativado' : 'Alarme'} ${item.alarmTime}</button>` : ''}
      </div>
      <div class="icon-actions">
        ${!isDailyView ? `<button type="button" class="btn-icon" data-action="up" title="Subir" ${index === 0 ? 'disabled' : ''}>&uarr;</button>
        <button type="button" class="btn-icon" data-action="down" title="Descer" ${index === totalCount - 1 ? 'disabled' : ''}>&darr;</button>
        <button type="button" class="btn-icon" data-action="duplicate" title="Duplicar">&#10697;</button>` : ''}
        <button type="button" class="btn-icon" data-action="edit" title="Editar">&#9998;</button>
        <button type="button" class="btn-icon btn-danger" data-action="delete" title="Excluir">&#128465;</button>
      </div>
    </div>
  `;

  card.querySelector('input[type="checkbox"]').addEventListener('change', () => toggleCompletion(listName, item.id, dateISO));
  card.querySelectorAll('[data-toggle-date]').forEach(btn => {
    btn.addEventListener('click', () => toggleCompletion(listName, item.id, btn.dataset.toggleDate));
  });
  const alarmBtn = card.querySelector('[data-action="alarm"]');
  if (alarmBtn) alarmBtn.addEventListener('click', () => triggerIOSAlarm(item, dateISO));
  const upBtn = card.querySelector('[data-action="up"]');
  if (upBtn) upBtn.addEventListener('click', () => moveItem(listName, item.id, -1));
  const downBtn = card.querySelector('[data-action="down"]');
  if (downBtn) downBtn.addEventListener('click', () => moveItem(listName, item.id, 1));
  const dupBtn = card.querySelector('[data-action="duplicate"]');
  if (dupBtn) dupBtn.addEventListener('click', () => duplicateItem(listName, item.id));
  card.querySelector('[data-action="edit"]').addEventListener('click', () => openItemModal(listName === 'routines' ? 'routine' : 'task', item));
  card.querySelector('[data-action="delete"]').addEventListener('click', () => {
    if (confirm(`Excluir "${item.title}"?`)) deleteItem(listName, item.id);
  });
  return card;
}

/* ==========================================================================
   ACOMPANHAMENTO DIÁRIO (DIA A DIA)
   ========================================================================== */
function renderDailyView() {
  const dateISO = state.selectedDate;
  const todayISO = getTodayISO();
  document.getElementById('selected-date-display').textContent = formatDateBR(dateISO);

  // 1. Rotinas do dia
  const dayRoutines = state.routines.filter(r => !r.paused && doesScheduleApplyToDate(r, dateISO));
  document.getElementById('daily-routines-count').textContent = dayRoutines.length;
  const rCont = document.getElementById('daily-routines-list');
  rCont.innerHTML = '';
  if (dayRoutines.length === 0) {
    rCont.innerHTML = '<div class="empty-state">Nenhuma rotina programada para esta data.</div>';
  } else {
    dayRoutines.forEach((r, idx) => rCont.appendChild(buildCardElement(r, 'routines', idx, dayRoutines.length, true)));
  }

  // 2. Tarefas do dia
  const dayTasks = state.tasks.filter(t => !t.paused && doesScheduleApplyToDate(t, dateISO));
  document.getElementById('daily-tasks-count').textContent = dayTasks.length;
  const tCont = document.getElementById('daily-tasks-list');
  tCont.innerHTML = '';
  if (dayTasks.length === 0) {
    tCont.innerHTML = '<div class="empty-state">Nenhuma tarefa programada para esta data.</div>';
  } else {
    dayTasks.forEach((t, idx) => tCont.appendChild(buildCardElement(t, 'tasks', idx, dayTasks.length, true)));
  }

  // 3. Projetos vigentes e atividades da data
  const pCont = document.getElementById('daily-projects-list');
  pCont.innerHTML = '';
  const relevantProjects = state.projects.filter(p => {
    return isProjectActiveOnDate(p, dateISO) || getDayProjectActivities(p, dateISO).length > 0;
  });
  document.getElementById('daily-projects-count').textContent = relevantProjects.length;

  if (relevantProjects.length === 0) {
    pCont.innerHTML = '<div class="empty-state">Nenhum projeto ativo nesta data.</div>';
    return;
  }

  relevantProjects.forEach(p => {
    const isLate = isProjectLateOnDate(p, todayISO);
    const statusLabel = p.status === 'done'
      ? 'Concluído'
      : p.status === 'paused'
        ? 'Pausado'
        : isLate
          ? 'Atrasado'
          : 'Em andamento';
    const statusCls = p.status === 'done'
      ? 'pill-status-done'
      : p.status === 'paused'
        ? 'pill-status-paused'
        : isLate
          ? 'pill-late'
          : 'pill-status-active';

    const acts = getDayProjectActivities(p, dateISO);
    const card = document.createElement('article');
    card.className = 'project-daily-card';
    card.style.borderLeftColor = p.color || '#3b82f6';

    card.innerHTML = `
      <div class="project-daily-head">
        <div>
          <strong class="item-title-text">${escapeHtml(p.title)}</strong>
          <div class="card-pills-row" style="margin-top:4px">
            <span class="pill ${statusCls}">${statusLabel}</span>
            <span class="pill">${formatDateBR(p.startDate)} até ${formatDateBR(p.endDate)}</span>
          </div>
        </div>
        <button type="button" class="btn-secondary btn-sm" data-open-proj="${p.id}">Abrir projeto</button>
      </div>
      <div class="project-daily-activities" data-proj-acts></div>
    `;

    card.querySelector('[data-open-proj]').addEventListener('click', () => {
      state.activeTab = 'projetos';
      projView = { mode: 'detail', projectId: p.id };
      switchMainTab('projetos');
    });

    const actsWrap = card.querySelector('[data-proj-acts]');
    if (acts.length === 0) {
      actsWrap.innerHTML = '<span class="help-text">Nenhuma atividade específica programada para esta data.</span>';
    } else {
      acts.forEach(({ subfolder, activity }) => {
        const done = isItemCompletedOnDate(activity, dateISO);
        const row = document.createElement('div');
        row.className = 'project-act-row';
        row.innerHTML = `
          <div class="project-act-info">
            <span class="project-act-caption">${escapeHtml(subfolder.title)}</span>
            <span class="project-act-title ${done ? 'is-done' : ''}">${escapeHtml(activity.title)}</span>
            ${activity.description ? `<span class="help-text">${escapeHtml(activity.description)}</span>` : ''}
          </div>
          <label class="switch" title="Concluir atividade nesta data">
            <input type="checkbox" ${done ? 'checked' : ''} />
            <span class="slider"></span>
          </label>
        `;
        row.querySelector('input').addEventListener('change', () => {
          if (!Array.isArray(activity.completedDates)) activity.completedDates = [];
          if (activity.completedDates.includes(dateISO)) {
            activity.completedDates = activity.completedDates.filter(d => d !== dateISO);
          } else {
            activity.completedDates.push(dateISO);
          }
          updateDaySnapshot(dateISO);
          saveState();
          renderAll();
        });
        actsWrap.appendChild(row);
      });
    }
    pCont.appendChild(card);
  });
}

/* ==========================================================================
   LISTAS NA ABA ROTINAS (Rotinas habituais e Tarefas)
   ========================================================================== */
function renderRoutinesCatalog() {
  const container = document.getElementById('routines-list');
  const query = document.getElementById('search-routines').value.trim().toLowerCase();
  const catFilter = document.getElementById('filter-routine-category').value;
  const colorFilter = document.getElementById('filter-routine-color').value;
  const dateFilter = document.getElementById('filter-routine-date').value;

  const filtered = state.routines.filter(r => {
    if (query && !r.title.toLowerCase().includes(query)) return false;
    if (catFilter && r.category !== catFilter) return false;
    if (colorFilter && r.color !== colorFilter) return false;
    if (dateFilter && !doesScheduleApplyToDate(r, dateFilter)) return false;
    return true;
  });

  container.innerHTML = '';
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state">Nenhuma rotina encontrada. Clique em "+ Nova rotina" para criar.</div>';
    return;
  }
  filtered.forEach((r, idx) => container.appendChild(buildCardElement(r, 'routines', idx, filtered.length, false)));
}

function renderTasksCatalog() {
  const container = document.getElementById('tasks-list');
  const query = document.getElementById('search-tasks').value.trim().toLowerCase();
  const catFilter = document.getElementById('filter-task-category').value;
  const colorFilter = document.getElementById('filter-task-color').value;
  const dateFilter = document.getElementById('filter-task-date').value;

  const filtered = state.tasks.filter(t => {
    if (query && !t.title.toLowerCase().includes(query)) return false;
    if (catFilter && t.category !== catFilter) return false;
    if (colorFilter && t.color !== colorFilter) return false;
    if (dateFilter && !doesScheduleApplyToDate(t, dateFilter)) return false;
    return true;
  });

  container.innerHTML = '';
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state">Nenhuma tarefa encontrada. Clique em "+ Nova tarefa" para criar.</div>';
    return;
  }
  filtered.forEach((t, idx) => container.appendChild(buildCardElement(t, 'tasks', idx, filtered.length, false)));
}

/* ==========================================================================
   PROJETOS, SUBPASTAS E ATIVIDADES COM DATAS
   ========================================================================== */
function renderProjetos() {
  const root = document.getElementById('projetos-view');
  if (!root) return;
  const todayISO = getTodayISO();

  if (projView.mode === 'detail') {
    const proj = state.projects.find(p => p.id === projView.projectId);
    if (!proj) {
      projView = { mode: 'home', projectId: null };
      return renderProjetos();
    }

    const isLate = isProjectLateOnDate(proj, todayISO);
    const statusLabel = proj.status === 'done'
      ? 'Concluído'
      : proj.status === 'paused'
        ? 'Pausado'
        : isLate
          ? 'Atrasado'
          : 'Em andamento';
    const statusCls = proj.status === 'done'
      ? 'pill-status-done'
      : proj.status === 'paused'
        ? 'pill-status-paused'
        : isLate
          ? 'pill-late'
          : 'pill-status-active';

    root.innerHTML = `
      <div class="breadcrumb">
        <button type="button" class="bc-btn" id="proj-bc-home">Projetos</button>
        <span class="bc-sep">/</span>
        <button type="button" class="bc-btn active">${escapeHtml(proj.title)}</button>
      </div>
      <div class="item-card" style="border-left-color:${proj.color || '#3b82f6'}">
        <div class="card-top-row">
          <div>
            <h2>${escapeHtml(proj.title)}</h2>
            ${proj.description ? `<p class="card-desc-text">${escapeHtml(proj.description)}</p>` : ''}
          </div>
          <div class="header-actions">
            <button type="button" class="btn-secondary btn-sm" id="proj-edit-btn">Editar projeto</button>
            <button type="button" class="btn-icon btn-danger" id="proj-del-btn" title="Excluir projeto">&#128465;</button>
          </div>
        </div>
        <div class="card-pills-row">
          <span class="pill ${statusCls}">${statusLabel}</span>
          <span class="pill">Início: ${formatDateBR(proj.startDate)}</span>
          <span class="pill">Limite: ${formatDateBR(proj.endDate)}</span>
        </div>
      </div>

      <div class="section-header">
        <div>
          <h3>Subpastas</h3>
          <p class="section-sub">Organize etapas e atividades com datas específicas</p>
        </div>
        <button type="button" class="btn-primary" id="btn-new-subfolder">+ Nova subpasta</button>
      </div>
      <div id="proj-subfolders-list" class="items-list"></div>
    `;

    document.getElementById('proj-bc-home').addEventListener('click', () => {
      projView = { mode: 'home', projectId: null };
      renderProjetos();
    });
    document.getElementById('proj-edit-btn').addEventListener('click', () => openProjectModal(proj));
    document.getElementById('proj-del-btn').addEventListener('click', () => {
      if (confirm(`Excluir o projeto "${proj.title}"?
Todas as subpastas e atividades dentro dele também serão excluídas.`)) {
        state.projects = state.projects.filter(x => x.id !== proj.id);
        saveState();
        projView = { mode: 'home', projectId: null };
        renderAll();
      }
    });
    document.getElementById('btn-new-subfolder').addEventListener('click', () => openSubfolderModal(proj.id));

    const subsWrap = document.getElementById('proj-subfolders-list');
    if ((proj.subfolders || []).length === 0) {
      subsWrap.innerHTML = '<div class="empty-state">Nenhuma subpasta criada ainda. Clique em "+ Nova subpasta".</div>';
      return;
    }

    proj.subfolders.forEach((sub, sIdx) => {
      const sCard = document.createElement('div');
      sCard.className = 'subfolder-card';
      const dateMeta = [];
      if (sub.startDate) dateMeta.push(`Início: ${formatDateBR(sub.startDate)}`);
      if (sub.endDate) dateMeta.push(`Limite: ${formatDateBR(sub.endDate)}`);

      sCard.innerHTML = `
        <div class="subfolder-head">
          <div>
            <strong>📁 ${escapeHtml(sub.title)}</strong>
            ${sub.description ? `<p class="card-desc-text">${escapeHtml(sub.description)}</p>` : ''}
            ${dateMeta.length ? `<div class="card-pills-row" style="margin-top:4px">${dateMeta.map(m => `<span class="pill">${m}</span>`).join('')}</div>` : ''}
          </div>
          <div class="icon-actions">
            <button type="button" class="btn-secondary btn-sm" data-add-act>+ Atividade</button>
            <button type="button" class="btn-icon" data-sub-up ${sIdx === 0 ? 'disabled' : ''} title="Subir">&uarr;</button>
            <button type="button" class="btn-icon" data-sub-down ${sIdx === proj.subfolders.length - 1 ? 'disabled' : ''} title="Descer">&darr;</button>
            <button type="button" class="btn-icon" data-sub-edit title="Editar subpasta">&#9998;</button>
            <button type="button" class="btn-icon btn-danger" data-sub-del title="Excluir subpasta">&#128465;</button>
          </div>
        </div>
        <div class="activity-list-inner" data-acts-list></div>
      `;

      sCard.querySelector('[data-add-act]').addEventListener('click', () => openActivityModal(proj.id, sub.id));
      sCard.querySelector('[data-sub-up]').addEventListener('click', () => {
        [proj.subfolders[sIdx - 1], proj.subfolders[sIdx]] = [proj.subfolders[sIdx], proj.subfolders[sIdx - 1]];
        saveState();
        renderProjetos();
      });
      sCard.querySelector('[data-sub-down]').addEventListener('click', () => {
        [proj.subfolders[sIdx], proj.subfolders[sIdx + 1]] = [proj.subfolders[sIdx + 1], proj.subfolders[sIdx]];
        saveState();
        renderProjetos();
      });
      sCard.querySelector('[data-sub-edit]').addEventListener('click', () => openSubfolderModal(proj.id, sub));
      sCard.querySelector('[data-sub-del]').addEventListener('click', () => {
        if (confirm(`Excluir a subpasta "${sub.title}" e suas atividades?`)) {
          proj.subfolders = proj.subfolders.filter(x => x.id !== sub.id);
          saveState();
          renderAll();
        }
      });

      const actsList = sCard.querySelector('[data-acts-list]');
      if ((sub.activities || []).length === 0) {
        actsList.innerHTML = '<span class="help-text">Nenhuma atividade cadastrada nesta subpasta.</span>';
      } else {
        sub.activities.forEach(act => {
          const aCard = document.createElement('div');
          aCard.className = 'activity-card-inner';
          const chips = (act.dates || []).map(dt => {
            const done = isItemCompletedOnDate(act, dt);
            const late = !done && dt < todayISO;
            return `<button type="button" class="date-toggle-chip ${done ? 'is-done' : late ? 'is-late' : ''}" data-act-dt="${dt}" title="Marcar/desmarcar ${formatDateBR(dt)}">${done ? '✓ ' : ''}${formatDateBR(dt)}</button>`;
          }).join('');

          aCard.innerHTML = `
            <div class="card-top-row">
              <strong>${escapeHtml(act.title)}</strong>
              <div class="icon-actions">
                <button type="button" class="btn-icon" data-act-edit title="Editar atividade">&#9998;</button>
                <button type="button" class="btn-icon btn-danger" data-act-del title="Excluir atividade">&#128465;</button>
              </div>
            </div>
            ${act.description ? `<p class="card-desc-text">${escapeHtml(act.description)}</p>` : ''}
            <div class="date-chip-row">${chips || '<span class="help-text">Sem datas definidas</span>'}</div>
          `;

          aCard.querySelectorAll('[data-act-dt]').forEach(btn => {
            btn.addEventListener('click', () => {
              const dt = btn.dataset.actDt;
              if (!Array.isArray(act.completedDates)) act.completedDates = [];
              if (act.completedDates.includes(dt)) act.completedDates = act.completedDates.filter(x => x !== dt);
              else act.completedDates.push(dt);
              updateDaySnapshot(dt);
              saveState();
              renderAll();
            });
          });
          aCard.querySelector('[data-act-edit]').addEventListener('click', () => openActivityModal(proj.id, sub.id, act));
          aCard.querySelector('[data-act-del]').addEventListener('click', () => {
            if (confirm(`Excluir a atividade "${act.title}"?`)) {
              sub.activities = sub.activities.filter(x => x.id !== act.id);
              saveState();
              renderAll();
            }
          });
          actsList.appendChild(aCard);
        });
      }
      subsWrap.appendChild(sCard);
    });
    return;
  }

  // Tela inicial de Projetos
  root.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Projetos</h2>
        <p class="section-sub">Projetos ativos aparecem diariamente no Dia a dia durante sua vigência</p>
      </div>
      <button type="button" class="btn-primary" id="btn-new-project">+ Novo projeto</button>
    </div>
    <div id="projects-grid" class="folder-grid"></div>
  `;

  document.getElementById('btn-new-project').addEventListener('click', () => openProjectModal());
  const grid = document.getElementById('projects-grid');
  if (state.projects.length === 0) {
    grid.outerHTML = '<div class="empty-state">Nenhum projeto cadastrado ainda. Clique em "+ Novo projeto" para começar.</div>';
    return;
  }

  state.projects.forEach(p => {
    const isLate = isProjectLateOnDate(p, todayISO);
    const statusLabel = p.status === 'done'
      ? 'Concluído'
      : p.status === 'paused'
        ? 'Pausado'
        : isLate
          ? 'Atrasado'
          : 'Em andamento';
    const statusCls = p.status === 'done'
      ? 'pill-status-done'
      : p.status === 'paused'
        ? 'pill-status-paused'
        : isLate
          ? 'pill-late'
          : 'pill-status-active';

    const card = document.createElement('div');
    card.className = 'folder-card';
    card.style.borderLeftColor = p.color || '#3b82f6';
    card.innerHTML = `
      <div class="folder-card-top">
        <div class="folder-card-title">${escapeHtml(p.title)}</div>
        <div class="icon-actions">
          <button type="button" class="btn-icon" data-p-edit title="Editar">&#9998;</button>
          <button type="button" class="btn-icon btn-danger" data-p-del title="Excluir">&#128465;</button>
        </div>
      </div>
      ${p.description ? `<div class="folder-card-meta">${escapeHtml(p.description.slice(0, 90))}</div>` : ''}
      <div class="card-pills-row">
        <span class="pill ${statusCls}">${statusLabel}</span>
        <span class="pill">${formatDateBR(p.startDate)} – ${formatDateBR(p.endDate)}</span>
        <span class="pill">${(p.subfolders || []).length} subpasta(s)</span>
      </div>
    `;
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      projView = { mode: 'detail', projectId: p.id };
      renderProjetos();
    });
    card.querySelector('[data-p-edit]').addEventListener('click', (e) => {
      e.stopPropagation();
      openProjectModal(p);
    });
    card.querySelector('[data-p-del]').addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm(`Excluir o projeto "${p.title}"?
Todas as subpastas e atividades dentro dele também serão excluídas.`)) {
        state.projects = state.projects.filter(x => x.id !== p.id);
        saveState();
        renderAll();
      }
    });
    grid.appendChild(card);
  });
}

/* ==========================================================================
   MODAIS E CAMPOS DINÂMICOS DE DATAS
   ========================================================================== */
function appendDateInputRow(containerId, value = '') {
  const container = document.getElementById(containerId);
  const row = document.createElement('div');
  row.className = 'date-row-item';
  row.innerHTML = `
    <input type="date" value="${value}" />
    <button type="button" class="btn-icon btn-danger" title="Remover data">&times;</button>
  `;
  row.querySelector('button').addEventListener('click', () => {
    row.remove();
  });
  container.appendChild(row);
}

function collectUniqueDates(containerId) {
  const vals = [];
  document.querySelectorAll(`#${containerId} input[type="date"]`).forEach(inp => {
    if (inp.value) vals.push(inp.value);
  });
  return [...new Set(vals)].sort();
}

function updateRepeatUI() {
  const kind = document.getElementById('item-kind').value;
  const repeatEnabled = kind === 'routine' || document.getElementById('item-repeat-enabled').checked;
  const repeatType = document.getElementById('item-repeat-type').value;

  document.getElementById('task-repeat-toggle-wrap').classList.toggle('hidden', kind === 'routine');
  document.getElementById('task-single-date-group').classList.toggle('hidden', repeatEnabled);
  document.getElementById('repeat-config-group').classList.toggle('hidden', !repeatEnabled);

  document.getElementById('weekdays-picker').classList.toggle('hidden', repeatType !== 'weekly');
  document.getElementById('date-range-group').classList.toggle('hidden', repeatType === 'dates');
  document.getElementById('custom-dates-group').classList.toggle('hidden', repeatType !== 'dates');
}

function openItemModal(kind, existing = null) {
  const modal = document.getElementById('modal-item');
  document.getElementById('item-kind').value = kind;
  document.getElementById('item-id').value = existing ? existing.id : '';
  document.getElementById('modal-item-title').textContent = existing
    ? (kind === 'routine' ? 'Editar Rotina' : 'Editar Tarefa')
    : (kind === 'routine' ? 'Nova Rotina' : 'Nova Tarefa');

  document.getElementById('item-title').value = existing ? existing.title : '';
  document.getElementById('item-description').value = existing ? (existing.description || '') : '';
  document.getElementById('item-category').value = existing ? (existing.category || '') : '';
  document.getElementById('item-color').value = existing ? (existing.color || '#3b82f6') : '#3b82f6';
  document.getElementById('item-start-time').value = existing ? (existing.startTime || '') : '';
  document.getElementById('item-end-time').value = existing ? (existing.endTime || '') : '';
  document.getElementById('item-alarm-time').value = existing ? (existing.alarmTime || '') : '';
  document.getElementById('item-paused').checked = existing ? !!existing.paused : false;
  document.getElementById('item-date').value = existing ? (existing.date || state.selectedDate) : state.selectedDate;

  const isRep = kind === 'routine' || (existing && existing.repeatEnabled);
  document.getElementById('item-repeat-enabled').checked = !!isRep;
  document.getElementById('item-repeat-type').value = (existing && existing.repeatType && existing.repeatType !== 'none')
    ? existing.repeatType
    : (kind === 'routine' ? 'weekly' : 'daily');
  document.getElementById('item-start-date').value = (existing && existing.startDate) ? existing.startDate : state.selectedDate;
  document.getElementById('item-end-date').value = (existing && existing.endDate) ? existing.endDate : '';

  const wdays = existing ? (existing.weekdays || []) : [];
  document.querySelectorAll('#weekdays-picker input').forEach(cb => {
    cb.checked = wdays.includes(Number(cb.value));
  });

  const cDatesWrap = document.getElementById('custom-dates-rows');
  cDatesWrap.innerHTML = '';
  const initialDates = (existing && Array.isArray(existing.customDates) && existing.customDates.length)
    ? existing.customDates
    : [state.selectedDate];
  initialDates.forEach(dt => appendDateInputRow('custom-dates-rows', dt));

  updateRepeatUI();
  modal.classList.remove('hidden');
}

function openProjectModal(existing = null) {
  document.getElementById('proj-id').value = existing ? existing.id : '';
  document.getElementById('modal-project-title').textContent = existing ? 'Editar Projeto' : 'Novo Projeto';
  document.getElementById('proj-title').value = existing ? existing.title : '';
  document.getElementById('proj-desc').value = existing ? (existing.description || '') : '';
  document.getElementById('proj-start').value = existing ? existing.startDate : state.selectedDate;
  document.getElementById('proj-end').value = existing ? existing.endDate : state.selectedDate;
  document.getElementById('proj-status').value = existing ? (existing.status || 'active') : 'active';
  document.getElementById('proj-color').value = existing ? (existing.color || '#3b82f6') : '#3b82f6';
  document.getElementById('modal-project').classList.remove('hidden');
}

function openSubfolderModal(projectId, existing = null) {
  document.getElementById('sub-project-id').value = projectId;
  document.getElementById('sub-id').value = existing ? existing.id : '';
  document.getElementById('modal-subfolder-title').textContent = existing ? 'Editar Subpasta' : 'Nova Subpasta';
  document.getElementById('sub-title').value = existing ? existing.title : '';
  document.getElementById('sub-desc').value = existing ? (existing.description || '') : '';
  document.getElementById('sub-start').value = existing ? (existing.startDate || '') : '';
  document.getElementById('sub-end').value = existing ? (existing.endDate || '') : '';
  document.getElementById('modal-subfolder').classList.remove('hidden');
}

function openActivityModal(projectId, subId, existing = null) {
  document.getElementById('act-project-id').value = projectId;
  document.getElementById('act-sub-id').value = subId;
  document.getElementById('act-id').value = existing ? existing.id : '';
  document.getElementById('modal-activity-title').textContent = existing ? 'Editar Atividade' : 'Nova Atividade';
  document.getElementById('act-title').value = existing ? existing.title : '';
  document.getElementById('act-desc').value = existing ? (existing.description || '') : '';

  const wrap = document.getElementById('act-dates-rows');
  wrap.innerHTML = '';
  const initialDates = (existing && Array.isArray(existing.dates) && existing.dates.length)
    ? existing.dates
    : [state.selectedDate];
  initialDates.forEach(dt => appendDateInputRow('act-dates-rows', dt));
  document.getElementById('modal-activity').classList.remove('hidden');
}

/* ==========================================================================
   ANOTAÇÕES, ACADEMIA, DINHEIRO, RECEITAS E ESCRITA (Preservados)
   ========================================================================== */
function renderGenericSection(listName, containerId, kind) {
  const container = document.getElementById(containerId);
  let items = state[listName] || [];
  if (kind === 'note') {
    const q = (document.getElementById('search-notes')?.value || '').trim().toLowerCase();
    if (q) items = items.filter(n => (n.title + ' ' + (n.notes || '')).toLowerCase().includes(q));
  }

  container.innerHTML = '';
  if (items.length === 0) {
    container.innerHTML = '<div class="empty-state">Nenhum registro adicionado ainda.</div>';
    return;
  }

  items.forEach((item, idx) => {
    const card = document.createElement('article');
    card.className = 'item-card';
    let extraBadge = '';
    if (kind === 'finance') {
      const val = Number(item.amount || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      extraBadge = `<span class="pill ${item.flow === 'in' ? 'text-green' : 'text-red'}">${item.flow === 'in' ? '+' : '-'} ${val}</span>`;
    } else if (item.meta) {
      extraBadge = `<span class="pill">${escapeHtml(item.meta)}</span>`;
    }

    card.innerHTML = `
      <div class="card-top-row">
        <span class="item-title-text">${escapeHtml(item.title)}</span>
        <div>${extraBadge}</div>
      </div>
      ${item.notes ? `<p class="card-desc-text">${escapeHtml(item.notes)}</p>` : ''}
      <div class="card-actions-row">
        <div class="icon-actions">
          <button type="button" class="btn-icon" data-action="up" ${idx === 0 ? 'disabled' : ''}>&uarr;</button>
          <button type="button" class="btn-icon" data-action="down" ${idx === items.length - 1 ? 'disabled' : ''}>&darr;</button>
          <button type="button" class="btn-icon" data-action="duplicate" title="Duplicar">&#10697;</button>
          <button type="button" class="btn-icon" data-action="edit" title="Editar">&#9998;</button>
          <button type="button" class="btn-icon btn-danger" data-action="delete" title="Excluir">&#128465;</button>
        </div>
      </div>
    `;
    card.querySelector('[data-action="up"]').addEventListener('click', () => moveItem(listName, item.id, -1));
    card.querySelector('[data-action="down"]').addEventListener('click', () => moveItem(listName, item.id, 1));
    card.querySelector('[data-action="duplicate"]').addEventListener('click', () => duplicateItem(listName, item.id));
    card.querySelector('[data-action="edit"]').addEventListener('click', () => openGenericModal(kind, item));
    card.querySelector('[data-action="delete"]').addEventListener('click', () => {
      if (confirm(`Excluir "${item.title}"?`)) deleteItem(listName, item.id);
    });
    container.appendChild(card);
  });

  if (kind === 'finance') {
    let totalIn = 0, totalOut = 0;
    state.finances.forEach(f => {
      const v = Number(f.amount || 0);
      if (f.flow === 'in') totalIn += v; else totalOut += v;
    });
    document.getElementById('fin-in').textContent = totalIn.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    document.getElementById('fin-out').textContent = totalOut.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    document.getElementById('fin-bal').textContent = (totalIn - totalOut).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
}

function openGenericModal(kind, existing = null) {
  const modal = document.getElementById('modal-generic');
  document.getElementById('gen-kind').value = kind;
  document.getElementById('gen-id').value = existing ? existing.id : '';
  document.getElementById('gen-title').value = existing ? existing.title : '';
  document.getElementById('gen-notes').value = existing ? (existing.notes || '') : '';
  const extra = document.getElementById('gen-extra-fields');
  if (kind === 'finance') {
    document.getElementById('modal-generic-title').textContent = existing ? 'Editar Lançamento' : 'Novo Lançamento';
    extra.innerHTML = `<div class="form-grid-2"><label>Tipo<select id="gen-flow"><option value="out" ${existing && existing.flow === 'out' ? 'selected' : ''}>Despesa (-)</option><option value="in" ${existing && existing.flow === 'in' ? 'selected' : ''}>Receita (+)</option></select></label><label>Valor (R$)<input type="number" step="0.01" id="gen-amount" value="${existing ? (existing.amount || '') : ''}" required /></label></div>`;
  } else {
    const labels = { note: ['Nova Anotação', 'Tag / Assunto'], workout: ['Novo Treino', 'Séries / Repetições'] };
    document.getElementById('modal-generic-title').textContent = existing ? 'Editar Registro' : labels[kind][0];
    extra.innerHTML = `<label>${labels[kind][1]}<input type="text" id="gen-meta" value="${existing ? escapeHtml(existing.meta || '') : ''}" /></label>`;
  }
  modal.classList.remove('hidden');
}

function renderReceitas() {
  const root = document.getElementById('receitas-view');
  if (!root) return;
  if (recView.mode === 'editor') {
    const folder = state.recipeFolders.find(f => f.id === recView.folderId);
    const recipe = folder?.recipes.find(r => r.id === recView.recipeId);
    if (!folder || !recipe) { recView = { mode: 'home', folderId: null, recipeId: null }; return renderReceitas(); }
    root.innerHTML = `
      <div class="breadcrumb">
        <button type="button" class="bc-btn" id="rec-bc-home">Receitas</button><span class="bc-sep">/</span>
        <button type="button" class="bc-btn" id="rec-bc-folder">${escapeHtml(folder.name)}</button><span class="bc-sep">/</span>
        <button type="button" class="bc-btn active">${escapeHtml(recipe.title || 'Sem título')}</button>
      </div>
      <div class="editor-panel">
        <div class="editor-topbar">
          <button type="button" class="btn-secondary" id="rec-back-btn">&larr; Voltar para pasta</button>
          <button type="button" class="btn-icon btn-danger" id="rec-del-btn" title="Excluir receita">&#128465;</button>
        </div>
        <input type="text" id="rec-title-input" class="editor-title-input" value="${escapeHtml(recipe.title)}" placeholder="Título da receita" />
        <textarea id="rec-content-input" class="editor-textarea" placeholder="Escreva os ingredientes, preparo e observações...">${escapeHtml(recipe.content)}</textarea>
        <div class="editor-footer"><span id="rec-stats">${countStats(recipe.content)}</span><span id="rec-save-status" class="save-status">Salvo automaticamente</span></div>
      </div>`;
    const titleEl = document.getElementById('rec-title-input');
    const contentEl = document.getElementById('rec-content-input');
    const statusEl = document.getElementById('rec-save-status');
    const statsEl = document.getElementById('rec-stats');
    const scheduleSave = () => {
      statusEl.textContent = 'Salvando...';
      statsEl.textContent = countStats(contentEl.value);
      clearTimeout(autoSaveTimer);
      autoSaveTimer = setTimeout(() => {
        recipe.title = titleEl.value.trim() || 'Sem título';
        recipe.content = contentEl.value;
        recipe.updatedAt = Date.now();
        saveState();
        statusEl.textContent = 'Salvo';
      }, 250);
    };
    titleEl.addEventListener('input', scheduleSave);
    contentEl.addEventListener('input', scheduleSave);
    const flushAndGo = (next) => { recipe.title = titleEl.value.trim() || 'Sem título'; recipe.content = contentEl.value; saveState(); recView = next; renderReceitas(); };
    document.getElementById('rec-bc-home').addEventListener('click', () => flushAndGo({ mode: 'home', folderId: null, recipeId: null }));
    document.getElementById('rec-bc-folder').addEventListener('click', () => flushAndGo({ mode: 'folder', folderId: folder.id, recipeId: null }));
    document.getElementById('rec-back-btn').addEventListener('click', () => flushAndGo({ mode: 'folder', folderId: folder.id, recipeId: null }));
    document.getElementById('rec-del-btn').addEventListener('click', () => {
      if (confirm(`Excluir a receita "${recipe.title}"?`)) { folder.recipes = folder.recipes.filter(r => r.id !== recipe.id); saveState(); recView = { mode: 'folder', folderId: folder.id, recipeId: null }; renderReceitas(); }
    });
    return;
  }
  if (recView.mode === 'folder') {
    const folder = state.recipeFolders.find(f => f.id === recView.folderId);
    if (!folder) { recView = { mode: 'home', folderId: null, recipeId: null }; return renderReceitas(); }
    root.innerHTML = `
      <div class="breadcrumb"><button type="button" class="bc-btn" id="rec-bc-home">Receitas</button><span class="bc-sep">/</span><button type="button" class="bc-btn active">${escapeHtml(folder.name)}</button></div>
      <div class="section-header"><div><h2>📁 ${escapeHtml(folder.name)}</h2><p class="section-sub">${folder.recipes.length} receita(s)</p></div><div class="header-actions"><button type="button" class="btn-secondary" id="rec-rename-folder">Renomear pasta</button><button type="button" class="btn-primary" id="rec-new-recipe">+ Nova receita</button></div></div>
      <div id="rec-items-grid" class="folder-grid"></div>`;
    document.getElementById('rec-bc-home').addEventListener('click', () => { recView = { mode: 'home', folderId: null, recipeId: null }; renderReceitas(); });
    document.getElementById('rec-rename-folder').addEventListener('click', () => { const n = (prompt('Novo nome da pasta:', folder.name) || '').trim(); if (!n) return; folder.name = n; saveState(); renderReceitas(); });
    document.getElementById('rec-new-recipe').addEventListener('click', () => { const t = (prompt('Título da nova receita:', '') || '').trim() || 'Nova receita'; const r = { id: uid('recp'), title: t, content: '', updatedAt: Date.now() }; folder.recipes.unshift(r); saveState(); recView = { mode: 'editor', folderId: folder.id, recipeId: r.id }; renderReceitas(); });
    const grid = document.getElementById('rec-items-grid');
    if (folder.recipes.length === 0) { grid.outerHTML = '<div class="empty-state">Nenhuma receita nesta pasta ainda.</div>'; return; }
    folder.recipes.forEach(r => {
      const card = document.createElement('div'); card.className = 'folder-card is-doc';
      card.innerHTML = `<div class="folder-card-top"><div class="folder-card-title">🍲 ${escapeHtml(r.title)}</div><div class="icon-actions"><button type="button" class="btn-icon" data-act="rename">&#9998;</button><button type="button" class="btn-icon btn-danger" data-act="delete">&#128465;</button></div></div><div class="folder-card-meta">${escapeHtml((r.content || '').slice(0, 90)) || 'Sem texto ainda'}</div>`;
      card.addEventListener('click', (e) => { if (e.target.closest('button')) return; recView = { mode: 'editor', folderId: folder.id, recipeId: r.id }; renderReceitas(); });
      card.querySelector('[data-act="rename"]').addEventListener('click', (e) => { e.stopPropagation(); const n = (prompt('Renomear receita:', r.title) || '').trim(); if (!n) return; r.title = n; saveState(); renderReceitas(); });
      card.querySelector('[data-act="delete"]').addEventListener('click', (e) => { e.stopPropagation(); if (confirm(`Excluir "${r.title}"?`)) { folder.recipes = folder.recipes.filter(x => x.id !== r.id); saveState(); renderReceitas(); } });
      grid.appendChild(card);
    });
    return;
  }
  root.innerHTML = `<div class="section-header"><div><h2>Receitas</h2><p class="section-sub">Organize suas receitas em pastas livres</p></div><button type="button" class="btn-primary" id="rec-new-folder">+ Criar pasta</button></div><div id="rec-folders-grid" class="folder-grid"></div>`;
  document.getElementById('rec-new-folder').addEventListener('click', () => { const n = (prompt('Nome da pasta:', '') || '').trim(); if (!n) return; state.recipeFolders.push({ id: uid('rf'), name: n, recipes: [] }); saveState(); renderReceitas(); });
  const grid = document.getElementById('rec-folders-grid');
  if (state.recipeFolders.length === 0) { grid.outerHTML = '<div class="empty-state">Nenhuma pasta criada em Receitas ainda.</div>'; return; }
  state.recipeFolders.forEach(f => {
    const card = document.createElement('div'); card.className = 'folder-card';
    card.innerHTML = `<div class="folder-card-top"><div class="folder-card-title">📁 ${escapeHtml(f.name)}</div><div class="icon-actions"><button type="button" class="btn-icon" data-act="rename">&#9998;</button><button type="button" class="btn-icon btn-danger" data-act="delete">&#128465;</button></div></div><div class="folder-card-meta">${f.recipes.length} receita(s)</div>`;
    card.addEventListener('click', (e) => { if (e.target.closest('button')) return; recView = { mode: 'folder', folderId: f.id, recipeId: null }; renderReceitas(); });
    card.querySelector('[data-act="rename"]').addEventListener('click', (e) => { e.stopPropagation(); const n = (prompt('Novo nome da pasta:', f.name) || '').trim(); if (!n) return; f.name = n; saveState(); renderReceitas(); });
    card.querySelector('[data-act="delete"]').addEventListener('click', (e) => { e.stopPropagation(); if (confirm(`Excluir a pasta "${f.name}" e todas as receitas dentro dela?`)) { state.recipeFolders = state.recipeFolders.filter(x => x.id !== f.id); saveState(); renderReceitas(); } });
    grid.appendChild(card);
  });
}

function resolveWritingNode(path) {
  let node = state.writingRoot;
  const trail = [];
  for (const id of path) { const next = (node.folders || []).find(f => f.id === id); if (!next) break; node = next; trail.push(next); }
  return { node, trail };
}

function renderEscrita() {
  const root = document.getElementById('escrita-view');
  if (!root) return;
  const { node, trail } = resolveWritingNode(escView.path);
  escView.path = trail.map(f => f.id);
  const buildBc = () => {
    let html = `<button type="button" class="bc-btn ${trail.length === 0 && escView.mode === 'folder' ? 'active' : ''}" data-esc-depth="0">Escrita</button>`;
    trail.forEach((f, idx) => { const isLast = idx === trail.length - 1 && escView.mode === 'folder'; html += `<span class="bc-sep">/</span><button type="button" class="bc-btn ${isLast ? 'active' : ''}" data-esc-depth="${idx + 1}">${escapeHtml(f.name)}</button>`; });
    return html;
  };
  if (escView.mode === 'editor') {
    const doc = (node.docs || []).find(d => d.id === escView.docId);
    if (!doc) { escView.mode = 'folder'; escView.docId = null; return renderEscrita(); }
    root.innerHTML = `<div class="breadcrumb">${buildBc()}<span class="bc-sep">/</span><button type="button" class="bc-btn active">${escapeHtml(doc.title || 'Sem título')}</button></div><div class="editor-panel"><div class="editor-topbar"><button type="button" class="btn-secondary" id="esc-back-btn">&larr; Voltar para pasta</button><button type="button" class="btn-icon btn-danger" id="esc-del-btn">&#128465;</button></div><input type="text" id="esc-title-input" class="editor-title-input" value="${escapeHtml(doc.title)}" placeholder="Título do documento" /><textarea id="esc-content-input" class="editor-textarea" placeholder="Escreva livremente...">${escapeHtml(doc.content)}</textarea><div class="editor-footer"><span id="esc-stats">${countStats(doc.content)}</span><span id="esc-save-status" class="save-status">Salvo automaticamente</span></div></div>`;
    const titleEl = document.getElementById('esc-title-input');
    const contentEl = document.getElementById('esc-content-input');
    const statusEl = document.getElementById('esc-save-status');
    const statsEl = document.getElementById('esc-stats');
    const scheduleSave = () => {
      statusEl.textContent = 'Salvando...'; statsEl.textContent = countStats(contentEl.value); clearTimeout(autoSaveTimer);
      autoSaveTimer = setTimeout(() => { doc.title = titleEl.value.trim() || 'Sem título'; doc.content = contentEl.value; doc.updatedAt = Date.now(); saveState(); statusEl.textContent = 'Salvo'; }, 250);
    };
    titleEl.addEventListener('input', scheduleSave); contentEl.addEventListener('input', scheduleSave);
    const flushAndGoDepth = (depth) => { doc.title = titleEl.value.trim() || 'Sem título'; doc.content = contentEl.value; saveState(); escView = { mode: 'folder', path: escView.path.slice(0, depth), docId: null }; renderEscrita(); };
    root.querySelectorAll('[data-esc-depth]').forEach(btn => btn.addEventListener('click', () => flushAndGoDepth(Number(btn.dataset.escDepth))));
    document.getElementById('esc-back-btn').addEventListener('click', () => flushAndGoDepth(escView.path.length));
    document.getElementById('esc-del-btn').addEventListener('click', () => { if (confirm(`Excluir "${doc.title}"?`)) { node.docs = (node.docs || []).filter(d => d.id !== doc.id); saveState(); escView.mode = 'folder'; escView.docId = null; renderEscrita(); } });
    return;
  }
  const currentName = trail.length ? trail[trail.length - 1].name : 'Escrita';
  const folders = node.folders || []; const docs = node.docs || [];
  root.innerHTML = `<div class="breadcrumb">${buildBc()}</div><div class="section-header"><div><h2>${trail.length ? '📁 ' : ''}${escapeHtml(currentName)}</h2><p class="section-sub">${folders.length} subpasta(s) • ${docs.length} documento(s)</p></div><div class="header-actions"><button type="button" class="btn-secondary" id="esc-new-folder">+ Nova ${trail.length ? 'subpasta' : 'pasta'}</button><button type="button" class="btn-primary" id="esc-new-doc">+ Novo documento</button></div></div><div id="esc-grid" class="folder-grid"></div>`;
  root.querySelectorAll('[data-esc-depth]').forEach(btn => btn.addEventListener('click', () => { escView = { mode: 'folder', path: escView.path.slice(0, Number(btn.dataset.escDepth)), docId: null }; renderEscrita(); }));
  document.getElementById('esc-new-folder').addEventListener('click', () => { const n = (prompt('Nome da pasta:', '') || '').trim(); if (!n) return; if (!Array.isArray(node.folders)) node.folders = []; node.folders.push({ id: uid('ef'), name: n, folders: [], docs: [] }); saveState(); renderEscrita(); });
  document.getElementById('esc-new-doc').addEventListener('click', () => { const t = (prompt('Título do documento:', '') || '').trim() || 'Novo documento'; if (!Array.isArray(node.docs)) node.docs = []; const d = { id: uid('ed'), title: t, content: '', updatedAt: Date.now() }; node.docs.unshift(d); saveState(); escView = { mode: 'editor', path: [...escView.path], docId: d.id }; renderEscrita(); });
  const grid = document.getElementById('esc-grid');
  if (!folders.length && !docs.length) { grid.outerHTML = '<div class="empty-state">Esta pasta está vazia.</div>'; return; }
  folders.forEach(f => {
    const card = document.createElement('div'); card.className = 'folder-card';
    card.innerHTML = `<div class="folder-card-top"><div class="folder-card-title">📁 ${escapeHtml(f.name)}</div><div class="icon-actions"><button type="button" class="btn-icon" data-act="rename">&#9998;</button><button type="button" class="btn-icon btn-danger" data-act="delete">&#128465;</button></div></div><div class="folder-card-meta">${(f.folders || []).length} subpasta(s) • ${(f.docs || []).length} doc(s)</div>`;
    card.addEventListener('click', (e) => { if (e.target.closest('button')) return; escView = { mode: 'folder', path: [...escView.path, f.id], docId: null }; renderEscrita(); });
    card.querySelector('[data-act="rename"]').addEventListener('click', (e) => { e.stopPropagation(); const n = (prompt('Renomear pasta:', f.name) || '').trim(); if (!n) return; f.name = n; saveState(); renderEscrita(); });
    card.querySelector('[data-act="delete"]').addEventListener('click', (e) => { e.stopPropagation(); if (confirm(`Excluir "${f.name}" e todo o conteúdo?`)) { node.folders = node.folders.filter(x => x.id !== f.id); saveState(); renderEscrita(); } });
    grid.appendChild(card);
  });
  docs.forEach(d => {
    const card = document.createElement('div'); card.className = 'folder-card is-doc';
    card.innerHTML = `<div class="folder-card-top"><div class="folder-card-title">📄 ${escapeHtml(d.title)}</div><div class="icon-actions"><button type="button" class="btn-icon" data-act="rename">&#9998;</button><button type="button" class="btn-icon btn-danger" data-act="delete">&#128465;</button></div></div><div class="folder-card-meta">${escapeHtml((d.content || '').slice(0, 90)) || 'Documento em branco'}</div>`;
    card.addEventListener('click', (e) => { if (e.target.closest('button')) return; escView = { mode: 'editor', path: [...escView.path], docId: d.id }; renderEscrita(); });
    card.querySelector('[data-act="rename"]').addEventListener('click', (e) => { e.stopPropagation(); const n = (prompt('Renomear documento:', d.title) || '').trim(); if (!n) return; d.title = n; saveState(); renderEscrita(); });
    card.querySelector('[data-act="delete"]').addEventListener('click', (e) => { e.stopPropagation(); if (confirm(`Excluir "${d.title}"?`)) { node.docs = node.docs.filter(x => x.id !== d.id); saveState(); renderEscrita(); } });
    grid.appendChild(card);
  });
}

function renderSpecialDatesList() {
  const container = document.getElementById('special-dates-list');
  container.innerHTML = '';
  state.specialDates.forEach((s, idx) => {
    const row = document.createElement('div');
    row.className = 'info-banner-item';
    row.innerHTML = `<span><strong>${formatDateBR(s.date)}</strong> - ${escapeHtml(s.title)} (${s.type === 'holiday' ? 'Feriado' : 'Comemorativa'})</span><button type="button" class="btn-icon btn-danger">&times;</button>`;
    row.querySelector('button').addEventListener('click', () => {
      state.specialDates.splice(idx, 1); saveState(); renderSpecialDatesList(); renderCalendar();
    });
    container.appendChild(row);
  });
}

function switchMainTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-card').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
  document.querySelectorAll('.tab-section').forEach(sec => sec.classList.add('hidden'));
  const target = document.getElementById(`tab-${tabName}`);
  if (target) target.classList.remove('hidden');
  saveState();
  renderAll();
}

function applyRoutinesSubTab(sub) {
  state.routinesSubTab = sub;
  document.querySelectorAll('[data-rot-sub]').forEach(b => b.classList.toggle('active', b.dataset.rotSub === sub));
  document.getElementById('rot-panel-routines').classList.toggle('hidden', sub !== 'routines');
  document.getElementById('rot-panel-tasks').classList.toggle('hidden', sub !== 'tasks');
  saveState();
}

function renderAll() {
  populateCategoryFilters();
  renderCalendar();
  renderAlarmInfoPanel();
  renderDailyView();
  renderRoutinesCatalog();
  renderTasksCatalog();
  renderProjetos();
  renderGenericSection('notes', 'notes-list', 'note');
  renderGenericSection('workouts', 'workouts-list', 'workout');
  renderGenericSection('finances', 'finances-list', 'finance');
  renderReceitas();
  renderEscrita();
}

document.addEventListener('DOMContentLoaded', () => {
  applyTheme(state.theme);
  handleIncomingFinanceImport();
  if (!document.getElementById(`tab-${state.activeTab}`)) state.activeTab = 'diario';
  switchMainTab(state.activeTab);
  applyRoutinesSubTab(state.routinesSubTab || 'routines');

  document.querySelectorAll('.nav-card').forEach(btn => btn.addEventListener('click', () => switchMainTab(btn.dataset.tab)));
  document.querySelectorAll('[data-rot-sub]').forEach(btn => btn.addEventListener('click', () => applyRoutinesSubTab(btn.dataset.rotSub)));
  document.querySelectorAll('[data-set-theme]').forEach(btn => btn.addEventListener('click', () => applyTheme(btn.dataset.setTheme)));

  document.getElementById('cal-prev-month').addEventListener('click', () => { state.calMonth--; if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; } renderCalendar(); });
  document.getElementById('cal-next-month').addEventListener('click', () => { state.calMonth++; if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; } renderCalendar(); });
  document.getElementById('cal-prev-year').addEventListener('click', () => { state.calYear--; renderCalendar(); });
  document.getElementById('cal-next-year').addEventListener('click', () => { state.calYear++; renderCalendar(); });
  document.getElementById('btn-cal-today').addEventListener('click', () => {
    const now = new Date(); state.selectedDate = getTodayISO(); state.calYear = now.getFullYear(); state.calMonth = now.getMonth(); saveState(); renderAll();
  });

  ['search-routines', 'filter-routine-category', 'filter-routine-color', 'filter-routine-date'].forEach(id => document.getElementById(id).addEventListener('input', renderRoutinesCatalog));
  ['search-tasks', 'filter-task-category', 'filter-task-color', 'filter-task-date'].forEach(id => document.getElementById(id).addEventListener('input', renderTasksCatalog));
  document.getElementById('search-notes').addEventListener('input', () => renderGenericSection('notes', 'notes-list', 'note'));

  document.getElementById('btn-new-routine').addEventListener('click', () => openItemModal('routine'));
  document.getElementById('btn-new-task').addEventListener('click', () => openItemModal('task'));
  document.getElementById('btn-quick-routine').addEventListener('click', () => openItemModal('routine'));
  document.getElementById('btn-quick-task').addEventListener('click', () => openItemModal('task'));
  document.getElementById('btn-new-note').addEventListener('click', () => openGenericModal('note'));
  document.getElementById('btn-new-workout').addEventListener('click', () => openGenericModal('workout'));
  document.getElementById('btn-new-finance').addEventListener('click', () => openGenericModal('finance'));

  document.getElementById('item-repeat-enabled').addEventListener('change', updateRepeatUI);
  document.getElementById('item-repeat-type').addEventListener('change', updateRepeatUI);
  document.getElementById('btn-add-task-date').addEventListener('click', () => appendDateInputRow('custom-dates-rows', ''));
  document.getElementById('btn-add-act-date').addEventListener('click', () => appendDateInputRow('act-dates-rows', ''));

  document.getElementById('form-item').addEventListener('submit', (e) => {
    e.preventDefault();
    const kind = document.getElementById('item-kind').value;
    const id = document.getElementById('item-id').value;
    const listName = kind === 'routine' ? 'routines' : 'tasks';
    const existingIndex = state[listName].findIndex(x => x.id === id);
    const prev = existingIndex >= 0 ? state[listName][existingIndex] : null;
    const weekdays = [];
    document.querySelectorAll('#weekdays-picker input:checked').forEach(cb => weekdays.push(Number(cb.value)));

    const repeatEnabled = kind === 'routine' || document.getElementById('item-repeat-enabled').checked;
    const repeatType = repeatEnabled ? document.getElementById('item-repeat-type').value : 'none';
    const customDates = repeatType === 'dates' ? collectUniqueDates('custom-dates-rows') : [];

    if (repeatType === 'dates' && customDates.length === 0) {
      alert('Adicione pelo menos uma data específica.');
      return;
    }

    const payload = {
      id: id || uid(kind === 'routine' ? 'rot' : 'tsk'),
      title: document.getElementById('item-title').value.trim(),
      description: document.getElementById('item-description').value.trim(),
      category: document.getElementById('item-category').value.trim(),
      color: document.getElementById('item-color').value,
      startTime: document.getElementById('item-start-time').value,
      endTime: document.getElementById('item-end-time').value,
      alarmTime: document.getElementById('item-alarm-time').value,
      paused: document.getElementById('item-paused').checked,
      repeatEnabled,
      repeatType,
      weekdays,
      startDate: document.getElementById('item-start-date').value,
      endDate: document.getElementById('item-end-date').value,
      date: document.getElementById('item-date').value || state.selectedDate,
      customDates,
      completedDates: prev ? (prev.completedDates || []) : [],
      updatedAt: Date.now()
    };

    if (existingIndex >= 0) state[listName].splice(existingIndex, 1);
    state[listName].unshift(payload);
    updateDaySnapshot(state.selectedDate);
    saveState();
    document.getElementById('modal-item').classList.add('hidden');
    renderAll();
  });

  document.getElementById('form-project').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('proj-id').value;
    const startDate = document.getElementById('proj-start').value;
    const endDate = document.getElementById('proj-end').value;
    if (endDate < startDate) {
      alert('A data limite não pode ser anterior à data de início.');
      return;
    }
    const existing = state.projects.find(p => p.id === id);
    if (existing) {
      existing.title = document.getElementById('proj-title').value.trim();
      existing.description = document.getElementById('proj-desc').value.trim();
      existing.startDate = startDate;
      existing.endDate = endDate;
      existing.status = document.getElementById('proj-status').value;
      existing.color = document.getElementById('proj-color').value;
      existing.updatedAt = Date.now();
    } else {
      state.projects.unshift({
        id: uid('proj'),
        title: document.getElementById('proj-title').value.trim(),
        description: document.getElementById('proj-desc').value.trim(),
        startDate,
        endDate,
        status: document.getElementById('proj-status').value,
        color: document.getElementById('proj-color').value,
        subfolders: [],
        updatedAt: Date.now()
      });
    }
    saveState();
    document.getElementById('modal-project').classList.add('hidden');
    renderAll();
  });

  document.getElementById('form-subfolder').addEventListener('submit', (e) => {
    e.preventDefault();
    const proj = state.projects.find(p => p.id === document.getElementById('sub-project-id').value);
    if (!proj) return;
    const subId = document.getElementById('sub-id').value;
    const existing = (proj.subfolders || []).find(s => s.id === subId);
    if (existing) {
      existing.title = document.getElementById('sub-title').value.trim();
      existing.description = document.getElementById('sub-desc').value.trim();
      existing.startDate = document.getElementById('sub-start').value;
      existing.endDate = document.getElementById('sub-end').value;
    } else {
      if (!Array.isArray(proj.subfolders)) proj.subfolders = [];
      proj.subfolders.push({
        id: uid('sub'),
        title: document.getElementById('sub-title').value.trim(),
        description: document.getElementById('sub-desc').value.trim(),
        startDate: document.getElementById('sub-start').value,
        endDate: document.getElementById('sub-end').value,
        activities: []
      });
    }
    saveState();
    document.getElementById('modal-subfolder').classList.add('hidden');
    renderAll();
  });

  document.getElementById('form-activity').addEventListener('submit', (e) => {
    e.preventDefault();
    const proj = state.projects.find(p => p.id === document.getElementById('act-project-id').value);
    const sub = proj?.subfolders.find(s => s.id === document.getElementById('act-sub-id').value);
    if (!proj || !sub) return;
    const dates = collectUniqueDates('act-dates-rows');
    if (dates.length === 0) {
      alert('Adicione pelo menos uma data de execução.');
      return;
    }
    const actId = document.getElementById('act-id').value;
    const existing = (sub.activities || []).find(a => a.id === actId);
    if (existing) {
      existing.title = document.getElementById('act-title').value.trim();
      existing.description = document.getElementById('act-desc').value.trim();
      existing.dates = dates;
    } else {
      if (!Array.isArray(sub.activities)) sub.activities = [];
      sub.activities.push({
        id: uid('act'),
        title: document.getElementById('act-title').value.trim(),
        description: document.getElementById('act-desc').value.trim(),
        dates,
        completedDates: []
      });
    }
    saveState();
    document.getElementById('modal-activity').classList.add('hidden');
    renderAll();
  });

  document.getElementById('form-generic').addEventListener('submit', (e) => {
    e.preventDefault();
    const kind = document.getElementById('gen-kind').value;
    const id = document.getElementById('gen-id').value;
    const listName = { note: 'notes', workout: 'workouts', finance: 'finances' }[kind];
    const existingIndex = state[listName].findIndex(x => x.id === id);
    const payload = { id: id || uid('id'), title: document.getElementById('gen-title').value.trim(), notes: document.getElementById('gen-notes').value.trim(), updatedAt: Date.now() };
    if (kind === 'finance') { payload.flow = document.getElementById('gen-flow').value; payload.amount = parseFloat(document.getElementById('gen-amount').value || '0'); }
    else { payload.meta = document.getElementById('gen-meta').value.trim(); }
    if (existingIndex >= 0) state[listName].splice(existingIndex, 1);
    state[listName].unshift(payload);
    saveState();
    document.getElementById('modal-generic').classList.add('hidden');
    renderAll();
  });

  document.getElementById('btn-reminders-config').addEventListener('click', () => {
    document.getElementById('shortcut-name-input').value = state.shortcutName || 'Criar Alarme';
    document.getElementById('modal-reminders').classList.remove('hidden');
  });
  document.getElementById('btn-save-shortcut').addEventListener('click', () => {
    state.shortcutName = document.getElementById('shortcut-name-input').value.trim() || 'Criar Alarme';
    saveState();
    document.getElementById('modal-reminders').classList.add('hidden');
  });
  document.getElementById('btn-test-shortcut').addEventListener('click', () => {
    const now = new Date(Date.now() + 2 * 60000);
    triggerIOSAlarm({ id: 'test', title: 'Teste Organizador', alarmTime: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` });
  });

  document.getElementById('btn-special-dates').addEventListener('click', () => { renderSpecialDatesList(); document.getElementById('modal-special').classList.remove('hidden'); });
  document.getElementById('form-special').addEventListener('submit', (e) => {
    e.preventDefault();
    state.specialDates.push({ date: document.getElementById('special-date').value, type: document.getElementById('special-type').value, title: document.getElementById('special-title').value.trim() });
    saveState(); document.getElementById('special-title').value = ''; renderSpecialDatesList(); renderCalendar();
  });

  document.getElementById('btn-export-all').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `organizador-backup-${getTodayISO()}.json`; a.click();
  });
  document.getElementById('input-import-all').addEventListener('change', (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const imported = JSON.parse(ev.target.result);
        state = {
          ...structuredClone(defaultState),
          ...imported,
          tasks: Array.isArray(imported.tasks) ? imported.tasks.map(migrateTask) : [],
          projects: Array.isArray(imported.projects) ? imported.projects.map(migrateProject) : [],
          recipeFolders: Array.isArray(imported.recipeFolders) ? imported.recipeFolders : [],
          writingRoot: (imported.writingRoot && typeof imported.writingRoot === 'object') ? imported.writingRoot : { folders: [], docs: [] },
          historySnapshots: imported.historySnapshots || {},
          monthlyAlarmsTriggered: imported.monthlyAlarmsTriggered || {}
        };
        saveState(); applyTheme(state.theme); renderAll(); alert('Backup importado com sucesso!');
      } catch (err) { alert('Arquivo JSON inválido.'); }
    };
    reader.readAsText(file); e.target.value = '';
  });

  document.querySelectorAll('[data-close-modal]').forEach(btn => btn.addEventListener('click', () => document.getElementById(btn.dataset.closeModal).classList.add('hidden')));
  const lb = document.getElementById('lightbox');
  if (lb) lb.addEventListener('click', () => { lb.hidden = true; lb.classList.add('hidden'); });

  setInterval(() => { if (state.activeTab === 'diario') renderDailyView(); }, 30000);
  renderAll();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}


/* ==========================================================================
   Integração Automação iOS (Apple Pay / Pix / Cartão -> Aba Finanças)
   ========================================================================== */
function parseAmountToFloat(raw) {
  const cleaned = String(raw || '').replace(/[^\d,.-]/g, '').trim();
  if (!cleaned) return NaN;
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

function handleIncomingFinanceImport() {
  const params = new URLSearchParams(window.location.search);
  const tabParam = (params.get('tab') || '').toLowerCase();
  const isFinanceImport = (tabParam === 'dinheiro' || tabParam === 'financas') && params.get('addTx') === '1';
  if (!isFinanceImport) return false;

  const flow = params.get('type') === 'in' ? 'in' : 'out';
  const amount = parseAmountToFloat(params.get('amount') || '0');
  if (!Number.isFinite(amount) || amount <= 0) return false;

  const title = (params.get('title') || (flow === 'in' ? 'Recebimento' : 'Compra')).trim();
  const payment = (params.get('payment') || 'Cartão de crédito').trim();
  const category = (params.get('category') || '').trim();
  const notesParts = [];
  if (payment) notesParts.push(payment);
  if (category) notesParts.push(category);
  notesParts.push('Adicionado via Automação iOS');

  const payload = {
    id: uid('id'),
    title,
    flow,
    amount,
    notes: notesParts.join(' · '),
    updatedAt: Date.now()
  };

  if (!Array.isArray(state.finances)) state.finances = [];
  state.finances.unshift(payload);
  state.activeTab = 'dinheiro';
  saveState();

  // Limpa os parâmetros da URL para não duplicar caso recarregue a página
  history.replaceState({}, '', window.location.pathname);

  const valFmt = amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  setTimeout(() => {
    alert(`${flow === 'in' ? 'Entrada' : 'Saída'} de ${valFmt} (${title}) adicionada em Finanças!`);
  }, 150);

  return true;
}
