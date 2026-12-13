'use strict';

const byId = id => document.getElementById(id);
const storageKey = 'unhabit.prototype.v1';
const demoEmail = 'demo@example.com';
const dayMs = 86400000;
const undoMs = 10000;
const habitLimit = 3;
const dateFormat = () => new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const clockFormat = () => new Intl.DateTimeFormat('ru', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

function initialState() {
  return {
    accounts: {}, user: null, codes: {},
    clocks: { guest: null },
    allowOvernight: true, failure: ''
  };
}

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey)) ?? initialState();
    // In the first prototype each account held a single habit or null.
    for (const [email, value] of Object.entries(saved.accounts)) {
      if (!Array.isArray(value)) saved.accounts[email] = value ? [value] : [];
      saved.accounts[email].forEach((habit, i) => { habit.id ??= 'legacy-' + i; });
    }
    saved.codes ??= {};
    delete saved.challenge;
    delete saved.failOnce;
    return saved;
  } catch {
    byId('storage-error').textContent = 'Не удалось прочитать данные. Проверь доступ к хранилищу браузера.';
    return initialState();
  }
}

let state = read();
let screen;
let recipient;
const pending = new Map(); // Only this tab owns unsent actions.
const findHabit = id => currentHabits()?.find(habit => habit.id === id);
const failure = operation => state.failure === operation && update(s => { s.failure = ''; });
let noticeTimer;
const currentHabits = () => state.accounts[state.user];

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

function notice(message = '', append = false) {
  clearTimeout(noticeTimer);
  const target = byId('notice');
  (document.querySelector('dialog[open]') ?? document.body).append(target);
  if (!append || !target.hasAttribute('data-episode')) target.replaceChildren();
  target.toggleAttribute('data-episode', append);
  if (message) {
    const line = document.createElement('div');
    line.textContent = message;
    target.append(line);
  }
  if (message) noticeTimer = setTimeout(() => notice(), 5000);
}

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('close', () => {
    if (dialog.contains(byId('notice'))) document.body.append(byId('notice'));
  });
}

function show(id, message) {
  screen = id;
  for (const section of document.querySelectorAll('main > section')) {
    section.hidden = section.id !== id;
  }
  byId('settings-button').hidden = id !== 'today';
  byId('back').hidden = id !== 'settings' && id !== 'create';
  if (id === 'verify') {
    byId('recipient').textContent = recipient;
    byId('code').value = '';
    error(byId('code'), '');
  }

  if (id === 'settings') byId('address').textContent = state.user;
  if (id === 'today') renderList();
  const heading = byId(id).querySelector('h1');
  document.title = (id === 'today' ? 'Сегодня' : heading.textContent) + ' · Unhabit';
  window.scrollTo(0, 0);
  heading.focus({ preventScroll: true });
  if (message || !state.user || !byId('notice').hasAttribute('data-episode')) notice(message);
  tick();
}

function home(message) {
  show(state.user ? 'today' : 'login', message);
}

function loadList(initial = false) {
  const warning = byId('load-warning');
  if (failure('load')) {
    if (initial) show('loading');
    warning.querySelector('p').textContent = screen === 'loading'
      ? 'Не удалось загрузить привычки.'
      : 'Не удалось обновить данные. Показаны последние загруженные данные.';
    warning.hidden = false;
    return;
  }
  warning.hidden = true;
  if (initial || screen === 'loading') home();
  else if (screen === 'today') renderList();
}

byId('retry').onclick = () => loadList();
byId('refresh-list').onclick = () => {
  demo.close();
  loadList();
};

function error(field, message) {
  byId(field.id + '-error').textContent = message;
  field.setAttribute('aria-invalid', String(Boolean(message)));
}

function resetForms() {
  for (const form of document.querySelectorAll('main form')) form.reset();
  for (const input of document.querySelectorAll('main [aria-invalid]')) error(input, '');
  for (const warning of document.querySelectorAll('.save-error')) warning.textContent = '';
}

for (const field of document.querySelectorAll('main input, main textarea, #edit-form input, #edit-form textarea')) {
  field.oninput = () => error(field, '');
}

function onSubmit(id, handle) {
  byId(id).onsubmit = event => {
    event.preventDefault();
    handle();
  };
}

