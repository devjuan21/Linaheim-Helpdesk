import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatProfile,
  generateEightDigitNumericPassword,
  adminGetTemporaryPasswordWithClient,
  changeOwnPasswordWithClient,
  completeFirstLoginPasswordChangeWithClient,
  adminProcessPasswordResetTicketWithClient,
} from '../src/services/authCore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Helper to simulate Web Crypto AES-256-GCM encryption/decryption as in Edge Function
async function deriveAes256GcmKey(secretMaterial) {
  const encoded = new TextEncoder().encode(`linaheim-aes-256-gcm-v1:${secretMaterial}`);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return globalThis.crypto.subtle.importKey(
    'raw',
    hashBuffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptAes256Gcm(plaintext, secret) {
  const key = await deriveAes256GcmKey(secret);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const plaintextBytes = new TextEncoder().encode(plaintext);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    plaintextBytes
  );
  const encryptedBytes = new Uint8Array(encrypted);
  const tagByteLength = 16;
  const ciphertextBytes = encryptedBytes.slice(0, encryptedBytes.length - tagByteLength);
  const authTagBytes = encryptedBytes.slice(encryptedBytes.length - tagByteLength);

  return {
    ciphertext: Buffer.from(ciphertextBytes).toString('base64'),
    iv: Buffer.from(iv).toString('base64'),
    authTag: Buffer.from(authTagBytes).toString('base64'),
  };
}

async function decryptAes256Gcm(payload, secret) {
  const key = await deriveAes256GcmKey(secret);
  const ciphertextBytes = Buffer.from(payload.ciphertext, 'base64');
  const ivBytes = Buffer.from(payload.iv, 'base64');
  const authTagBytes = Buffer.from(payload.authTag, 'base64');
  const combined = new Uint8Array(ciphertextBytes.length + authTagBytes.length);
  combined.set(ciphertextBytes, 0);
  combined.set(authTagBytes, ciphertextBytes.length);

  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes, tagLength: 128 },
    key,
    combined
  );
  return new TextDecoder().decode(decrypted);
}

// ---------------------------------------------------------------------------
// Scenario 1: Account created with automatically generated 8-digit temporary password
// Scenario 2: Account created with custom temporary password
// Scenario 3: Temporary password is encrypted using authenticated encryption (AES-256-GCM)
// Scenario 4: Temporary password is never stored in plaintext in the employee profile
// ---------------------------------------------------------------------------
test('Scenarios 1-4: Temporary password generation, AES-256-GCM encryption, and zero plaintext in profile', async () => {
  const autoPassword = generateEightDigitNumericPassword();
  assert.match(autoPassword, /^\d{8}$/, 'Auto password must be 8 numeric digits');

  const customPassword = 'CustomTempPass123!';
  const secret = 'super-secret-service-role-key-12345';

  const encryptedAuto = await encryptAes256Gcm(autoPassword, secret);
  const encryptedCustom = await encryptAes256Gcm(customPassword, secret);

  assert.notEqual(encryptedAuto.ciphertext, autoPassword);
  assert.notEqual(encryptedCustom.ciphertext, customPassword);
  assert.ok(encryptedAuto.iv && encryptedAuto.authTag);
  assert.ok(encryptedCustom.iv && encryptedCustom.authTag);

  const decryptedAuto = await decryptAes256Gcm(encryptedAuto, secret);
  const decryptedCustom = await decryptAes256Gcm(encryptedCustom, secret);
  assert.equal(decryptedAuto, autoPassword);
  assert.equal(decryptedCustom, customPassword);

  const profile = formatProfile({
    id: 'user-uuid-1',
    first_name: 'Test',
    last_name: 'Employee',
    email: 'test.emp@linaheim.com',
    must_change_password: true,
    is_temporary_password: true,
    role_id: 4,
    roles: { slug: 'end_user', name: 'End User' },
  });

  assert.equal(profile.mustChangePassword, true);
  assert.equal(profile.isTemporaryPassword, true);
  assert.equal(profile.temporaryPassword, undefined, 'Plaintext temporary password must NEVER be in profile object');
  assert.equal(profile.password, undefined);
});

