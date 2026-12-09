/* برا السالفة — منطق اللعبة
   كل الحالة في مكان واحد، والحفظ في localStorage. */
'use strict';

/* ================= أدوات ================= */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const SITE_URL = 'https://bara-el-salfa.wasmer.app/';
const AVATARS = ['🦊','🐺','🐼','🦁','🐯','🦝','🦄','🐮','🐸','🦋','👻','🤖','👾','🎭','💀','🧙','🧛','🧟','🥷','🦸'];
const DEFAULT_NAMES = ['عمر','محمد','أحمد','علي','كريم','سارة','نورة','ريم','خالد','ياسر'];
const MAX_PLAYERS = 12;
const DEFAULT_SETTINGS = { catId: 'food', outsiders: 1, timer: 60, rounds: 3 };

let idSeq = 0;
const uid = () => 'p' + (++idSeq) + Date.now().toString(36).slice(-4);

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch (e) { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function drop(key) { try { localStorage.removeItem(key); } catch (e) {} }

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/* ================= الصوت ================= */
let AC = null;
function audio() {
  if (!AC) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    AC = new Ctx();
  }
  if (AC.state === 'suspended') AC.resume().catch(() => {});
  return AC;
}
const SOUNDS = {
  click:    { notes: [[600, 0, .06]], gain: .18, type: 'sine' },
  pass:     { notes: [[440, 0, .12], [660, .09, .12]], gain: .18, type: 'sine' },
  vote:     { notes: [[800, 0, .1], [800, .1, .1], [800, .2, .1]], gain: .14, type: 'sine' },
  reveal:   { notes: [[200, 0, .18], [400, .06, .18], [800, .12, .18], [1200, .18, .2]], gain: .16, type: 'sawtooth' },
  correct:  { notes: [[523, 0, .12], [659, .1, .12], [784, .2, .14], [1047, .3, .18]], gain: .16, type: 'sine' },
  wrong:    { notes: [[300, 0, .12], [250, .12, .12], [200, .24, .16]], gain: .15, type: 'square' },
  tension:  { notes: [[80, 0, 1.4]], gain: .12, type: 'sawtooth', glide: 120 },
  tick:     { notes: [[1200, 0, .04]], gain: .06, type: 'sine' }
};
function sound(name) {
  if (state.muted) return;
  const spec = SOUNDS[name];
  const ctx = audio();
  if (!spec || !ctx) return;
  try {
    spec.notes.forEach(([freq, at, dur]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = spec.type;
      const t0 = ctx.currentTime + at;
      osc.frequency.setValueAtTime(freq, t0);
      if (spec.glide) osc.frequency.linearRampToValueAtTime(spec.glide, t0 + dur);
      gain.gain.setValueAtTime(spec.gain, t0);
      gain.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + dur + .02);
    });
  } catch (e) {}
}
function vibrate(ms) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {}
}

/* ================= الحالة ================= */
const state = {
  muted: false,
  customWords: [],
  settings: Object.assign({}, DEFAULT_SETTINGS),
  players: [],
  history: []
};
let G = null;          // اللعبة الشغالة
let navStack = ['home'];
let timer = null;
let pickingPlayerId = null;
let confirmResolve = null;

function loadState() {
  state.muted = load('bara.muted', false);
  state.customWords = load('bara.customWords', []);
  state.settings = Object.assign({}, DEFAULT_SETTINGS, load('bara.settings', {}));
  state.history = load('bara.history', []);
  const saved = load('bara.players', []);
  state.players = Array.isArray(saved)
    ? saved.filter(p => p && p.id && typeof p.name === 'string')
        .map(p => ({ id: p.id, name: p.name, av: p.av || '🎭' }))
    : [];
}
function saveState() {
  save('bara.muted', state.muted);
  save('bara.customWords', state.customWords);
  save('bara.settings', state.settings);
  save('bara.history', state.history.slice(-50));
  save('bara.players', state.players);
}
function saveActive() {
  if (!G || G.done) { drop('bara.active'); return; }
  save('bara.active', G);
}

/* ================= الشاشات ================= */
const SCREENS = ['home','setup','players','pass','role','questions','vote','reveal','guess','round','final','stats'];
const GAME_SCREENS = ['pass','role','questions','vote','reveal','guess','round','final'];

function showScreen(name) {
  stopTimer();
  SCREENS.forEach(s => {
    const n = document.getElementById('s-' + s);
    if (n) n.classList.toggle('active', s === name);
  });
  const scr = document.getElementById('s-' + name);
  if (scr) scr.scrollTop = 0;
  const wrap = scr && scr.querySelector('.scroll-wrap');
  if (wrap) wrap.scrollTop = 0;
}

function go(name, opts) {
  opts = opts || {};
  stopTimer();
  if (G && GAME_SCREENS.indexOf(name) > -1) G.screen = name === 'role' ? 'pass' : name;
  if (opts.replace) navStack[navStack.length - 1] = name;
  else if (navStack[navStack.length - 1] !== name) navStack.push(name);
  showScreen(name);
  try { history.pushState({ screen: name }, '', location.pathname + location.search); } catch (e) {}
  render(name);
  saveActive();
  syncMute();
}

function render(name) {
  switch (name) {
    case 'home': renderHome(); break;
    case 'setup': renderSetup(); break;
    case 'players': renderPlayers(); break;
    case 'pass': renderPass(); break;
    case 'role': renderRole(); break;
    case 'questions': renderQuestion(); break;
    case 'vote': renderVoter(); break;
    case 'reveal': renderReveal(); break;
    case 'guess': renderGuess(); break;
    case 'round': renderRoundResult(); break;
    case 'final': renderFinal(); break;
    case 'stats': renderStats(); break;
  }
}

/* زر الرجوع في أندرويد: يرجع شاشة لورا، ولو إحنا في الرئيسية يقفل التطبيق */
window.__baraBack = function () {
  if (navStack.length > 1) { history.back(); return true; }
  return false;
};

