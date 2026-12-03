import { useContext } from 'react';
import { HelpdeskContext } from './HelpdeskContextInstance';

export function useHelpdesk() {
  const context = useContext(HelpdeskContext);
  if (!context) {
    throw new Error('useHelpdesk must be used within a HelpdeskProvider');
  }
  return context;
}
