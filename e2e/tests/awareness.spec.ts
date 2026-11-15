import { test, expect } from '../support/fixtures.ts';

test.describe('presence, typing, unread counts and read receipts', () => {
  test('users appear online when they connect and drop off when they leave', async ({ newUser, openAs }) => {
    const alice = await newUser();
    const bob = await newUser();
    const a = await openAs(alice);

    const b = await openAs(bob);
    await expect(a.online.getByText(bob.username)).toBeVisible();

    await b.page.context().close();
    await expect(a.online.getByText(bob.username)).toHaveCount(0);
  });

  test('a typing indicator shows while the other user types and clears when they send', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const bob = await newUser();
    const room = await sharedRoom(alice, bob);
    const a = await openAs(alice);
    const b = await openAs(bob);
    await a.openRoom(room);
    await b.openRoom(room);

    await a.messageBox.pressSequentially('Writing something');
    await expect(b.typing).toHaveText(`${alice.username} is typing…`);
    await expect(a.typing).toHaveText(''); // you never see yourself typing

    await a.messageBox.press('Enter');
    await expect(b.message('Writing something')).toBeVisible();
    await expect(b.typing).toHaveText('');
  });

  test('unread badges count messages in other rooms and clear when the room is opened', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const bob = await newUser();
    const lobby = await sharedRoom(alice, bob);
    const busy = await sharedRoom(alice, bob);
    const a = await openAs(alice);
    const b = await openAs(bob);
    await a.openRoom(busy);
    await b.openRoom(lobby); // Bob is looking at a different room

    await a.send('one');
    await a.send('two');
    await a.send('three');
    await expect(b.unreadBadge(busy)).toHaveText('3');
    await expect(b.unreadBadge(lobby)).toHaveCount(0);

    await b.openRoom(busy);
    await expect(b.unreadBadge(busy)).toHaveCount(0);
    await b.page.reload();
    await b.connection.waitFor();
    await expect(b.unreadBadge(busy)).toHaveCount(0); // stored on the server, not just in the page
  });

  test('read receipts show who has seen your latest message', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const bob = await newUser();
    const room = await sharedRoom(alice, bob);
    const a = await openAs(alice);
    const b = await openAs(bob);
    await a.openRoom(room);

    await a.send('did you read this?');
    const mine = a.message('did you read this?');
    await expect(mine).toBeVisible();
    await expect(mine.getByText(/Seen by/)).toHaveCount(0);

    await b.openRoom(room);
    await expect(mine.getByText(`Seen by ${bob.username}`)).toBeVisible();

    // A newer message has not been seen yet, until Bob (still in the room) receives it.
    await a.send('and this one?');
    await expect(a.message('and this one?').getByText(`Seen by ${bob.username}`)).toBeVisible();
  });
});
