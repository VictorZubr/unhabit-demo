'use strict';

const byId = id => document.getElementById(id);
const storageKey = 'unhabit.prototype.v1';
const demoEmail = 'demo@example.com';
const dayMs = 86400000;
const undoMs = 10000;
const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const clockFormat = new Intl.DateTimeFormat('ru', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

function initialState() {
  return {
    accounts: {}, user: null, challenge: null,
    clocks: { guest: null },
    allowOvernight: true, failOnce: false
  };
}

function read() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? initialState();
  } catch {
    byId('storage-error').textContent = 'Не удалось прочитать данные. Проверь доступ к хранилищу браузера.';
    return initialState();
  }
}

let state = read();
let screen;
let noticeTimer;
const habit = () => state.accounts[state.user];

// Publish the new state only after the browser accepts the write.
function update(change) {
  const next = structuredClone(state);
  change(next);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    state = next;
    byId('storage-error').textContent = '';
    return true;
  } catch {
    byId('storage-error').textContent = 'Изменения не сохранены. Проверь, доступно ли место в браузере, и попробуй ещё раз.';
    return false;
  }
}

function notice(message = '') {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  if (message) noticeTimer = setTimeout(() => notice(), 2800);
}

function show(id, message) {
  screen = id;
  for (const section of document.querySelectorAll('main > section')) {
    section.hidden = section.id !== id;
  }
  byId('settings-button').hidden = !state.user || id === 'settings';
  byId('back').hidden = id !== 'settings';
  byId('back').lastChild.textContent = habit() ? 'Сегодня' : 'К созданию';
  if (id === 'verify') {
    byId('recipient').textContent = state.challenge.email;
    byId('test-code').textContent = state.challenge.code;
    byId('code').value = '';
  }
  if (id === 'settings') {
    byId('address').textContent = state.user;
    byId('edit-form').hidden = byId('delete-habit').hidden = !habit();
    byId('edit').value = habit()?.plan ?? '';
  }
  if (id === 'today') {
    byId('habit-title').textContent = habit().name;
    expandTitle(false);
    byId('definition').textContent = habit().episode;
    byId('my-plan').textContent = habit().plan;
    byId('undos').replaceChildren();
    renderDay(now());
  }
  const heading = byId(id).querySelector('h1');
  document.title = (id === 'today' ? 'Сегодня' : heading.textContent) + ' · Unhabit';
  window.scrollTo(0, 0);
  heading.focus({ preventScroll: true });
  notice(message);
  tick();
}

function expandTitle(expanded) {
  const title = byId('habit-title');
  title.classList.toggle('expanded', expanded);
  const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
  byId('expand').hidden = !expanded && title.scrollHeight < 3.5 * lineHeight;
  byId('expand').setAttribute('aria-expanded', String(expanded));
  byId('expand').textContent = expanded ? 'Свернуть название' : 'Показать название целиком';
}

byId('expand').onclick = () => expandTitle(!byId('habit-title').classList.contains('expanded'));
window.addEventListener('resize', () => {
  if (screen === 'today' && !byId('habit-title').classList.contains('expanded')) expandTitle(false);
});

function home(message) {
  const entry = state.challenge ? 'verify' : 'login';
  show(state.user ? (habit() ? 'today' : 'create') : entry, message);
}

function error(field, message) {
  byId(field.id + '-error').textContent = message;
  field.setAttribute('aria-invalid', String(Boolean(message)));
}

function resetForms() {
  for (const form of document.querySelectorAll('main form')) form.reset();
  for (const input of document.querySelectorAll('main [aria-invalid]')) error(input, '');
  for (const warning of document.querySelectorAll('.save-error')) warning.textContent = '';
}

for (const field of document.querySelectorAll('main input, main textarea')) {
  field.oninput = () => error(field, '');
}

function onSubmit(id, handle) {
  byId(id).onsubmit = event => {
    event.preventDefault();
    handle();
  };
}

