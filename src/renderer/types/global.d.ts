import type { SlimeAPI } from '../../shared/types/slime-api';
import type { SlimeScene } from '../scene/slime3d';

declare global {
  interface Window {
    slimeAPI: SlimeAPI;
    /* Developer hooks set by sandbox.ts and used from the browser console. */
    __slime?: SlimeScene;
    __review?: (id: string, times: number[], mon?: string, cols?: number, pos?: string) => Promise<void>;
    __shots?: (times: number[], cols?: number, pos?: string) => Promise<void>;
    __sheetOff?: () => void;
  }
}

export {};
