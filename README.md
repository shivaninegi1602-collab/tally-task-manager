# Tally

A calm task manager built with **React, TypeScript, and Vite**. Add tasks with descriptions, deadlines or scheduled do-at times, priorities, repeating intervals, and timed progress notes; keep a history that shows late finishes and missed repeats. Data is stored in a local JSON file through a small Node backend, so it survives closing the app or the browser.

Tally has username/password accounts with an email on file, and can also sign you in with **Google**. Every account gets its own private tasks and history. **Shared lists** are for team work: everyone in one sees the same tasks, progress steps, and completion history, and a dedicated **Teams** section keeps them separate from your own tasks. For one-to-one errands that shouldn't become team work, you can also share a personal task directly with one or more Tally accounts. Each person gets their own copy in **My tasks**, with their own checkbox.

Click your account pill in the header to open **Profile**, which shows your username, email, sign-in method, member-since date, activity counts, a theme switch, and controls for the private learning that sharpens forecasts. When you finish a task, it stays on screen for 15 seconds with an **Undo** countdown. Unticking during that window fully cancels the completion, including its history entry. Once the countdown ends the completion is saved to **History** and the checkbox locks, so restoring the task takes a deliberate **Reopen**.

Each account also chooses its own **light**, **dark**, or **system** theme. The preference is saved on the server, so the same person gets the same look on every browser they sign in from.

## Run it

```powershell
npm install
npm run dev
```

Open <http://localhost:4173>.

Tally needs **Node.js 24 or newer**: the backend and dev runner are TypeScript files (`server/index.ts`, `scripts/dev.ts`) executed directly by Node's built-in type stripping, with no separate build step.

`npm run dev` starts both the Vite frontend and the local data API (port `4175`). Vite proxies `/api` requests to it.