// The challenge is local to this prototype. Only the latest code works.
function sendCode(email, repeated = false) {
  let code;
  do {
    code = String(Math.floor(Math.random() * 900000) + 100000);
  } while (code === state.challenge?.code);
  if (!update(s => { s.challenge = { email, code }; })) return;
  error(byId('code'), '');
  show('verify', repeated ? 'Новый код отправлен' : '');
  byId('code').focus();
}

onSubmit('email-form', () => {
  const email = byId('email').value.trim().toLowerCase();
  if (!byId('email').validity.valid || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
      /^\.|\.\.|\.@/.test(email)) {
    error(byId('email'), 'Укажи адрес в формате name@example.com');
    byId('email').focus();
    return;
  }
  sendCode(email);
});

byId('change-email').onclick = () => {
  const email = state.challenge.email;
  if (!update(s => { s.challenge = null; })) return;
  show('login');
  byId('email').value = email;
  byId('email').focus();
};
byId('resend').onclick = () => sendCode(state.challenge.email, true);

onSubmit('code-form', () => {
  const code = byId('code').value.trim();
  if (code !== state.challenge.code) {
    error(byId('code'), /^\d{6}$/.test(code) ? 'Код не подошёл. Проверь последнее письмо.' : 'Введи шесть цифр из письма.');
    byId('code').focus();
    byId('code').select();
    return;
  }
  if (!update(s => {
    s.user = s.challenge.email;
    if (!(s.user in s.accounts) && s.clocks.guest) s.clocks[s.user] = s.clocks.guest;
    s.clocks.guest = null;
    s.accounts[s.user] ??= null;
    s.challenge = null;
  })) return;
  resetForms();
  home();
});

// Habit forms
const required = {
  name: 'Дай привычке название.',
  episode: 'Опиши, какое действие будешь отмечать.',
  plan: 'Запиши, что сделаешь вместо привычного действия.',
  edit: 'Запиши свой план.'
};

function saveForm(form, change, success) {
  const warning = form.querySelector('.save-error');
  warning.textContent = '';
  for (const field of form.querySelectorAll('[required]')) {
    const empty = !field.value.trim();
    error(field, empty ? required[field.id] : '');
  }
  const firstInvalid = form.querySelector('[aria-invalid="true"]');
  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }
  if (state.failOnce) {
    update(s => { s.failOnce = false; });
    warning.textContent = 'Не удалось сохранить. Текст остался в форме. Попробуй ещё раз.';
    warning.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (!update(change)) return;
  resetForms();
  home(success);
}

onSubmit('habit-form', () => saveForm(byId('habit-form'), s => {
  s.accounts[s.user] = {
    name: byId('name').value.trim(),
    episode: byId('episode').value.trim(),
    plan: byId('plan').value.trim(),
    start: localDay(now()), marks: {}
  };
}, 'Привычка создана'));

onSubmit('edit-form', () => saveForm(byId('edit-form'), s => {
  s.accounts[s.user].plan = byId('edit').value.trim();
}, 'План сохранён'));

// Calendar arithmetic uses local dates. Undo uses elapsed milliseconds.
function clock() {
  return state.clocks[state.user ?? 'guest'] ?? { pausedAt: null, offset: 0 };
}

function now() {
  const { pausedAt, offset } = clock();
  return new Date(pausedAt ?? Date.now() + offset);
}

function localDay(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;
}

function result({ start, marks }, today) {
  const days = Math.min(30, Math.max(0, today - start));
  let clear = days;
  for (let day = today - days; day < today; day++) {
    if (day in marks) clear--;
  }
  return { days, clear };
}

function periodText(days) {
  if (!days) return 'Первый результат появится завтра';
  if (days === 1) return 'За вчера';
  const unit = days % 10 === 1 && days !== 11 ? 'завершённый день' : 'завершённых дней';
  return 'За последние ' + days + ' ' + unit;
}

function remaining(date, day) {
  const today = localDay(date);
  const elapsed = date.getTime() - habit().marks[day];
  if (day !== today && !(day === today - 1 && state.allowOvernight)) return 0;
  return elapsed >= 0 && elapsed < undoMs ? Math.ceil((undoMs - elapsed) / 1000) : 0;
}