// Test codes are local. Only the current screen remembers the recipient.
const attempts = 5;
const challenge = () => state.codes[recipient];
const validCode = () => challenge()?.code && challenge().left > 0 && +now() < challenge().expires;
const waitSeconds = () => Math.max(0, Math.ceil(((challenge()?.retryAt ?? 0) - now()) / 1000));

function renderCode() {
  const entry = challenge();
  const wait = waitSeconds();
  const resend = byId('resend');
  resend.disabled = wait > 0;
  const label = wait ? 'Отправить код ещё раз через ' + wait + ' с' : 'Отправить код ещё раз';
  if (resend.textContent !== label) resend.textContent = label;
  const message = !entry?.code ? 'Нужен новый код.' : !entry.left
    ? 'Попытки закончились. Запроси новый код.'
    : !validCode() ? 'Срок действия кода истёк. Запроси новый код.'
    : 'В демо письмо не придёт. Тестовый код ' + entry.code + ' · Осталось попыток — ' + entry.left;
  const hint = byId('test-code');
  if (hint.textContent !== message) hint.textContent = message;
}

function sendCode(email, repeated = false) {
  notice();
  recipient = email;
  const reuse = !repeated && validCode();
  if (!reuse && !waitSeconds()) {
    if (failure('code')) {
      update(s => { delete s.codes[email]; });
      const field = byId(repeated ? 'code' : 'email');
      error(field, 'Не удалось отправить код. Попробуй ещё раз.');
      tick();
      return;
    }
    let code;
    do {
      code = String(Math.floor(Math.random() * 900000) + 100000);
    } while (code === challenge()?.code);
    const sent = +now();
    if (!update(s => {
      s.codes[email] = { code, left: attempts, expires: sent + 600000, retryAt: sent + 60000 };
    })) return;
  }
  show('verify', reuse ? 'Код уже отправлен. Проверь последнее письмо.' : repeated ? 'Новый код отправлен' : '');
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
  show('login');
  byId('email').value = recipient;
  byId('email').focus();
};
byId('resend').onclick = () => sendCode(recipient, true);

onSubmit('code-form', () => {
  notice();
  const field = byId('code');
  const code = field.value.trim();
  if (!validCode()) {
    renderCode();
    return;
  }
  if (!/^\d{6}$/.test(code) || code !== challenge().code) {
    const complete = /^\d{6}$/.test(code);
    if (complete) update(s => { s.codes[recipient].left--; });
    error(field, complete ? 'Код не подошёл. Проверь последнее письмо.' : 'Введи шесть цифр из письма.');
    renderCode();
    field.focus();
    field.select();
    return;
  }
  if (!update(s => {
    s.user = recipient;
    if (!(s.user in s.accounts) && s.clocks.guest) s.clocks[s.user] = s.clocks.guest;
    s.clocks.guest = null;
    s.accounts[s.user] ??= [];
    // Consuming a code must not bypass the per-address resend cooldown.
    s.codes[recipient] = { retryAt: s.codes[recipient].retryAt };
  })) return;
  resetForms();
  loadList(true);
});

// Habit forms
const required = {
  name: 'Дай привычке название.',
  episode: 'Опиши, какое действие будешь отмечать.',
  plan: 'Запиши, что сделаешь вместо привычного действия.'
};
const limits = { name: 50, episode: 200, plan: 300 };

