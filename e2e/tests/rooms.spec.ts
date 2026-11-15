import { test, expect, uniqueName } from '../support/fixtures.ts';

test.describe('rooms', () => {
  test('a new room shows up live for other users, who can join and read its history', async ({ newUser, openAs }) => {
    const alice = await newUser();
    const bob = await newUser();
    const a = await openAs(alice);
    const b = await openAs(bob);
    const room = uniqueName('room');

    await a.createRoom(room);
    await expect(a.page.getByRole('heading', { name: `# ${room}` })).toBeVisible();
    await a.send('welcome to the room');
    await expect(a.message('welcome to the room')).toBeVisible();

    // Bob never reloads: the room appears through the socket.
    await expect(b.otherRooms.getByText(`# ${room}`)).toBeVisible();
    await b.joinRoom(room);
    await expect(b.message('welcome to the room')).toBeVisible();
    await expect(a.page.getByText('2 members')).toBeVisible();
  });

  test('invalid and duplicate room names are rejected', async ({ newUser, openAs, sharedRoom }) => {
    const alice = await newUser();
    const existing = await sharedRoom(alice);
    const a = await openAs(alice);

    await a.createRoom('x');
    await expect(a.page.getByRole('alert')).toHaveText('Use 2-30 lowercase letters, digits or dashes');

    await a.createRoom(existing);
    await expect(a.page.getByRole('alert')).toHaveText('A room with that name already exists');
  });
});
