# Real-time Chat

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?logo=socketdotio&logoColor=white)
![Playwright](https://img.shields.io/badge/E2E-Playwright-2EAD33?logo=playwright&logoColor=white)
![Vitest](https://img.shields.io/badge/tests-Vitest-6E9F18?logo=vitest&logoColor=white)

A self-contained real-time chat app with rooms, typing indicators, online presence, unread counts and
read receipts. It is tested the hard way: **Playwright tests open several real browsers as different users**
and check that what one person does shows up for the others, live.

![Alice's view: unread badge on #general, online list, "Seen by bob, carol", and "bob is typing…"](docs/chat.png)

## Features

- **Accounts** with hashed passwords (bcrypt) and JWT sessions
- **Rooms**: create, discover and join; new rooms appear for everyone instantly
- **Real-time messages** over WebSockets, with persistent, pageable history
- **Typing indicators** ("bob is typing…"), cleared on send or after a pause
- **Online presence** that survives multiple tabs and drops users when their last tab closes
- **Unread badges** per room, stored on the server so they survive reloads
- **Read receipts**: "Seen by …" under your latest message
- **One deployable service**: the Node server also serves the React app; SQLite needs no database server

## Run it

Requirements: Node.js 22.18 or newer.

```bash
npm install
```

```bash
npm run build && npm start
```

Open http://localhost:3000 in two different browsers (or one normal and one private window),
create two accounts and start chatting. For development with hot reload, use `npm run dev` and open
http://localhost:5173.

With Docker:

```bash
docker build -t realtime-chat .
```

```bash
docker run -p 3000:3000 -e JWT_SECRET=$(openssl rand -hex 32) -v chat-data:/data realtime-chat
```

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `JWT_SECRET` | development value | Token signing key. **Required** (32+ characters) when `NODE_ENV=production` |
| `DB_PATH` | `data/chat.db` | SQLite file |
| `TOKEN_TTL_SECONDS` | 7 days | Session length |

## Tests

```bash
npm test          # 26 server tests: HTTP API and Socket.IO events (Vitest + Supertest)
```

```bash
npx playwright install chromium   # once
npm run e2e                       # 15 end-to-end tests in real browsers (Playwright)
```

```bash
npm run typecheck
```

### End-to-end tests (Playwright)

Each test creates its own users through the API and gives each one **a separate browser context**
(own storage, own WebSocket). Then it acts as several people at once:

| Area | What is verified |
|---|---|
| Messaging | A message appears for the other user without a reload; back-and-forth conversation; history survives a reload in order; blank messages are blocked; Shift+Enter adds a line; non-members never see the message |
| Rooms | A new room appears live for another user, who joins and sees the history; member count updates; invalid and duplicate names are rejected |
| Presence | Users show as online when they connect and drop off when their browser closes |
| Typing | "alice is typing…" appears for Bob (never for Alice herself) and clears on send |
| Unread | Badges count messages in rooms you're not looking at, clear when opened, and stay cleared after a reload |
| Read receipts | "Seen by bob" appears when Bob opens the room, and for new messages while he is in it |
| Accounts | Sign-up, wrong password, duplicate username, sign-out that survives a reload |

The server starts with a throwaway SQLite database for every run, and tests are independent, so
they run in parallel. The full suite was run 10 times in a row (150 test runs) without a failure.

### Bugs these tests caught

Writing the multi-user tests exposed three real bugs, all fixed:

1. **Lost drafts.** The composer cleared itself when the server confirmed a send. Anything typed in
   that moment was wiped, so fast typists silently lost messages. The regression test intercepts
   the WebSocket with `page.routeWebSocket` and holds back the server's acknowledgement, which makes
   the race happen on every run. It failed every time against the old code.
2. **Lost unread counts.** A room-list refresh triggered by someone else creating a room could
   carry a snapshot taken just before a new message, overwriting a count the client had just
   updated. Rooms now report their latest message id, and newer live messages are re-applied on top.
3. **Disappearing own message.** Sending a message while a room's history was still loading
   replaced the list with the (older) history. Loaded history is now merged with live messages.

### Server tests (Vitest)

The server is started on a random port with an in-memory database, and the tests use real
Socket.IO clients. They cover registration and login rules (including no user enumeration),
forged tokens on HTTP and WebSocket, room membership rules, delivery only to members, message
validation, history paging, typing broadcast, presence across multiple tabs, unread counting, and
read markers that never move backwards.

## Architecture

```
client/   React 19 + Vite. useChat.ts owns the socket and all live state.
server/   Express 5 + Socket.IO + node:sqlite, run directly as TypeScript by Node 22.
  src/store.ts     all SQL (users, rooms, memberships with read markers, messages)
  src/http.ts      REST API with zod validation
  src/sockets.ts   real-time events: message:send, typing, room:read, presence
  test/            Vitest API and socket tests
e2e/      Playwright: fixtures for users, browsers and rooms, a ChatPage page object, specs
```

| Event (Socket.IO) | Direction | Purpose |
|---|---|---|
| `message:send` → ack | client → server | Send a message; the acknowledgement carries the stored message or an error |
| `message:new` | server → room | A new message |
| `typing` | both | Started or stopped typing |
| `room:read` | both | Read marker moved (drives unread counts and receipts) |
| `presence` | server → all | Who is online |
| `room:created`, `room:members` | server → clients | Room list changed |

## History

The first version of this repository (2021) was a React UI on top of a third-party chat service
(chatengine.io). Version 2 is a rewrite with its own backend, so it runs anywhere and every part of
it can be tested.
