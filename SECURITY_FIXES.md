# Toes Casino - Security Fixes & Implementation Guide

**Purpose:** Step-by-step guide to fix all identified security vulnerabilities
**Priority:** CRITICAL - Implement before production deployment

---

## Table of Contents

1. [Quick Wins (Fix Today)](#quick-wins)
2. [Backend Security Implementation](#backend-security)
3. [Frontend Security Hardening](#frontend-security)
4. [Session Management Overhaul](#session-management)
5. [API Security](#api-security)
6. [Infrastructure Security](#infrastructure)

---

## 1. Quick Wins (Fix Today)

### Fix #1: Remove Exposed BOT_SECRET (CRITICAL)

**❌ Current vulnerable code:**
```javascript
// NEVER do this!
const BOT_SECRET = "Bot12345";
fetch(`${BOT_API}/check-code`, {
  headers: { 'Authorization': `Bearer ${BOT_SECRET}` }
});
```

**✅ Secure implementation:**

Create a backend proxy endpoint that hides the secret:

```javascript
// backend/routes/auth.js
const express = require('express');
const router = express.Router();
const axios = require('axios');

const BOT_API = process.env.BOT_API_URL;
const BOT_SECRET = process.env.BOT_SECRET; // Store in .env file

// Rate limiting
const rateLimit = require('express-rate-limit');
const verifyCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts per IP
  message: 'Too many verification attempts. Please try again later.'
});

router.post('/verify-code', verifyCodeLimiter, async (req, res) => {
  const { code } = req.body;

  // Input validation
  if (!/^\d{9}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Invalid code format' });
  }

  try {
    const response = await axios.post(`${BOT_API}/check-code`,
      { code },
      {
        headers: {
          'Authorization': `Bearer ${BOT_SECRET}`,
          'Content-Type': 'application/json'
        }
      }
    );

    res.json({ ok: true, username: response.data.username });
  } catch (error) {
    res.status(401).json({ ok: false, error: 'Invalid verification code' });
  }
});

module.exports = router;
```

**Update frontend:**
```javascript
// ✅ Secure version - calls backend proxy
async function verifyCode() {
  const code = $('code').value.trim();
  if (!/^\d{9}$/.test(code)) {
    setMsg('msgCode','Enter a valid 9-digit code','err');
    return;
  }

  setMsg('msgCode','Verifying...');

  try {
    // Call YOUR backend, not bot API directly
    const data = await apiFetch(`${API}/api/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });

    mcName = data.username;
    $('mcUser').value = mcName;
    setMsg('msgCode', `✅ Welcome, ${mcName}!`, 'ok');
    $('pass').focus();
  } catch(e) {
    setMsg('msgCode', 'Verification failed. Please try again.', 'err');
  }
}
```

**Environment variables (.env):**
```bash
# .env (NEVER commit this file!)
BOT_API_URL=https://bot.toescasino.com
BOT_SECRET=your_actual_secret_here_rotate_the_old_one
```

---

### Fix #2: Implement Rate Limiting (CRITICAL)

**Install dependencies:**
```bash
npm install express-rate-limit redis
```

**Backend implementation:**
```javascript
// backend/middleware/rateLimiter.js
const rateLimit = require('express-rate-limit');
const RedisStore = require('rate-limit-redis');
const redis = require('redis');

const redisClient = redis.createClient({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379
});

// Strict rate limit for authentication endpoints
const authLimiter = rateLimit({
  store: new RedisStore({
    client: redisClient,
    prefix: 'rl:auth:'
  }),
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts per IP per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  handler: (req, res) => {
    res.status(429).json({
      ok: false,
      error: 'Too many attempts. Please try again in 15 minutes.',
      retryAfter: req.rateLimit.resetTime
    });
  }
});

// Moderate rate limit for general API
const apiLimiter = rateLimit({
  store: new RedisStore({
    client: redisClient,
    prefix: 'rl:api:'
  }),
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute
  standardHeaders: true,
  legacyHeaders: false
});

// Very strict for withdrawal
const withdrawalLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // 10 withdrawals per hour
  skipSuccessfulRequests: false,
  keyGenerator: (req) => {
    // Rate limit by user ID, not just IP
    return req.session?.userId || req.ip;
  }
});

