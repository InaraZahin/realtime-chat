import { test, expect } from '../support/fixtures.ts';

test.describe('real-time messaging between two users', () => {
  test('a message appears for the other user instantly, without reloading', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const bob = await newUser();
    const room = await sharedRoom(alice, bob);
    const a = await openAs(alice);
    const b = await openAs(bob);
    await a.openRoom(room);
    await b.openRoom(room);

    await a.send('Hi Bob, are you there?');
    await expect(b.message('Hi Bob, are you there?')).toContainText(alice.username);

    await b.send('Yes, hi Alice!');
    await expect(a.message('Yes, hi Alice!')).toContainText(bob.username);
    await expect(a.messages.getByRole('listitem')).toHaveCount(2);
    await expect(b.messages.getByRole('listitem')).toHaveCount(2);
  });

  // Regression: the composer used to clear itself when the server confirmed a send. A draft typed
  // while the previous message was still in flight was wiped, so the user silently lost it.
  test('a draft typed while a message is in flight is not lost', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const bob = await newUser();
    const room = await sharedRoom(alice, bob);
    const a = await openAs(alice);
    const b = await openAs(bob);
    await b.openRoom(room);

    // Delay the server's acknowledgements (Socket.IO packet type "43") and count deliveries, so
    // the test controls exactly when "message sent" reaches the page.
    let acksDelivered = 0;
    await a.page.routeWebSocket(/\/socket\.io\//, (ws) => {
      const server = ws.connectToServer();
      server.onMessage((frame) => {
        if (typeof frame === 'string' && frame.startsWith('43')) {
          setTimeout(() => { ws.send(frame); acksDelivered += 1; }, 300);
        } else {
          ws.send(frame);
        }
      });
    });
    await a.page.reload();
    await a.connection.waitFor();
    await a.openRoom(room);

    await a.send('first message');
    await a.messageBox.fill('my next draft');          // typed while "first message" is in flight
    await expect.poll(() => acksDelivered).toBe(1);    // the first message's acknowledgement arrives

    await expect(a.messageBox).toHaveValue('my next draft');
    await a.messageBox.press('Enter');
    await expect(b.messages.getByRole('listitem').locator('.body'))
      .toHaveText(['first message', 'my next draft']);
  });

  test('history survives a reload, in order', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const room = await sharedRoom(alice);
    const a = await openAs(alice);
    await a.openRoom(room);
    for (const text of ['first', 'second', 'third']) {
      await a.send(text);
      await expect(a.message(text)).toBeVisible();
    }

    await a.page.reload();
    await a.connection.waitFor();
    await a.openRoom(room);

    await expect(a.messages.getByRole('listitem').locator('.body')).toHaveText(['first', 'second', 'third']);
  });

  test('blank messages cannot be sent, and Shift+Enter adds a new line', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const room = await sharedRoom(alice);
    const a = await openAs(alice);
    await a.openRoom(room);

    await a.messageBox.fill('   ');
    await expect(a.sendButton).toBeDisabled();

    await a.messageBox.fill('line one');
    await a.messageBox.press('Shift+Enter');
    await a.messageBox.pressSequentially('line two');
    await a.messageBox.press('Enter');
    await expect(a.messages.getByRole('listitem').locator('.body')).toHaveText('line one\nline two');
  });

  test('messages only reach members of the room', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const outsider = await newUser();
    const room = await sharedRoom(alice);
    const a = await openAs(alice);
    const o = await openAs(outsider);
    await a.openRoom(room);

    await a.send('members only');
    await expect(a.message('members only')).toBeVisible();

    await expect(o.otherRooms.getByText(`# ${room}`)).toBeVisible();
    await expect(o.yourRooms.getByRole('button', { name: new RegExp(room) })).toHaveCount(0);
    await expect(o.page.getByText('members only')).toHaveCount(0);
  });
});
