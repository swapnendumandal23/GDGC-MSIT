const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const path = require('path');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-before-deploying';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@gdgcmsit.dev').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345';
const DB_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const IS_PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

let sqliteDb;
let pgSql;

if (DB_URL) {
  const { neon } = require('@neondatabase/serverless');
  pgSql = neon(DB_URL);
} else if (!process.env.VERCEL) {
  const { DatabaseSync } = require('node:sqlite');
  sqliteDb = new DatabaseSync(path.join(__dirname, 'gdgc.db'));
}

const toPg = (q) => {
  let i = 0;
  return q.replace(/\?/g, () => `$${++i}`);
};

const db = {
  async get(query, params = []) {
    if (pgSql) {
      const rows = await pgSql.query(toPg(query), params);
      return rows[0];
    }
    return sqliteDb.prepare(query).get(...params);
  },
  async all(query, params = []) {
    if (pgSql) return pgSql.query(toPg(query), params);
    return sqliteDb.prepare(query).all(...params);
  },
  async insert(query, params = []) {
    if (pgSql) {
      const rows = await pgSql.query(`${toPg(query)} RETURNING id`, params);
      return Number(rows[0].id);
    }
    const info = sqliteDb.prepare(query).run(...params);
    return Number(info.lastInsertRowid);
  },
  async exec(query) {
    if (pgSql) return pgSql.query(query);
    return sqliteDb.exec(query);
  },
};

async function initDb() {
  if (!pgSql && !sqliteDb) {
    throw new Error('Database not configured. Add Neon Postgres (DATABASE_URL) in Vercel Storage.');
  }

  if (pgSql) {
    await db.exec(`CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      enrollment TEXT,
      branch TEXT,
      year TEXT,
      phone TEXT,
      domain TEXT,
      reason TEXT,
      role TEXT NOT NULL DEFAULT 'member',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`);
    if (!(await db.get("SELECT id FROM users WHERE role = 'admin' LIMIT 1"))) {
      await pgSql.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, 'admin')
         ON CONFLICT (email) DO NOTHING`,
        ['GDGC Admin', ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10)]
      );
    }
    return;
  }

  await db.exec(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    enrollment TEXT, branch TEXT, year TEXT, phone TEXT, domain TEXT, reason TEXT,
    role TEXT NOT NULL DEFAULT 'member',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  if (!(await db.get("SELECT id FROM users WHERE role='admin'"))) {
    await db.insert(
      "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?, 'admin')",
      ['GDGC Admin', ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10)]
    );
    console.log(`Admin created -> ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  }
}

let initPromise;
function ensureDb() {
  if (!initPromise) {
    initPromise = initDb().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: IS_PROD };
const sign = (u) => jwt.sign({ id: u.id, role: u.role, name: u.name }, JWT_SECRET, { expiresIn: '7d' });
const setCookie = (res, token) => res.cookie('token', token, { ...cookieOpts, maxAge: 7 * 864e5 });

app.use('/api', wrap(async (req, res, next) => {
  if (req.path !== '/logout') await ensureDb();
  next();
}));

function auth(req, res, next) {
  try { req.user = jwt.verify(req.cookies.token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Please log in first.' }); }
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}

app.post('/api/register', wrap(async (req, res) => {
  const { name, email, password, enrollment, branch, year, phone, domain, reason } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

  const cleanEmail = email.toLowerCase();
  const cleanName = name.trim();
  if (await db.get('SELECT id FROM users WHERE email=?', [cleanEmail]))
    return res.status(409).json({ error: 'This email is already registered.' });

  const id = await db.insert(
    `INSERT INTO users (name,email,password_hash,enrollment,branch,year,phone,domain,reason)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [cleanName, cleanEmail, bcrypt.hashSync(password, 10),
      enrollment ?? null, branch ?? null, year ?? null, phone ?? null, domain ?? null, reason ?? null]
  );
  const user = { id, role: 'member', name: cleanName };
  setCookie(res, sign(user));
  res.json({ name: cleanName, role: 'member' });
}));

function login(role) {
  return wrap(async (req, res) => {
    const { email = '', password = '' } = req.body;
    const u = await db.get('SELECT * FROM users WHERE email=? AND role=?', [email.toLowerCase(), role]);
    if (!u || !bcrypt.compareSync(password, u.password_hash))
      return res.status(401).json({ error: 'Invalid email or password.' });
    setCookie(res, sign(u));
    res.json({ name: u.name, role: u.role });
  });
}
app.post('/api/login', login('member'));
app.post('/api/admin/login', login('admin'));

app.post('/api/logout', (req, res) => {
  res.clearCookie('token', cookieOpts);
  res.json({ ok: true });
});

app.get('/api/me', auth, wrap(async (req, res) => {
  const u = await db.get('SELECT name,email,enrollment,branch,year,domain,role FROM users WHERE id=?', [req.user.id]);
  u ? res.json(u) : res.status(401).json({ error: 'Not found' });
}));

app.get('/api/admin/members', auth, adminOnly, wrap(async (req, res) => {
  res.json(await db.all(
    `SELECT id,name,email,enrollment,branch,year,phone,domain,reason,created_at
     FROM users WHERE role='member' ORDER BY id DESC`
  ));
}));

app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error.' });
});

if (!process.env.VERCEL && require.main === module) {
  app.listen(PORT, () => console.log(`GDGC MSIT site running at http://localhost:${PORT}`));
}

module.exports = app;