module.exports = {
  authLimiter,
  apiLimiter,
  withdrawalLimiter
};
```

**Apply to routes:**
```javascript
// backend/app.js
const express = require('express');
const { authLimiter, apiLimiter, withdrawalLimiter } = require('./middleware/rateLimiter');

const app = express();

// Apply general rate limit to all API routes
app.use('/api', apiLimiter);

// Apply strict rate limits to specific routes
app.post('/api/login', authLimiter, loginHandler);
app.post('/api/register', authLimiter, registerHandler);
app.post('/api/reset-password', authLimiter, resetPasswordHandler);
app.post('/api/verify-code', authLimiter, verifyCodeHandler);
app.post('/api/withdraw', withdrawalLimiter, withdrawHandler);
```

---

### Fix #3: Secure Session Management (CRITICAL)

**❌ Current vulnerable code:**
```javascript
// INSECURE: localStorage can be stolen via XSS
localStorage.setItem('toes_session', JSON.stringify({uid, username}));
```

**✅ Secure implementation:**

**Backend session setup:**
```javascript
// backend/app.js
const express = require('express');
const session = require('express-session');
const RedisStore = require('connect-redis')(session);
const redis = require('redis');
const helmet = require('helmet');

const app = express();

// Security headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://static.cloudflareinsights.com"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "https://minotar.net", "data:"],
      connectSrc: ["'self'"],
      frameSrc: ["'none'"]
    }
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
}));

const redisClient = redis.createClient({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379
});

// Session configuration
app.use(session({
  store: new RedisStore({ client: redisClient }),
  secret: process.env.SESSION_SECRET, // Strong random secret
  name: 'sessionId', // Don't use default 'connect.sid'
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    httpOnly: true, // Prevent JavaScript access
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
    sameSite: 'strict' // CSRF protection
  },
  rolling: true // Extend session on activity
}));

// CSRF protection
const csrf = require('csurf');
const csrfProtection = csrf({ cookie: false }); // Use session-based CSRF
app.use(csrfProtection);

// Send CSRF token to frontend
app.get('/api/csrf-token', (req, res) => {
  res.json({ csrfToken: req.csrfToken() });
});
```

**Updated login endpoint:**
```javascript
// backend/routes/auth.js
router.post('/login', authLimiter, async (req, res) => {
  const { username, password } = req.body;

  // Input validation
  if (!username || !password) {
    return res.status(400).json({ ok: false, error: 'Missing credentials' });
  }

  // Sanitize input
  const sanitizedUsername = username.trim().toLowerCase();

  try {
    // Verify credentials (pseudo-code)
    const user = await User.findByUsername(sanitizedUsername);

    if (!user || !await bcrypt.compare(password, user.passwordHash)) {
      // Generic error message (prevent user enumeration)
      return res.status(401).json({ ok: false, error: 'Invalid credentials' });
    }

    // Create session
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.loginTime = Date.now();

    // Regenerate session ID to prevent fixation
    req.session.regenerate((err) => {
      if (err) {
        return res.status(500).json({ ok: false, error: 'Session error' });
      }

      res.json({
        ok: true,
        username: user.username,
        uid: user.id
      });
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// Logout endpoint
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ ok: false, error: 'Logout failed' });
    }
    res.clearCookie('sessionId');
    res.json({ ok: true, message: 'Logged out successfully' });
  });
});
```

**Frontend updates:**
```javascript
// Remove localStorage session management
// Sessions are now handled via HTTP-only cookies

let csrfToken = null;

