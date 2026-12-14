import {
  parseCategories,
  parseHistory,
  parseSharedInfo,
  parseTasks,
  type SharedDeleteScope,
  type SharedEditScope,
  type SharedTaskInfo,
  type Task,
  type TaskDraft,
  type TallyData,
} from "./storage";
import {
  parseLearningProfile,
  type LearningProfile,
} from "./learning";

export type ThemePreference = "light" | "dark" | "system";

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  theme: ThemePreference;
  /** Unix timestamp (ms) when the account was created. */
  createdAt: number;
  googleConnected: boolean;
  avatarUrl: string | null;
  /** Whether this person agreed to help improve forecasts. */
  learningConsent: boolean;
  /** When the consent choice was made, or null if never asked. */
  learningDecidedAt: number | null;
}

export interface LearningSnapshot {
  consent: boolean;
  decidedAt: number | null;
  /** This account's own counters, including private words and categories. */
  personal: LearningProfile | null;
  /** Counters shared by consenting accounts, with private parts removed. */
  shared: LearningProfile | null;
  contributors: number;
  sharedAvailable: boolean;
  updatedAt: number;
}

export interface AuthProviders {
  google: boolean;
}

export const THEME_PREFERENCES: readonly ThemePreference[] = [
  "light",
  "dark",
  "system",
];

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export interface SpaceMember {
  id: string;
  username: string;
  email: string;
}

export interface SpaceRequest {
  id: string;
  user: SpaceMember;
  requestedBy: SpaceMember;
  createdAt: number;
}

export interface Space {
  id: string;
  name: string;
  ownerId: string;
  createdAt: number;
  members: SpaceMember[];
  requests: SpaceRequest[];
}

export type SharedTaskRequestStatus = "pending" | "accepted" | "declined";

export interface SharedTaskRequest {
  id: string;
  owner: SpaceMember;
  recipient: SpaceMember;
  status: SharedTaskRequestStatus;
  task: Task;
  createdAt: number;
}

export interface CreateSharedTaskInput {
  identifiers: string[];
  task: Task;
  saveContact: boolean;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function request(
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
  });

  const text = await response.text();
  let payload: unknown = null;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const message =
      isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : `Request failed (HTTP ${response.status}).`;
    throw new ApiError(message, response.status);
  }

  return payload;
}

function readUser(payload: unknown): AuthUser {
  if (
    !isRecord(payload) ||
    !isRecord(payload.user) ||
    typeof payload.user.id !== "string" ||
    typeof payload.user.username !== "string" ||
    typeof payload.user.email !== "string"
  ) {
    throw new ApiError("The server returned an unexpected response.", 500);
  }

  return {
    id: payload.user.id,
    username: payload.user.username,
    email: payload.user.email,
    theme: isThemePreference(payload.user.theme) ? payload.user.theme : "system",
    createdAt:
      typeof payload.user.createdAt === "number" ? payload.user.createdAt : 0,
    googleConnected: payload.user.googleConnected === true,
    avatarUrl:
      typeof payload.user.avatarUrl === "string" && payload.user.avatarUrl
        ? payload.user.avatarUrl
        : null,
    learningConsent: payload.user.learningConsent === true,
    learningDecidedAt:
      typeof payload.user.learningDecidedAt === "number" &&
      payload.user.learningDecidedAt > 0
        ? payload.user.learningDecidedAt
        : null,
  };
}

function readLearningSnapshot(payload: unknown): LearningSnapshot {
  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected learning profile.", 500);
  }

  return {
    consent: payload.consent === true,
    decidedAt:
      typeof payload.decidedAt === "number" && payload.decidedAt > 0
        ? payload.decidedAt
        : null,
    personal: parseLearningProfile(payload.personal),
    shared: parseLearningProfile(payload.shared),
    contributors:
      typeof payload.contributors === "number" && payload.contributors > 0
        ? Math.floor(payload.contributors)
        : 0,
    sharedAvailable: payload.sharedAvailable === true,
    updatedAt:
      typeof payload.updatedAt === "number" && payload.updatedAt > 0
        ? payload.updatedAt
        : 0,
  };
}

function readSpaceMember(value: unknown): SpaceMember | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.username !== "string"
  ) {
    return null;
  }

  return {
    id: value.id,
    username: value.username,
    email: typeof value.email === "string" ? value.email : "",
  };
}

function readSpaceRequest(value: unknown): SpaceRequest | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;

  const user = readSpaceMember(value.user);
  const requestedBy = readSpaceMember(value.requestedBy);
  if (!user || !requestedBy) return null;

  return {
    id: value.id,
    user,
    requestedBy,
    createdAt:
      typeof value.createdAt === "number" ? value.createdAt : Date.now(),
  };
}

