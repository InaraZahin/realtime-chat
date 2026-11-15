import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ChatPage } from './chat-page.ts';

export interface ChatUser {
  username: string;
  password: string;
  token: string;
  id: number;
}

interface Fixtures {
  /** Creates a brand-new account through the API. */
  newUser: () => Promise<ChatUser>;
  /** Opens a separate browser (own storage, own socket) already signed in as `user`. */
  openAs: (user: ChatUser) => Promise<ChatPage>;
  /** Creates a room owned by `owner` and makes every other user a member, all through the API. */
  sharedRoom: (owner: ChatUser, ...members: ChatUser[]) => Promise<string>;
}

export const uniqueName = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

async function signedInPage(browser: Browser, user: ChatUser): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript((session) => {
    localStorage.setItem('chat.session', session);
  }, JSON.stringify({ token: user.token, user: { id: user.id, username: user.username } }));
  return context.newPage();
}

export const test = base.extend<Fixtures>({
  newUser: async ({ request }, use) => {
    await use(async () => {
      const username = uniqueName('user');
      const password = 'correct-horse-1';
      const res = await request.post('/api/auth/register', { data: { username, password } });
      expect(res.status()).toBe(201);
      const body = await res.json();
      return { username, password, token: body.token, id: body.user.id };
    });
  },

  openAs: async ({ browser }, use) => {
    const pages: Page[] = [];
    await use(async (user) => {
      const page = await signedInPage(browser, user);
      pages.push(page);
      const chat = new ChatPage(page);
      await chat.open();
      return chat;
    });
    await Promise.all(pages.map((p) => p.context().close()));
  },

  sharedRoom: async ({ request }, use) => {
    await use(async (owner, ...members) => {
      const name = uniqueName('room');
      const created = await request.post('/api/rooms', {
        data: { name }, headers: { Authorization: `Bearer ${owner.token}` },
      });
      expect(created.status()).toBe(201);
      const { id } = await created.json();
      for (const member of members) {
        const joined = await request.post(`/api/rooms/${id}/join`, {
          headers: { Authorization: `Bearer ${member.token}` },
        });
        expect(joined.status()).toBe(200);
      }
      return name;
    });
  },
});

export { expect };