window.addEventListener('popstate', () => {
  navStack.pop();
  let prev = navStack[navStack.length - 1];
  if (!prev) { navStack = ['home']; prev = 'home'; }
  showScreen(prev);
  render(prev);
});

/* ================= الرئيسية ================= */
function renderHome() {
  const resume = $('#resume-btn');
  const active = load('bara.active', null);
  const canResume = !!(active && active.players && active.players.length && !active.done);
  resume.hidden = !canResume;
}
function syncMute() {
  const b = $('#mute-btn');
  if (b) { b.textContent = state.muted ? '🔇' : '🔊'; b.setAttribute('aria-label', state.muted ? 'تشغيل الصوت' : 'كتم الصوت'); }
}

/* ================= الإعداد ================= */
function categoryList() {
  const list = CATEGORIES.map(c => ({ id: c.id, name: c.name, emoji: c.emoji, words: c.words, count: c.words.length }));
  list.push({
    id: 'custom',
    name: 'كلماتي',
    emoji: '✨',
    words: state.customWords,
    count: state.customWords.length,
    needsWords: state.customWords.length < 6
  });
  return list;
}
function currentCategory() {
  const list = categoryList();
  return list.find(c => c.id === state.settings.catId) || list[0];
}
function renderSetup() {
  const grid = $('#cat-grid');
  grid.textContent = '';
  const list = categoryList();
  if (state.settings.catId === 'custom' && state.customWords.length < 6) state.settings.catId = 'food';
  list.forEach(cat => {
    const b = node('button', 'cat-btn' + (state.settings.catId === cat.id ? ' selected' : ''));
    b.type = 'button';
    b.dataset.cat = cat.id;
    b.appendChild(node('span', 'c-emoji', cat.emoji));
    b.appendChild(node('span', 'c-label', cat.name));
    b.appendChild(node('span', 'c-count', cat.needsWords ? 'ضيف كلماتك' : cat.count + ' كلمة'));
    if (cat.id === 'custom') b.style.borderStyle = 'dashed';
    grid.appendChild(b);
  });
  if (!list.some(c => c.id === state.settings.catId)) state.settings.catId = 'food';

  markOption('#opt-outsiders', state.settings.outsiders);
  markOption('#opt-timer', state.settings.timer);
  markOption('#opt-rounds', state.settings.rounds);
}
function markOption(sel, value) {
  $$(sel + ' .op-btn').forEach(b => b.classList.toggle('selected', Number(b.dataset.v) === Number(value)));
}

/* ================= اللاعبين ================= */
function freeAvatar() {
  const used = state.players.map(p => p.av);
  return AVATARS.find(a => !used.includes(a)) || AVATARS[state.players.length % AVATARS.length];
}
function freeDefaultName() {
  const used = state.players.map(p => (p.name || '').trim());
  const free = DEFAULT_NAMES.find(n => !used.includes(n));
  if (free) return free;
  let n = state.players.length + 1;
  while (used.includes('لاعب ' + n)) n++;
  return 'لاعب ' + n;
}
function addPlayer() {
  if (state.players.length >= MAX_PLAYERS) { toast('الحد الأقصى ' + MAX_PLAYERS + ' لاعبين'); return; }
  const i = state.players.length;
  state.players.push({
    id: uid(),
    name: freeDefaultName(),
    av: freeAvatar()
  });
  renderPlayers();
  const inputs = $$('#player-list .player-name-input');
  const last = inputs[inputs.length - 1];
  if (last) { last.focus(); last.select(); }
}
function removePlayer(id) {
  state.players = state.players.filter(p => p.id !== id);
  renderPlayers();
}
function renderPlayers() {
  const list = $('#player-list');
  list.textContent = '';
  state.players.forEach(p => {
    const row = node('div', 'player-row');
    row.dataset.id = p.id;

    const av = node('button', 'player-av', p.av);
    av.type = 'button';
    av.setAttribute('aria-label', 'تغيير أفاتار ' + p.name);
    av.dataset.avatar = p.id;

    const input = node('input', 'player-name-input');
    input.type = 'text';
    input.value = p.name;
    input.maxLength = 14;
    input.setAttribute('aria-label', 'اسم اللاعب');
    input.dataset.name = p.id;

    const del = node('button', 'player-del', '✕');
    del.type = 'button';
    del.setAttribute('aria-label', 'مسح ' + p.name);
    del.dataset.del = p.id;

    row.append(av, input, del);
    list.appendChild(row);
  });
  $('#player-count-badge').textContent = state.players.length + ' لاعبين';
  saveState();

  const min = minPlayersFor(state.settings.outsiders);
  const hint = $('#players-hint');
  hint.textContent = state.settings.outsiders > 1
    ? 'محتاج ' + min + ' لاعبين على الأقل مع ' + state.settings.outsiders + ' برا السالفة'
    : 'محتاج 3 لاعبين على الأقل';
  hint.style.color = state.players.length < min ? 'var(--accent)' : 'var(--muted)';
}
function minPlayersFor(outsiders) {
  return Math.max(3, outsiders * 2);
}

/* ================= بدء اللعبة ================= */
function startGame() {
  const names = state.players.map(p => (p.name || '').trim());
  const empty = names.filter(n => !n).length;
  if (empty) { toast('في لاعب من غير اسم'); return; }
  const min = minPlayersFor(state.settings.outsiders);
  if (state.players.length < min) {
    toast('محتاج ' + min + ' لاعبين على الأقل');
    return;
  }
  const cat = currentCategory();
  if (!cat || !cat.words || cat.words.length < 6) {
    toast('الفئة دي محتاجة 6 كلمات على الأقل');
    return;
  }
  G = {
    players: state.players.map(p => ({ id: p.id, name: (p.name || '').trim(), av: p.av })),
    settings: Object.assign({}, state.settings),
    catId: cat.id,
    catName: cat.name,
    round: 1,
    total: {},
    used: [],
    done: false,
    screen: 'pass',
    word: null,
    outsiderIds: [],
    roleIdx: 0,
    questions: [],
    qIdx: 0,
    votes: {},
    voterIdx: 0,
    guessQueue: [],
    guessIdx: 0,
    guessDone: {},
    roundPts: {},
    roundGuessers: [],
    roundLog: []
  };
  G.players.forEach(p => { G.total[p.id] = 0; });
  startRound();
}