On first visit, choose **Create an account** to register with a username, an email, and a password of at least 8 characters, or continue with **Google** if the server has Google OAuth credentials (see [Google sign-in](#google-sign-in)). You stay signed in for 30 days on that browser. Afterwards you can sign in with either your username or your email.

## Scripts

```powershell
npm run dev        # Start the data API and the Vite dev server
npm run api        # Start only the data API on port 4175
npm run typecheck  # Check TypeScript
npm run build      # Type-check and create a production build in dist/
npm start          # Serve dist/ and the API together on port 4173
npm run preview    # Preview the production build (run the API separately)
```

## Share it with other people

Tally is one Node process that serves the built app **and** stores everything in one JSON file, so it needs a host that can run a long-lived Node server with a writable disk. Serverless hosts such as Vercel or Netlify are not a fit: their functions do not keep a local file.

### Fastest try: a temporary public link

Great for showing a few people before you set up hosting. Your computer must stay on, and the link changes each time you start it.

1. Build and start the app locally: `npm run build` then `npm start` (port `4173`).
2. Install Cloudflare Tunnel once: `winget install --id Cloudflare.cloudflared`.
3. In a second terminal, run `cloudflared tunnel --url http://localhost:4173`.
4. Share the `https://…trycloudflare.com` address it prints.

Add `TALLY_SECURE_COOKIES=1` to `.env` first so the session cookie is marked Secure. Google sign-in needs its redirect URI updated to the tunnel URL; username/email sign-up always works.

### Permanent hosting

Use any host that runs **Node.js 24** and gives you a **persistent disk**, such as Render, Railway, Fly.io, or a small VPS. The settings are the same everywhere:

| Setting | Value |
| --- | --- |
| Build command | `npm ci && npm run build` |
| Start command | `node server/index.ts --static` |
| `HOST` | `0.0.0.0` |
| `PORT` | the port the host provides (leave the platform default) |
| `TALLY_DATA_FILE` | a path on the mounted disk, for example `/data/tally.json` |
| `TALLY_SECURE_COOKIES` | `1` (the site must be served over HTTPS) |
| Google variables | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://your-domain/api/auth/google/callback` |

Mount the persistent disk at `/data` (1 GB is plenty to start) and point `TALLY_DATA_FILE` inside it. Without a disk, every redeploy wipes accounts and tasks. Most platforms terminate HTTPS for you; on a bare VPS put Caddy or Nginx in front for the certificate.

### Docker

```powershell
docker build -t tally .
docker run -d --name tally -p 4173:4173 -v tally-data:/data tally
```

The image already binds `0.0.0.0`, stores data in the `tally-data` volume, and serves on `4173`. Put HTTPS in front before opening it to the internet.

### Before you invite people

- Use a real domain and HTTPS, then add `TALLY_SECURE_COOKIES=1`.
- Back up the data file or the disk volume regularly; it is the only copy of every account.
- Keep `data/tally.json` and `.env` private — they are already Git-ignored and excluded from the Docker image.
- Change `GOOGLE_REDIRECT_URI` to the public address if you enable Google sign-in.

### How many people it can hold

This build is tuned for a small circle, not a large service. With one process and one JSON file, every save rewrites the whole file, so **it works best for roughly 10–50 people using it regularly** (a team, class, or family). It will stay usable for a few hundred registered accounts with light, spread-out use, but sustained simultaneous editing will start to queue. If you outgrow that, move tasks and sessions into a real database and run more than one server.

## Features

- Register with a unique username, email, and password; sign in with either username or email
- Sign in with **Google** when OAuth credentials are configured; Google accounts link to an existing account with the same verified email
- Open your **Profile** from the header account pill to see your account details, activity counts, theme switch, and sign-out
- Each account has private tasks, history, progress notes, and learning counters; learning is off until the person agrees to it
- Create shared lists and invite other accounts by username **or email**
- The **Teams** section lists your shared lists, highlights pending join requests, and opens each list's tasks or settings
- Everyone in a shared list can add, edit, complete, and delete its tasks and see its history
- Task rows show who added them, who they are assigned to, and who wrote each progress step or completion
- List owners can add and remove people, approve or reject join requests, assign tasks, and delete the list
- Members can suggest new people by username or email; the owner approves each request, and the requester can cancel it
- Share a personal task with one or several Tally accounts at once by username or email, or pick from **Saved people**
- Invited people must accept before the task appears in their personal todo list
- Both people complete their own copy independently; a badge shows whether the other person has finished without changing your checkbox
- When editing a personal shared task, choose **Only my list** (the default) or **Both people's lists**; completion always stays separate
- Add a task with the input or by pressing **Enter**
- Expand **Details** while adding a task to include a description, a date + time, a repeat interval, a priority, a category, and (as a list owner) an assignee
- Choose the meaning of that date + time with **Due by** (a deadline) or **Do at** (a scheduled moment). A **Do at** task is marked **Planned** before its moment and **Ready** once it arrives; it is never counted as overdue
- Set a task to repeat every N days, weeks, or months. A repeat needs a date and time to anchor its schedule, and reminders appear as a badge on the task row
- When the next occurrence starts, the current one moves to **History** — completed if you finished it, or **Missed** if you did not — and the task resets to the new occurrence
- Optionally give a task a priority of **Low**, **Medium**, **High**, or **Urgent**; tasks start with **No priority**, and any priority set is shown as a badge on the task row and in its saved history snapshot
- File a task under an everyday **category** — work areas like **Admin & Email**, **Meetings**, **Deep Work**, and **Clients**, or life areas like **Home & Chores**, **Health**, and **Family & Kids** — or add your own with **+ New category…**. Leave it as **No category** if you prefer. The category is editable from the task's pencil editor and is shown as a badge on the row and in History
- Get a **reschedule forecast** while creating a task: the app says in plain words whether the date will hold, shows the chance you finish on time, and when a move is expected estimates how many days later and a realistic finish date; after you add the task a banner repeats it. With consent, the forecast gets more accurate over time from your own history and offers a more realistic date or a better priority when the saved patterns suggest one
- Tasks are ordered by the nearest time first, whether that time is a deadline or a planned moment; tasks without a time follow, and completed tasks settle below the open ones. Priority is shown as a badge but does not change this order
- Drag a task's progress slider to preview a new value; nothing is saved or logged until you press **Save progress** (or **Discard** to go back). Reaching 100% and saving completes the task
- Saved progress is a floor: the slider starts at the saved percentage and can only move forward, so a logged step cannot be undone by accident. Reopen a task to reset it
- Use **Log progress** to update progress and note what you got done; notes are kept per task
- Expand **Progress steps** on a task to see every update, note, assignment, completion, and reopen, with the most recent entry at the top
- Click the checkbox to complete a task and set progress to 100%; for 15 seconds the countdown is an **Undo** window, and unticking cancels the completion and removes its history entry
- After that window the completion is saved to **History**, the checkbox locks, and a **Reopen** action restores the task
- A finished task stays on the current list for **15 seconds** with an **Undo** countdown, then leaves **All** and **Active** but remains available under **Done** and in **History**
- Edit a task's title, description, time, timing mode, repeat interval, or priority inline with the pencil button, including clearing a priority back to **No priority** and turning a repeat off; a priority or repeat change is recorded in the progress steps
- Deadline chips show **Due today**, **Due tomorrow**, or the date and time, with overdue styling
- Scheduled chips show **At 6:00 AM today** or the date and time, with teal **Planned** styling before the moment and amber **Ready** styling at or after it
- Every completion is saved to the list's **History** with a timestamp; late completions of deadline tasks show how late they were, and lapsed repeats are saved as **Missed**
- Expand **Task & progress** in history to see the full task snapshot (description, deadline or scheduled time, repeat interval, outcome, priority, creator, assignee, closer) and every progress step
- History remains even if the task is deleted or cleared
- Filter tasks by **All**, **Overdue**, **Active**, or **Done**
- Delete individual tasks or clear all completed tasks
- Completion progress ring
- Pick **light**, **dark**, or **system** theme from the header switch; the choice is remembered per account on the server
- Responsive layout and keyboard-accessible controls
- Tasks, lists, and history are saved to a local JSON file by the bundled backend

## Deadlines and do-at times

Every task can carry one date and time, and the **When** switch decides what that time means:

- **Due by** is a deadline. The task can be worked on at any point and becomes **Overdue** after the moment passes. It appears in the **Overdue** filter and the dashboard's overdue count.
- **Do at** is a scheduled moment, such as going for a walk tomorrow at 6:00 AM. It is **Planned** until that moment (so it is visible without nagging) and **Ready** once the moment arrives. A do-at task never counts as overdue, no matter how long it waits.
- Both kinds use the same date + time picker. Switching the mode keeps the chosen time, so changing a deadline into a do-at moment (or back) is one click.
- The list sorts both kinds by their nearest time. Scheduled tasks appear in the dashboard's **Coming up** panel while planned, and move to **Needs attention** once they are ready.

## Repeating tasks

Everyday items (school or work) and chores (cutting nails every 7 days) can come back on their own instead of being re-added.

- While adding or editing a task, expand **Details** and turn on **Repeat**. Pick an interval such as every 1 day, every 7 days, or every 3 months. A repeating task must have a date and time, because that moment anchors the schedule; saving without one shows an inline error.
- The current occurrence behaves like any other task: deadline or do-at, priority, notes, sharing, and the 15-second undo window after completion.
- An occurrence lasts until the next one is due to start. When that moment arrives, the previous occurrence moves to **History** automatically: a finished one keeps its completion entry (held until its undo window ends), and one that was never completed is saved as **Missed**.
- The task then resets to the new occurrence: open, 0% progress, no notes, and a **Next occurrence started** step. Several elapsed intervals are caught up at once, so a long absence does not silently lose history.
- A finished repeating task stays completed until its next occurrence begins, then comes back ready to do again.
- Repeats use calendar intervals: monthly repeats clamp to the last day of shorter months (for example Jan 31 → Feb 28).
- Edit or turn off **Repeat** at any time from the task's pencil editor.
- In shared lists and in personal shared copies, each copy rolls over independently when that list is loaded. The shared badge still reports the other person's own completion, not yours.

## Reschedule forecast

Tally includes a small, dependency-free model that predicts whether a task you just created will end up being rescheduled. It answers one question at creation time: *will I shift this date?*

- The model uses only fields already on the new-task form: **lead time** (date − now), **priority**, and whether/how the task **repeats**. It never uses the outcome, so the message stays honest. The task **category** is saved with the task but is not an input to this version of the model.
- With a date and time chosen, the composer shows a plain forecast: a direct sentence such as **You may not finish this by the date you picked.**, the chance you finish on time (for example, **Chance you finish on time: about 37%.**), and a short line saying what that means for the date you chose. Changing the date or priority updates it immediately.
- When a move is expected, the forecast also says how far dates like this usually move — for example, **If it moves, it usually moves about 6 days later. A realistic finish date is Wed, Jan 7.** Those typical moves come from the same 5,000-task history, which covers 3–21 day lead times; further-out dates show the chance without a day estimate.
- The model itself only predicts **whether** a date moves, not how far. The day estimate is a separate average from the historical data, not a second model.
- After you add the task, a banner repeats the same forecast. Dismiss it with ×.
- Lead time dominates: long horizons are much more likely to slip, while **Urgent** priority and repeating tasks are more protected.
- Tasks without a date get no forecast, because the model was never trained on undated tasks and there is no date to shift.

The model and its evaluation live in `todo-analysis/model/` (`MODEL_CARD.md`, `model.json`, `predict.mjs`). The app uses a TypeScript port in `src/lib/shiftRisk.ts` with the same coefficients. To retrain: run the scripts in `todo-analysis/model/`, then copy the new coefficients from `model.json` into `MODEL` in `src/lib/shiftRisk.ts`.

> The current model is trained on synthetic data (`ROC-AUC ≈ 0.71`), so treat the probabilities as a working demo until it is retrained on real task history.

## Learning from your habits

Tally can keep improving its forecasts as you use it. The first time you sign in it asks once whether you want this on, and remembers your answer. You can change it later in **Profile**.

- **With your consent**, Tally counts what happened to your own tasks: whether they finished by the chosen date, how often the date moved, and how far it moved. It also looks at lead time, priority, category, whether a task repeats, the day of the week, and the shape of the title/notes — but only inside your own account. Titles and notes are never shown to anyone else and are never sent into shared patterns.
- **Common patterns** are built by adding anonymous counters from everyone who agreed. They are only used once at least **3 people** have contributed and there are at least **20 task outcomes** in total. Counts by private topic, custom category, and writing shape are stripped before anything is shared.
- Personal and shared patterns are blended with the base model. Tally starts with the standard forecast and moves it only when there is enough evidence; your own history counts more than the shared pattern, and both are capped so one odd stretch cannot swing the answer.
- The daily estimate also learns: if your dates usually move 9 days rather than the generic 6, the forecast and realistic finish date use that.
- Suggestions appear as small buttons under the forecast — for example **Use this date** with a later date, or **Set High** when that priority tends to finish on time for tasks like yours. In the new-task form they fill in the form; after creating a task they update that task and count as a real date move.
- With learning off, Tally uses the standard model only. **Profile → Download my data** exports your own counters; **Delete data & stop** removes them and turns learning off.

Nothing about another person's tasks, titles, notes, or categories can reach your account — only the combined, category-free counters above.

## Categories

Tasks can be filed under a starting set of everyday work and life areas, or under a category of your own:

| Work | Life |
|---|---|
| Admin & Email | Home & Chores |
| Meetings | Errands & Shopping |
| Deep Work | Health |
| Clients | Family & Kids |
| Money & Bills | Friends & Social |
| Learning | Travel |
| Hiring & People | Appointments |
| Sales & Marketing | Hobbies |

- Categories are optional: a task starts with **No category**.
- Pick one in the composer's **Details** panel or in the task's pencil editor.
- To add your own, choose **+ New category…** in the dropdown and type a name. It is saved with the current list and offered from then on.
- The category appears as a violet badge on the task row and in the saved **History** snapshot.
- Categories are saved per list, so a shared list can have its own set. Every list always has the built-in options.
- Existing tasks keep whatever category they already had; older saves with no category load as **No category**.

The shipped base model does not use the category: it was trained before Tally had this field, and on the synthetic dataset the category barely moved the shift rate (24.7%–28.5% per category against a 26.7% base rate). Once you consent to learning, your own saved categories can nudge your personal forecast, while the shared pattern never includes categories. The field is saved with every task, so a future retrained model can use it directly.

## Sections

Tally is split into focused sections instead of one crowded home screen. On desktop they live in the left rail; on narrow screens the same links become a swipeable tab bar. The address bar keeps the current section (`#/dashboard`, `#/tasks`, and so on), so refresh and browser back/forward stay put.

- **Dashboard** — the overview: completion ring, open/overdue/done/history counts, tasks that need attention, upcoming deadlines and planned tasks, recent finishes, and the current team.
- **Tasks** — the working list with the composer, details, filters, and task rows. Switch between **My tasks** and shared lists from the header.
- **History** — every completion and every missed repeat for the current list, with full snapshots and progress timelines.
- **Teams** — shared list cards with members, pending requests, open-tasks, and manage actions.
- **People** — saved people plus the personal tasks you share with them.

## Shared lists

- **My tasks** is always private to the signed-in account.
- A shared list has an owner and any number of members. Only members can read or change its state.
- Owner-only actions: add people by username or email, remove a member, approve or reject join requests, assign tasks, and delete the list.
- Members can add tasks, log progress, complete tasks, and suggest people. A suggestion becomes a pending request until the owner approves it, and the member who sent it can cancel it.
- Members can leave; the list and its tasks remain for everyone else.
- Removing or leaving a list only ends access. Tasks and history already in the list stay there.
- Assigning a task is owner-only. Members can see who a task belongs to and change everything else about it.
- Shared edits use last-write-wins persistence: reload the page to pick up changes made in another browser session.

## Personal shared tasks

Personal shared tasks are deliberately separate from shared lists. They are for things you and a few other people each need to do (for example, picking something up), not for work owned by a team. One task can be shared with several people at once, and each person still gets an independent copy.

- In **My tasks**, expand **Details** and enter a username or email in **Share with**. Press **Enter** or a comma to turn each name into a chip, then add the next person. Saved people appear in the field's suggestions and as one-click **Recent** shortcuts. Remove a chip with its × or Backspace.
- The task appears in your list immediately with **Waiting for @person and @person to accept**. Each person sees the task only after accepting from the **People** section; until then they have no task and no badge.
- Sharing saves every recipient to **Saved people** by default. Uncheck **Save to people** if you don't want that. Accepting also saves the sender to the recipient's people.
- **Saved people** in the **People** section manages shortcuts for usernames and emails. You can still share with an account you haven't saved.
- Each person's checkbox, progress, and completion history are independent. The shared badge lists who still has their copy to do, who has finished it, and who declined or removed it.
- Editing offers **Only my list** and **Everyone's lists** (shown as **Both people's lists** when there is only one other person). The default is **Only my list**, so changing a detail never silently changes someone else's task. Choosing everyone applies the title, description, time, timing mode, and priority to the owner and every accepted recipient; completion is never copied.
- Deleting asks what to remove first. The sender can choose **Only my list** (the default), which removes their copy and ends the share while each recipient keeps their own copy as an independent task, or **Everyone's lists**, which removes every copy and the share entirely. A recipient can only remove their own copy; that does not delete anyone else's task.
- The sender can also end the whole share from **Shared tasks → You shared**, where tasks shared with several people appear as one grouped row, with the same choice before anything is removed.
- Shared status refreshes on its own every few seconds and whenever the window regains focus, so acceptance and completion appear without a manual reload. Saving your tasks also lets the server rebuild the authoritative acceptance state, so an out-of-date tab can't undo someone else's acceptance.
- If the API server doesn't support personal sharing yet (for example, it wasn't restarted after upgrading), a warning appears above your tasks: **Sharing isn't available on this server yet. Restart `npm run dev`, then refresh this page.** Ordinary tasks and shared lists keep working.

