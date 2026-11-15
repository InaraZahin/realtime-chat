import { test, expect, uniqueName } from '../support/fixtures.ts';

test.describe('accounts', () => {
  test('a visitor can create an account and lands in the app', async ({ page }) => {
    const username = uniqueName('new');
    await page.goto('/');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();

    const form = page.getByRole('form', { name: 'Create account' });
    await form.getByLabel('Username').fill(username);
    await form.getByLabel('Password').fill('correct-horse-1');
    await form.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText(username, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('status', { name: 'Connected' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pick a room' })).toBeVisible();
  });

  test('a wrong password shows an error and stays on the sign-in form', async ({ page, newUser }) => {
    const user = await newUser();
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Sign in' });
    await form.getByLabel('Username').fill(user.username);
    await form.getByLabel('Password').fill('wrong-password');
    await form.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toHaveText('Invalid username or password');
    await expect(form).toBeVisible();
  });

  test('signing in and out', async ({ page, newUser }) => {
    const user = await newUser();
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Sign in' });
    await form.getByLabel('Username').fill(user.username);
    await form.getByLabel('Password').fill(user.password);
    await form.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('status', { name: 'Connected' })).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('form', { name: 'Sign in' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('form', { name: 'Sign in' })).toBeVisible();
  });

  test('a duplicate username is rejected', async ({ page, newUser }) => {
    const user = await newUser();
    await page.goto('/');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    const form = page.getByRole('form', { name: 'Create account' });
    await form.getByLabel('Username').fill(user.username.toUpperCase());
    await form.getByLabel('Password').fill('correct-horse-1');
    await form.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('alert')).toHaveText('That username is taken');
  });
});