function wordsForGame() {
  const cat = CATEGORIES.find(c => c.id === G.catId);
  if (cat) return cat.words;
  return state.customWords;
}
function pickWord() {
  const words = wordsForGame();
  let pool = words.filter(w => !G.used.includes(w.w));
  if (!pool.length) { G.used = []; pool = words.slice(); }
  const w = pick(pool);
  G.used.push(w.w);
  return w;
}
function startRound() {
  G.word = pickWord();
  const ids = G.players.map(p => p.id);
  G.outsiderIds = shuffle(ids).slice(0, G.settings.outsiders);
  G.roleIdx = 0;
  G.questions = [];
  G.qIdx = 0;
  G.votes = {};
  G.voterIdx = 0;
  G.guessQueue = [];
  G.guessIdx = 0;
  G.guessDone = {};
  G.roundPts = {};
  G.roundGuessers = [];
  G.done = false;
  G.screen = 'pass';
  sound('tension');
  go('pass');
}

/* ================= تمرير الهاتف + الدور ================= */
function renderPass() {
  if (!G || !G.players.length) return;
  if (G.roleIdx >= G.players.length) { buildQuestions(); go('questions'); return; }
  const p = G.players[G.roleIdx];
  $('#pass-av').textContent = p.av;
  $('#pass-name').textContent = 'اعطِ الهاتف لـ ' + p.name;
  const dots = $('#prog-dots');
  dots.textContent = '';
  G.players.forEach((_, i) => {
    const d = node('div', 'dot' + (i < G.roleIdx ? ' done' : i === G.roleIdx ? ' active' : ''));
    dots.appendChild(d);
  });
  sound('pass');
}
function renderRole() {
  const p = G.players[G.roleIdx];
  if (!p) { nextPlayer(); return; }
  const isOut = G.outsiderIds.includes(p.id);
  const card = $('#role-card');
  card.textContent = '';
  card.className = 'role-card ' + (isOut ? 'outsider-card' : 'insider');

  if (isOut) {
    card.appendChild(node('span', 'outsider-emoji-big', '😈'));
    card.appendChild(node('div', 'outsider-text', 'انت برا السالفة!'));
    const tip = node('div', 'role-tip');
    tip.textContent = 'حاول تخمّن الكلمة واقنع الكل إنك تعرفها 🕵️';
    card.appendChild(tip);
    if (G.outsiderIds.length > 1) {
      card.appendChild(node('div', 'role-warn', 'في ' + (G.outsiderIds.length - 1) + ' برا السالفة معاك 🤝'));
    }
  } else {
    card.appendChild(node('span', 'role-word-emoji', G.word.e));
    card.appendChild(node('div', 'role-word-text', G.word.w));
    card.appendChild(node('div', 'role-category', G.catName + ' • ' + (currentCategory().emoji || '')));
    const tip = node('div', 'role-tip');
    tip.textContent = 'متقولهاش بصريح! 🤫';
    card.appendChild(tip);
  }
  $('#role-player-label').textContent = p.av + ' ' + p.name;
  sound('reveal');
  vibrate(30);
}
function nextPlayer() {
  G.roleIdx++;
  if (G.roleIdx >= G.players.length) {
    buildQuestions();
    go('questions');
  } else {
    go('pass');
  }
}

/* ================= الأسئلة ================= */
function buildQuestions() {
  const order = shuffle(G.players.map(p => p.id));
  const qs = [];
  for (let i = 0; i < order.length; i++) qs.push([order[i], order[(i + 1) % order.length]]);
  if (order.length >= 5) {
    for (let i = 0; i < order.length; i++) qs.push([order[i], order[(i + 2) % order.length]]);
  }
  G.questions = qs;
  G.qIdx = 0;
}
function playerById(id) { return G.players.find(p => p.id === id) || { name: '؟', av: '👤' }; }

function renderQuestion() {
  if (!G || !G.questions.length) { buildQuestions(); }
  const q = G.questions[G.qIdx];
  if (!q) { go('vote'); return; }
  const from = playerById(q[0]), to = playerById(q[1]);
  $('#q-from-av').textContent = from.av;
  $('#q-from-txt').textContent = '🗣️ ' + from.name + ' يسأل';
  $('#q-to-av').textContent = to.av;
  $('#q-to-txt').textContent = to.name;
  $('#q-counter').textContent = 'سؤال ' + (G.qIdx + 1) + ' من ' + G.questions.length;
  startTimer();
}
function goQuestion(delta) {
  const next = G.qIdx + delta;
  if (next < 0 || next >= G.questions.length) return;
  G.qIdx = next;
  sound('click');
  renderQuestion();
  saveActive();
}

/* ================= المؤقت ================= */
function stopTimer() {
  if (timer) { clearInterval(timer); timer = null; }
}
function startTimer() {
  stopTimer();
  const total = G && G.settings ? G.settings.timer : 0;
  const wrap = $('#timer-wrap'), num = $('#t-num'), circle = $('#t-circle');
  if (!total) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const R = 32, CIRC = 2 * Math.PI * R;
  circle.setAttribute('stroke-dasharray', CIRC.toFixed(1));
  let left = total;
  const paint = () => {
    num.textContent = left;
    const frac = Math.max(0, left) / total;
    circle.setAttribute('stroke-dashoffset', (CIRC * (1 - frac)).toFixed(1));
    circle.style.stroke = left > total / 3 ? 'var(--accent)' : '#ef4444';
  };
  paint();
  timer = setInterval(() => {
    left--;
    paint();
    if (left <= 5 && left > 0) sound('tick');
    if (left <= 0) {
      stopTimer();
      sound('tension');
      vibrate([40, 60, 40]);
    }
  }, 1000);
}