// Get CSRF token on page load
async function initCSRF() {
  try {
    const data = await apiFetch(`${API}/api/csrf-token`);
    csrfToken = data.csrfToken;
  } catch (e) {
    console.error('Failed to get CSRF token');
  }
}

// Call on page load
initCSRF();

// Update API fetch to include CSRF token
async function apiFetch(url, opts={}) {
  const res = await fetch(url, {
    ...opts,
    credentials: 'include', // Send cookies
    headers: {
      Accept: 'application/json',
      'CSRF-Token': csrfToken, // Include CSRF token
      ...(opts.headers || {})
    },
    cache: 'no-store'
  });

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  let payload;

  if (ct.includes('application/json')) {
    payload = await res.json();
  } else {
    const text = await res.text();
    payload = { ok: false, error: text.slice(0, 800) };
  }

  if (!res.ok || payload.ok === false || payload.error) {
    throw new Error(payload?.error || `HTTP ${res.status}`);
  }

  return payload;
}

// Updated login function
async function login(silent=false) {
  if (!mcName) { setMsg('msgAuth','Verify code first','err'); return; }
  const pass = $('pass').value;
  if (!pass) { setMsg('msgAuth','Enter password','err'); return; }

  if (!silent) setMsg('msgAuth','Signing in...');

  try {
    const data = await apiFetch(`${API}/api/login`, {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ username: mcName, password: pass })
    });

    // Session is stored server-side via HTTP-only cookie
    // No need to store in localStorage
    mcName = data.username;

    if (!silent) setMsg('msgAuth','✅ Signed in. Loading lobby...');
    setTimeout(enterLobby, 500);
  } catch(e) {
    setMsg('msgAuth', 'Login failed. Please try again.', 'err');
  }
}

// Updated logout
async function logout() {
  try {
    await apiFetch(`${API}/api/logout`, { method: 'POST' });
  } catch(e) {
    console.error('Logout error:', e);
  }

  mcName = null;
  $('mcUser').value = '';
  $('code').value = '';
  $('pass').value = '';
  setMsg('msgAuth','');
  setMsg('msgCode','');
  setMsg('msgReset','');
  $('lobby').style.display='none';
  $('auth').style.display='block';
  window.scrollTo({top:0,behavior:'smooth'});
}

// Check session on page load
async function checkSession() {
  try {
    const data = await apiFetch(`${API}/api/session`);
    if (data.authenticated) {
      mcName = data.username;
      enterLobby();
    }
  } catch(e) {
    // Not authenticated, show auth page
  }
}

// Call on page load
checkSession();
```

**Session validation endpoint:**
```javascript
// backend/routes/auth.js
router.get('/session', (req, res) => {
  if (req.session && req.session.userId) {
    res.json({
      authenticated: true,
      username: req.session.username,
      userId: req.session.userId
    });
  } else {
    res.status(401).json({ authenticated: false });
  }
});
```

---

## 2. Input Validation & Sanitization

### Password Strength Requirements

```javascript
// backend/utils/validation.js
const validator = require('validator');

