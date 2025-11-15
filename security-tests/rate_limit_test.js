#!/usr/bin/env node

/**
 * Rate Limit Testing Script
 * Tests if API endpoints have proper rate limiting
 *
 * Usage: node rate_limit_test.js
 */

const axios = require('axios');

// Configuration - CHANGE TO YOUR STAGING ENVIRONMENT
const TEST_API = process.env.TEST_API || 'https://staging.api.toescasino.com';
const ENABLE_LOGS = process.env.VERBOSE === 'true';

function log(...args) {
  if (ENABLE_LOGS) {
    console.log(...args);
  }
}

async function testRateLimit(endpoint, requestsPerSecond, duration) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`Testing: ${endpoint}`);
  console.log(`Rate: ${requestsPerSecond} req/s for ${duration}s`);
  console.log(`${'='.repeat(60)}`);

  const startTime = Date.now();
  let successCount = 0;
  let errorCount = 0;
  let rateLimitedCount = 0;
  let totalRequests = 0;

  const interval = 1000 / requestsPerSecond;
  const promises = [];

  const makeRequest = async () => {
    totalRequests++;
    try {
      const response = await axios.post(`${TEST_API}${endpoint}`, {
        username: `test_${Math.random().toString(36).substring(7)}`,
        password: 'testpass123'
      }, {
        timeout: 5000,
        validateStatus: () => true // Don't throw on any status
      });

      if (response.status === 429) {
        rateLimitedCount++;
        log(`⚠️  Request ${totalRequests}: Rate limited (429)`);
      } else if (response.status >= 200 && response.status < 300) {
        successCount++;
        log(`✅ Request ${totalRequests}: Success (${response.status})`);
      } else {
        errorCount++;
        log(`❌ Request ${totalRequests}: Error (${response.status})`);
      }
    } catch (err) {
      if (err.response?.status === 429) {
        rateLimitedCount++;
        log(`⚠️  Request ${totalRequests}: Rate limited (429)`);
      } else {
        errorCount++;
        log(`❌ Request ${totalRequests}: Error (${err.message})`);
      }
    }
  };

  return new Promise((resolve) => {
    const timer = setInterval(() => {
      makeRequest();

      if (Date.now() - startTime > duration * 1000) {
        clearInterval(timer);

        // Wait a bit for pending requests
        setTimeout(() => {
          resolve({
            successCount,
            errorCount,
            rateLimitedCount,
            totalRequests
          });
        }, 1000);
      }
    }, interval);
  });
}

function analyzeResults(results, testName) {
  console.log(`\n📊 Results for ${testName}:`);
  console.log(`   Total requests: ${results.totalRequests}`);
  console.log(`   Successful: ${results.successCount} (${(results.successCount/results.totalRequests*100).toFixed(1)}%)`);
  console.log(`   Rate limited: ${results.rateLimitedCount} (${(results.rateLimitedCount/results.totalRequests*100).toFixed(1)}%)`);
  console.log(`   Errors: ${results.errorCount} (${(results.errorCount/results.totalRequests*100).toFixed(1)}%)`);

  if (results.rateLimitedCount > 0) {
    console.log(`\n   ✅ PASS: Rate limiting is working`);
    return true;
  } else if (results.successCount === results.totalRequests) {
    console.log(`\n   ❌ FAIL: No rate limiting detected!`);
    console.log(`   ⚠️  WARNING: All requests succeeded - endpoint is vulnerable to abuse`);
    return false;
  } else {
    console.log(`\n   ⚠️  INCONCLUSIVE: Mix of successes and errors`);
    return null;
  }
}

async function runRateLimitTests() {
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║         TOES CASINO - RATE LIMIT SECURITY TEST            ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');
  console.log(`Target API: ${TEST_API}`);
  console.log(`Started at: ${new Date().toISOString()}\n`);

  const endpoints = [
    { path: '/api/login', name: 'Login' },
    { path: '/api/register', name: 'Registration' },
    { path: '/api/reset-password', name: 'Password Reset' }
  ];

  const testResults = [];

  for (const endpoint of endpoints) {
    console.log(`\n\n${'═'.repeat(60)}`);
    console.log(`ENDPOINT: ${endpoint.name} (${endpoint.path})`);
    console.log(`${'═'.repeat(60)}`);

    // Test 1: Normal traffic (should succeed)
    console.log(`\n[Test 1] Normal traffic - 5 req/s for 10s`);
    let results = await testRateLimit(endpoint.path, 5, 10);
    const normalTraffic = analyzeResults(results, `${endpoint.name} - Normal`);

    // Wait a bit between tests
    console.log('\nWaiting 3 seconds before next test...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Test 2: Heavy traffic (should be rate limited)
    console.log(`\n[Test 2] Heavy traffic - 50 req/s for 10s`);
    results = await testRateLimit(endpoint.path, 50, 10);
    const heavyTraffic = analyzeResults(results, `${endpoint.name} - Heavy`);

    // Wait a bit between tests
    console.log('\nWaiting 5 seconds before next test...');
    await new Promise(resolve => setTimeout(resolve, 5000));

    // Test 3: Extreme traffic (should definitely be blocked)
    console.log(`\n[Test 3] Extreme traffic - 200 req/s for 5s`);
    results = await testRateLimit(endpoint.path, 200, 5);
    const extremeTraffic = analyzeResults(results, `${endpoint.name} - Extreme`);

    testResults.push({
      endpoint: endpoint.name,
      normalTraffic,
      heavyTraffic,
      extremeTraffic,
      rateLimitingWorks: extremeTraffic === true
    });

    // Wait before next endpoint
    console.log('\nWaiting 10 seconds before testing next endpoint...');
    await new Promise(resolve => setTimeout(resolve, 10000));
  }

  // Final summary
  console.log('\n\n');
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║                     FINAL SUMMARY                         ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');

  let allPassed = true;
  testResults.forEach(result => {
    const status = result.rateLimitingWorks ? '✅ PASS' : '❌ FAIL';
    console.log(`${status} - ${result.endpoint}`);
    if (!result.rateLimitingWorks) {
      allPassed = false;
    }
  });

  console.log('\n' + '─'.repeat(60));
  if (allPassed) {
    console.log('✅ Overall: PASS - Rate limiting is properly configured');
    console.log('✅ Your API is protected against brute force attacks');
  } else {
    console.log('❌ Overall: FAIL - Rate limiting is NOT working properly');
    console.log('⚠️  CRITICAL: Your API is vulnerable to brute force attacks!');
    console.log('⚠️  FIX REQUIRED: Implement rate limiting immediately');
  }
  console.log('─'.repeat(60));

  console.log(`\nTest completed at: ${new Date().toISOString()}`);

  process.exit(allPassed ? 0 : 1);
}

// Run tests
if (require.main === module) {
  runRateLimitTests().catch(err => {
    console.error('❌ Test failed with error:', err.message);
    process.exit(1);
  });
}

module.exports = { testRateLimit };