/* ================= التصويت ================= */
function renderVoter() {
  const voter = G.players[G.voterIdx];
  if (!voter) return;
  $('#vote-q-txt').textContent = 'يا ' + voter.name + '، مين تتوقع برا السالفة؟';
  $('#vote-progress').textContent = (G.voterIdx + 1) + ' من ' + G.players.length;
  const list = $('#vote-list');
  list.textContent = '';
  G.players.filter(p => p.id !== voter.id).forEach(p => {
    const item = node('button', 'vote-item');
    item.type = 'button';
    item.dataset.vote = p.id;
    item.appendChild(node('span', 'vote-av', p.av));
    item.appendChild(node('span', 'vote-name', p.name));
    list.appendChild(item);
  });
  const submit = $('#vote-submit');
  submit.disabled = true;
  delete submit.dataset.choice;
  sound('vote');
}
function selectVote(id, btn) {
  $$('#vote-list .vote-item').forEach(b => b.classList.toggle('selected', b === btn));
  const submit = $('#vote-submit');
  submit.disabled = false;
  submit.dataset.choice = id;
  sound('click');
}
function submitVote() {
  const submit = $('#vote-submit');
  const choice = submit.dataset.choice;
  if (!choice) return;
  const voter = G.players[G.voterIdx];
  G.votes[voter.id] = choice;
  G.voterIdx++;
  if (G.voterIdx >= G.players.length) go('reveal');
  else { sound('click'); renderVoter(); saveActive(); }
}

/* ================= الكشف ================= */
function voteCount(id) {
  return Object.values(G.votes).filter(t => t === id).length;
}
function renderReveal() {
  const box = $('#reveal-outsiders');
  box.textContent = '';
  const outs = G.outsiderIds.map(id => playerById(id));
  G.outsiderIds.forEach((id, i) => {
    const p = playerById(id);
    const wrap = node('div', 'reveal-one');
    wrap.appendChild(node('span', 'reveal-boom', p.av));
    wrap.appendChild(node('div', 'reveal-name', p.name));
    const votes = voteCount(id);
    wrap.appendChild(node('div', 'reveal-votes-txt',
      votes === 0 ? 'محدش صوّت عليه! 😳' : votes + ' صوت'));
    box.appendChild(wrap);
  });
  sound('reveal');
  vibrate([30, 40, 30]);
  burst();
}

/* ================= التخمين ================= */
function renderGuess() {
  const id = G.guessQueue[G.guessIdx];
  if (!id) { finishRound(); return; }
  const p = playerById(id);
  const who = $('#guess-who');
  who.textContent = '';
  who.appendChild(node('div', 'guess-av', p.av));
  who.appendChild(node('div', 'guess-name', p.name));
  $('#guess-feedback').textContent = '';

  const words = wordsForGame();
  const correct = G.word;
  const others = shuffle(words.filter(w => w.w !== correct.w)).slice(0, 9);
  const opts = shuffle([correct].concat(others));
  const grid = $('#guess-grid');
  grid.textContent = '';
  opts.forEach(w => {
    const b = node('button', 'guess-item');
    b.type = 'button';
    b.dataset.guess = w.w;
    b.appendChild(node('span', 'g-emoji', w.e));
    b.appendChild(node('span', 'g-name', w.w));
    grid.appendChild(b);
  });
}
function doGuess(word, btn) {
  const id = G.guessQueue[G.guessIdx];
  const p = playerById(id);
  const correct = word === G.word.w;
  $$('#guess-grid .guess-item').forEach(b => { b.disabled = true; });

  if (correct) {
    btn.classList.add('correct');
    G.roundPts[id] = (G.roundPts[id] || 0) + 15;
    G.guessDone[id] = true;
    const fb = $('#guess-feedback');
    fb.textContent = '';
    fb.appendChild(node('div', 'feedback-ok', '🎉 صح! ' + p.name + ' نجا و+15 نقطة'));
    sound('correct'); vibrate(40); confetti();
  } else {
    btn.classList.add('wrong');
    $$('#guess-grid .guess-item').forEach(b => {
      if (b.dataset.guess === G.word.w) b.classList.add('correct');
    });
    const fb = $('#guess-feedback');
    fb.textContent = '';
    fb.appendChild(node('div', 'feedback-bad', '😔 غلط! الكلمة كانت «' + G.word.w + '»'));
    sound('wrong');
  }

  G.guessIdx++;
  setTimeout(() => {
    if (G.guessIdx < G.guessQueue.length) { renderGuess(); saveActive(); }
    else finishRound();
  }, 1900);
}

/* ================= نهاية الجولة ================= */
function computeRoundPoints() {
  const pts = {};
  G.players.forEach(p => { pts[p.id] = 0; });
  const isOut = id => G.outsiderIds.includes(id);
  Object.keys(G.votes).forEach(voter => {
    const target = G.votes[voter];
    if (!isOut(voter) && isOut(target)) pts[voter] += 10;
  });
  G.outsiderIds.forEach(id => { if (voteCount(id) === 0) pts[id] += 15; });
  Object.keys(G.roundPts || {}).forEach(id => { pts[id] = (pts[id] || 0) + G.roundPts[id]; });
  return pts;
}
function finishRound() {
  G.roundPts = computeRoundPoints();
  G.players.forEach(p => { G.total[p.id] = (G.total[p.id] || 0) + (G.roundPts[p.id] || 0); });
  G.roundLog.push({
    round: G.round,
    word: G.word.w,
    outsiders: G.outsiderIds.map(id => playerById(id).name),
    outsiderIds: G.outsiderIds.slice(),
    points: Object.assign({}, G.roundPts)
  });
  G.lastRound = G.round >= G.settings.rounds;
  G.screen = 'round';
  go('round');
}
function renderRoundResult() {
  $('#round-word').textContent = G.word.e + ' ' + G.word.w;
  const outs = G.outsiderIds.map(id => playerById(id).name).join(' و');
  $('#round-outsiders').textContent = (G.outsiderIds.length > 1 ? 'برا السالفة كانوا: ' : 'برا السالفة كان: ') + outs;
  renderScoreRows($('#round-scores'), G.roundPts, true);
  const next = $('#round-next');
  next.textContent = G.lastRound
    ? '🏆 النتيجة النهائية'
    : 'الجولة ' + (G.round + 1) + ' من ' + G.settings.rounds + ' ←';
}
function nextRound() {
  if (G.lastRound) { endGame(); return; }
  G.round++;
  startRound();
}

