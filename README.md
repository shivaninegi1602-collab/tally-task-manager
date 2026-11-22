# Tally

A calm task manager built with **React, TypeScript, and Vite**. Add tasks with descriptions, deadlines, priorities, and timed progress notes; keep a completion history that shows late finishes. Data is stored in a local JSON file through a small Node backend, so it survives closing the app or the browser.

Tally has username/password accounts with an email on file. Every account gets its own private tasks and history, and you can create **shared lists** and invite other accounts by username or email. Everyone in a shared list sees the same tasks, progress steps, and completion history; everything outside that list stays personal. A dedicated **Team work** sidebar keeps shared lists separate from your own tasks.

Each account also chooses its own **light**, **dark**, or **system** theme. The preference is saved on the server, so the same person gets the same look on every browser they sign in from.

## Run it

```powershell
npm install
npm run dev
```

Open <http://localhost:4173>.

Tally needs **Node.js 24 or newer**: the backend and dev runner are TypeScript files (`server/index.ts`, `scripts/dev.ts`) executed directly by Node's built-in type stripping, with no separate build step.

`npm run dev` starts both the Vite frontend and the local data API (port `4175`). Vite proxies `/api` requests to it.

On first visit, choose **Create an account** to register with a username, an email, and a password of at least 8 characters. You stay signed in for 30 days on that browser. Afterwards you can sign in with either your username or your email.

## Scripts

```powershell
npm run dev        # Start the data API and the Vite dev server
npm run api        # Start only the data API on port 4175
npm run typecheck  # Check TypeScript
npm run build      # Type-check and create a production build in dist/
npm start          # Serve dist/ and the API together on port 4173
npm run preview    # Preview the production build (run the API separately)
```

## Features

- Register with a unique username, email, and password; sign in with either username or email
- Each account has private tasks, history, and progress notes
- Create shared lists and invite other accounts by username **or email**
- A separate **Team work** sidebar lists your shared lists and highlights pending join requests
- Everyone in a shared list can add, edit, complete, and delete its tasks and see its history
- Task rows show who added them, who they are assigned to, and who wrote each progress step or completion
- List owners can add and remove people, approve or reject join requests, assign tasks, and delete the list
- Members can suggest new people by username or email; the owner approves each request, and the requester can cancel it
- Add a task with the input or by pressing **Enter**
- Expand **Details** while adding a task to include a description, a date + time deadline, a priority, and (as a list owner) an assignee
- Optionally give a task a priority of **Low**, **Medium**, **High**, or **Urgent**; tasks start with **No priority**, and any priority set is shown as a badge on the task row and in its saved history snapshot
- Tasks are ordered by the nearest deadline first; tasks without a deadline follow, and completed tasks settle below the open ones. Priority is shown as a badge but does not change this order
- Drag a task's progress slider to preview a new value; nothing is saved or logged until you press **Save progress** (or **Discard** to go back). Reaching 100% and saving completes the task
- Saved progress is a floor: the slider starts at the saved percentage and can only move forward, so a logged step cannot be undone by accident. Reopen a task to reset it
- Use **Log progress** to update progress and note what you got done; notes are kept per task
- Expand **Progress steps** on a task to see every update, note, assignment, completion, and reopen, with the most recent entry at the top
- Click the checkbox to complete a task (sets progress to 100%) or reopen it
- Edit a task's title, description, deadline, or priority inline with the pencil button, including clearing a priority back to **No priority**; a priority change is recorded in the progress steps
- Deadline chips show **Due today**, **Due tomorrow**, or the date and time, with overdue styling
- Every completion is saved to the list's **History** with a timestamp; late completions show how late they were
- Expand **Task & progress** in history to see the full task snapshot (description, deadline, priority, creator, assignee, closer) and every progress step
- History remains even if the task is deleted or cleared
- Filter tasks by **All**, **Overdue**, **Active**, or **Done**
- Delete individual tasks or clear all completed tasks
- Completion progress ring
- Pick **light**, **dark**, or **system** theme from the header switch; the choice is remembered per account on the server
- Responsive layout and keyboard-accessible controls
- Tasks, lists, and history are saved to a local JSON file by the bundled backend

## Shared lists

