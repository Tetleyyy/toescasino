# Security Test Scripts

This directory contains automated security testing scripts for Toes Casino.

## Setup

```bash
cd security-tests
npm install
```

## Available Tests

### 1. Rate Limit Test

Tests if your API endpoints have proper rate limiting to prevent brute force attacks.

```bash
# Basic test
node rate_limit_test.js

# With verbose logging
VERBOSE=true node rate_limit_test.js

# Against custom endpoint
TEST_API=https://your-staging-api.com node rate_limit_test.js
```

**What it tests:**
- Normal traffic (5 req/s) - should succeed
- Heavy traffic (50 req/s) - should see some rate limiting
- Extreme traffic (200 req/s) - should be heavily rate limited

**Endpoints tested:**
- `/api/login`
- `/api/register`
- `/api/reset-password`

### 2. Load Testing with Artillery

```bash
npm run load-test
```

See `artillery_config.yml` for configuration.

## Environment Variables

- `TEST_API` - Target API URL (default: staging.api.toescasino.com)
- `VERBOSE` - Enable verbose logging (default: false)

## Important Notes

⚠️ **NEVER run these tests against production without explicit permission!**

✅ **Always use staging/test environments**

✅ **Document your test results**

## Test Results Interpretation

### Rate Limit Test

- ✅ **PASS**: Rate limiting detected (some requests get 429 status)
- ❌ **FAIL**: No rate limiting (all requests succeed)
- ⚠️ **INCONCLUSIVE**: Mixed results, manual review needed

If tests fail, implement rate limiting as described in `../SECURITY_FIXES.md`

## Adding New Tests

Create a new test file:

```javascript
// your_test.js
async function runTest() {
  // Your test logic here
}

runTest().catch(console.error);
```

Add to package.json:

```json
{
  "scripts": {
    "test:your-test": "node your_test.js"
  }
}
```

## Resources

- Parent documentation: `../SECURITY_TESTING.md`
- Implementation guide: `../SECURITY_FIXES.md`
- Vulnerability report: `../SECURITY_AUDIT.md`