/* ================= النتيجة النهائية ================= */
function endGame() {
  G.done = true;
  G.screen = 'final';
  recordGame();
  drop('bara.active');
  go('final');
}
function recordGame() {
  const entry = {
    ts: Date.now(),
    rounds: G.round,
    players: G.players.map(p => ({
      name: p.name,
      av: p.av,
      points: G.total[p.id] || 0,
      outsider: G.roundLog.filter(r => (r.outsiderIds || []).includes(p.id)).length
    }))
  };
  state.history.push(entry);
  saveState();
}
function sortedTotals() {
  return G.players
    .map(p => ({ id: p.id, name: p.name, av: p.av, pts: G.total[p.id] || 0 }))
    .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
}
function renderScoreRows(container, pts, withDelta) {
  container.textContent = '';
  const rows = G.players.map(p => ({ name: p.name, av: p.av, pts: pts[p.id] || 0 }))
    .sort((a, b) => b.pts - a.pts);
  const max = Math.max(1, ...rows.map(r => r.pts));
  const medals = ['🥇', '🥈', '🥉'];
  rows.forEach((r, i) => {
    const row = node('div', 'score-row' + (i === 0 && r.pts > 0 ? ' rank1' : i === 1 && r.pts > 0 ? ' rank2' : ''));
    const bar = node('div', 'score-bar-bg');
    bar.style.width = Math.round((r.pts / max) * 100) + '%';
    row.appendChild(bar);
    row.appendChild(node('div', 'score-rank', medals[i] || String(i + 1)));
    row.appendChild(node('div', 'score-av', r.av));
    row.appendChild(node('div', 'score-name', r.name));
    row.appendChild(node('div', 'score-pts', String(r.pts)));
    container.appendChild(row);
  });
}
function renderFinal() {
  const box = $('#final-scores');
  box.textContent = '';
  const rows = sortedTotals();
  const max = Math.max(1, ...rows.map(r => r.pts));
  const medals = ['🥇', '🥈', '🥉'];
  rows.forEach((r, i) => {
    const row = node('div', 'score-row' + (i === 0 ? ' rank1' : i === 1 ? ' rank2' : ''));
    const bar = node('div', 'score-bar-bg');
    bar.style.width = Math.round((r.pts / max) * 100) + '%';
    row.appendChild(bar);
    row.appendChild(node('div', 'score-rank', medals[i] || String(i + 1)));
    row.appendChild(node('div', 'score-av', r.av));
    row.appendChild(node('div', 'score-name', r.name));
    row.appendChild(node('div', 'score-pts', String(r.pts)));
    box.appendChild(row);
  });
  const wordBox = $('#final-word');
  if (wordBox) {
    const lastEntry = G.roundLog.length ? G.roundLog[G.roundLog.length - 1] : null;
    if (lastEntry) {
      const w = (wordsForGame() || []).find(x => x.w === lastEntry.word);
      wordBox.textContent = 'آخر كلمة: ' + (w && w.e ? w.e + ' ' : '') + lastEntry.word;
    } else {
      wordBox.textContent = '';
    }
  }
  if (rows[0]) sound('correct');
  confetti();
}