let displayedDay;

function renderDay(date) {
  const today = localDay(date);
  displayedDay = today;
  byId('date').textContent = dateFormat.format(date);
  const marked = today in habit().marks;
  byId('mark').hidden = marked;
  byId('marked').hidden = !marked;
  const { days, clear } = result(habit(), today);
  byId('period').textContent = periodText(days);
  byId('score').textContent = days ? clear + ' из ' + days : '';
  renderUndos(date);
}

// Keep the same button (and keyboard focus) while its countdown changes.
function renderUndos(date) {
  const today = localDay(date);
  for (const row of Array.from(byId('undos').children)) {
    if (remaining(date, Number(row.dataset.day))) continue;
    const focused = row.contains(document.activeElement);
    row.remove();
    if (focused) (byId('mark').hidden ? byId('marked') : byId('mark')).focus();
  }
  for (const day of [today - 1, today]) {
    const seconds = remaining(date, day);
    if (!seconds) continue;
    let row = byId('undo-' + day);
    if (!row) {
      row = document.createElement('div');
      row.className = 'undo';
      row.id = 'undo-' + day;
      row.dataset.day = day;
      const button = document.createElement('button');
      button.className = 'quiet';
      button.textContent = 'Отменить';
      button.onclick = () => undo(day);
      row.append(document.createElement('span'), button);
      byId('undos').append(row);
    }
    const label = day === today ? 'За сегодня' : 'За вчера';
    const text = label + ' · ' + seconds + ' с';
    if (row.firstChild.textContent !== text) {
      row.firstChild.textContent = text;
      row.querySelector('button').setAttribute('aria-label', 'Отменить отметку ' + label.toLowerCase());
    }
  }
}

byId('mark').onclick = () => {
  const date = now();
  const day = localDay(date);
  if (day in habit().marks) return;
  if (!update(s => { s.accounts[s.user].marks[day] = date.getTime(); })) return;
  notice();
  renderDay(date);
  byId('undo-' + day).querySelector('button').focus();
};

function undo(day) {
  const date = now();
  if (!remaining(date, day)) {
    renderDay(date);
    notice('Время для отмены прошло');
    return;
  }
  if (!update(s => { delete s.accounts[s.user].marks[day]; })) return;
  renderDay(date);
  notice('Отметка отменена');
}

function tick() {
  const date = now();
  if (screen === 'today') {
    if (localDay(date) !== displayedDay) renderDay(date);
    else renderUndos(date);
  }
  const time = clockFormat.format(date);
  const { pausedAt, offset } = clock();
  const badge = pausedAt !== null ? 'Пауза · ' + time : offset ? time : '';
  if (byId('clock-badge').textContent !== badge) byId('clock-badge').textContent = badge;
  if (byId('demo').open && byId('clock').textContent !== time) byId('clock').textContent = time;
}

// Settings and confirmations
byId('settings-button').onclick = () => {
  error(byId('edit'), '');
  byId('edit-form').querySelector('.save-error').textContent = '';
  show('settings');
};
byId('back').onclick = () => home();

function confirmAction(title, description, accept, action) {
  const dialog = byId('confirm');
  byId('question').textContent = title;
  byId('consequence').textContent = description;
  byId('accept').textContent = accept;
  dialog.returnValue = '';
  dialog.onclose = () => {
    if (dialog.returnValue === 'accept') action();
  };
  dialog.showModal();
}

function leave(remove) {
  if (!update(s => {
    if (remove) {
      delete s.accounts[s.user];
      delete s.clocks[s.user];
    }
    s.user = null;
    s.failOnce = false;
  })) return;
  resetForms();
  home(remove ? 'Аккаунт удалён' : 'Ты вышел из аккаунта');
}

