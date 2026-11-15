import type { Locator, Page } from '@playwright/test';

/** Page object for the signed-in chat screen. Locators use roles and accessible names only. */
export class ChatPage {
  readonly page: Page;
  readonly yourRooms: Locator;
  readonly otherRooms: Locator;
  readonly online: Locator;
  readonly messages: Locator;
  readonly typing: Locator;
  readonly messageBox: Locator;
  readonly sendButton: Locator;
  readonly connection: Locator;

  constructor(page: Page) {
    this.page = page;
    this.yourRooms = page.getByRole('list', { name: 'Your rooms' });
    this.otherRooms = page.getByRole('list', { name: 'Other rooms' });
    this.online = page.getByRole('list', { name: 'Online' });
    this.messages = page.getByRole('list', { name: 'Messages' });
    this.typing = page.locator('.typing');
    this.messageBox = page.getByRole('textbox', { name: 'Message' });
    this.sendButton = page.getByRole('button', { name: 'Send' });
    this.connection = page.getByRole('status', { name: 'Connected' });
  }

  async open(): Promise<void> {
    await this.page.goto('/');
    await this.connection.waitFor();
  }

  roomButton(name: string): Locator {
    return this.yourRooms.getByRole('button', { name: new RegExp(`^# ${name}\\b`) });
  }

  unreadBadge(name: string): Locator {
    return this.roomButton(name).getByLabel(/unread$/);
  }

  async openRoom(name: string): Promise<void> {
    await this.roomButton(name).click();
    await this.page.getByRole('heading', { name: `# ${name}` }).waitFor();
  }

  async createRoom(name: string): Promise<void> {
    await this.page.getByRole('textbox', { name: 'New room name' }).fill(name);
    await this.page.getByRole('button', { name: 'Create room' }).click();
  }

  async joinRoom(name: string): Promise<void> {
    await this.page.getByRole('button', { name: `Join ${name}` }).click();
    await this.page.getByRole('heading', { name: `# ${name}` }).waitFor();
  }

  async send(text: string): Promise<void> {
    await this.messageBox.fill(text);
    await this.messageBox.press('Enter');
  }

  message(text: string): Locator {
    return this.messages.getByRole('listitem').filter({ hasText: text });
  }
}