## Project structure

```text
src/
  App.tsx                    Section routing, task logic, list switching, session handling
  main.tsx                   React entry point
  styles.css                 Full design and responsive layout
  components/
    AuthScreen.tsx           Username/email sign-in and registration form
    DashboardView.tsx        Overview page with stats, deadlines and planned tasks, recent finishes, and team summary
    DeleteSharedDialog.tsx   Confirmation for removing one or everyone's copies of a shared task
    HistoryDialog.tsx        History page or dialog with full task snapshots and step timelines
    LearningConsentDialog.tsx One-time consent dialog for private learning
    Icons.tsx                Shared SVG icons
    PageHeader.tsx           Section title, list switcher, and page-level actions
    PeopleDialog.tsx         Saved people page or dialog for personal sharing
    ProfileDialog.tsx        Account details, activity counts, theme, and sign-out
    SharedTasksDialog.tsx    Shared tasks page or dialog for incoming requests and outgoing shares
    ShiftRiskHint.tsx        Live reschedule forecast shown in the new-task form
    SpaceDialog.tsx          Create teams, invite members, and review join requests
    TaskItem.tsx             Task row with shared status, assignment, progress, and activity
    TeamsView.tsx            Shared list cards with members, requests, and open/manage actions
    ThemeSwitch.tsx          Header control for light, dark, and system themes
  lib/
    api.ts                   Auth, team, contact, shared-task, learning, and data API client
    learning.ts              Private learning profiles, shared aggregation, blending, and suggestions
    shiftRisk.ts             TypeScript port of the reschedule-risk model (creation-time scoring)
    storage.ts               Task/activity/history types, recurrence rollover, shared-task parsing, and migration
    theme.ts                 Theme resolution, caching, and system-theme watching
server/
  index.ts                   Auth, shared lists, personal shares, JSON storage, and optional static server
scripts/
  dev.ts                     Starts the API and Vite together
data/
  tally.json                 Saved users, sessions, personal states, contacts, shared tasks, and lists
public/
  favicon.svg
vite.config.ts               Vite configuration (port 4173, API proxy)
Dockerfile                   Production image (Node 24, data on a /data volume)
```

