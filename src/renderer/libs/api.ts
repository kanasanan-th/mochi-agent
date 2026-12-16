import type { SlimeAPI } from '../../shared/types/slime-api';

/* Typed access to the bridge the preload script exposes. */
export const api: SlimeAPI = window.slimeAPI;
