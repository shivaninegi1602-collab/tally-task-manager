import {
  parseHistory,
  parseTasks,
  type TallyData,
} from "./storage";

export type ThemePreference = "light" | "dark" | "system";

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  theme: ThemePreference;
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

export async function fetchData(spaceId: string | null = null): Promise<TallyData> {
  const payload = await request(statePath(spaceId));

  if (!isRecord(payload)) {
    throw new ApiError("The data server returned an unexpected response.", 500);
  }

  return {
    tasks: parseTasks(payload.tasks),
    history: parseHistory(payload.history),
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