## Google sign-in

Google sign-in is optional and stays off until you add OAuth credentials to a local `.env` file. The file is Git-ignored; `.env.example` shows the shape.

1. Create an OAuth client (type **Web application**) at <https://console.cloud.google.com/apis/credentials>.
2. Add `http://localhost:4173/api/auth/google/callback` as an **Authorized redirect URI**. For a hosted copy, also add the public one, such as `https://your-domain/api/auth/google/callback`, and set `GOOGLE_REDIRECT_URI` to match.
3. Copy `.env.example` to `.env` and fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Restart `npm run dev` so the API picks up the values.

```dotenv
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
# Only needed when the app is not reached at http://localhost:4173
# GOOGLE_REDIRECT_URI=http://localhost:4173/api/auth/google/callback
```

How it behaves:

- The sign-in page shows **Continue with Google**; without credentials the button is disabled with a setup hint.
- The server uses the authorization-code flow with a state cookie, then reads the verified email from Google.
- A Google account that matches an existing Tally email is linked to that account. A new email creates a Tally account with a username derived from the email.
- Tally never receives or stores your Google password. The Google account id and avatar URL are saved with your Tally user record.

## Authentication

- Accounts are stored in `data/tally.json` under `users`; passwords are hashed with scrypt and a per-user salt, never stored in plain text
- Usernames are lowercase and unique, 3–24 characters using letters, numbers, `_`, or `-`
- Signing in sets an `HttpOnly`, `SameSite=Lax` session cookie (`tally_session`) that lasts 30 days
- Sessions are stored server-side as hashes and are removed on sign-out or expiry
- Repeated failed sign-ins from the same address for the same identifier are rate limited
- Each user record keeps a `theme` preference (`light`, `dark`, or `system`); new accounts start on `system`
- Google accounts add a Google account id and optional avatar URL to the user record; an existing account is linked only when Google reports a verified email that matches
- The profile API returns the account's `createdAt`, whether Google is connected, and the avatar URL
- Personal tasks and history live in `states[userId]`, so personal data is fully isolated
- Shared lists live in `spaces` (with pending `requests`), and their tasks/history live in `spaceStates[spaceId]`
- Saved people live in `contacts`; personal shares live in `sharedTaskRequests`, with one record per recipient and an immutable task id that groups them so every copy in a share stays in sync
- Tasks keep an optional `priority` (`low`, `medium`, `high`, `urgent`, or `null`), an optional `repeat` (`{ every, unit }` or `null`), a chronological `activity` log (created, progress, note, assigned, edited, completed, reopened, missed, recurred), and their current assignee
- A personal shared task adds a `shared` block with the viewer's own `requestId`, every grouped `requestIds`, each person's acceptance/completion state, and whether the local copy is the owner's or recipient's
- Each history entry stores a full task snapshot, including its priority, repeat interval, original date, number of days moved, and `outcome` (`completed` or `missed`), plus a copy of the activity timeline at the moment it was archived
- Consenting accounts add `learningConsent` and `learningDecidedAt`; their private counters live in `learningProfiles[userId]` and are rebuilt from their own tasks/history on save