/* ================= صورة النتيجة ================= */
function roundResultText() {
  const rows = sortedTotals();
  const winner = rows[0] ? rows[0].name : '';
  const lines = rows.slice(0, 3).map((r, i) => ['🥇', '🥈', '🥉'][i] + ' ' + r.name + ': ' + r.pts).join('\n');
  return '🎭 برا السالفة\n🏆 الفائز: ' + winner + '\n\n' + lines + '\n\nالعبوا معانا: ' + SITE_URL;
}
function drawResultCanvas() {
  const W = 1080, H = 1920;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.direction = 'rtl';

  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#12061c');
  bg.addColorStop(.5, '#07070f');
  bg.addColorStop(1, '#1a0610');
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);

  const glow = x.createRadialGradient(W * .8, H * .12, 0, W * .8, H * .12, W * .9);
  glow.addColorStop(0, 'rgba(255,53,87,.35)');
  glow.addColorStop(1, 'rgba(255,53,87,0)');
  x.fillStyle = glow;
  x.fillRect(0, 0, W, H);
  const glow2 = x.createRadialGradient(W * .1, H * .9, 0, W * .1, H * .9, W * .9);
  glow2.addColorStop(0, 'rgba(124,58,237,.32)');
  glow2.addColorStop(1, 'rgba(124,58,237,0)');
  x.fillStyle = glow2;
  x.fillRect(0, 0, W, H);

  x.textAlign = 'center';
  x.fillStyle = '#f0f0ff';
  x.font = '900 96px Tajawal, Cairo, sans-serif';
  x.fillText('برا السالفة', W / 2, 190);
  x.fillStyle = '#ff3557';
  x.fillRect(W / 2 - 60, 232, 120, 6);

  x.fillStyle = '#9a9ac0';
  x.font = '700 42px Cairo, sans-serif';
  x.fillText('الكلمة كانت', W / 2, 320);

  const lastEntry = G.roundLog.length ? G.roundLog[G.roundLog.length - 1] : null;
  const lastWord = lastEntry ? lastEntry.word : (G.word ? G.word.w : '');
  const wordObj = (wordsForGame() || []).find(w => w.w === lastWord) || { e: '' };
  if (wordObj.e) {
    x.font = '110px sans-serif';
    x.fillText(wordObj.e, W / 2, 455);
  }
  x.fillStyle = '#f0f0ff';
  x.font = '900 104px Cairo, sans-serif';
  x.fillText(lastWord, W / 2, 575);

  const rows = sortedTotals();
  const winner = rows[0];
  if (winner) {
    x.fillStyle = '#f59e0b';
    x.font = '900 52px Cairo, sans-serif';
    x.fillText('🏆 ' + winner.name, W / 2, 665);
  }

  const list = rows.slice(0, 6);
  const startY = 780;
  list.forEach((r, i) => {
    const y = startY + i * 145;
    x.fillStyle = i === 0 ? 'rgba(245,158,11,.18)' : 'rgba(255,255,255,.06)';
    roundRect(x, 80, y - 58, W - 160, 116, 26);
    x.fill();
    x.textAlign = 'right';
    x.font = '58px sans-serif';
    x.fillText(r.av, W - 110, y + 20);
    x.fillStyle = '#f0f0ff';
    x.font = '900 50px Cairo, sans-serif';
    x.fillText(r.name, W - 190, y + 18);
    x.textAlign = 'left';
    x.fillStyle = '#f59e0b';
    x.font = '900 58px Tajawal, Cairo, sans-serif';
    x.fillText(String(r.pts), 140, y + 18);
    x.textAlign = 'center';
  });

  x.fillStyle = '#9a9ac0';
  x.font = '700 40px Cairo, sans-serif';
  x.fillText('العبوا معانا', W / 2, H - 210);
  x.fillStyle = '#ff3557';
  x.font = '700 42px Cairo, sans-serif';
  x.fillText('bara-el-salfa.wasmer.app', W / 2, H - 148);
  x.fillStyle = '#6f6f92';
  x.font = '700 34px Cairo, sans-serif';
  x.fillText('🎭 مين المتنكر بينكم؟', W / 2, H - 80);

  return c;
}
function roundRect(x, left, top, w, h, r) {
  x.beginPath();
  x.moveTo(left + r, top);
  x.arcTo(left + w, top, left + w, top + h, r);
  x.arcTo(left + w, top + h, left, top + h, r);
  x.arcTo(left, top + h, left, top, r);
  x.arcTo(left, top, left + w, top, r);
  x.closePath();
}

async function shareImage() {
  if (!G) return;
  try {
    if (document.fonts && document.fonts.load) {
      await Promise.all([
        document.fonts.load('900 96px Tajawal'),
        document.fonts.load('900 96px Cairo'),
        document.fonts.load('700 44px Cairo')
      ]);
    }
  } catch (e) {}
  const canvas = drawResultCanvas();
  const dataUrl = canvas.toDataURL('image/png');

  if (window.BaraApp && window.BaraApp.saveImage) {
    window.BaraApp.saveImage(dataUrl.split(',')[1]);
    return;
  }
  canvas.toBlob(async blob => {
    if (!blob) { toast('مش عارف أعمل الصورة'); return; }
    const file = new File([blob], 'bara-el-salfa.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: 'نتيجة برا السالفة 🎭' }); return; } catch (e) {}
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'bara-el-salfa.png';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('نزّلنا الصورة، ارفعها في الستوري 📸');
  }, 'image/png');
}

/* ================= الإحصائيات ================= */
function renderStats() {
  const box = $('#stats-content');
  box.textContent = '';
  const games = state.history;
  if (!games.length) {
    const empty = node('div', 'empty-state');
    empty.appendChild(node('div', 'empty-emoji', '🎮'));
    empty.appendChild(node('div', null, 'مفيش إحصائيات لسه'));
    empty.appendChild(node('div', 'hint-line', 'العب أول لعبة'));
    box.appendChild(empty);
    return;
  }
  const byKey = {};
  games.forEach(g => g.players.forEach(p => {
    const key = p.name + '|' + (p.av || '');
    if (!byKey[key]) byKey[key] = { name: p.name, av: p.av, points: 0, games: 0, outsider: 0 };
    byKey[key].points += p.points;
    byKey[key].games++;
    byKey[key].outsider += p.outsider || 0;
  }));
  const list = Object.values(byKey).sort((a, b) => b.points - a.points);
  const cards = [
    ['🏆', 'أكتر لاعب فاز', list[0] ? list[0].name : '—', list[0] ? list[0].points + ' نقطة' : ''],
    ['🎮', 'عدد الألعاب', String(games.length), games.reduce((n, g) => n + g.rounds, 0) + ' جولة'],
    ['😈', 'أكتر واحد برا السالفة', (list.slice().sort((a, b) => b.outsider - a.outsider)[0] || {}).name || '—', '']
  ];
  cards.forEach(([icon, label, value, sub]) => {
    const card = node('div', 'stat-card');
    card.appendChild(node('div', 'stat-icon', icon));
    const body = node('div', 'stat-body');
    body.appendChild(node('div', 'stat-label', label));
    body.appendChild(node('div', 'stat-val', value + (sub ? ' · ' + sub : '')));
    card.appendChild(body);
    box.appendChild(card);
  });
  box.appendChild(node('div', 'section-title', '🏅 جدول النقاط الكلي'));
  list.slice(0, 12).forEach((p, i) => {
    const card = node('div', 'stat-card');
    card.appendChild(node('div', 'stat-icon', ['🥇', '🥈', '🥉'][i] || '🎖️'));
    const body = node('div', 'stat-body');
    body.appendChild(node('div', 'stat-name', p.av + ' ' + p.name));
    body.appendChild(node('div', 'stat-label', p.games + ' لعبة · ' + p.outsider + ' مرة برا السالفة'));
    card.appendChild(body);
    card.appendChild(node('div', 'stat-pts', String(p.points)));
    box.appendChild(card);
  });
}

/* ================= مؤثرات ================= */
function confetti() {
  const colors = ['#ff3557', '#7c3aed', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'];
  for (let i = 0; i < 60; i++) {
    const c = node('div', 'particle');
    c.style.cssText = 'left:' + (Math.random() * 100) + 'vw;background:' + pick(colors) +
      ';width:' + (7 + Math.random() * 9) + 'px;height:' + (7 + Math.random() * 9) + 'px;' +
      'animation-duration:' + (2 + Math.random() * 2) + 's;animation-delay:' + (Math.random() * .4) + 's;' +
      'border-radius:' + (Math.random() > .5 ? '50%' : '3px');
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 4200);
  }
}
function burst() {
  for (let i = 0; i < 3; i++) {
    const r = node('div', 'particle-ring');
    r.style.cssText = 'width:60px;height:60px;top:50vh;left:50vw;transform:translate(-50%,-50%);' +
      'border-color:' + ['#ff3557', '#7c3aed', '#f59e0b'][i % 3] + ';' +
      'animation-delay:' + (i * .15) + 's;animation-duration:' + (.8 + i * .2) + 's;';
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 2200);
  }
  setTimeout(confetti, 250);
}

