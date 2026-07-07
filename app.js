// ---------- 공통 유틸 ----------
function shuffle(a){
  for(let i=a.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}

// window.storage가 없는 일반 배포 환경(PWA)에서는 localStorage로 대체
const store = {
  async get(key){
    if(window.storage){
      try{ const r = await window.storage.get(key, false); return r ? r.value : null; }
      catch(e){ return null; }
    }
    return localStorage.getItem(key);
  },
  async set(key, value){
    if(window.storage){
      try{ await window.storage.set(key, value, false); return; }catch(e){ /* noop */ }
    }
    localStorage.setItem(key, value);
  },
  async del(key){
    if(window.storage){
      try{ await window.storage.delete(key, false); return; }catch(e){ /* noop */ }
    }
    localStorage.removeItem(key);
  }
};

// ---------- 상태 ----------
let studyOrder = shuffle([...QUOTES.keys()]);
let studyIdx = 0;
let seenSet = new Set();
let favSet = new Set();

let quizIdx = null;      // 현재 퀴즈 문제의 QUOTES 인덱스
let quizAnswered = false;
let quizCorrect = 0;
let quizTotal = 0;

let currentMode = 'study'; // 'study' | 'quiz'

// ---------- DOM ----------
const el = {
  modeStudyTab: document.getElementById('modeStudyTab'),
  modeQuizTab: document.getElementById('modeQuizTab'),
  studyView: document.getElementById('studyView'),
  quizView: document.getElementById('quizView'),

  statSeen: document.getElementById('statSeen'),
  statTotal: document.getElementById('statTotal'),

  ticket: document.getElementById('ticket'),
  langPill: document.getElementById('langPill'),
  langPillBack: document.getElementById('langPillBack'),
  categoryPill: document.getElementById('categoryPill'),
  stationNoFront: document.getElementById('stationNoFront'),
  stationNoBack: document.getElementById('stationNoBack'),
  quoteOriginal: document.getElementById('quoteOriginal'),
  sourceLine: document.getElementById('sourceLine'),
  koreanText: document.getElementById('koreanText'),
  meaningText: document.getElementById('meaningText'),
  authorLine: document.getElementById('authorLine'),
  nextBtn: document.getElementById('nextBtn'),
  favBtn: document.getElementById('favBtn'),

  favCount: document.getElementById('favCount'),
  resetBtn: document.getElementById('resetBtn'),
  stationsRow: document.getElementById('stationsRow'),
  lineFill: document.getElementById('lineFill'),
  trainEmoji: document.getElementById('trainEmoji'),

  quizQuestion: document.getElementById('quizQuestion'),
  quizSource: document.getElementById('quizSource'),
  quizOptions: document.getElementById('quizOptions'),
  quizFeedback: document.getElementById('quizFeedback'),
  quizNextBtn: document.getElementById('quizNextBtn'),
  quizScore: document.getElementById('quizScore'),
};

el.statTotal.textContent = QUOTES.length;

// ---------- 정거장 진행바 (학습 모드) ----------
function buildStations(){
  el.stationsRow.innerHTML = '';
  QUOTES.forEach((_, i)=>{
    const s = document.createElement('div');
    s.className = 'station';
    el.stationsRow.appendChild(s);
  });
}
buildStations();

function renderStudy(){
  const q = QUOTES[studyOrder[studyIdx]];
  el.ticket.classList.remove('flipped');
  el.langPill.textContent = q.langName;
  el.langPillBack.textContent = q.langName;
  el.categoryPill.textContent = '#' + q.category;
  const stNo = String(studyIdx+1).padStart(3,'0') + ' · ' + QUOTES.length;
  el.stationNoFront.textContent = stNo;
  el.stationNoBack.textContent = stNo;
  el.quoteOriginal.textContent = q.original;
  el.sourceLine.textContent = q.source;
  el.koreanText.textContent = q.korean;
  el.meaningText.textContent = q.meaning;
  el.authorLine.textContent = '말한 이 · ' + q.author;

  const isFav = favSet.has(studyOrder[studyIdx]);
  el.favBtn.classList.toggle('active', isFav);
  el.favBtn.textContent = isFav ? '★' : '☆';

  updateStudyProgress();
}

function updateStudyProgress(){
  const total = QUOTES.length;
  const pct = studyIdx / (total-1) * 100;
  el.lineFill.style.width = pct + '%';
  el.trainEmoji.style.left = pct + '%';

  [...el.stationsRow.children].forEach((s, i)=>{
    s.classList.remove('done','current');
    if(seenSet.has(i)) s.classList.add('done');
    if(i === studyIdx) s.classList.add('current');
  });

  el.statSeen.textContent = seenSet.size;
  el.favCount.textContent = favSet.size;
}

el.ticket.addEventListener('click', ()=> el.ticket.classList.toggle('flipped'));

el.nextBtn.addEventListener('click', (e)=>{
  e.stopPropagation();
  seenSet.add(studyOrder[studyIdx]);
  saveStudyProgress();
  studyIdx = (studyIdx+1) % QUOTES.length;
  if(studyIdx === 0) shuffle(studyOrder);
  renderStudy();
});

el.favBtn.addEventListener('click', (e)=>{
  e.stopPropagation();
  const qid = studyOrder[studyIdx];
  favSet.has(qid) ? favSet.delete(qid) : favSet.add(qid);
  saveStudyProgress();
  renderStudy();
});

el.resetBtn.addEventListener('click', async (e)=>{
  e.stopPropagation();
  seenSet = new Set();
  favSet = new Set();
  quizCorrect = 0; quizTotal = 0;
  await store.del('subway-quiz:seen');
  await store.del('subway-quiz:favs');
  await store.del('subway-quiz:quizCorrect');
  await store.del('subway-quiz:quizTotal');
  renderStudy();
  updateQuizScore();
});

async function saveStudyProgress(){
  await store.set('subway-quiz:seen', JSON.stringify([...seenSet]));
  await store.set('subway-quiz:favs', JSON.stringify([...favSet]));
}

// ---------- 퀴즈 모드 ----------
const ALL_AUTHORS = [...new Set(QUOTES.map(q=>q.authorShort))];

function pickQuizQuestion(){
  quizIdx = Math.floor(Math.random()*QUOTES.length);
  quizAnswered = false;
  renderQuiz();
}

function renderQuiz(){
  const q = QUOTES[quizIdx];
  el.quizQuestion.textContent = q.korean;
  el.quizSource.textContent = q.source + ' · ' + q.langName;
  el.quizFeedback.classList.add('hidden');
  el.quizNextBtn.classList.add('hidden');

  // 정답 + 오답 3개 구성
  const distractors = shuffle(
    ALL_AUTHORS.filter(a => a !== q.authorShort)
  ).slice(0,3);
  const options = shuffle([q.authorShort, ...distractors]);

  el.quizOptions.innerHTML = '';
  options.forEach(opt=>{
    const btn = document.createElement('button');
    btn.className = 'quiz-option';
    btn.textContent = opt;
    btn.addEventListener('click', ()=> answerQuiz(opt, q, btn));
    el.quizOptions.appendChild(btn);
  });

  updateQuizScore();
}

function answerQuiz(selected, q, btnEl){
  if(quizAnswered) return;
  quizAnswered = true;
  quizTotal += 1;
  const correct = selected === q.authorShort;
  if(correct) quizCorrect += 1;
  saveQuizProgress();

  [...el.quizOptions.children].forEach(btn=>{
    btn.disabled = true;
    if(btn.textContent === q.authorShort) btn.classList.add('correct');
    else if(btn === btnEl && !correct) btn.classList.add('wrong');
  });

  el.quizFeedback.innerHTML =
    '<span class="fb-label">정답 · ' + q.authorShort + '</span>' +
    q.meaning + '<br><br><em>"' + q.original + '"</em> — ' + q.author;
  el.quizFeedback.classList.remove('hidden');
  el.quizNextBtn.classList.remove('hidden');

  updateQuizScore();
}

function updateQuizScore(){
  el.quizScore.innerHTML = '정답 <b>' + quizCorrect + '</b> / ' + quizTotal + '문제';
}

el.quizNextBtn.addEventListener('click', pickQuizQuestion);

async function saveQuizProgress(){
  await store.set('subway-quiz:quizCorrect', String(quizCorrect));
  await store.set('subway-quiz:quizTotal', String(quizTotal));
}

// ---------- 모드 전환 ----------
function setMode(mode){
  currentMode = mode;
  el.modeStudyTab.classList.toggle('active', mode==='study');
  el.modeQuizTab.classList.toggle('active', mode==='quiz');
  el.studyView.classList.toggle('hidden', mode!=='study');
  el.quizView.classList.toggle('hidden', mode!=='quiz');
  if(mode==='quiz' && quizIdx===null) pickQuizQuestion();
}
el.modeStudyTab.addEventListener('click', ()=> setMode('study'));
el.modeQuizTab.addEventListener('click', ()=> setMode('quiz'));

// ---------- 초기 로드 ----------
async function loadProgress(){
  try{
    const seenRaw = await store.get('subway-quiz:seen');
    if(seenRaw) seenSet = new Set(JSON.parse(seenRaw));
  }catch(e){}
  try{
    const favRaw = await store.get('subway-quiz:favs');
    if(favRaw) favSet = new Set(JSON.parse(favRaw));
  }catch(e){}
  try{
    const c = await store.get('subway-quiz:quizCorrect');
    const t = await store.get('subway-quiz:quizTotal');
    quizCorrect = c ? parseInt(c,10) : 0;
    quizTotal = t ? parseInt(t,10) : 0;
  }catch(e){}
  renderStudy();
  updateQuizScore();
}
loadProgress();

// ---------- PWA: 서비스 워커 등록 ----------
if('serviceWorker' in navigator){
  window.addEventListener('load', ()=>{
    navigator.serviceWorker.register('./sw.js').catch(()=>{ /* 로컬 파일 실행 등에서는 무시 */ });
  });
}
