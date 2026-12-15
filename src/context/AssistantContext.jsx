import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';

export const AssistantContext = createContext({
  panelState: 'closed',
  isOpen: false,
  setPanelState: () => {},
  openAssistant: () => {},
  minimizeAssistant: () => {},
  closeAssistant: () => {},
  toggleAssistant: () => {},
});

export function AssistantProvider({ children }) {
  // 'closed' | 'minimized' | 'open'
  const [panelState, setPanelState] = useState('closed');

  const openAssistant = useCallback(() => {
    setPanelState('open');
  }, []);

  const minimizeAssistant = useCallback(() => {
    setPanelState('minimized');
  }, []);

  const closeAssistant = useCallback(() => {
    setPanelState('closed');
  }, []);

  const toggleAssistant = useCallback(() => {
    setPanelState((prev) => (prev === 'open' ? 'minimized' : 'open'));
  }, []);

  const value = useMemo(
    () => ({
      panelState,
      isOpen: panelState === 'open',
      setPanelState,
      openAssistant,
      minimizeAssistant,
      closeAssistant,
      toggleAssistant,
    }),
    [panelState, openAssistant, minimizeAssistant, closeAssistant, toggleAssistant]
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistant() {
  const context = useContext(AssistantContext);
  return (
    context || {
      panelState: 'closed',
      isOpen: false,
      setPanelState: () => {},
      openAssistant: () => {},
      minimizeAssistant: () => {},
      closeAssistant: () => {},
      toggleAssistant: () => {},
    }
  );
}

export default AssistantContext;
