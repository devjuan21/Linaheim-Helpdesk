import React, { createContext, useContext, useState, useCallback } from 'react';

export const SIDEBAR_STORAGE_KEY = 'linaheim_sidebar_collapsed';

export const SidebarContext = createContext({
  isCollapsed: false,
  toggleCollapsed: () => {},
  setIsCollapsed: () => {},
});

export function SidebarProvider({ children }) {
  const [isCollapsed, setIsCollapsedState] = useState(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
      }
    } catch {
      // LocalStorage access might be restricted in some sandboxed environments
    }
    return false;
  });

  const toggleCollapsed = useCallback(() => {
    setIsCollapsedState((prev) => {
      const next = !prev;
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
        }
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const setIsCollapsed = useCallback((value) => {
    const booleanVal = Boolean(value);
    setIsCollapsedState(booleanVal);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(booleanVal));
      }
    } catch {
      // ignore
    }
  }, []);

  return (
    <SidebarContext.Provider
      value={{
        isCollapsed,
        toggleCollapsed,
        setIsCollapsed,
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  const context = useContext(SidebarContext);
  return (
    context || {
      isCollapsed: false,
      toggleCollapsed: () => {},
      setIsCollapsed: () => {},
    }
  );
}

export default SidebarContext;

