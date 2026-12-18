const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Theme toggle
$('#themeBtn').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  localStorage.setItem('theme', t);
};

// Mobile menu + nav shadow
$('#menuBtn').onclick = () => $('#links').classList.toggle('open');
$$('#links a').forEach(a => a.onclick = () => $('#links').classList.remove('open'));
addEventListener('scroll', () => $('#nav').classList.toggle('scrolled', scrollY > 10));

// Scroll reveal + counters
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  e.target.classList.add('in'); io.unobserve(e.target);
  const c = $('[data-count]', e.target); if (c) count(c);
}), { threshold: .15 });
$$('.reveal').forEach(el => io.observe(el));
function count(el) {
  const end = +el.dataset.count; let n = 0;
  const step = () => { n += Math.ceil(end / 40); el.textContent = Math.min(n, end); if (n < end) requestAnimationFrame(step); };
  step();
}
// hero typed number
(() => { const el = $('#typed'); let n = 0; const t = setInterval(() => { el.textContent = n += 25; if (n >= 500) clearInterval(t); }, 40); })();

// Toast
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2800); }

// Auth modal
const modal = $('#authModal');
const openAuth = (tab = 'register') => { modal.hidden = false; switchTab(tab); };
const closeAuth = () => modal.hidden = true;
function switchTab(tab) {
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#registerForm').hidden = tab !== 'register';
  $('#loginForm').hidden = tab !== 'login';
}
document.addEventListener('click', e => { if (e.target.closest('[data-open-auth]')) openAuth(); });
$$('.tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
$('#closeAuth').onclick = closeAuth;
modal.onclick = e => { if (e.target === modal) closeAuth(); };
addEventListener('keydown', e => { if (e.key === 'Escape') closeAuth(); });

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json(); if (!r.ok) throw new Error(data.error || 'Something went wrong'); return data;
}
$('#registerForm').onsubmit = async e => {
  e.preventDefault(); $('#regErr').textContent = '';
  try { const u = await post('/api/register', Object.fromEntries(new FormData(e.target))); closeAuth(); showUser(u); toast(`Welcome to GDGC MSIT, ${u.name.split(' ')[0]}! 🎉`); e.target.reset(); }
  catch (err) { $('#regErr').textContent = err.message; }
};
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#logErr').textContent = '';
  try { const u = await post('/api/login', Object.fromEntries(new FormData(e.target))); closeAuth(); showUser(u); toast(`Welcome back, ${u.name.split(' ')[0]}!`); e.target.reset(); }
  catch (err) { $('#logErr').textContent = err.message; }
};

function showUser(u) {
  $('#authArea').innerHTML = `<span class="hello">Hi, ${u.name.split(' ')[0]}</span><button class="btn small ghost" id="logout">Log out</button>`;
  $('#logout').onclick = async () => { await post('/api/logout', {}); location.reload(); };
}
fetch('/api/me').then(r => r.ok ? r.json() : null).then(u => { if (u && u.role === 'member') showUser(u); });