/* ================= توست و تأكيد ================= */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function askConfirm(msg) {
  return new Promise(resolve => {
    $('#confirm-text').textContent = msg;
    $('#ov-confirm').classList.remove('hidden');
    confirmResolve = resolve;
  });
}
function closeConfirm(result) {
  $('#ov-confirm').classList.add('hidden');
  if (confirmResolve) { confirmResolve(result); confirmResolve = null; }
}

/* ================= التراكيب ================= */
function openRules() { $('#ov-rules').classList.remove('hidden'); }
function closeRules() { $('#ov-rules').classList.add('hidden'); }
function openCustom() {
  $('#custom-ta').value = state.customWords.map(w => w.e ? w.w + ' | ' + w.e : w.w).join('\n');
  $('#ov-custom').classList.remove('hidden');
}
function closeCustom() { $('#ov-custom').classList.add('hidden'); }
function saveCustom() {
  const raw = $('#custom-ta').value || '';
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
  const fallback = ['✨', '🔸', '🔹', '⭐', '🎈', '🌟', '💫', '🔥'];
  state.customWords = lines.map((l, i) => {
    const parts = l.split('|').map(s => s.trim());
    return { w: parts[0], e: parts[1] || fallback[i % fallback.length] };
  }).filter(w => w.w).slice(0, 200);
  saveState();
  closeCustom();
  if (state.customWords.length < 6) {
    toast('لازم 6 كلمات على الأقل');
  } else {
    state.settings.catId = 'custom';
    toast('اتحفظت ' + state.customWords.length + ' كلمة ✨');
  }
  renderSetup();
}
function openAvatar(id) {
  pickingPlayerId = id;
  const grid = $('#av-grid');
  grid.textContent = '';
  const p = state.players.find(x => x.id === id);
  AVATARS.forEach(av => {
    const b = node('button', 'av-opt' + (p && p.av === av ? ' selected' : ''), av);
    b.type = 'button';
    b.dataset.av = av;
    grid.appendChild(b);
  });
  $('#ov-avatar').classList.remove('hidden');
}
function pickAvatar(av, btn) {
  $$('#av-grid .av-opt').forEach(b => b.classList.toggle('selected', b === btn));
  const p = state.players.find(x => x.id === pickingPlayerId);
  if (p) { p.av = av; renderPlayers(); }
  sound('click');
}

/* ================= استكمال اللعبة ================= */
function resumeGame() {
  const saved = load('bara.active', null);
  if (!saved) return;
  G = saved;
  if (!G.players || !G.players.length) { drop('bara.active'); return; }
  navStack = ['home'];
  const screen = G.screen || 'pass';
  showScreen(screen);
  try { history.pushState({ screen }, '', location.pathname + location.search); } catch (e) {}
  navStack.push(screen);
  if (screen === 'questions') { renderQuestion(); }
  else if (screen === 'guess') { if (G.guessIdx >= G.guessQueue.length) { finishRound(); return; } renderGuess(); }
  else if (screen === 'vote') { renderVoter(); }
  else render(screen);
}

/* ================= الأحداث ================= */
const ACTIONS = {
  'new-game': () => { G = null; drop('bara.active'); state.players = []; for (let i = 0; i < 4; i++) addPlayerSilent(); go('setup'); },
  'resume': () => resumeGame(),
  'stats': () => go('stats'),
  'reminder': () => { save('bara.reminder', !load('bara.reminder', true)); syncDailyReminder(); toast(load('bara.reminder', true) ? 'هنفكّرك كل يوم الساعة 8 بالليل 🔔' : 'قفلنا التذكير اليومي 🔕'); },
  'rules': () => openRules(),
  'close-rules': () => closeRules(),
  'install': () => installApp(),
  'mute': () => { state.muted = !state.muted; saveState(); syncMute(); if (!state.muted) sound('click'); },
  'back': () => history.back(),
  'to-players': () => go('players'),
  'add-player': () => addPlayer(),
  'start-game': () => startGame(),
  'show-role': () => go('role'),
  'next-player': () => nextPlayer(),
  'prev-q': () => goQuestion(-1),
  'next-q': () => goQuestion(1),
  'to-vote': () => { G.voterIdx = 0; G.votes = {}; go('vote'); },
  'submit-vote': () => submitVote(),
  'to-guess': () => {
    G.guessQueue = G.outsiderIds.slice().sort((a, b) => voteCount(b) - voteCount(a));
    G.guessIdx = 0;
    go('guess');
  },
  'next-round': () => nextRound(),
  'share-image': () => shareImage(),
  'share-wa': () => window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(roundResultText()), '_blank'),
  'copy-text': async () => {
    try { await navigator.clipboard.writeText(roundResultText()); toast('اتنسخ 📋'); }
    catch (e) { toast('مش عارف أنسخ، جرّب تاني'); }
  },
  'play-again': () => { G = null; drop('bara.active'); go('setup'); },
  'home': () => { G = null; navStack = ['home']; showScreen('home'); render('home'); },
  'clear-stats': async () => {
    if (await askConfirm('تمسح كل الإحصائيات؟')) {
      state.history = [];
      saveState();
      renderStats();
      toast('اتمسحت');
    }
  },
  'save-custom': () => saveCustom(),
  'close-custom': () => closeCustom(),
  'close-avatar': () => $('#ov-avatar').classList.add('hidden')
};
function addPlayerSilent() {
  const i = state.players.length;
  state.players.push({ id: uid(), name: freeDefaultName(), av: freeAvatar() });
}