## Storage

- Data file: `data/tally.json` (store `version: 5`)
- Auth API: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- Google OAuth API: `GET /api/auth/providers`, `GET /api/auth/google/start`, `GET /api/auth/google/callback`
- Theme API: `PUT /api/auth/theme` with `{ theme: "light" | "dark" | "system" }`
- Shared-list API:
  - `GET /api/spaces`, `POST /api/spaces`
  - `GET /api/spaces/:id`, `DELETE /api/spaces/:id`
  - `POST /api/spaces/:id/members` with `{ identifier }` (owner adds directly; members create a request)
  - `DELETE /api/spaces/:id/members/:userId`
  - `POST /api/spaces/:id/requests/:requestId/approve` (owner only)
  - `DELETE /api/spaces/:id/requests/:requestId` (owner rejects, or requester cancels)
  - `GET /api/spaces/:id/state`, `PUT /api/spaces/:id/state`
- Saved people API:
  - `GET /api/contacts`, `POST /api/contacts` with `{ identifier }`
  - `DELETE /api/contacts/:userId`
- Personal shared task API:
  - `GET /api/shared-tasks`, `POST /api/shared-tasks` with `{ identifiers, task, saveContact }` — one request record is created per recipient and the response returns `{ requests, request }` (the grouped list plus the first request)
  - `POST /api/shared-tasks/:id/accept`, `POST /api/shared-tasks/:id/decline`
  - `PUT /api/shared-tasks/:id/completion` with `{ completed, completedAt }`
  - `PUT /api/shared-tasks/:id/details` with `{ details, scope: "mine" | "both" }` (`both` updates the owner and every accepted recipient)
  - `DELETE /api/shared-tasks/:id` with `{ scope: "mine" | "all" }` (owner only; recipients always remove just their copy). Records that share an `ownerId` and task id form one group, so `all` removes every sibling and its participant copy.
