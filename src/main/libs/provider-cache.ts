import type { Provider } from '../types/chat.types';

/* The providers found by the last detection, shared by the IPC handlers that need them. */
let lastProviders: Provider[] = [];

export const getLastProviders = (): Provider[] => lastProviders;

export const setLastProviders = (providers: Provider[]): void => {
  lastProviders = providers;
};