function readSpace(value: unknown): Space {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.ownerId !== "string" ||
    typeof value.createdAt !== "number" ||
    !Array.isArray(value.members)
  ) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return {
    id: value.id,
    name: value.name,
    ownerId: value.ownerId,
    createdAt: value.createdAt,
    members: value.members
      .map(readSpaceMember)
      .filter((member): member is SpaceMember => member !== null),
    requests: Array.isArray(value.requests)
      ? value.requests
          .map(readSpaceRequest)
          .filter((request): request is SpaceRequest => request !== null)
      : [],
  };
}

function readSharedTaskRequest(value: unknown): SharedTaskRequest | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;

  const owner = readSpaceMember(value.owner);
  const recipient = readSpaceMember(value.recipient);
  const tasks = parseTasks([value.task]);
  if (!owner || !recipient || tasks.length === 0) return null;

  const status: SharedTaskRequestStatus =
    value.status === "accepted" || value.status === "declined"
      ? value.status
      : "pending";

  return {
    id: value.id,
    owner,
    recipient,
    status,
    task: tasks[0],
    createdAt:
      typeof value.createdAt === "number" ? value.createdAt : Date.now(),
  };
}

function readSharedInfo(value: unknown): SharedTaskInfo | null {
  return parseSharedInfo(value);
}

function statePath(spaceId: string | null): string {
  return spaceId === null
    ? "/api/state"
    : `/api/spaces/${encodeURIComponent(spaceId)}/state`;
}

export async function fetchSession(): Promise<AuthUser | null> {
  const payload = await request("/api/auth/me");

  if (isRecord(payload) && payload.user === null) return null;
  return readUser(payload);
}

export async function fetchAuthProviders(): Promise<AuthProviders> {
  const payload = await request("/api/auth/providers");
  return { google: isRecord(payload) && payload.google === true };
}

export async function login(
  identifier: string,
  password: string,
): Promise<AuthUser> {
  const payload = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });

  return readUser(payload);
}

export async function register(
  username: string,
  email: string,
  password: string,
  theme?: ThemePreference,
): Promise<AuthUser> {
  const payload = await request("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password, theme }),
  });

  return readUser(payload);
}

export async function updateTheme(theme: ThemePreference): Promise<AuthUser> {
  const payload = await request("/api/auth/theme", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ theme }),
  });

  return readUser(payload);
}

export async function logout(): Promise<void> {
  await request("/api/auth/logout", { method: "POST" });
}

export async function fetchLearning(): Promise<LearningSnapshot> {
  return readLearningSnapshot(await request("/api/learning"));
}

export async function setLearningConsent(
  consent: boolean,
): Promise<{ learning: LearningSnapshot; user: AuthUser }> {
  const payload = await request("/api/learning/consent", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ consent }),
  });

  return {
    learning: readLearningSnapshot(payload),
    user: readUser(payload),
  };
}

/** Deletes this account's learning data and stops further learning. */
export async function deleteLearningData(): Promise<LearningSnapshot> {
  return readLearningSnapshot(
    await request("/api/learning", { method: "DELETE" }),
  );
}

export async function fetchSpaces(): Promise<Space[]> {
  const payload = await request("/api/spaces");

  if (!isRecord(payload) || !Array.isArray(payload.spaces)) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return payload.spaces.map(readSpace);
}

export async function createSpace(name: string): Promise<Space> {
  const payload = await request("/api/spaces", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return readSpace(payload.space);
}

export async function addSpaceMember(
  spaceId: string,
  identifier: string,
): Promise<{ space: Space; requested: boolean }> {
  const payload = await request(
    `/api/spaces/${encodeURIComponent(spaceId)}/members`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier }),
    },
  );

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return {
    space: readSpace(payload.space),
    requested: payload.requested === true,
  };
}

export async function approveSpaceRequest(
  spaceId: string,
  requestId: string,
): Promise<Space> {
  const payload = await request(
    `/api/spaces/${encodeURIComponent(spaceId)}/requests/${encodeURIComponent(requestId)}/approve`,
    { method: "POST" },
  );

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return readSpace(payload.space);
}

export async function rejectSpaceRequest(
  spaceId: string,
  requestId: string,
): Promise<Space> {
  const payload = await request(
    `/api/spaces/${encodeURIComponent(spaceId)}/requests/${encodeURIComponent(requestId)}`,
    { method: "DELETE" },
  );

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return readSpace(payload.space);
}

export async function removeSpaceMember(
  spaceId: string,
  memberId: string,
): Promise<{ space: Space | null; left: boolean }> {
  const payload = await request(
    `/api/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(memberId)}`,
    { method: "DELETE" },
  );

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared list.", 500);
  }

  return {
    space: payload.space ? readSpace(payload.space) : null,
    left: payload.left === true,
  };
}

export async function deleteSpace(spaceId: string): Promise<void> {
  await request(`/api/spaces/${encodeURIComponent(spaceId)}`, {
    method: "DELETE",
  });
}