function validatePassword(password) {
  const errors = [];

  if (!password || password.length < 8) {
    errors.push('Password must be at least 8 characters');
  }
  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }
  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }
  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number');
  }
  if (!/[!@#$%^&*]/.test(password)) {
    errors.push('Password must contain at least one special character (!@#$%^&*)');
  }
  if (password.length > 128) {
    errors.push('Password is too long (max 128 characters)');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

function validateUsername(username) {
  const errors = [];

  if (!username || username.length < 3) {
    errors.push('Username must be at least 3 characters');
  }
  if (username.length > 16) {
    errors.push('Username too long (max 16 characters for Minecraft)');
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    errors.push('Username can only contain letters, numbers, and underscores');
  }

  // Prevent SQL injection attempts
  const dangerousPatterns = [
    /('|(--)|;|\/\*|\*\/|xp_|sp_|exec|execute|declare|drop|create|insert|delete|update|union|select)/i
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(username)) {
      errors.push('Username contains invalid characters');
      break;
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

function sanitizeInput(input) {
  if (typeof input !== 'string') return input;

  // Remove null bytes
  input = input.replace(/\0/g, '');

  // Trim whitespace
  input = input.trim();

  // Escape HTML to prevent XSS
  input = validator.escape(input);

  return input;
}

module.exports = {
  validatePassword,
  validateUsername,
  sanitizeInput
};
```

**Use in registration:**
```javascript
const { validatePassword, validateUsername, sanitizeInput } = require('../utils/validation');
const bcrypt = require('bcrypt');

router.post('/register', authLimiter, async (req, res) => {
  let { username, password, minecraftName } = req.body;

  // Sanitize inputs
  username = sanitizeInput(username);
  minecraftName = sanitizeInput(minecraftName);

  // Validate username
  const usernameValidation = validateUsername(username);
  if (!usernameValidation.valid) {
    return res.status(400).json({
      ok: false,
      error: usernameValidation.errors.join(', ')
    });
  }

  // Validate password
  const passwordValidation = validatePassword(password);
  if (!passwordValidation.valid) {
    return res.status(400).json({
      ok: false,
      error: passwordValidation.errors.join(', ')
    });
  }

  try {
    // Check if user already exists
    const existingUser = await User.findByUsername(username);
    if (existingUser) {
      return res.status(409).json({
        ok: false,
        error: 'Username already exists'
      });
    }

    // Hash password (NEVER store plaintext!)
    const passwordHash = await bcrypt.hash(password, 12); // 12 rounds

    // Create user
    const user = await User.create({
      username,
      minecraftName,
      passwordHash
    });

    res.status(201).json({
      ok: true,
      message: 'Account created successfully'
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      ok: false,
      error: 'Registration failed'
    });
  }
});
```

---

## 3. API Authorization Middleware

**Protect endpoints that require authentication:**

```javascript
// backend/middleware/auth.js
function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({
      ok: false,
      error: 'Authentication required'
    });
  }
  next();
}

function requireOwnership(req, res, next) {
  const requestedUserId = req.params.userId || req.body.uid;

  if (req.session.userId !== requestedUserId) {
    return res.status(403).json({
      ok: false,
      error: 'Access denied'
    });
  }
  next();
}

module.exports = {
  requireAuth,
  requireOwnership
};
```

**Apply to routes:**
```javascript
const { requireAuth, requireOwnership } = require('../middleware/auth');

// Balance endpoint - requires authentication AND ownership
router.get('/balance/:userId', requireAuth, requireOwnership, async (req, res) => {
  try {
    const balance = await getBalance(req.params.userId);
    res.json({ ok: true, balance });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch balance' });
  }
});

// Withdrawal - requires authentication AND ownership
router.post('/withdraw', requireAuth, requireOwnership, withdrawalLimiter, async (req, res) => {
  const { uid, amount } = req.body;

  // Validate amount
  if (!amount || amount <= 0 || !isFinite(amount)) {
    return res.status(400).json({ ok: false, error: 'Invalid amount' });
  }

  if (amount > Number.MAX_SAFE_INTEGER) {
    return res.status(400).json({ ok: false, error: 'Amount too large' });
  }

  try {
    // Check balance (atomic transaction!)
    const balance = await getBalance(uid);

    if (balance < amount) {
      return res.status(400).json({ ok: false, error: 'Insufficient balance' });
    }

    // Process withdrawal in atomic transaction
    await db.transaction(async (trx) => {
      // Lock the user's balance row
      const user = await trx('users')
        .where({ id: uid })
        .forUpdate()
        .first();

      if (user.balance < amount) {
        throw new Error('Insufficient balance');
      }

      // Deduct balance
      await trx('users')
        .where({ id: uid })
        .decrement('balance', amount);

      // Record withdrawal
      await trx('withdrawals').insert({
        userId: uid,
        amount,
        timestamp: Date.now(),
        status: 'pending'
      });

      // Send to Minecraft (implement your logic)
      await sendToMinecraft(user.minecraftName, amount);
    });

    res.json({ ok: true, message: 'Withdrawal processed' });

  } catch (error) {
    console.error('Withdrawal error:', error);
    res.status(500).json({ ok: false, error: 'Withdrawal failed' });
  }
});
```

---

## 4. Security Headers

**Use Helmet.js for comprehensive security headers:**

```javascript
// backend/app.js
const helmet = require('helmet');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'",
        "https://static.cloudflareinsights.com"
      ],
      styleSrc: ["'self'", "'unsafe-inline'"], // Try to remove unsafe-inline
      imgSrc: ["'self'", "https://minotar.net", "data:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: true,
  crossOriginOpenerPolicy: true,
  crossOriginResourcePolicy: { policy: "same-site" },
  dnsPrefetchControl: true,
  frameguard: { action: 'deny' },
  hidePoweredBy: true,
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  },
  ieNoOpen: true,
  noSniff: true,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  xssFilter: true
}));
```

---

## 5. Environment Variables

**Create proper .env file:**

```bash
# .env (NEVER commit to git!)

