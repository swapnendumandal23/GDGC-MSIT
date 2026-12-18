const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const path = require('path');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-before-deploying';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@gdgcmsit.dev';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345';

const db = new DatabaseSync(path.join(__dirname, 'gdgc.db'));
db.exec(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  enrollment TEXT, branch TEXT, year TEXT, phone TEXT, domain TEXT, reason TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`);

// Seed one admin account (only if no admin exists)
if (!db.prepare("SELECT id FROM users WHERE role='admin'").get()) {
  db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?, 'admin')")
    .run('GDGC Admin', ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10));
  console.log(`Admin created -> ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
}

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const sign = (u) => jwt.sign({ id: u.id, role: u.role, name: u.name }, JWT_SECRET, { expiresIn: '7d' });
const setCookie = (res, token) =>
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 864e5 });

function auth(req, res, next) {
  try { req.user = jwt.verify(req.cookies.token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Please log in first.' }); }
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}

app.post('/api/register', (req, res) => {
  const { name, email, password, enrollment, branch, year, phone, domain, reason } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase()))
    return res.status(409).json({ error: 'This email is already registered.' });
  const info = db.prepare(`INSERT INTO users (name,email,password_hash,enrollment,branch,year,phone,domain,reason)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(name.trim(), email.toLowerCase(), bcrypt.hashSync(password, 10),
    enrollment ?? null, branch ?? null, year ?? null, phone ?? null, domain ?? null, reason ?? null);
  const user = { id: Number(info.lastInsertRowid), role: 'member', name };
  setCookie(res, sign(user));
  res.json({ name, role: 'member' });
});

function login(role) {
  return (req, res) => {
    const { email = '', password = '' } = req.body;
    const u = db.prepare('SELECT * FROM users WHERE email=? AND role=?').get(email.toLowerCase(), role);
    if (!u || !bcrypt.compareSync(password, u.password_hash))
      return res.status(401).json({ error: 'Invalid email or password.' });
    setCookie(res, sign(u));
    res.json({ name: u.name, role: u.role });
  };
}
app.post('/api/login', login('member'));
app.post('/api/admin/login', login('admin'));

app.post('/api/logout', (req, res) => { res.clearCookie('token'); res.json({ ok: true }); });

app.get('/api/me', auth, (req, res) => {
  const u = db.prepare('SELECT name,email,enrollment,branch,year,domain,role FROM users WHERE id=?').get(req.user.id);
  u ? res.json(u) : res.status(401).json({ error: 'Not found' });
});

app.get('/api/admin/members', auth, adminOnly, (req, res) => {
  res.json(db.prepare(`SELECT id,name,email,enrollment,branch,year,phone,domain,reason,created_at
    FROM users WHERE role='member' ORDER BY id DESC`).all());
});

app.listen(PORT, () => console.log(`GDGC MSIT site running at http://localhost:${PORT}`));