export async function fetchContacts(): Promise<SpaceMember[]> {
  const payload = await request("/api/contacts");
  if (!isRecord(payload) || !Array.isArray(payload.contacts)) {
    throw new ApiError("The server returned an unexpected people list.", 500);
  }

  return payload.contacts
    .map(readSpaceMember)
    .filter((member): member is SpaceMember => member !== null);
}

export async function addContact(identifier: string): Promise<SpaceMember> {
  const payload = await request("/api/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier }),
  });

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected person.", 500);
  }

  const contact = readSpaceMember(payload.contact);
  if (!contact) {
    throw new ApiError("The server returned an unexpected person.", 500);
  }
  return contact;
}

export async function removeContact(contactId: string): Promise<void> {
  await request(`/api/contacts/${encodeURIComponent(contactId)}`, {
    method: "DELETE",
  });
}

export async function fetchSharedTasks(): Promise<{
  incoming: SharedTaskRequest[];
  outgoing: SharedTaskRequest[];
}> {
  const payload = await request("/api/shared-tasks");
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.incoming) ||
    !Array.isArray(payload.outgoing)
  ) {
    throw new ApiError(
      "The server returned an unexpected shared task list.",
      500,
    );
  }

  return {
    incoming: payload.incoming
      .map(readSharedTaskRequest)
      .filter((entry): entry is SharedTaskRequest => entry !== null),
    outgoing: payload.outgoing
      .map(readSharedTaskRequest)
      .filter((entry): entry is SharedTaskRequest => entry !== null),
  };
}

export async function createSharedTask(
  input: CreateSharedTaskInput,
): Promise<SharedTaskRequest[]> {
  const payload = await request("/api/shared-tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared task.", 500);
  }
  const list = Array.isArray(payload.requests)
    ? payload.requests
    : [payload.request];
  const created = list
    .map(readSharedTaskRequest)
    .filter((entry): entry is SharedTaskRequest => entry !== null);
  if (created.length === 0) {
    throw new ApiError("The server returned an unexpected shared task.", 500);
  }
  return created;
}

export async function acceptSharedTask(id: string): Promise<SharedTaskRequest> {
  const payload = await request(
    `/api/shared-tasks/${encodeURIComponent(id)}/accept`,
    { method: "POST" },
  );
  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared task.", 500);
  }
  const accepted = readSharedTaskRequest(payload.request);
  if (!accepted) {
    throw new ApiError("The server returned an unexpected shared task.", 500);
  }
  return accepted;
}

export async function declineSharedTask(id: string): Promise<SharedTaskRequest> {
  const payload = await request(
    `/api/shared-tasks/${encodeURIComponent(id)}/decline`,
    { method: "POST" },
  );
  if (!isRecord(payload)) {
    throw new ApiError("The server returned an unexpected shared task.", 500);
  }
  const declined = readSharedTaskRequest(payload.request);
  if (!declined) {
    throw new ApiError("The server returned an unexpected shared task.", 500);
  }
  return declined;
}

export async function updateSharedCompletion(
  id: string,
  completed: boolean,
  completedAt: number | null,
): Promise<SharedTaskInfo | null> {
  const payload = await request(
    `/api/shared-tasks/${encodeURIComponent(id)}/completion`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed, completedAt }),
    },
  );

  return isRecord(payload) ? readSharedInfo(payload.shared) : null;
}

export async function updateSharedDetails(
  id: string,
  details: TaskDraft,
  scope: SharedEditScope,
): Promise<SharedTaskInfo | null> {
  const payload = await request(
    `/api/shared-tasks/${encodeURIComponent(id)}/details`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ details, scope }),
    },
  );

  return isRecord(payload) ? readSharedInfo(payload.shared) : null;
}

export async function deleteSharedTask(
  id: string,
  scope: SharedDeleteScope = "mine",
): Promise<"all" | "mine"> {
  const payload = await request(`/api/shared-tasks/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope }),
  });
  if (!isRecord(payload)) return "mine";
  return payload.removed === "all" ? "all" : "mine";
}

export async function fetchData(spaceId: string | null = null): Promise<TallyData> {
  const payload = await request(statePath(spaceId));

  if (!isRecord(payload)) {
    throw new ApiError("The data server returned an unexpected response.", 500);
  }

  return {
    tasks: parseTasks(payload.tasks),
    history: parseHistory(payload.history),
    categories: parseCategories(payload.categories),
  };
}

export async function saveData(
  data: TallyData,
  spaceId: string | null = null,
): Promise<void> {
  await request(statePath(spaceId), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/** Best-effort save when the page is closing; ignores failures. */
export function flushData(
  data: TallyData,
  spaceId: string | null = null,
): void {
  const body = JSON.stringify(data);

  try {
    if (typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon(statePath(spaceId), blob);
    }
  } catch {
    // A normal debounced save already runs while the page is open.
  }
}