# Server
NODE_ENV=production
PORT=3000
API_URL=https://api.toescasino.com

# Secrets (generate with: openssl rand -base64 32)
SESSION_SECRET=your_super_secret_session_key_here_64_chars_minimum
BOT_SECRET=your_actual_bot_secret_rotate_immediately

# Bot API
BOT_API_URL=https://bot.toescasino.com

# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=toescasino
DB_USER=toescasino_user
DB_PASSWORD=secure_db_password

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=secure_redis_password

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=5

# CORS
ALLOWED_ORIGINS=https://toescasino.com,https://www.toescasino.com
```

**Add to .gitignore:**
```
# .gitignore
.env
.env.local
.env.production
.env.development
node_modules/
*.log
```

---

## 6. Logging & Monitoring

```javascript
// backend/middleware/logger.js
const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error' }),
    new winston.transports.File({ filename: 'combined.log' }),
    new winston.transports.File({ filename: 'security.log', level: 'warn' })
  ]
});

// Log security events
function logSecurityEvent(type, details) {
  logger.warn({
    type: 'SECURITY_EVENT',
    event: type,
    ...details,
    timestamp: new Date().toISOString()
  });
}

// Examples:
// logSecurityEvent('FAILED_LOGIN', { username, ip: req.ip });
// logSecurityEvent('RATE_LIMIT_EXCEEDED', { endpoint, ip: req.ip });
// logSecurityEvent('INVALID_CSRF_TOKEN', { ip: req.ip });

module.exports = { logger, logSecurityEvent };
```

---

## Summary Checklist

Before deploying to production:

- [ ] Removed BOT_SECRET from frontend
- [ ] Implemented server-side bot API proxy
- [ ] Rotated the compromised BOT_SECRET
- [ ] Added rate limiting to all endpoints
- [ ] Implemented HTTP-only, Secure cookies for sessions
- [ ] Added CSRF protection
- [ ] Implemented comprehensive input validation
- [ ] Added password complexity requirements
- [ ] Protected API endpoints with authentication middleware
- [ ] Added authorization checks (users can only access their own data)
- [ ] Implemented atomic transactions for financial operations
- [ ] Added security headers (Helmet.js)
- [ ] Set up environment variables properly
- [ ] Added .env to .gitignore
- [ ] Implemented logging for security events
- [ ] Set up Redis for session storage and rate limiting
- [ ] Tested all fixes on staging environment
- [ ] Ran security tests (see SECURITY_TESTING.md)
- [ ] Created monitoring and alerting for suspicious activity

---

**Next Steps:**
1. Implement these fixes in order of priority
2. Test thoroughly on staging environment
3. Run security tests from SECURITY_TESTING.md
4. Deploy to production
5. Monitor for security events
6. Schedule regular security audits

---

**Last Updated:** 2025-11-15
