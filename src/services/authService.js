import { supabase } from '../utils/supabase';
import {
  formatProfile,
  extractRoleInfo,
  getRoleHomePath,
  classifyAuthError,
  fetchUserProfileWithClient,
  signInWithClient,
  signOutWithClient,
  getCurrentSessionWithClient,
  fetchProvisioningMetadataWithClient,
  fetchDirectoryUsersWithClient,
  adminProvisionUserWithClient,
  adminSetUserActiveStatusWithClient,
  adminDeleteUserWithClient,
  adminUpdateUserAccountWithClient,
  adminInitiatePasswordResetWithClient,
  adminProcessPasswordResetTicketWithClient,
  generateSecureTemporaryPassword,
  generateEightDigitNumericPassword,
  generateEightCharacterAlphanumericPassword,
  completeFirstLoginPasswordChangeWithClient,
  adminPreviewTicketResetWithClient,
  adminExecuteTicketResetWithClient,
  adminGetTemporaryPasswordWithClient,
  changeOwnPasswordWithClient,
} from './authCore';

export {
  formatProfile,
  extractRoleInfo,
  getRoleHomePath,
  classifyAuthError,
  generateSecureTemporaryPassword,
  generateEightDigitNumericPassword,
  generateEightCharacterAlphanumericPassword,
};

export function fetchUserProfile(userId, client = supabase) {
  return fetchUserProfileWithClient(userId, client);
}

export function signIn(credentials, client = supabase) {
  return signInWithClient(credentials, client);
}

export function signOut(client = supabase) {
  return signOutWithClient(client);
}

export function getCurrentSession(client = supabase) {
  return getCurrentSessionWithClient(client);
}

export function fetchProvisioningMetadata(client = supabase) {
  return fetchProvisioningMetadataWithClient(client);
}

export function fetchDirectoryUsers(client = supabase) {
  return fetchDirectoryUsersWithClient(client);
}

export function adminProvisionUser(payload, client = supabase) {
  return adminProvisionUserWithClient(payload, client);
}

export function adminSetUserActiveStatus(payload, client = supabase) {
  return adminSetUserActiveStatusWithClient(payload, client);
}

export function adminDeleteUser(payload, client = supabase) {
  return adminDeleteUserWithClient(payload, client);
}

export function adminUpdateUserAccount(payload, client = supabase) {
  return adminUpdateUserAccountWithClient(payload, client);
}

export function adminInitiatePasswordReset(payload, client = supabase) {
  return adminInitiatePasswordResetWithClient(payload, client);
}

export function adminProcessPasswordResetTicket(payload, client = supabase) {
  return adminProcessPasswordResetTicketWithClient(payload, client);
}

export function completeFirstLoginPasswordChange(payload, client = supabase) {
  return completeFirstLoginPasswordChangeWithClient(payload, client);
}

export function adminPreviewTicketReset(client = supabase) {
  return adminPreviewTicketResetWithClient(client);
}

export function adminExecuteTicketReset(payload, client = supabase) {
  return adminExecuteTicketResetWithClient(payload, client);
}

export function adminGetTemporaryPassword(payload, client = supabase) {
  return adminGetTemporaryPasswordWithClient(payload, client);
}

export function changeOwnPassword(payload, client = supabase) {
  return changeOwnPasswordWithClient(payload, client);
}
