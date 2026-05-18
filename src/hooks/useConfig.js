import { useEffect, useState, useCallback } from 'react';

const STORAGE_KEY = 'safe-demo-config-v1';

const EMPTY_CONFIG = {
  url: '',
  consumerKey: '',
  workspaceId: '',
  agentId: '',
  useProxy: true,
};

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_CONFIG;
    const parsed = JSON.parse(raw);
    return { ...EMPTY_CONFIG, ...parsed };
  } catch {
    return EMPTY_CONFIG;
  }
}

export function useConfig() {
  const [config, setConfig] = useState(load);

  useEffect(() => {
    if (config && config.url) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    }
  }, [config]);

  const saveConfig = useCallback((next) => {
    setConfig(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  const clearConfig = useCallback(() => {
    setConfig(EMPTY_CONFIG);
    localStorage.removeItem(STORAGE_KEY);
  }, []);

  const isConfigured = Boolean(config.url && config.consumerKey && config.agentId);

  return { config, saveConfig, clearConfig, isConfigured };
}