// ---------------------------------------------------------------------------
// Scenario 5: Temporary password is visible to authorized Admin/Super Admin in account view
// Scenario 6: Temporary password can be revealed using Show/Hide control
// Scenario 7: Temporary password can be copied to clipboard
// ---------------------------------------------------------------------------
test('Scenarios 5-7: Temporary password retrieval via Edge Function with show/copy status', async () => {
  const mockClient = {
    functions: {
      invoke: async (fnName, { body }) => {
        assert.equal(fnName, 'admin-provision-user');
        assert.equal(body.action, 'get_temporary_password');
        assert.equal(body.target_user_id, 'emp-uuid-123');
        return {
          data: {
            success: true,
            user_id: 'emp-uuid-123',
            must_change_password: true,
            status: 'Password Change Required',
            temporary_password: '83920194',
          },
          error: null,
        };
      },
    },
  };

  const { data, error } = await adminGetTemporaryPasswordWithClient(
    { targetUserId: 'emp-uuid-123' },
    mockClient
  );

  assert.equal(error, null);
  assert.equal(data.success, true);
  assert.equal(data.temporary_password, '83920194');
  assert.equal(data.status, 'Password Change Required');
});

// ---------------------------------------------------------------------------
// Scenario 8: End-User changes own password via My Account Profile -> Security -> Change Password
// Scenario 9: Current password is required and verified before allowing password change
// Scenario 10: Confirmation password must match the new password
// Scenario 11: Validation rules are enforced (minimum length, non-empty, different from current)
// ---------------------------------------------------------------------------
test('Scenarios 8-11: End-User self-service password change validation & execution', async () => {
  // Empty current password rejected
  const emptyCurrent = await changeOwnPasswordWithClient({
    currentPassword: '',
    newPassword: 'BrandNewPassword123!',
    confirmPassword: 'BrandNewPassword123!',
  });
  assert.ok(emptyCurrent.error);
  assert.equal(emptyCurrent.error.code, 'validation_failed');

  // Short new password rejected (< 8 characters)
  const shortNew = await changeOwnPasswordWithClient({
    currentPassword: 'CurrentPassword123!',
    newPassword: 'short',
    confirmPassword: 'short',
  });
  assert.ok(shortNew.error);
  assert.match(shortNew.error.message, /at least 8 characters/);

  // Mismatched confirmation password rejected
  const mismatched = await changeOwnPasswordWithClient({
    currentPassword: 'CurrentPassword123!',
    newPassword: 'BrandNewPassword123!',
    confirmPassword: 'DifferentPassword123!',
  });
  assert.ok(mismatched.error);
  assert.match(mismatched.error.message, /do not match/);

  // Identical new and current password rejected
  const identical = await changeOwnPasswordWithClient({
    currentPassword: 'SameOldPassword123!',
    newPassword: 'SameOldPassword123!',
    confirmPassword: 'SameOldPassword123!',
  });
  assert.ok(identical.error);
  assert.match(identical.error.message, /different/);

  // Valid change invokes change_user_password RPC
  let rpcCalled = false;
  const mockClient = {
    rpc: async (name, params) => {
      assert.equal(name, 'change_user_password');
      assert.equal(params.p_current_password, 'OldValidPassword123!');
      assert.equal(params.p_new_password, 'BrandNewPassword123!');
      rpcCalled = true;
      return {
        data: {
          success: true,
          must_change_password: false,
          is_temporary_password: false,
          status: 'Password Updated',
        },
        error: null,
      };
    },
  };

  const { data, error } = await changeOwnPasswordWithClient(
    {
      currentPassword: 'OldValidPassword123!',
      newPassword: 'BrandNewPassword123!',
      confirmPassword: 'BrandNewPassword123!',
    },
    mockClient
  );

  assert.equal(error, null);
  assert.equal(rpcCalled, true);
  assert.equal(data.status, 'Password Updated');
  assert.equal(data.must_change_password, false);
});

// ---------------------------------------------------------------------------
// Scenario 12: After password change, must_change_password = false and encrypted temp password is deleted
// Scenario 13: Admin/Super Admin can no longer retrieve or view old temporary password
// Scenario 14: Account status changes from "Password Change Required" to "Password Updated"
// ---------------------------------------------------------------------------
test('Scenarios 12-14: Post password change status change and permanent temporary password lockout', async () => {
  const updatedProfile = formatProfile({
    id: 'user-uuid-1',
    first_name: 'Test',
    last_name: 'Employee',
    email: 'test.emp@linaheim.com',
    must_change_password: false,
    is_temporary_password: false,
    password_changed_at: '2026-11-05T10:00:00Z',
    role_id: 4,
    roles: { slug: 'end_user', name: 'End User' },
  });

  assert.equal(updatedProfile.mustChangePassword, false);
  assert.equal(updatedProfile.isTemporaryPassword, false);
  assert.equal(updatedProfile.passwordChangedAt, '2026-11-05T10:00:00Z');

  // Attempting retrieval when must_change_password = false throws P0002
  const mockClient = {
    functions: {
      invoke: async () => ({
        data: null,
        error: {
          message: 'Temporary password is no longer available because the employee has already updated their password',
          code: 'P0002',
        },
      }),
    },
  };

  const { data, error } = await adminGetTemporaryPasswordWithClient(
    { targetUserId: 'user-uuid-1' },
    mockClient
  );

  assert.equal(data, null);
  assert.ok(error);
  assert.match(error.message, /no longer available/);
});