- Personal data API: `GET /api/state` and `PUT /api/state`
- Learning API: `GET /api/learning`, `PUT /api/learning/consent` with `{ consent: boolean }`, `DELETE /api/learning`
- Old browser data (`tally.tasks.v1` and `tally.history.v1`) is imported automatically once into an empty personal account, then removed from `localStorage`
- A pre-account `data/tally.json` (`{ tasks, history }`) is kept as `legacy` and adopted by the first account that registers
- Version 2 and 3 stores are upgraded automatically: each existing account gets a username derived from its email (v2), v4 adds empty `contacts` and `sharedTaskRequests` collections, and v5 adds learning consent fields and an empty `learningProfiles` map — without touching existing tasks or lists

Everything lives in the data file named by `TALLY_DATA_FILE` (by default `data/tally.json`). Locally that stays on your machine; when hosted, keep the file on the persistent disk or volume. To back up all accounts, personal tasks, saved people, personal shares, and shared lists, copy that file. Older saved tasks are upgraded automatically with an empty description, no deadline, **no priority**, 0% progress, no progress notes, and no repeat; date-only deadlines become the end of that day, tasks saved before the timing modes are treated as **Due by** deadlines, and history entries saved before recurrence are treated as **completed**. Tasks saved before activity tracking get a readable timeline rebuilt from their existing progress notes, and tasks without an assignee stay unassigned.