- **My tasks** is always private to the signed-in account.
- A shared list has an owner and any number of members. Only members can read or change its state.
- Owner-only actions: add people by username or email, remove a member, approve or reject join requests, assign tasks, and delete the list.
- Members can add tasks, log progress, complete tasks, and suggest people. A suggestion becomes a pending request until the owner approves it, and the member who sent it can cancel it.
- Members can leave; the list and its tasks remain for everyone else.
- Removing or leaving a list only ends access. Tasks and history already in the list stay there.
- Assigning a task is owner-only. Members can see who a task belongs to and change everything else about it.
- Shared edits use last-write-wins persistence: reload the page to pick up changes made in another browser session.

## Project structure

```text
src/
  App.tsx                    Main application, task logic, list switching, session handling
  main.tsx                   React entry point
  styles.css                 Full design and responsive layout
  components/
    AuthScreen.tsx           Username/email sign-in and registration form
    HistoryDialog.tsx        Completion history with full task snapshots and step timelines
    Icons.tsx                Shared SVG icons
    SpaceDialog.tsx          Create teams, invite members, and review join requests
    TaskItem.tsx             Task row with assignment, progress notes, and activity steps
    ThemeSwitch.tsx          Header control for light, dark, and system themes
  lib/
    api.ts                   Auth, team, request, and data API client
    storage.ts               Task/activity/history types, parsing, and migration
    theme.ts                 Theme resolution, caching, and system-theme watching
server/
  index.ts                   Auth, shared lists, JSON storage, and optional static server
scripts/
  dev.ts                     Starts the API and Vite together
data/
  tally.json                 Saved users, sessions, personal states, and shared lists
public/
  favicon.svg
vite.config.ts               Vite configuration (port 4173, API proxy)
```

## Authentication

- Accounts are stored in `data/tally.json` under `users`; passwords are hashed with scrypt and a per-user salt, never stored in plain text
- Usernames are lowercase and unique, 3–24 characters using letters, numbers, `_`, or `-`
- Signing in sets an `HttpOnly`, `SameSite=Lax` session cookie (`tally_session`) that lasts 30 days
- Sessions are stored server-side as hashes and are removed on sign-out or expiry
- Repeated failed sign-ins from the same address for the same identifier are rate limited
- Each user record keeps a `theme` preference (`light`, `dark`, or `system`); new accounts start on `system`
- Personal tasks and history live in `states[userId]`, so personal data is fully isolated
- Shared lists live in `spaces` (with pending `requests`), and their tasks/history live in `spaceStates[spaceId]`
- Tasks keep an optional `priority` (`low`, `medium`, `high`, `urgent`, or `null`), a chronological `activity` log (created, progress, note, assigned, edited, completed, reopened), and their current assignee
- Each history entry stores a full task snapshot, including its priority, and a copy of the activity timeline at the moment it was completed

## Storage

- Data file: `data/tally.json` (store `version: 3`)
- Auth API: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- Theme API: `PUT /api/auth/theme` with `{ theme: "light" | "dark" | "system" }`
- Shared-list API:
  - `GET /api/spaces`, `POST /api/spaces`
  - `GET /api/spaces/:id`, `DELETE /api/spaces/:id`
  - `POST /api/spaces/:id/members` with `{ identifier }` (owner adds directly; members create a request)
  - `DELETE /api/spaces/:id/members/:userId`
  - `POST /api/spaces/:id/requests/:requestId/approve` (owner only)
  - `DELETE /api/spaces/:id/requests/:requestId` (owner rejects, or requester cancels)
  - `GET /api/spaces/:id/state`, `PUT /api/spaces/:id/state`
- Personal data API: `GET /api/state` and `PUT /api/state`
- Old browser data (`tally.tasks.v1` and `tally.history.v1`) is imported automatically once into an empty personal account, then removed from `localStorage`
- A pre-account `data/tally.json` (`{ tasks, history }`) is kept as `legacy` and adopted by the first account that registers
- Version 2 stores are upgraded automatically: each existing account gets a username derived from its email, keeping the account and its data intact

Everything stays on your machine. To back up all accounts, personal tasks, and shared lists, copy `data/tally.json`. Older saved tasks are upgraded automatically with an empty description, no deadline, **no priority**, 0% progress, and no progress notes; date-only deadlines become the end of that day. Tasks saved before activity tracking get a readable timeline rebuilt from their existing progress notes, and tasks without an assignee stay unassigned.