function saveForm(editing) {
  const form = byId(editing ? 'edit-form' : 'habit-form');
  const warning = form.querySelector('.save-error');
  warning.textContent = '';
  const values = {};
  let invalid;
  for (const [key, limit] of Object.entries(limits)) {
    const field = byId((editing ? 'edit-' : '') + key);
    const value = field.value.trim();
    const message = !value ? required[key] : [...value].length > limit ? 'Максимум ' + limit + ' символов.' : '';
    error(field, message);
    if (message) invalid ??= field;
    values[key] = value;
  }
  if (invalid) return invalid.focus();
  if (!editing && currentHabits().length >= habitLimit) {
    resetForms();
    return home('Можно добавить не больше трёх привычек.');
  }
  if (failure(editing ? 'edit' : 'create')) {
    warning.textContent = 'Не удалось сохранить. Текст остался в форме. Попробуй ещё раз.';
    warning.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (!update(s => {
    const habits = s.accounts[s.user];
    if (editing) Object.assign(habits.find(h => h.id === selectedId), values);
    else habits.push({ id: crypto.randomUUID(), ...values, start: localDay(now()), marks: {} });
  })) return;
  if (editing) {
    details.close();
    renderList();
    list.children[currentHabits().findIndex(h => h.id === selectedId)].querySelector('.open-plan').focus();
    notice('Привычка изменена');
  } else {
    resetForms();
    home('Привычка создана');
  }
}

onSubmit('habit-form', () => saveForm(false));
onSubmit('edit-form', () => saveForm(true));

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

const list = byId('habits');
const details = byId('details');
let selectedId;
let displayedDay;

function renderList() {
  const habits = currentHabits();
  const full = habits.length >= habitLimit;
  byId('empty').hidden = habits.length !== 0;
  byId('limit').hidden = !full;
  byId('add').hidden = full;
  byId('add').classList.toggle('primary', !habits.length);
  list.replaceChildren();
  habits.forEach((habit, index) => {
    const row = byId('habit-row').content.firstElementChild.cloneNode(true);
    const sameName = habits.some(other => other !== habit && other.name === habit.name);
    const labelName = sameName ? habit.name + ', позиция ' + (index + 1) : habit.name;
    row.querySelector('.habit-name').textContent = habit.name;
    row.querySelector('.preview').textContent = habit.plan;
    for (const [selector, label, action] of [
      ['.open-plan', 'Открыть план', openPlan],
      ['.mark', 'Оступился', mark],
      ['.remove', 'Удалить привычку', removeHabit],
      ['.cancel-mark', 'Отменить отметку', cancelMark],
      ['.save-mark', 'Записать сейчас', saveMark]
    ]) {
      const button = row.querySelector(selector);
      button.setAttribute('aria-label', label + ' — ' + labelName);
      button.onclick = () => action(habit.id);
    }
    list.append(row);
  });
  renderDay(now());
}

byId('add').onclick = () => {
  if (currentHabits().length >= habitLimit) return;
  resetForms();
  show('create');
};

function openPlan(id) {
  selectedId = id;
  const habit = findHabit(id);
  byId('habit-title').textContent = habit.name;
  byId('my-plan').textContent = habit.plan;
  byId('definition').textContent = habit.episode;
  byId('view-plan').hidden = false;
  byId('edit-form').hidden = true;
  if (!details.open) details.showModal();
  details.scrollTop = 0;
}

byId('close-plan').onclick = byId('done').onclick = () => details.close();
byId('change-plan').onclick = () => {
  byId('view-plan').hidden = true;
  byId('edit-form').hidden = false;
  byId('edit-form').querySelector('.save-error').textContent = '';
  for (const key of Object.keys(limits)) {
    const field = byId('edit-' + key);
    field.value = findHabit(selectedId)[key];
    error(field, '');
  }
  byId('edit-name').focus();
};
byId('cancel-edit').onclick = () => {
  openPlan(selectedId);
  byId('change-plan').focus();
};

function scoreText(habit, today) {
  const { days, clear } = result(habit, today);
  if (!days) return 'Первый результат появится завтра';
  return 'Дни без отметок · ' + clear + ' из ' + days;
}

function elapsed(entry, date) {
  return date.getTime() - entry.at;
}

function expired(entry, date) {
  return elapsed(entry, date) > undoMs || (!state.allowOvernight && localDay(date) > entry.day);
}

function renderDay(date) {
  const today = localDay(date);
  displayedDay = today;
  byId('date').textContent = dateFormat().format(date);
  currentHabits().forEach((habit, index) => {
    const row = list.children[index];
    const marked = today in habit.marks;
    const entry = pending.get(habit.id);
    row.querySelector('.mark').hidden = marked || !!entry || today < habit.start;
    row.querySelector('.marked').hidden = !marked;
    const unavailable = row.querySelector('.unavailable');
    unavailable.hidden = today >= habit.start;
    if (!unavailable.hidden) {
      const start = new Date(habit.start * dayMs);
      unavailable.textContent = 'Отмечать можно с ' + start.toLocaleDateString('ru', {
        timeZone: 'UTC', day: 'numeric', month: 'long'
      });
    }
    row.querySelector('.result span').textContent = scoreText(habit, today);
    row.querySelector('.pending').hidden = !entry;
  });
  renderTimers(date);
}

function renderTimers(date) {
  const today = localDay(date);
  currentHabits().forEach((habit, index) => {
    const entry = pending.get(habit.id);
    if (!entry) return;
    const box = list.children[index].querySelector('.pending');
    const label = box.querySelector('span');
    const when = today === entry.day ? 'сегодня' : today === entry.day + 1 ? 'вчера'
      : new Date(entry.day * dayMs).toLocaleDateString('ru', { timeZone: 'UTC' });
    const seconds = Math.max(1, Math.ceil((undoMs - elapsed(entry, date)) / 1000));
    box.querySelector('div').hidden = entry.sending;
    const text = entry.sending ? 'Сохраняем эпизод…'
      : 'Эпизод за ' + when + ' будет записан через ' + seconds + ' с';
    if (label.textContent !== text) label.textContent = text;
  });
}

function mark(id) {
  const date = now();
  const day = localDay(date);
  const habit = findHabit(id);
  if (!habit || day < habit.start || day in habit.marks || pending.has(id)) return;
  pending.set(id, { day, at: +date, sending: false });
  renderDay(date);
  list.children[currentHabits().indexOf(habit)].querySelector('.cancel-mark').focus();
}

function cancelMark(id) {
  const entry = pending.get(id);
  if (!entry || entry.sending) return;
  const date = now();
  if (expired(entry, date)) return saveMark(id);
  pending.delete(id);
  renderDay(date);
  list.children[currentHabits().indexOf(findHabit(id))].querySelector('.mark:not([hidden])')?.focus();
  notice('Отметка отменена · ' + findHabit(id).name);
}

function saveMark(id) {
  const entry = pending.get(id);
  if (!entry || entry.sending) return;
  entry.sending = true;
  if (screen === 'today') renderTimers(now());
  // A short stand-in for an in-flight request. Removal or logout invalidates this entry.
  setTimeout(() => {
    if (pending.get(id) !== entry || !findHabit(id)) return;
    pending.delete(id);
    const name = findHabit(id).name;
    const saved = !failure('mark') && update(s => {
      const habit = s.accounts[s.user].find(h => h.id === id);
      habit.marks[entry.day] ??= entry.at;
    });
    const date = now();
    if (screen === 'today') renderDay(date);
    const problem = localDay(date) === entry.day
      ? 'Не удалось записать эпизод. Попробуй ещё раз.'
      : 'Не удалось записать эпизод за прошлый день. Этот день уже завершён.';
    notice((saved ? 'Эпизод записан' : problem) + ' · ' + name, true);
  }, 200);
}

function tick() {
  const date = now();
  if (screen === 'verify') renderCode();
  for (const [id, entry] of pending) {
    if (!entry.sending && expired(entry, date)) saveMark(id);
  }
  if (screen === 'today') {
    if (localDay(date) !== displayedDay) renderDay(date);
    else if (pending.size) renderTimers(date);
  }
  const { pausedAt, offset } = clock();
  if (!demo.open && pausedAt === null && !offset && !byId('clock-badge').textContent) return;
  const time = clockFormat().format(date);
  const badge = pausedAt !== null ? 'Пауза · ' + time : offset ? time : '';
  if (byId('clock-badge').textContent !== badge) byId('clock-badge').textContent = badge;
  if (demo.open && byId('clock').textContent !== time) byId('clock').textContent = time;
}

// Settings and confirmations
byId('settings-button').onclick = () => show('settings');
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
  if (failure(remove ? 'delete' : 'logout')) {
    return notice(remove ? 'Не удалось удалить аккаунт. Попробуй ещё раз.' : 'Не удалось выйти из аккаунта. Попробуй ещё раз.');
  }
  if (!update(s => {
    if (remove) {
      delete s.accounts[s.user];
      delete s.clocks[s.user];
      delete s.codes[s.user];
    }
    if (!remove && s.clocks[s.user]) s.clocks.guest = s.clocks[s.user];
    s.user = null;
  })) return;
  pending.clear();
  byId('load-warning').hidden = true;
  resetForms();
  home(remove ? 'Аккаунт удалён' : 'Ты вышел из аккаунта');
}