byId('logout').onclick = () => leave(false);
byId('delete-account').onclick = () => confirmAction(
  'Удалить аккаунт?', 'Аккаунт и все его данные исчезнут навсегда. Восстановить их не получится.',
  'Удалить аккаунт', () => leave(true)
);
byId('delete-habit').onclick = () => confirmAction(
  'Удалить привычку?', 'План и история отметок исчезнут навсегда. Аккаунт останется, и ты сможешь создать новую привычку.',
  'Удалить привычку', () => {
    if (!update(s => { s.accounts[s.user] = null; })) return;
    resetForms();
    home('Привычка удалена');
  }
);

// Demo controls
const demo = byId('demo');
byId('open-demo').onclick = () => {
  byId('demo-code').textContent = state.challenge ? 'Тестовый код · ' + state.challenge.code : 'Код появится после запроса на экране входа.';
  byId('fail').checked = state.failOnce;
  byId('allow').checked = state.allowOvernight;
  byId('pause').textContent = clock().pausedAt === null ? 'Пауза' : 'Продолжить';
  demo.showModal();
  demo.scrollTop = 0;
  tick();
};
byId('close-demo').onclick = () => demo.close();
demo.onclick = event => {
  if (event.clientX < demo.getBoundingClientRect().left && event.target === demo) demo.close();
};
byId('fail').onchange = () => update(s => { s.failOnce = byId('fail').checked; });
byId('allow').onchange = () => {
  update(s => { s.allowOvernight = byId('allow').checked; });
  tick();
};

function moveClock(change, paused = clock().pausedAt !== null) {
  const date = now();
  change(date);
  if (!update(s => {
    s.clocks[s.user ?? 'guest'] = paused ? { pausedAt: date.getTime(), offset: 0 } :
      { pausedAt: null, offset: date.getTime() - Date.now() };
  })) return;
  demo.close();
  tick();
  if (screen === 'today') byId('habit-title').focus();
}

byId('pause').onclick = () => moveClock(() => {}, clock().pausedAt === null);
byId('four').onclick = () => moveClock(d => d.setTime(d.getTime() + 4000));
byId('ten').onclick = () => moveClock(d => d.setTime(d.getTime() + undoMs));
byId('midnight').onclick = () => moveClock(d => {
  if (d.getHours() === 23 && d.getMinutes() === 59 && d.getSeconds() >= 57) d.setDate(d.getDate() + 1);
  d.setHours(23, 59, 57, 0);
}, true);
byId('next-day').onclick = () => moveClock(d => {
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
});

function startDemo(change) {
  if (!update(change)) return;
  demo.close();
  resetForms();
  home();
}

byId('new-user').onclick = () => {
  startDemo(s => {
    s.user = s.challenge = null;
    s.failOnce = false;
  });
  let number = 1;
  while (('user' + number + '@example.com') in state.accounts) number++;
  byId('email').value = 'user' + number + '@example.com';
  byId('email').focus();
};

byId('load-example').onclick = () => startDemo(s => {
  const preset = byId('history').value;
  const start = localDay(new Date()) - (preset === 'mixed' ? 38 : Number(preset)) + 1;
  const episodes = { 10: [9], 31: [1], 32: [1], mixed: [1, 8, 12, 21, 33] };
  const marks = {};
  for (const day of episodes[preset] ?? []) marks[start + day - 1] = 0;
  s.accounts[demoEmail] = {
    name: 'Без ленты в постели',
    episode: 'Лёг в кровать и открыл соцсеть',
    plan: 'Отложу телефон и прочту одну страницу книги',
    start, marks
  };
  s.user = demoEmail;
  s.challenge = null;
  delete s.clocks[demoEmail];
  s.failOnce = false;
});

byId('reset').onclick = () => confirmAction(
  'Сбросить демоданные?', 'Все аккаунты прототипа в этом браузере, планы и история будут удалены. Часы вернутся к местному времени.',
  'Сбросить', () => startDemo(s => Object.assign(s, initialState()))
);

window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  state = read();
  byId('confirm').close('cancel');
  demo.close();
  resetForms();
  home();
});
document.addEventListener('visibilitychange', tick);
window.addEventListener('pageshow', tick);
home();
setInterval(tick, 200);