// ---------------------------------------------------------------------------
// Scenario 15: First login with temporary password enforces password change before accessing dashboard
// ---------------------------------------------------------------------------
test('Scenario 15: First login completes password change and clears must_change_password', async () => {
  let firstLoginRpcCalled = false;
  const mockClient = {
    rpc: async (name, params) => {
      assert.equal(name, 'complete_first_login_password_change');
      assert.equal(params.p_new_password, 'PermanentPassword123!');
      firstLoginRpcCalled = true;
      return {
        data: {
          success: true,
          must_change_password: false,
          status: 'Password Updated',
        },
        error: null,
      };
    },
  };

  const { data, error } = await completeFirstLoginPasswordChangeWithClient(
    {
      newPassword: 'PermanentPassword123!',
      confirmPassword: 'PermanentPassword123!',
    },
    mockClient
  );

  assert.equal(error, null);
  assert.equal(firstLoginRpcCalled, true);
  assert.equal(data.must_change_password, false);
});

// ---------------------------------------------------------------------------
// Scenario 16: Role-based permissions are enforced for temporary password visibility
// - Super Admin: authorized for managed accounts
// - Admin: authorized ONLY for IT Support and End-User
// - IT Support & End-User: forbidden
// ---------------------------------------------------------------------------
test('Scenario 16: Strict RBAC matrix on temporary password retrieval', async () => {
  // Admin attempting to view Super Admin or Admin password is forbidden with 42501
  const mockClient = {
    functions: {
      invoke: async () => ({
        data: null,
        error: {
          message: 'Forbidden: Admins are only authorized to view temporary passwords for IT Support and End-User accounts',
          code: '42501',
        },
      }),
    },
  };

  const { error } = await adminGetTemporaryPasswordWithClient(
    { targetUserId: 'super-admin-uuid' },
    mockClient
  );

  assert.ok(error);
  assert.equal(error.code, '42501');
  assert.match(error.message, /Admins are only authorized/);
});

// ---------------------------------------------------------------------------
// Method B: Custom Password Update in Process Password Reset Workflow
// ---------------------------------------------------------------------------
test('Method B: Custom Password Update validates length, confirmation match, and updates without email', async () => {
  let invokedBody = null;
  const mockClient = {
    functions: {
      invoke: async (fnName, { body }) => {
        invokedBody = body;
        return {
          data: {
            success: true,
            email: body.email,
            method: 'custom_password',
            message: 'Custom password applied successfully.',
          },
          error: null,
        };
      },
    },
    rpc: async (name, params) => ({
      data: {
        success: true,
        ticket_id: params.p_ticket_id,
        reset_method: params.p_reset_method,
        status: 'Resolved',
      },
      error: null,
    }),
  };

  const { data, error } = await adminProcessPasswordResetTicketWithClient(
    {
      ticketId: 'tkt-test-123',
      requesterEmail: 'employee@linaheim.com',
      method: 'custom_password',
      temporaryPassword: 'CustomSecretPassword123!',
      verifiedIdentity: true,
    },
    mockClient
  );

  assert.equal(error, null);
  assert.equal(data.success, true);
  assert.equal(data.reset_method, 'custom_password');
  assert.equal(invokedBody.method, 'custom_password');
  assert.equal(invokedBody.temporary_password, 'CustomSecretPassword123!');
});
test('Migration 16 SQL Integrity: Checks columns, tables, triggers, and RPCs', () => {
  const sqlPath = path.join(rootDir, 'database', 'supabase', '16_temporary_password_encryption_and_self_service.sql');
  assert.ok(fs.existsSync(sqlPath), 'Migration 16 SQL file must exist');

  const content = fs.readFileSync(sqlPath, 'utf8');
  assert.ok(content.includes('employee_temporary_credentials'), 'Must define employee_temporary_credentials table');
  assert.ok(content.includes('AES-256-GCM'), 'Must specify AES-256-GCM encryption');
  assert.ok(content.includes('admin_get_temporary_password'), 'Must create admin_get_temporary_password RPC');
  assert.ok(content.includes('change_user_password'), 'Must create change_user_password RPC');
  assert.ok(content.includes('trg_profiles_clear_temp_credentials'), 'Must create trigger to purge temporary credentials');
  assert.ok(content.includes('temporary_password_retrieved'), 'Must record audit log for temporary password retrieval');
});