byId('logout').onclick = () => leave(false);
byId('delete-account').onclick = () => confirmAction(
  'Удалить аккаунт?', 'Аккаунт и все его данные исчезнут навсегда. Восстановить их не получится.',
  'Удалить аккаунт', () => leave(true)
);
function removeHabit(id) {
  const { name } = findHabit(id);
  confirmAction('Удалить привычку?', '«' + name + '» и её история исчезнут навсегда. Восстановить план и отметки не получится.',
    'Удалить привычку', () => {
      if (failure('remove')) return notice('Не удалось удалить привычку. Попробуй ещё раз.');
      if (!update(s => { s.accounts[s.user] = s.accounts[s.user].filter(h => h.id !== id); })) return;
      pending.delete(id);
      home('Привычка удалена');
    });
}

// Demo controls
const demo = byId('demo');
byId('open-demo').onclick = () => {
  byId('demo-code').textContent = screen === 'verify' && validCode()
    ? 'Тестовый код · ' + challenge().code : 'Код появится после запроса на экране входа.';
  byId('fail').value = state.failure || '';
  byId('refresh-list').hidden = !state.user;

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
byId('fail').onchange = () => update(s => { s.failure = byId('fail').value; });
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
  if (screen === 'today') byId('today').querySelector('h1').focus();
}

