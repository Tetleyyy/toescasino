# Toes Casino - Security Testing & Stress Testing Guide

**Purpose:** Comprehensive guide for stress testing and penetration testing the Toes Casino platform
**Audience:** Security team, DevOps, QA testers
**Last Updated:** 2025-11-15

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Automated Security Testing](#automated-security-testing)
3. [Stress Testing](#stress-testing)
4. [Penetration Testing](#penetration-testing)
5. [API Security Testing](#api-security-testing)
6. [Authentication Testing](#authentication-testing)
7. [Load Testing](#load-testing)
8. [Security Monitoring](#security-monitoring)

---

## Prerequisites

### Required Tools

```bash
# Install testing tools
npm install -g artillery  # Load testing
npm install -g owasp-zap  # Security scanning
pip install locust        # Python-based load testing
npm install -g burp-suite # Optional: Professional testing

# Monitoring tools
npm install -g pm2        # Process monitoring
```

### Test Environment Setup

```bash
# NEVER test production directly
# Always use staging/test environment
export TEST_API="https://staging.api.toescasino.com"
export TEST_BOT_API="https://staging.bot.toescasino.com"

# Set up test accounts
# Create 100 test users for load testing
```

---

## 1. Automated Security Testing

### A. OWASP ZAP Automated Scan

```bash
# Basic automated scan
zap-cli quick-scan --self-contained \
  --start-options '-config api.disablekey=true' \
  https://staging.toescasino.com

# Full scan with authentication
zap-cli active-scan --scanners all \
  --recursive \
  https://staging.toescasino.com
```

### B. Nikto Web Server Scanner

```bash
# Scan for common vulnerabilities
nikto -h https://staging.toescasino.com -ssl -Format htm -output nikto_report.html
```

### C. SQLMap (If you suspect SQL injection)

```bash
# Test login endpoint for SQL injection
sqlmap -u "https://staging.api.toescasino.com/api/login" \
  --data="username=test&password=test" \
  --method=POST \
  --level=5 \
  --risk=3 \
  --batch
```

---

## 2. Stress Testing

### A. Rate Limiting Tests

**Test if endpoints can be overwhelmed**

```javascript
// rate_limit_test.js
const axios = require('axios');

const TEST_API = 'https://staging.api.toescasino.com';

async function testRateLimit(endpoint, requestsPerSecond, duration) {
  console.log(`Testing ${endpoint} with ${requestsPerSecond} req/s for ${duration}s`);

  const startTime = Date.now();
  let successCount = 0;
  let errorCount = 0;
  let rateLimitedCount = 0;

  const interval = 1000 / requestsPerSecond;

  const makeRequest = async () => {
    try {
      const response = await axios.post(`${TEST_API}${endpoint}`, {
        username: `test_${Math.random()}`,
        password: 'testpass123'
      });
      successCount++;
    } catch (err) {
      if (err.response?.status === 429) {
        rateLimitedCount++;
      } else {
        errorCount++;
      }
    }
  };

  return new Promise((resolve) => {
    const timer = setInterval(() => {
      makeRequest();

      if (Date.now() - startTime > duration * 1000) {
        clearInterval(timer);
        resolve({
          successCount,
          errorCount,
          rateLimitedCount,
          totalRequests: successCount + errorCount + rateLimitedCount
        });
      }
    }, interval);
  });
}

// Run tests
async function runRateLimitTests() {
  console.log('=== Rate Limit Testing ===\n');

  const endpoints = [
    '/api/login',
    '/api/register',
    '/api/reset-password'
  ];

  for (const endpoint of endpoints) {
    // Test 1: Normal traffic (should succeed)
    console.log(`\nTest 1: Normal traffic - ${endpoint}`);
    let results = await testRateLimit(endpoint, 5, 10);
    console.log(results);
    console.log(`✅ Rate limited: ${results.rateLimitedCount}/${results.totalRequests}`);

    // Test 2: Heavy traffic (should be rate limited)
    console.log(`\nTest 2: Heavy traffic - ${endpoint}`);
    results = await testRateLimit(endpoint, 50, 10);
    console.log(results);
    if (results.rateLimitedCount > 0) {
      console.log(`✅ Rate limiting is working: ${results.rateLimitedCount} requests blocked`);
    } else {
      console.log(`❌ WARNING: No rate limiting detected! All ${results.successCount} requests succeeded`);
    }

    // Test 3: Extreme traffic (should definitely be blocked)
    console.log(`\nTest 3: Extreme traffic - ${endpoint}`);
    results = await testRateLimit(endpoint, 200, 5);
    console.log(results);
    if (results.rateLimitedCount < results.totalRequests * 0.5) {
      console.log(`❌ CRITICAL: Rate limiting insufficient!`);
    }
  }
}

runRateLimitTests();
```

**Run the test:**
```bash
node rate_limit_test.js
```

---

### B. Verification Code Brute Force Test

```javascript
// brute_force_codes.js
const axios = require('axios');

const BOT_API = 'https://staging.bot.toescasino.com';
const BOT_SECRET = 'Bot12345'; // ⚠️ This should NOT be accessible!

async function testCodeBruteForce() {
  console.log('=== Testing Verification Code Brute Force Protection ===\n');

  let successCount = 0;
  let blockedCount = 0;
  const testCodes = [];

  // Generate random codes
  for (let i = 0; i < 1000; i++) {
    testCodes.push(Math.floor(Math.random() * 1000000000).toString().padStart(9, '0'));
  }

  console.log(`Attempting ${testCodes.length} verification codes...`);

  for (const code of testCodes) {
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
      successCount++;
      console.log(`✅ Code ${code} was valid!`);
    } catch (err) {
      if (err.response?.status === 429) {
        blockedCount++;
        console.log(`⚠️ Rate limited after ${successCount + blockedCount} attempts`);
        break;
      }
    }

    // Add small delay to avoid overwhelming
    await new Promise(resolve => setTimeout(resolve, 10));
  }

  console.log(`\nResults:`);
  console.log(`- Attempts made: ${successCount + blockedCount}`);
  console.log(`- Valid codes found: ${successCount}`);
  console.log(`- Blocked by rate limiting: ${blockedCount > 0 ? 'YES' : 'NO'}`);

  if (blockedCount === 0 && successCount + blockedCount === testCodes.length) {
    console.log(`\n❌ CRITICAL: No brute force protection detected!`);
  }
}

testCodeBruteForce();
```

---

### C. Session Hijacking Test

```javascript
// session_hijack_test.js
const axios = require('axios');

const API = 'https://staging.api.toescasino.com';

async function testSessionSecurity() {
  console.log('=== Testing Session Security ===\n');

  // Test 1: UID enumeration
  console.log('Test 1: UID Enumeration Attack');
  for (let uid = 1; uid <= 100; uid++) {
    try {
      const response = await axios.get(`${API}/api/balance/${uid}`);
      console.log(`⚠️ UID ${uid} is accessible without authentication!`);
      console.log(`   Balance: ${response.data.balance}`);
    } catch (err) {
      if (err.response?.status !== 401 && err.response?.status !== 403) {
        console.log(`❌ Unexpected error for UID ${uid}: ${err.response?.status}`);
      }
    }
  }

  // Test 2: Session manipulation
  console.log('\nTest 2: Session Token Manipulation');
  const fakeSession = {
    uid: '999999',
    username: 'attacker'
  };

  try {
    // Try to use manipulated session
    const response = await axios.get(`${API}/api/balance/${fakeSession.uid}`);
    console.log(`❌ CRITICAL: Able to access account with fake UID!`);
    console.log(`   Response: ${JSON.stringify(response.data)}`);
  } catch (err) {
    if (err.response?.status === 401 || err.response?.status === 403) {
      console.log(`✅ Session validation is working`);
    }
  }

  // Test 3: Session expiration
  console.log('\nTest 3: Session Expiration Check');
  console.log('Create a valid session and check if it expires...');
  // Implementation depends on your auth system
}

testSessionSecurity();
```

---

## 3. Load Testing with Artillery

### A. Create Artillery Configuration

```yaml
# artillery_config.yml
config:
  target: "https://staging.toescasino.com"
  phases:
    # Warm up
    - duration: 60
      arrivalRate: 10
      name: "Warm up"

    # Ramp up
    - duration: 120
      arrivalRate: 10
      rampTo: 50
      name: "Ramp up load"

    # Sustained high load
    - duration: 300
      arrivalRate: 50
      name: "Sustained load"

    # Spike test
    - duration: 60
      arrivalRate: 100
      name: "Spike"

    # Cool down
    - duration: 60
      arrivalRate: 10
      name: "Cool down"

  defaults:
    headers:
      Content-Type: "application/json"

scenarios:
  # Scenario 1: User registration and login flow
  - name: "Registration and Login Flow"
    weight: 30
    flow:
      - post:
          url: "/api/register"
          json:
            minecraftName: "test_{{ $randomString() }}"
            username: "test_{{ $randomString() }}"
            password: "TestPass123!"
          capture:
            - json: "$.uid"
              as: "userId"

      - post:
          url: "/api/login"
          json:
            username: "{{ username }}"
            password: "TestPass123!"

  # Scenario 2: Balance checking
  - name: "Balance Check"
    weight: 50
    flow:
      - get:
          url: "/api/balance/{{ $randomNumber(1, 10000) }}"

  # Scenario 3: Withdrawal
  - name: "Withdrawal"
    weight: 20
    flow:
      - post:
          url: "/api/withdraw"
          json:
            uid: "test_user_{{ $randomNumber(1, 1000) }}"
            amount: "{{ $randomNumber(100, 10000) }}"
```

**Run Artillery test:**
```bash
artillery run artillery_config.yml --output report.json
artillery report report.json
```

---

## 4. Penetration Testing Checklist

### A. Authentication & Authorization

- [ ] **Test 1: SQL Injection in Login**
  ```bash
  # Try common SQL injection payloads
  curl -X POST https://staging.api.toescasino.com/api/login \
    -H "Content-Type: application/json" \
    -d '{"username":"admin'\'' OR '\''1'\''='\''1","password":"anything"}'
  ```

- [ ] **Test 2: Password Reset Logic Flaw**
  ```bash
  # Try to reset another user's password
  curl -X POST https://staging.api.toescasino.com/api/reset-password \
    -H "Content-Type: application/json" \
    -d '{"username":"victim_user","newPassword":"hacked123"}'
  ```

- [ ] **Test 3: Broken Access Control**
  ```bash
  # Try to access another user's balance
  curl https://staging.api.toescasino.com/api/balance/another_users_uid
  ```

### B. Input Validation

- [ ] **Test 4: XSS in Username**
  ```javascript
  register({
    username: '<script>alert("XSS")</script>',
    password: 'test123'
  })
  ```

- [ ] **Test 5: Command Injection**
  ```javascript
  register({
    username: 'test; rm -rf /',
    password: 'test123'
  })
  ```

- [ ] **Test 6: Integer Overflow in Withdrawal**
  ```bash
  curl -X POST https://staging.api.toescasino.com/api/withdraw \
    -H "Content-Type: application/json" \
    -d '{"uid":"test","amount":9999999999999999999999}'
  ```

### C. Business Logic

- [ ] **Test 7: Negative Withdrawal**
  ```javascript
  withdraw({ uid: 'test', amount: -1000000 })
  // Should this ADD money instead of removing?
  ```

- [ ] **Test 8: Race Condition in Withdrawal**
  ```javascript
  // Send multiple withdrawal requests simultaneously
  Promise.all([
    withdraw({ uid: 'test', amount: 1000 }),
    withdraw({ uid: 'test', amount: 1000 }),
    withdraw({ uid: 'test', amount: 1000 })
  ])
  // Does the balance check happen atomically?
  ```

- [ ] **Test 9: Double Spending in Games**
  ```javascript
  // Place bet while another bet is processing
  // Can you place two bets with the same balance?
  ```

### D. Session Management

- [ ] **Test 10: Session Fixation**
- [ ] **Test 11: Session Not Invalidated on Logout**
- [ ] **Test 12: Concurrent Sessions**

---

## 5. API Fuzzing

### Use ffuf for API fuzzing

```bash
# Fuzz the balance endpoint
ffuf -w /path/to/wordlist.txt \
  -u https://staging.api.toescasino.com/api/balance/FUZZ \
  -mc 200,301,302,401,403,500

# Fuzz POST parameters
ffuf -w /path/to/wordlist.txt \
  -u https://staging.api.toescasino.com/api/login \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"username":"FUZZ","password":"test"}' \
  -mc all \
  -fc 404
```

---

## 6. Infrastructure Testing

### A. SSL/TLS Testing

```bash
# Use testssl.sh
./testssl.sh https://toescasino.com

# Check for:
# - Weak ciphers
# - SSL certificate validity
# - HSTS headers
# - TLS version support
```

### B. DNS Security

```bash
# Check DNS records
dig toescasino.com ANY
dig toescasino.com CNAME
nslookup toescasino.com

# Check for:
# - DNS zone transfer vulnerability
# - SPF/DKIM records (if email is used)
```

---

## 7. Monitoring During Tests

### Set up real-time monitoring

```bash
# Monitor API response times
while true; do
  curl -w "@curl-format.txt" -o /dev/null -s https://staging.api.toescasino.com/health
  sleep 1
done

# curl-format.txt:
# time_namelookup: %{time_namelookup}\n
# time_connect: %{time_connect}\n
# time_appconnect: %{time_appconnect}\n
# time_pretransfer: %{time_pretransfer}\n
# time_redirect: %{time_redirect}\n
# time_starttransfer: %{time_starttransfer}\n
# time_total: %{time_total}\n
```

---

## 8. Reporting

### Create Test Report Template

```markdown
# Security Test Report - Toes Casino

**Date:** [DATE]
**Tester:** [NAME]
**Duration:** [HOURS]

## Executive Summary
[Brief overview of findings]

## Tests Conducted
- [ ] Rate limiting
- [ ] Brute force protection
- [ ] SQL injection
- [ ] XSS
- [ ] CSRF
- [ ] Authentication bypass
- [ ] Session management
- [ ] Load testing
- [ ] Stress testing

## Critical Findings
1. [Vulnerability name]
   - Severity: CRITICAL
   - Impact: [Description]
   - Proof of concept: [Steps]
   - Recommendation: [Fix]

## High Findings
[...]

## Medium Findings
[...]

## Low Findings
[...]

## Load Test Results
- Max concurrent users: [NUMBER]
- Average response time: [MS]
- Error rate: [PERCENT]
- Throughput: [REQUESTS/SEC]

## Recommendations
[Prioritized list of fixes]
```

---

## 9. Automated Security Testing Pipeline

### GitHub Actions workflow

```yaml
# .github/workflows/security-test.yml
name: Security Tests

on:
  pull_request:
    branches: [main]
  schedule:
    - cron: '0 0 * * 0'  # Weekly

jobs:
  security-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Run OWASP ZAP
        uses: zaproxy/action-full-scan@v0.4.0
        with:
          target: 'https://staging.toescasino.com'

      - name: Run npm audit
        run: npm audit --audit-level=high

      - name: Run Snyk
        uses: snyk/actions/node@master
        env:
          SNYK_TOKEN: ${{ secrets.SNYK_TOKEN }}

      - name: Run custom security tests
        run: |
          npm install
          npm run test:security
```

---

## 10. Emergency Response

### If you find a critical vulnerability:

1. **IMMEDIATELY** stop testing
2. Document the vulnerability (screenshots, requests, responses)
3. Report to security team via secure channel
4. Do NOT share publicly until patched
5. Follow responsible disclosure timeline

---

## Resources

- **OWASP Testing Guide:** https://owasp.org/www-project-web-security-testing-guide/
- **PortSwigger Web Security Academy:** https://portswigger.net/web-security
- **HackerOne Disclosure Guidelines:** https://www.hackerone.com/disclosure-guidelines

---

## Notes

⚠️ **IMPORTANT:**
- Always test on staging/test environments
- Get written authorization before testing
- Document all findings
- Follow responsible disclosure
- Never test production without explicit permission

---

**Last Updated:** 2025-11-15
**Next Review:** 2025-12-15