document.addEventListener('click', ev => {
  const target = ev.target.closest('[data-act],[data-cat],[data-v],[data-vote],[data-guess],[data-av],[data-del],[data-avatar]');
  if (!target) return;
  const d = target.dataset;

  if (d.act && ACTIONS[d.act]) { ev.preventDefault(); ACTIONS[d.act](); return; }
  if (d.cat) {
    if (d.cat === 'custom' && state.customWords.length < 6) { openCustom(); return; }
    state.settings.catId = d.cat;
    saveState();
    sound('click');
    renderSetup();
    return;
  }
  if (d.v) {
    const parent = target.parentElement;
    if (parent.id === 'opt-outsiders') { state.settings.outsiders = Number(d.v); }
    if (parent.id === 'opt-timer') { state.settings.timer = Number(d.v); }
    if (parent.id === 'opt-rounds') { state.settings.rounds = Number(d.v); }
    saveState();
    sound('click');
    markOption('#' + parent.id, Number(d.v));
    if (parent.id === 'opt-outsiders') renderPlayers();
    return;
  }
  if (d.vote) { selectVote(d.vote, target); return; }
  if (d.guess) { doGuess(d.guess, target); return; }
  if (d.av) { pickAvatar(d.av, target); return; }
  if (d.avatar) { openAvatar(d.avatar); return; }
  if (d.del) { removePlayer(d.del); return; }
});

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset && t.dataset.name) {
    const p = state.players.find(x => x.id === t.dataset.name);
    if (p) { p.name = t.value; saveState(); }
  }
});

$('#confirm-ok').addEventListener('click', () => closeConfirm(true));
$('#confirm-cancel').addEventListener('click', () => closeConfirm(false));

/* ================= PWA ================= */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  const b = $('#install-btn');
  if (b) b.hidden = false;
});
function installApp() {
  if (!deferredPrompt) { toast('التثبيت من قائمة المتصفح: إضافة للشاشة الرئيسية'); return; }
  deferredPrompt.prompt();
  deferredPrompt.userChoice.finally(() => { deferredPrompt = null; $('#install-btn').hidden = true; });
}
window.addEventListener('appinstalled', () => { const b = $('#install-btn'); if (b) b.hidden = true; });

const IN_APP = /appassets\.androidplatform\.net$/.test(location.hostname);
if ('serviceWorker' in navigator && !IN_APP && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

/* ================= تذكير يومي (داخل تطبيق الموبايل) ================= */
const REMINDER_ID = 1001;
const REMINDER_HOUR = 20;
const REMINDER_CHANNEL = 'bara-reminder';

function nativeNotifications() {
  try {
    const C = window.Capacitor;
    if (!C) return null;
    const P = C.Plugins || {};
    if (P.LocalNotifications && typeof P.LocalNotifications.schedule === 'function') return P.LocalNotifications;
    if (typeof C.registerPlugin === 'function') {
      const p = C.registerPlugin('LocalNotifications');
      if (p && typeof p.schedule === 'function') return p;
    }
  } catch (e) {}
  return null;
}

function paintReminderBtn(hasBridge) {
  const b = $('#reminder-btn');
  if (!b) return;
  if (!hasBridge) { b.hidden = true; return; }
  const on = load('bara.reminder', true);
  b.hidden = false;
  b.textContent = on ? '🔔 التذكير اليومي شغال' : '🔕 التذكير اليومي مقفول';
}

async function syncDailyReminder() {
  const LN = nativeNotifications();
  paintReminderBtn(!!LN);
  if (!LN) return;
  const on = load('bara.reminder', true);
  try {
    if (LN.cancel) { try { await LN.cancel({ notifications: [{ id: REMINDER_ID }] }); } catch (e) {} }
    if (!on) return;
    if (LN.requestPermissions) {
      const perm = await LN.requestPermissions();
      if (perm && perm.display && perm.display !== 'granted') return;
    }
    if (LN.createChannel) {
      try { await LN.createChannel({ id: REMINDER_CHANNEL, name: 'تذكير برا السالفة', importance: 4, visibility: 1 }); } catch (e) {}
    }
    await LN.schedule({
      notifications: [{
        id: REMINDER_ID,
        title: 'برا السالفة 🎭',
        body: 'وقت اللعب! اجمع أصحابك واعرف مين برا السالفة.',
        channelId: REMINDER_CHANNEL,
        schedule: { on: { hour: REMINDER_HOUR, minute: 0 }, repeats: true, allowWhileIdle: true }
      }]
    });
  } catch (e) {}
}

/* ================= التشغيل ================= */
function boot() {
  loadState();
  syncMute();
  renderHome();
  if (location.search.indexOf('start=1') > -1) {
    state.players = [];
    for (let i = 0; i < 4; i++) addPlayerSilent();
    showScreen('setup');
    render('setup');
    navStack.push('setup');
  }
  saveState();
  syncDailyReminder();
}
boot();
