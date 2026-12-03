import React from 'react';
import SetNewPassword from '../../pages/auth/SetNewPassword';

/**
 * FirstLoginPasswordChange component.
 * Wrapper preserving backward compatibility, backed by the authoritative SetNewPassword component.
 */
export default function FirstLoginPasswordChange() {
  return <SetNewPassword />;
}
