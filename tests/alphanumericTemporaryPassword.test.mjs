import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  generateEightCharacterAlphanumericPassword,
  generateEightDigitNumericPassword,
} from '../src/services/authCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Alphanumeric Password Generator: Exactly 8 characters, uppercase, lowercase, numbers, and zero Math.random()', async (t) => {
  // Test 1,000 generated passwords
  const iterations = 1000;
  const uppercaseRegex = /[A-Z]/;
  const lowercaseRegex = /[a-z]/;
  const digitRegex = /[0-9]/;
  const exactAlphanumeric8Regex = /^[A-Za-z0-9]{8}$/;

  const indexDistribution = {
    upper: Array(8).fill(0),
    lower: Array(8).fill(0),
    digit: Array(8).fill(0),
  };

  for (let i = 0; i < iterations; i++) {
    const pwd = generateEightCharacterAlphanumericPassword();

    // 1. Exactly 8 characters
    assert.equal(typeof pwd, 'string', `Iteration ${i}: Password must be a string`);
    assert.equal(pwd.length, 8, `Iteration ${i}: Password length must be exactly 8, got "${pwd}" (${pwd.length})`);

    // 2. Contains only valid alphanumeric characters
    assert.match(pwd, exactAlphanumeric8Regex, `Iteration ${i}: Password "${pwd}" must be alphanumeric only`);

    // 3. Must contain at least one uppercase letter
    assert.match(pwd, uppercaseRegex, `Iteration ${i}: Password "${pwd}" must contain at least 1 uppercase letter`);

    // 4. Must contain at least one lowercase letter
    assert.match(pwd, lowercaseRegex, `Iteration ${i}: Password "${pwd}" must contain at least 1 lowercase letter`);

    // 5. Must contain at least one numeric digit
    assert.match(pwd, digitRegex, `Iteration ${i}: Password "${pwd}" must contain at least 1 numeric digit`);

    // Track index distribution to prove Fisher-Yates shuffle randomizes character positions
    for (let pos = 0; pos < 8; pos++) {
      const char = pwd[pos];
      if (uppercaseRegex.test(char)) indexDistribution.upper[pos]++;
      if (lowercaseRegex.test(char)) indexDistribution.lower[pos]++;
      if (digitRegex.test(char)) indexDistribution.digit[pos]++;
    }
  }

  // Verify that characters are distributed across all positions 0..7 (positions are randomized)
  for (let pos = 0; pos < 8; pos++) {
    assert.ok(indexDistribution.upper[pos] > 0, `Uppercase letters must appear at index ${pos}`);
    assert.ok(indexDistribution.lower[pos] > 0, `Lowercase letters must appear at index ${pos}`);
    assert.ok(indexDistribution.digit[pos] > 0, `Numeric digits must appear at index ${pos}`);
  }

  // Verify implementation source code: CSPRNG only, zero Math.random()
  const rawAuthCoreSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'services', 'authCore.js'), 'utf8');
  assert.ok(rawAuthCoreSrc.includes('export function generateEightCharacterAlphanumericPassword'), 'authCore exports generateEightCharacterAlphanumericPassword');
  assert.ok(rawAuthCoreSrc.includes('crypto.getRandomValues'), 'Uses crypto.getRandomValues for cryptographically secure randomness');
  
  const codeWithoutComments = rawAuthCoreSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.doesNotMatch(codeWithoutComments, /Math\.random\s*\(/, 'Zero executable usage of Math.random()');
});

test('2. Backward Compatibility: 8-digit numeric generator preserved alongside alphanumeric generator', () => {
  const numericPwd = generateEightDigitNumericPassword();
  assert.equal(numericPwd.length, 8);
  assert.match(numericPwd, /^\d{8}$/);
});

