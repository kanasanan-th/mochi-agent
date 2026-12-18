import type { Browser, BrowserContext } from 'playwright';
import type { PwBrowserChannel, PwLoginState } from '../../../shared/types/playwright';
import type { PlaywrightAuthStore } from './auth-store.service';
import { isAllowedWebUrl } from '../../validation/playwright.validation';

interface ActiveLogin {
  projectPath: string;
  profileId: string;
  profileName: string;
  loginUrl: string;
  channel: PwBrowserChannel;
  startedAt: number;
  browser: Browser;
  context: BrowserContext;
}

export class PlaywrightLoginSessionService {
  private active: ActiveLogin | null = null;
  private readonly authStore: PlaywrightAuthStore;
  private readonly onStateChange?: (state: PwLoginState) => void;

  constructor(authStore: PlaywrightAuthStore, onStateChange?: (state: PwLoginState) => void) {
    this.authStore = authStore;
    this.onStateChange = onStateChange;
  }

  getState(): PwLoginState {
    if (!this.active) {
      return { active: false, profileId: null, profileName: null, loginUrl: null, channel: null, startedAt: null };
    }
    return {
      active: true,
      profileId: this.active.profileId,
      profileName: this.active.profileName,
      loginUrl: this.active.loginUrl,
      channel: this.active.channel,
      startedAt: this.active.startedAt
    };
  }

  private emit(): void {
    this.onStateChange?.(this.getState());
  }

  async startLogin(
    projectPath: string,
    profileId: string
  ): Promise<{ ok: true; state: PwLoginState } | { ok: false; error: string }> {
    if (this.active) {
      return { ok: false, error: 'A login session is already in progress. Finish or cancel it first.' };
    }

    const profile = this.authStore.getProfile(projectPath, profileId);
    if (!profile) return { ok: false, error: 'Profile not found' };
    if (profile.targetType !== 'web') {
      return { ok: false, error: 'Interactive browser login is only supported for Web profiles' };
    }

    const loginUrl = profile.loginUrl || profile.targetUrl;
    if (!isAllowedWebUrl(loginUrl)) {
      return { ok: false, error: 'Invalid login URL' };
    }

    try {
      /* Dynamic import keeps playwright external to the esbuild main bundle. */
      const pw = (await import('playwright')) as typeof import('playwright');
      const launchOpts: Parameters<typeof pw.chromium.launch>[0] = { headless: false };
      if (profile.browserChannel === 'msedge' || profile.browserChannel === 'chrome') {
        launchOpts.channel = profile.browserChannel;
      }

      const browser = await pw.chromium.launch(launchOpts);
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();

      this.active = {
        projectPath,
        profileId: profile.id,
        profileName: profile.name,
        loginUrl,
        channel: profile.browserChannel,
        startedAt: Date.now(),
        browser,
        context
      };

      browser.on('disconnected', () => {
        if (this.active?.browser === browser) {
          this.active = null;
          this.emit();
        }
      });

      this.emit();
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {
        /* Allow user to resolve redirects, SSO, or self-signed prompts directly in the browser. */
      });

      return { ok: true, state: this.getState() };
    } catch (err) {
      this.active = null;
      this.emit();
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Failed to launch login browser: ${msg}` };
    }
  }

  async finishLogin(): Promise<{ ok: true; updatedAt: number } | { ok: false; error: string }> {
    if (!this.active) return { ok: false, error: 'No active login session' };
    const session = this.active;
    this.active = null;

    try {
      const storageState = await session.context.storageState();
      const json = JSON.stringify(storageState);
      const saved = this.authStore.saveSessionState(session.projectPath, session.profileId, json);
      await session.browser.close().catch(() => {});
      this.emit();
      return saved;
    } catch (err) {
      await session.browser.close().catch(() => {});
      this.emit();
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Failed to capture session state: ${msg}` };
    }
  }

  async cancelLogin(): Promise<{ ok: true }> {
    const session = this.active;
    this.active = null;
    if (session) {
      await session.browser.close().catch(() => {});
    }
    this.emit();
    return { ok: true };
  }
}