byId('pause').onclick = () => moveClock(() => {}, clock().pausedAt === null);
byId('one').onclick = () => moveClock(d => d.setTime(d.getTime() + 1000));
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
  notice();
  pending.clear();
  byId('load-warning').hidden = true;
  demo.close();
  resetForms();
  home();
}

byId('new-user').onclick = () => {
  startDemo(s => {
    s.user = null;
  });
  let number = 1;
  while (('user' + number + '@example.com') in state.accounts ||
         ('user' + number + '@example.com') in state.codes) number++;
  byId('email').value = 'user' + number + '@example.com';
  byId('email').focus();
};

byId('load-example').onclick = () => startDemo(s => {
  const preset = byId('history').value;
  const start = localDay(new Date()) - (preset === 'mixed' ? 38 : Number(preset)) + 1;
  const episodes = { 10: [9], 31: [1], 32: [1], mixed: [1, 8, 12, 21, 33] };
  const marks = {};
  for (const day of episodes[preset] ?? []) marks[start + day - 1] = 0;
  s.accounts[demoEmail] = [{
    name: 'Без ленты в постели',
    episode: 'Лёг в кровать и открыл соцсеть',
    plan: 'Отложу телефон и прочту одну страницу книги',
    start, marks
  }];
  if (byId('three').checked) {
    const today = localDay(new Date());
    s.accounts[demoEmail].push({
      name: 'Без сладкого вечером',
      episode: 'После ужина съел сладкое',
      plan: 'Заварю мятный чай и выйду на балкон',
      start: today - 12, marks: { [today - 8]: 0, [today - 3]: 0 }
    }, {
      name: 'Без утренних новостей',
      episode: 'Открыл новости до завтрака',
      plan: 'Оставлю телефон на зарядке и приготовлю завтрак',
      start: today, marks: {}
    });
  }
  s.user = demoEmail;
  for (const habit of s.accounts[demoEmail]) habit.id = crypto.randomUUID();
  delete s.clocks[demoEmail];
});

byId('reset').onclick = () => confirmAction(
  'Сбросить демоданные?', 'Все аккаунты прототипа в этом браузере, планы и история будут удалены. Часы вернутся к местному времени.',
  'Сбросить', () => startDemo(s => Object.assign(s, initialState()))
);

window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  const user = state.user;
  state = read();
  if (user !== state.user) {
    pending.clear();
    byId('confirm').close('cancel');
    details.close();
    demo.close();
    byId('load-warning').hidden = true;
    resetForms();
    home();
    return;
  }
  if (!user) return tick();
  for (const id of pending.keys()) if (!findHabit(id)) pending.delete(id);
  if (details.open && !findHabit(selectedId)) {
    details.close();
    notice('Эта привычка была удалена на другом устройстве.');
  } else if (details.open && byId('edit-form').hidden) {
    openPlan(selectedId);
  }
  if (screen === 'today') renderList();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.user) loadList();
  tick();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
  else tick();
});
if (state.user) loadList(true);
else home();
setInterval(tick, 200);