test('3. AccountProvisioningModal Integration: Alphanumeric password generator, Show/Hide, Copy, and Validation', () => {
  const modalSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'auth', 'AccountProvisioningModal.jsx'),
    'utf8'
  );

  // 1. Imports generateEightCharacterAlphanumericPassword
  assert.ok(
    modalSrc.includes('generateEightCharacterAlphanumericPassword'),
    'Modal imports generateEightCharacterAlphanumericPassword'
  );

  // 2. Initializes state and resets using generateEightCharacterAlphanumericPassword
  assert.ok(
    modalSrc.includes('useState(() =>\n    generateEightCharacterAlphanumericPassword()') ||
    modalSrc.includes('generateEightCharacterAlphanumericPassword()'),
    'State uses generateEightCharacterAlphanumericPassword()'
  );

  // 3. Regenerate button handler calls generateEightCharacterAlphanumericPassword
  assert.ok(
    modalSrc.includes('setGeneratedPassword(generateEightCharacterAlphanumericPassword())'),
    'Regenerate handler updates password with fresh alphanumeric generator'
  );

  // 4. Copy button and Show/Hide controls are present
  assert.ok(modalSrc.includes('handleCopyPassword'), 'Provides Copy password action');
  assert.ok(modalSrc.includes('setShowGeneratedPassword'), 'Provides Show/Hide password toggle');
  assert.ok(modalSrc.includes('data-testid="generated-password-display"'), 'Renders password display');

  // 5. Form submission validates alphanumeric structure (8 chars, A-Z, a-z, 0-9)
  assert.ok(
    modalSrc.includes('/^[A-Za-z0-9]{8}$/'),
    'Validates exactly 8 alphanumeric characters'
  );
  assert.ok(
    modalSrc.includes('/[A-Z]/') && modalSrc.includes('/[a-z]/') && modalSrc.includes('/[0-9]/'),
    'Validates uppercase, lowercase, and numeric presence'
  );

  // 6. Custom password option is preserved untouched
  assert.ok(modalSrc.includes("passwordMode === 'custom'"), 'Preserves custom password mode');
  assert.ok(modalSrc.includes('customPassword'), 'Maintains custom password state');
  assert.ok(modalSrc.includes('confirmPassword'), 'Maintains confirm password state');
});

test('4. Service Export & Edge Function Compatibility', () => {
  const authServiceSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'services', 'authService.js'), 'utf8');
  assert.ok(
    authServiceSrc.includes('generateEightCharacterAlphanumericPassword'),
    'authService re-exports generateEightCharacterAlphanumericPassword'
  );

  const edgeFnSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'supabase', 'functions', 'admin-provision-user', 'index.ts'),
    'utf8'
  );
  // Edge function accepts any password with length >= 8
  assert.ok(edgeFnSrc.includes('password.length < 8'), 'Edge function validates length >= 8');
  assert.ok(edgeFnSrc.includes('must_change_password: true'), 'Edge function enforces must_change_password on provision');
});

test('5. Departments Integrity: IT department is active in catalog, provisioning modal, and core seeds without extraneous migrations', async () => {
  const { DEPARTMENTS } = await import('../src/data/departments.js');
  assert.ok(DEPARTMENTS.includes('IT'), 'DEPARTMENTS array must contain IT');

  const modalSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'auth', 'AccountProvisioningModal.jsx'),
    'utf8'
  );
  assert.ok(modalSrc.includes("label: 'IT'"), 'AccountProvisioningModal must have IT in fallback departments');
  assert.ok(modalSrc.includes("d.label.toUpperCase() === 'IT'"), 'AccountProvisioningModal must support IT department mapping');

  // Verify that core seeds maintain IT and no artificial 18.sql is needed
  const seedSrc = fs.readFileSync(path.join(ROOT_DIR, 'database', 'supabase', '04_seed_data.sql'), 'utf8');
  assert.match(seedSrc, /UNION ALL SELECT 'IT'/, '04_seed_data.sql seeds IT department');

  const migration18Exists = fs.existsSync(path.join(ROOT_DIR, 'database', 'supabase', '18_restore_it_department.sql')) ||
    fs.existsSync(path.join(ROOT_DIR, 'database', 'supabase', '18_remove_it_from_departments.sql'));
  assert.equal(migration18Exists, false, 'No unnecessary migration 18 file');
});
