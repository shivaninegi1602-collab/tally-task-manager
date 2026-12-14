import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildLearningProfile,
  emptyLearningProfile,
  mergeLearningProfiles,
  parseLearningProfile,
  sharedLearningAvailable,
  sharedLearningProfile,
  type LearningProfile,
} from "../src/lib/learning.ts";
import { parseHistory, parseTasks } from "../src/lib/storage.ts";

type ThemePreference = "light" | "dark" | "system";
type Priority = "low" | "medium" | "high" | "urgent";
type TaskPriority = Priority | null;

interface StoredUser {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  createdAt: number;
  theme: ThemePreference;
  /** Google's stable account id, once the account has been linked. */
  googleId?: string | null;
  /** Avatar supplied by Google, if the account signed in with Google. */
  avatarUrl?: string | null;
  /** Whether this person agreed to help improve forecasts. */
  learningConsent: boolean;
  /** When the consent choice above was made, or null if never asked. */
  learningDecidedAt: number | null;
}

interface Session {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

interface TallyState {
  tasks: unknown[];
  history: unknown[];
  /** Custom category names for this list, on top of the built-in set. */
  categories: string[];
}

interface SpaceRequestRecord {
  id: string;
  userId: string;
  requestedBy: string;
  createdAt: number;
}

interface SpaceRecord {
  id: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  requests: SpaceRequestRecord[];
  createdAt: number;
}

interface ContactRecord {
  ownerId: string;
  contactId: string;
  addedAt: number;
}

type SharedTaskRequestStatus = "pending" | "accepted" | "declined";

interface SharedTaskRequestRecord {
  id: string;
  ownerId: string;
  recipientId: string;
  status: SharedTaskRequestStatus;
  task: unknown;
  createdAt: number;
}

interface Store {
  version: number;
  users: StoredUser[];
  sessions: Session[];
  states: Record<string, TallyState>;
  spaces: SpaceRecord[];
  spaceStates: Record<string, TallyState>;
  contacts: ContactRecord[];
  sharedTaskRequests: SharedTaskRequestRecord[];
  /** Private learning counters per account. Never exposed to other people. */
  learningProfiles: Record<string, LearningProfile>;
  legacy: TallyState | null;
}

interface PublicMember {
  id: string;
  username: string;
  email: string;
}

interface PublicSpaceRequest {
  id: string;
  user: PublicMember;
  requestedBy: PublicMember;
  createdAt: number;
}

interface PublicSpace {
  id: string;
  name: string;
  ownerId: string;
  createdAt: number;
  members: PublicMember[];
  requests: PublicSpaceRequest[];
}

interface SpaceRoute {
  spaceId: string | null;
  section: string | null;
  memberId: string | null;
  action: string | null;
}

interface PublicSharedTaskRequest {
  id: string;
  owner: PublicMember;
  recipient: PublicMember;
  status: SharedTaskRequestStatus;
  task: unknown;
  createdAt: number;
}

interface SharedTaskRoute {
  id: string | null;
  action: string | null;
}

interface UserRecordLike {
  id: string;
  email: string;
  passwordHash: string;
  username?: unknown;
  createdAt?: unknown;
  theme?: unknown;
  googleId?: unknown;
  avatarUrl?: unknown;
  learningConsent?: unknown;
  learningDecidedAt?: unknown;
}

interface SpaceRecordLike {
  id: string;
  name: string;
  ownerId: string;
  memberIds?: unknown;
  requests?: unknown;
  createdAt?: unknown;
}

class HttpError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args: string[] = process.argv.slice(2);

// .env is optional; it is the easiest place to keep Google OAuth credentials.
try {
  process.loadEnvFile(path.join(root, ".env"));
} catch {
  // No .env file, or the running Node version does not support loadEnvFile.
}

function argValue(name: string, fallback: string): string {
  const index = args.indexOf(name);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
}

const serveStatic = args.includes("--static");
const port = Number(
  argValue("--port", process.env.PORT ?? (serveStatic ? "4173" : "4175")),
);
// Local runs stay on loopback. Hosting platforms and containers set HOST=0.0.0.0.
const host = (process.env.HOST ?? "127.0.0.1").trim() || "127.0.0.1";
const dataFile = process.env.TALLY_DATA_FILE
  ? path.resolve(process.env.TALLY_DATA_FILE)
  : path.join(root, "data", "tally.json");
const distDir = path.join(root, "dist");

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_TASKS = 10000;
const MAX_HISTORY = 5000;
const MAX_SESSIONS = 2000;
const MAX_SPACES = 200;
const MAX_SPACE_MEMBERS = 50;
const MAX_SPACE_REQUESTS = 30;
const MAX_CONTACTS = 100;
const MAX_SHARED_TASK_REQUESTS = 100;
const MAX_SHARED_TASK_RECIPIENTS = 25;
const SESSION_COOKIE = "tally_session";
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
// Set to 1 when the app is served over HTTPS so the session cookie is Secure.
const SECURE_COOKIES = /^(1|true|yes)$/i.test(
  process.env.TALLY_SECURE_COOKIES ?? "",
);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 200;
const USERNAME_MIN_LENGTH = 3;
const USERNAME_MAX_LENGTH = 24;
const SPACE_NAME_MAX_LENGTH = 60;

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
const GOOGLE_CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
const GOOGLE_REDIRECT_URI = (process.env.GOOGLE_REDIRECT_URI ?? "").trim();
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const OAUTH_STATE_COOKIE = "tally_oauth_state";
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const googleConfigured = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);

const DEFAULT_PRIORITY: TaskPriority = null;
const PRIORITIES: ReadonlySet<string> = new Set<Priority>([
  "low",
  "medium",
  "high",
  "urgent",
]);

/** The built-in category list, mirrored from the client to tidy saved names. */
const DEFAULT_CATEGORIES = [
  "Admin & Email",
  "Meetings",
  "Deep Work",
  "Clients",
  "Money & Bills",
  "Learning",
  "Hiring & People",
  "Sales & Marketing",
  "Home & Chores",
  "Errands & Shopping",
  "Health",
  "Family & Kids",
  "Friends & Social",
  "Travel",
  "Appointments",
  "Hobbies",
] as const;
const DEFAULT_CATEGORY_BY_NORMALIZED: ReadonlyMap<string, string> = new Map(
  DEFAULT_CATEGORIES.map((category) => [category.toLowerCase(), category]),
);
const MAX_CATEGORY_LENGTH = 40;
const MAX_CUSTOM_CATEGORIES = 60;

const MIME_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

const SCRYPT_KEY_LENGTH = 64;

function scryptAsync(
  password: string,
  salt: string,
  keylen: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, (error, derivedKey) => {
      if (error) {
        reject(error);
      } else {
        resolve(derivedKey);
      }
    });
  });
}

/* ---------- Data store ---------- */

function emptyState(): TallyState {
  return { tasks: [], history: [], categories: [] };
}

function emptyStore(): Store {
  return {
    version: 5,
    users: [],
    sessions: [],
    states: {},
    spaces: [],
    spaceStates: {},
    contacts: [],
    sharedTaskRequests: [],
    learningProfiles: {},
    legacy: null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizePriority(value: unknown): TaskPriority {
  if (typeof value !== "string") return DEFAULT_PRIORITY;
  const normalized = value.trim().toLowerCase();
  return PRIORITIES.has(normalized) ? (normalized as Priority) : DEFAULT_PRIORITY;
}

function normalizeCategory(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const collapsed = value
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, MAX_CATEGORY_LENGTH);
  if (!collapsed) return null;
  return (
    DEFAULT_CATEGORY_BY_NORMALIZED.get(collapsed.toLowerCase()) ?? collapsed
  );
}

function normalizeCategoryList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const list: string[] = [];

  for (const raw of value) {
    const name = normalizeCategory(raw);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(name);
    if (list.length >= MAX_CUSTOM_CATEGORIES) break;
  }

  return list;
}

function normalizeTiming(value: unknown): "deadline" | "scheduled" {
  return value === "scheduled" ? "scheduled" : "deadline";
}

function normalizeRepeat(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;

  const rawEvery =
    typeof value.every === "number" && Number.isFinite(value.every)
      ? value.every
      : Number.NaN;
  if (!Number.isFinite(rawEvery)) return null;

  const every = Math.round(rawEvery);
  if (every < 1) return null;

  const unit =
    value.unit === "day" || value.unit === "week" || value.unit === "month"
      ? value.unit
      : null;
  if (!unit) return null;

  return { every: Math.min(99, every), unit };
}

function normalizeTaskRecord(value: unknown): unknown {
  return isRecord(value)
    ? {
        ...value,
        priority: normalizePriority(value.priority),
        category: normalizeCategory(value.category),
        timing: normalizeTiming(value.timing),
        repeat: normalizeRepeat(value.repeat),
      }
    : value;
}

function normalizeHistoryRecord(value: unknown): unknown {
  const record = normalizeTaskRecord(value);
  return isRecord(record)
    ? {
        ...record,
        outcome: record.outcome === "missed" ? "missed" : "completed",
      }
    : record;
}

function sanitizeState(value: unknown): TallyState {
  const record = isRecord(value) ? value : {};
  const tasks = Array.isArray(record.tasks)
    ? record.tasks.slice(0, MAX_TASKS).map(normalizeTaskRecord)
    : [];
  const history = Array.isArray(record.history)
    ? record.history.slice(0, MAX_HISTORY).map(normalizeHistoryRecord)
    : [];
  const categories = normalizeCategoryList(record.categories);

  return { tasks, history, categories };
}

function isUserRecord(value: unknown): value is UserRecordLike {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.email === "string" &&
    typeof value.passwordHash === "string"
  );
}

function isSpaceRecord(value: unknown): value is SpaceRecordLike {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.ownerId === "string"
  );
}

function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function isValidUsername(username: string): boolean {
  return (
    username.length >= USERNAME_MIN_LENGTH &&
    username.length <= USERNAME_MAX_LENGTH &&
    /^[a-z0-9][a-z0-9_-]*$/.test(username)
  );
}

/** Turns an email local part into a usable starting username. */
function deriveUsername(email: string): string {
  const local = String(email).split("@")[0].toLowerCase();
  let base = local.replace(/[^a-z0-9_-]/g, "");
  base = base.replace(/^[-_]+/, "").replace(/[-_]+$/, "");

  if (!/^[a-z0-9]/.test(base)) base = `user${base}`;
  if (base.length < USERNAME_MIN_LENGTH) {
    base = `${base}user`.slice(0, USERNAME_MAX_LENGTH);
  }

  return base.slice(0, USERNAME_MAX_LENGTH);
}

function uniqueUsername(base: string, taken: Set<string>): string {
  let candidate = base.slice(0, USERNAME_MAX_LENGTH);
  let suffix = 1;

  while (taken.has(candidate)) {
    const tail = String(suffix);
    candidate = `${base.slice(0, USERNAME_MAX_LENGTH - tail.length)}${tail}`;
    suffix += 1;
  }

  return candidate;
}

function normalizeSpaceName(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").slice(0, SPACE_NAME_MAX_LENGTH)
    : "";
}

function parseThemePreference(value: unknown): ThemePreference | null {
  return value === "light" || value === "dark" || value === "system"
    ? value
    : null;
}

function normalizeTheme(value: unknown): ThemePreference {
  return parseThemePreference(value) ?? "system";
}

function normalizeStore(raw: unknown): Store {
  if (!isRecord(raw)) return emptyStore();

  // Pre-auth files only had { tasks, history }. Keep that data as unclaimed.
  if (
    raw.version !== 2 &&
    raw.version !== 3 &&
    raw.version !== 4 &&
    raw.version !== 5
  ) {
    const legacy = sanitizeState(raw);
    const hasData = legacy.tasks.length > 0 || legacy.history.length > 0;
    return { ...emptyStore(), legacy: hasData ? legacy : null };
  }

  const rawUsers = Array.isArray(raw.users)
    ? raw.users.filter(isUserRecord)
    : [];
  const takenUsernames = new Set<string>();
  const users: StoredUser[] = rawUsers.map((user) => {
    let username = normalizeUsername(user.username);
    if (!isValidUsername(username) || takenUsernames.has(username)) {
      username = deriveUsername(user.email);
    }
    username = uniqueUsername(username, takenUsernames);
    takenUsernames.add(username);

    return {
      id: user.id,
      username,
      email: user.email,
      passwordHash: user.passwordHash,
      createdAt:
        typeof user.createdAt === "number" ? user.createdAt : Date.now(),
      theme: normalizeTheme(user.theme),
      googleId:
        typeof user.googleId === "string" && user.googleId.trim()
          ? user.googleId.trim()
          : null,
      avatarUrl:
        typeof user.avatarUrl === "string" && user.avatarUrl.startsWith("https://")
          ? user.avatarUrl.slice(0, 500)
          : null,
      learningConsent: user.learningConsent === true,
      learningDecidedAt:
        typeof user.learningDecidedAt === "number" &&
        Number.isFinite(user.learningDecidedAt) &&
        user.learningDecidedAt > 0
          ? user.learningDecidedAt
          : null,
    };
  });
  const userIds = new Set(users.map((user) => user.id));

  const sessions: Session[] = [];
  if (Array.isArray(raw.sessions)) {
    for (const session of raw.sessions) {
      if (
        !isRecord(session) ||
        typeof session.tokenHash !== "string" ||
        typeof session.userId !== "string" ||
        typeof session.expiresAt !== "number" ||
        !userIds.has(session.userId)
      ) {
        continue;
      }

      sessions.push({
        tokenHash: session.tokenHash,
        userId: session.userId,
        createdAt:
          typeof session.createdAt === "number" ? session.createdAt : Date.now(),
        expiresAt: session.expiresAt,
      });
    }
  }

  const states: Record<string, TallyState> = {};
  if (isRecord(raw.states)) {
    for (const [userId, value] of Object.entries(raw.states)) {
      if (userIds.has(userId)) {
        states[userId] = sanitizeState(value);
      }
    }
  }

  const spaces: SpaceRecord[] = [];
  if (Array.isArray(raw.spaces)) {
    for (const value of raw.spaces) {
      if (!isSpaceRecord(value)) continue;

      const name = normalizeSpaceName(value.name);
      if (!name || !userIds.has(value.ownerId)) continue;

      const rawMembers = Array.isArray(value.memberIds) ? value.memberIds : [];
      const memberIds: string[] = [
        ...new Set(
          rawMembers.filter(
            (id): id is string => typeof id === "string" && userIds.has(id),
          ),
        ),
      ];

      if (!memberIds.includes(value.ownerId)) {
        memberIds.unshift(value.ownerId);
      }

      const seenRequests = new Set<string>();
      const requests: SpaceRequestRecord[] = [];
      const rawRequests = Array.isArray(value.requests) ? value.requests : [];
      for (const request of rawRequests) {
        if (
          !isRecord(request) ||
          typeof request.id !== "string" ||
          typeof request.userId !== "string" ||
          typeof request.requestedBy !== "string"
        ) {
          continue;
        }

        if (
          !userIds.has(request.userId) ||
          !memberIds.includes(request.requestedBy) ||
          memberIds.includes(request.userId) ||
          seenRequests.has(request.userId)
        ) {
          continue;
        }

        seenRequests.add(request.userId);
        requests.push({
          id: request.id,
          userId: request.userId,
          requestedBy: request.requestedBy,
          createdAt:
            typeof request.createdAt === "number"
              ? request.createdAt
              : Date.now(),
        });
      }

      spaces.push({
        id: value.id,
        name,
        ownerId: value.ownerId,
        memberIds,
        requests: requests.slice(0, MAX_SPACE_REQUESTS),
        createdAt:
          typeof value.createdAt === "number" ? value.createdAt : Date.now(),
      });
    }
  }

  const spaceIds = new Set(spaces.map((space) => space.id));
  const spaceStates: Record<string, TallyState> = {};
  if (isRecord(raw.spaceStates)) {
    for (const [spaceId, value] of Object.entries(raw.spaceStates)) {
      if (spaceIds.has(spaceId)) {
        spaceStates[spaceId] = sanitizeState(value);
      }
    }
  }

  const contacts: ContactRecord[] = [];
  if (Array.isArray(raw.contacts)) {
    const seen = new Set<string>();
    for (const value of raw.contacts) {
      if (
        !isRecord(value) ||
        typeof value.ownerId !== "string" ||
        typeof value.contactId !== "string" ||
        !userIds.has(value.ownerId) ||
        !userIds.has(value.contactId) ||
        value.ownerId === value.contactId
      ) {
        continue;
      }
      const key = `${value.ownerId}:${value.contactId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contacts.push({
        ownerId: value.ownerId,
        contactId: value.contactId,
        addedAt:
          typeof value.addedAt === "number" ? value.addedAt : Date.now(),
      });
    }
  }

  const sharedTaskRequests: SharedTaskRequestRecord[] = [];
  if (Array.isArray(raw.sharedTaskRequests)) {
    for (const value of raw.sharedTaskRequests.slice(0, MAX_SHARED_TASK_REQUESTS)) {
      if (
        !isRecord(value) ||
        typeof value.id !== "string" ||
        typeof value.ownerId !== "string" ||
        typeof value.recipientId !== "string" ||
        !userIds.has(value.ownerId) ||
        !userIds.has(value.recipientId) ||
        value.ownerId === value.recipientId ||
        !isRecord(value.task)
      ) {
        continue;
      }
      const status: SharedTaskRequestStatus =
        value.status === "accepted" || value.status === "declined"
          ? value.status
          : "pending";
      sharedTaskRequests.push({
        id: value.id,
        ownerId: value.ownerId,
        recipientId: value.recipientId,
        status,
        task: value.task,
        createdAt:
          typeof value.createdAt === "number" ? value.createdAt : Date.now(),
      });
    }
  }

  const legacyState = raw.legacy ? sanitizeState(raw.legacy) : null;
  const legacy =
    legacyState && (legacyState.tasks.length > 0 || legacyState.history.length > 0)
      ? legacyState
      : null;

  const learningProfiles: Record<string, LearningProfile> = {};
  if (isRecord(raw.learningProfiles)) {
    for (const [userId, value] of Object.entries(raw.learningProfiles)) {
      const profile = parseLearningProfile(value);
      if (!profile) continue;
      const user = users.find((entry) => entry.id === userId);
      if (!user || !user.learningConsent) continue;
      learningProfiles[userId] = profile;
    }
  }

  return {
    version: 5,
    users,
    sessions,
    states,
    spaces,
    spaceStates,
    contacts,
    sharedTaskRequests,
    learningProfiles,
    legacy,
  };
}

async function loadStore(): Promise<{ store: Store; migrated: boolean }> {
  let raw: string;
  try {
    raw = await readFile(dataFile, "utf8");
  } catch (error: unknown) {
    if (isRecord(error) && error.code === "ENOENT") {
      return { store: emptyStore(), migrated: false };
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `The data file is not valid JSON. Fix or remove:\n${dataFile}`,
    );
  }

  const store = normalizeStore(parsed);
  // Persist once when earlier files lack a field such as a per-user theme.
  const rawUsers = isRecord(parsed) && Array.isArray(parsed.users) ? parsed.users : [];
  const missingTheme = rawUsers.some(
    (user) => isRecord(user) && parseThemePreference(user.theme) === null,
  );

  return {
    store,
    migrated: !isRecord(parsed) || parsed.version !== 5 || missingTheme,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let store: Store = emptyStore();
let migratedDataFile = false;

try {
  const loaded = await loadStore();
  store = loaded.store;
  migratedDataFile = loaded.migrated;
  if (migratedDataFile) {
    console.log("[tally] upgrading data file to the current format");
  }
} catch (error: unknown) {
  console.error("[tally] could not load the data file:", errorMessage(error));
  process.exit(1);
}

const now = Date.now();
store.sessions = store.sessions.filter((session) => session.expiresAt > now);

let writeQueue: Promise<void> = Promise.resolve();

function persistStore(): Promise<void> {
  const payload = `${JSON.stringify(store, null, 2)}\n`;
  const tempFile = `${dataFile}.${process.pid}.tmp`;

  const next = writeQueue.then(async () => {
    await mkdir(path.dirname(dataFile), { recursive: true });
    await writeFile(tempFile, payload, "utf8");
    try {
      await rename(tempFile, dataFile);
    } catch {
      // Windows can refuse to replace an existing file; fall back to a direct write.
      await writeFile(dataFile, payload, "utf8");
      await rm(tempFile, { force: true });
    }
  });

  writeQueue = next.catch(() => undefined);
  return next;
}

if (migratedDataFile) {
  await persistStore();
}

// Serialise read-modify-write operations such as registration and login.
let mutationQueue: Promise<unknown> = Promise.resolve();

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = mutationQueue.then(task);
  mutationQueue = next.catch(() => undefined);
  return next;
}

/* ---------- Auth helpers ---------- */

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt:${salt}:${derived.toString("hex")}`;
}

async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, salt, hash] = String(stored).split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;

  const expected = Buffer.from(hash, "hex");
  if (expected.length !== SCRYPT_KEY_LENGTH) return false;

  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return timingSafeEqual(expected, derived);
}

// Used for unknown accounts so login timing does not reveal which exist.
const dummyPasswordHash = await hashPassword(
  randomBytes(24).toString("base64url"),
);

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function createSession(userId: string): string {
  const token = randomBytes(32).toString("hex");
  const createdAt = Date.now();

  store.sessions = store.sessions
    .filter((session) => session.expiresAt > createdAt)
    .slice(-(MAX_SESSIONS - 1));

  store.sessions.push({
    tokenHash: hashToken(token),
    userId,
    createdAt,
    expiresAt: createdAt + SESSION_TTL_SECONDS * 1000,
  });

  return token;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (typeof header !== "string") return cookies;

  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;

    const key = part.slice(0, index).trim();
    if (!key) continue;

    const rawValue = part.slice(index + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
}

function getSession(
  request: IncomingMessage,
): { user: StoredUser; session: Session } | null {
  const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;

  const tokenHash = hashToken(token);
  const session = store.sessions.find((entry) => entry.tokenHash === tokenHash);
  if (!session) return null;

  if (session.expiresAt <= Date.now()) {
    store.sessions = store.sessions.filter(
      (entry) => entry.tokenHash !== tokenHash,
    );
    return null;
  }

  const user = store.users.find((entry) => entry.id === session.userId);
  if (!user) return null;

  return { user, session };
}

function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${
    SECURE_COOKIES ? "; Secure" : ""
  }`;
}

function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${
    SECURE_COOKIES ? "; Secure" : ""
  }`;
}

function publicUser(user: StoredUser): {
  id: string;
  username: string;
  email: string;
  theme: ThemePreference;
  createdAt: number;
  googleConnected: boolean;
  avatarUrl: string | null;
  learningConsent: boolean;
  learningDecidedAt: number | null;
} {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    theme: normalizeTheme(user.theme),
    createdAt: user.createdAt,
    googleConnected: Boolean(user.googleId),
    avatarUrl: user.avatarUrl ?? null,
    learningConsent: user.learningConsent === true,
    learningDecidedAt: user.learningDecidedAt ?? null,
  };
}

function publicMember(user: StoredUser): PublicMember {
  return { id: user.id, username: user.username, email: user.email };
}

/* ---------- Learning ---------- */

/**
 * Rebuilds one account's private counters from its own saved tasks and history.
 * Shared lists are left out: only this person's own activity teaches their
 * forecast. Another account can never read this profile.
 */
function refreshLearningProfile(userId: string): void {
  const user = store.users.find((entry) => entry.id === userId);
  if (!user || !user.learningConsent) {
    delete store.learningProfiles[userId];
    return;
  }

  const state = store.states[userId] ?? emptyState();
  store.learningProfiles[userId] = buildLearningProfile(
    parseTasks(state.tasks),
    parseHistory(state.history),
  );
}

interface SharedLearning {
  profile: LearningProfile | null;
  contributors: number;
}

/**
 * Adds every consenting account's counters together, then strips anything
 * private. The result is only shared once enough different people have
 * contributed, so one person's pattern cannot be singled out.
 */
function sharedLearning(): SharedLearning {
  let contributors = 0;
  let merged = emptyLearningProfile();

  for (const user of store.users) {
    if (!user.learningConsent) continue;
    const profile = store.learningProfiles[user.id];
    if (!profile || profile.total <= 0) continue;
    contributors += 1;
    merged = mergeLearningProfiles(merged, profile);
  }

  if (!sharedLearningAvailable(merged, contributors)) {
    return { profile: null, contributors };
  }

  return { profile: sharedLearningProfile(merged), contributors };
}

function learningSnapshot(user: StoredUser): Record<string, unknown> {
  const personal = user.learningConsent
    ? (store.learningProfiles[user.id] ?? null)
    : null;
  const shared = sharedLearning();

  return {
    consent: user.learningConsent === true,
    decidedAt: user.learningDecidedAt ?? null,
    personal,
    shared: user.learningConsent ? shared.profile : null,
    contributors: shared.contributors,
    sharedAvailable: user.learningConsent && shared.profile !== null,
    updatedAt: personal?.updatedAt ?? 0,
  };
}

function publicSpace(space: SpaceRecord): PublicSpace {
  const requests = Array.isArray(space.requests) ? space.requests : [];

  return {
    id: space.id,
    name: space.name,
    ownerId: space.ownerId,
    createdAt: space.createdAt,
    members: space.memberIds
      .map((memberId) => store.users.find((user) => user.id === memberId))
      .filter((user): user is StoredUser => user !== undefined)
      .map(publicMember),
    requests: requests
      .map((request): PublicSpaceRequest | null => {
        const target = store.users.find((user) => user.id === request.userId);
        const requester = store.users.find(
          (user) => user.id === request.requestedBy,
        );
        if (!target || !requester) return null;

        return {
          id: request.id,
          user: publicMember(target),
          requestedBy: publicMember(requester),
          createdAt: request.createdAt,
        };
      })
      .filter((request): request is PublicSpaceRequest => request !== null),
  };
}

function publicSharedTaskRequest(
  request: SharedTaskRequestRecord,
): PublicSharedTaskRequest | null {
  const owner = store.users.find((user) => user.id === request.ownerId);
  const recipient = store.users.find((user) => user.id === request.recipientId);
  if (!owner || !recipient) return null;

  return {
    id: request.id,
    owner: publicMember(owner),
    recipient: publicMember(recipient),
    status: request.status,
    task: request.task,
    createdAt: request.createdAt,
  };
}

/** Reuses the normal task sanitizer, then requires an id for cross-user sync. */
function normalizeSharedTask(value: unknown): Record<string, unknown> | null {
  const task = sanitizeState({ tasks: [value], history: [] }).tasks[0];
  if (!isRecord(task) || typeof task.id !== "string" || !task.id) return null;
  return task;
}

function findStateTask(
  state: TallyState | undefined,
  taskId: string,
): Record<string, unknown> | null {
  const found = (state?.tasks ?? []).find(
    (task) => isRecord(task) && task.id === taskId,
  );
  return isRecord(found) ? found : null;
}

function sharedPerson(
  user: StoredUser,
  accepted: boolean,
  completed = false,
  completedAt: number | null = null,
  declined = false,
): Record<string, unknown> {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    accepted,
    declined,
    completed,
    completedAt,
  };
}

function shareTaskId(share: SharedTaskRequestRecord): string {
  return isRecord(share.task) && typeof share.task.id === "string"
    ? share.task.id
    : "";
}

/** Every request record for the same owner task belongs to one share group. */
function shareSiblings(
  share: SharedTaskRequestRecord,
): SharedTaskRequestRecord[] {
  const taskId = shareTaskId(share);
  if (!taskId) return [share];
  return store.sharedTaskRequests.filter(
    (entry) => entry.ownerId === share.ownerId && shareTaskId(entry) === taskId,
  );
}

/** The newest request for each recipient in a share group. */
function latestShareByRecipient(
  shares: SharedTaskRequestRecord[],
): Map<string, SharedTaskRequestRecord> {
  const latest = new Map<string, SharedTaskRequestRecord>();
  for (const entry of [...shares].sort((a, b) => a.createdAt - b.createdAt)) {
    latest.set(entry.recipientId, entry);
  }
  return latest;
}

function shareStatus(
  shares: SharedTaskRequestRecord[],
): "pending" | "active" | "declined" {
  const records = [...latestShareByRecipient(shares).values()];
  if (records.some((entry) => entry.status === "accepted")) return "active";
  if (records.some((entry) => entry.status === "pending")) return "pending";
  return "declined";
}

function completionFor(
  userId: string,
  taskId: string,
): { completed: boolean; completedAt: number | null } {
  const task = findStateTask(store.states[userId], taskId);
  return {
    completed: task?.completed === true,
    completedAt: finiteNumber(task?.completedAt),
  };
}

/**
 * Rebuilds the `shared` block on every copy in a share group so each person
 * sees the same recipients, acceptance state, and completion state.
 */
function rebuildSharedCopies(share: SharedTaskRequestRecord): void {
  const taskId = shareTaskId(share);
  if (!taskId) return;

  const shares = shareSiblings(share);
  const owner = store.users.find((user) => user.id === share.ownerId);
  if (!owner) return;

  const latest = latestShareByRecipient(shares);
  const recipients = [...latest.keys()]
    .map((id) => store.users.find((user) => user.id === id) ?? null)
    .filter((user): user is StoredUser => user !== null);
  const primary = shares[0]?.id ?? share.id;
  const requestIds = shares.map((entry) => entry.id);
  const status = shareStatus(shares);
  const ownerPresent = findStateTask(store.states[owner.id], taskId) !== null;
  const ownerDone = ownerPresent
    ? completionFor(owner.id, taskId)
    : { completed: false, completedAt: null as number | null };

  const viewers: {
    user: StoredUser;
    role: "owner" | "recipient";
    requestId: string;
  }[] = [
    { user: owner, role: "owner", requestId: primary },
    ...recipients.map((recipient) => ({
      user: recipient,
      role: "recipient" as const,
      requestId: latest.get(recipient.id)?.id ?? primary,
    })),
  ];

  for (const viewer of viewers) {
    const state = store.states[viewer.user.id];
    if (!state) continue;
    const task = findStateTask(state, taskId);
    if (!task) continue;

    const people = viewers
      .filter((person) => person.user.id !== viewer.user.id)
      .map((person) => {
        if (person.role === "owner") {
          return sharedPerson(
            owner,
            ownerPresent,
            ownerDone.completed,
            ownerDone.completedAt,
            !ownerPresent,
          );
        }

        const record = latest.get(person.user.id);
        const done = completionFor(person.user.id, taskId);
        return sharedPerson(
          person.user,
          record?.status === "accepted",
          done.completed,
          done.completedAt,
          record?.status === "declined",
        );
      });

    task.shared = {
      requestId: viewer.requestId,
      requestIds,
      ownerId: owner.id,
      ownerName: owner.username,
      role: viewer.role,
      status,
      people,
    };
  }
}

/**
 * Recomputes the `shared` block on every copy for the share groups a person
 * belongs to. A client can save stale shared metadata (for example, an owner
 * whose browser has not refreshed since someone accepted), so the server
 * treats its own share records as the source of truth on every save.
 */
function rebuildSharesForUser(userId: string): void {
  const seen = new Set<string>();
  for (const share of store.sharedTaskRequests) {
    if (share.ownerId !== userId && share.recipientId !== userId) continue;
    const taskId = shareTaskId(share);
    if (!taskId) continue;
    const key = `${share.ownerId}::${taskId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rebuildSharedCopies(share);
  }
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function hasContact(ownerId: string, contactId: string): boolean {
  return store.contacts.some(
    (entry) => entry.ownerId === ownerId && entry.contactId === contactId,
  );
}

function addContactRecord(ownerId: string, contactId: string): void {
  if (ownerId === contactId || hasContact(ownerId, contactId)) return;
  const owned = store.contacts.filter(
    (entry) => entry.ownerId === ownerId,
  ).length;
  if (owned >= MAX_CONTACTS) return;
  store.contacts.push({ ownerId, contactId, addedAt: Date.now() });
}

function normalizeSharedDetails(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value) || typeof value.text !== "string") return null;
  const text = value.text.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!text) return null;

  return {
    text,
    description:
      typeof value.description === "string"
        ? value.description.trim().slice(0, 600)
        : "",
    deadline: typeof value.deadline === "string" ? value.deadline : null,
    timing: value.timing === "scheduled" ? "scheduled" : "deadline",
    repeat: normalizeRepeat(value.repeat),
    priority: normalizePriority(value.priority),
    category: normalizeCategory(value.category),
  };
}

function appendSharedActivity(
  task: Record<string, unknown>,
  user: StoredUser,
  message: string,
): void {
  const progress = finiteNumber(task.progress) ?? (task.completed === true ? 100 : 0);
  const entry = {
    id: randomUUID(),
    type: "edited",
    progress,
    message,
    createdAt: Date.now(),
    userId: user.id,
    username: user.username,
  };
  const current = Array.isArray(task.activity) ? task.activity : [];
  task.activity = [...current, entry].slice(-300);
}

function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeIdentifier(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/^@/, "").toLowerCase()
    : "";
}

/** Finds an account by username or email so lists can be shared either way. */
function findUserByIdentifier(identifier: unknown): StoredUser | null {
  const value = normalizeIdentifier(identifier);
  if (!value) return null;

  return (
    store.users.find(
      (user) => user.username === value || user.email === value,
    ) ?? null
  );
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/* ---------- Login rate limiting ---------- */

const loginFailures = new Map<string, number[]>();

function loginKey(request: IncomingMessage, identifier: string): string {
  return `${request.socket.remoteAddress ?? "local"}:${identifier}`;
}

function tooManyFailures(key: string): boolean {
  const cutoff = Date.now() - LOGIN_WINDOW_MS;
  const recent = (loginFailures.get(key) ?? []).filter(
    (createdAt) => createdAt > cutoff,
  );

  if (recent.length === 0) {
    loginFailures.delete(key);
  } else {
    loginFailures.set(key, recent);
  }

  return recent.length >= LOGIN_MAX_FAILURES;
}

function recordFailure(key: string): void {
  const recent = (loginFailures.get(key) ?? []).filter(
    (createdAt) => createdAt > Date.now() - LOGIN_WINDOW_MS,
  );
  recent.push(Date.now());
  loginFailures.set(key, recent.slice(-LOGIN_MAX_FAILURES));
}

/* ---------- HTTP plumbing ---------- */

function sendJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string | number> = {},
): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  response.end(body);
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks: Buffer[] = [];

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    request.on("data", (chunk: Buffer) => {
      if (settled) return;

      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        fail(new HttpError("Request body is too large.", 413));
        request.destroy();
        return;
      }

      chunks.push(chunk);
    });

    request.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    request.on("error", fail);
  });
}

async function readJsonBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const raw = await readBody(request);
  if (!raw.trim()) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    throw new HttpError("Request body must be valid JSON.", 400);
  }
}

function requireUser(
  request: IncomingMessage,
  response: ServerResponse,
): StoredUser | null {
  const current = getSession(request);
  if (!current) {
    sendJson(response, 401, { error: "Please sign in to continue." });
    return null;
  }

  return current.user;
}

function userSpaces(userId: string): SpaceRecord[] {
  return store.spaces
    .filter((space) => space.memberIds.includes(userId))
    .sort((a, b) => a.createdAt - b.createdAt);
}

function findSpaceForUser(
  spaceId: string,
  userId: string,
): SpaceRecord | null {
  const space = store.spaces.find((entry) => entry.id === spaceId);
  if (!space || !space.memberIds.includes(userId)) return null;
  return space;
}

function parseSpacePath(pathname: string): SpaceRoute | null {
  const match =
    /^\/api\/spaces(?:\/([^/]+))?(?:\/(state|members|requests)(?:\/([^/]+))?(?:\/(approve))?)?$/.exec(
      pathname,
    );
  if (!match) return null;

  try {
    return {
      spaceId: match[1] ? decodeURIComponent(match[1]) : null,
      section: match[2] ?? null,
      memberId: match[3] ? decodeURIComponent(match[3]) : null,
      action: match[4] ?? null,
    };
  } catch {
    return null;
  }
}

function parseSharedTaskPath(pathname: string): SharedTaskRoute | null {
  const match =
    /^\/api\/shared-tasks(?:\/([^/]+))?(?:\/(accept|decline|completion|details))?$/.exec(
      pathname,
    );
  if (!match) return null;

  try {
    return {
      id: match[1] ? decodeURIComponent(match[1]) : null,
      action: match[2] ?? null,
    };
  } catch {
    return null;
  }
}

function parseContactsPath(pathname: string): string | null {
  const match = /^\/api\/contacts(?:\/([^/]+))?$/.exec(pathname);
  if (!match) return null;
  try {
    // An empty string is the collection; null means the route does not match.
    return match[1] ? decodeURIComponent(match[1]) : "";
  } catch {
    return null;
  }
}

function methodNotAllowed(response: ServerResponse, allow: string): void {
  sendJson(response, 405, { error: "Method not allowed." }, { Allow: allow });
}

/* ---------- Google sign-in ---------- */

function appOrigin(request: IncomingMessage): string {
  const host = request.headers.host || "localhost";
  const forwarded = request.headers["x-forwarded-proto"];
  const rawProto = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const proto = rawProto?.split(",")[0].trim() === "https" ? "https" : "http";
  return `${proto}://${host}`;
}

function googleRedirectUri(request: IncomingMessage): string {
  return (
    GOOGLE_REDIRECT_URI || `${appOrigin(request)}/api/auth/google/callback`
  );
}

function redirect(
  response: ServerResponse,
  location: string,
  cookies: string[] = [],
): void {
  const headers: Record<string, string | string[]> = {
    Location: location,
    "Cache-Control": "no-store",
  };
  if (cookies.length === 1) {
    headers["Set-Cookie"] = cookies[0];
  } else if (cookies.length > 1) {
    headers["Set-Cookie"] = cookies;
  }
  response.writeHead(302, headers);
  response.end();
}

function oauthStateCookie(state: string): string {
  return `${OAUTH_STATE_COOKIE}=${state}; HttpOnly; Path=/api/auth/google; SameSite=Lax; Max-Age=${OAUTH_STATE_TTL_SECONDS}`;
}

function clearedOauthStateCookie(): string {
  return `${OAUTH_STATE_COOKIE}=; HttpOnly; Path=/api/auth/google; SameSite=Lax; Max-Age=0`;
}

function redirectAuthError(
  request: IncomingMessage,
  response: ServerResponse,
  message: string,
): void {
  redirect(
    response,
    `${appOrigin(request)}/?authError=${encodeURIComponent(message)}`,
    [clearedOauthStateCookie()],
  );
}

function handleGoogleStart(
  request: IncomingMessage,
  response: ServerResponse,
): void {
  if (!googleConfigured) {
    redirectAuthError(
      request,
      response,
      "Google sign-in isn't configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env, then restart the app.",
    );
    return;
  }

  const state = randomBytes(24).toString("base64url");
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(request),
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });

  redirect(response, `${GOOGLE_AUTH_URL}?${params.toString()}`, [
    oauthStateCookie(state),
  ]);
}

async function exchangeGoogleCode(
  code: string,
  redirectUri: string,
): Promise<string> {
  const body = new URLSearchParams({
    code,
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const payload: unknown = await response.json().catch(() => null);

  if (
    !response.ok ||
    !isRecord(payload) ||
    typeof payload.access_token !== "string"
  ) {
    throw new HttpError("Google sign-in could not be completed. Try again.", 400);
  }

  return payload.access_token;
}

async function fetchGoogleProfile(accessToken: string): Promise<{
  sub: string;
  email: string;
  avatarUrl: string | null;
}> {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok || !isRecord(payload)) {
    throw new HttpError("Google sign-in could not be completed. Try again.", 400);
  }

  const sub = typeof payload.sub === "string" ? payload.sub : "";
  const email = normalizeEmail(payload.email);
  const verified =
    payload.email_verified === true || payload.email_verified === "true";
  const avatarUrl =
    typeof payload.picture === "string" &&
    payload.picture.startsWith("https://")
      ? payload.picture.slice(0, 500)
      : null;

  if (!sub || !isValidEmail(email) || !verified) {
    throw new HttpError(
      "Google did not return a verified email address for this account.",
      400,
    );
  }

  return { sub, email, avatarUrl };
}

async function handleGoogleCallback(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
): Promise<void> {
  try {
    if (!googleConfigured) {
      throw new HttpError(
        "Google sign-in isn't configured on this server yet.",
        400,
      );
    }

    const googleError = url.searchParams.get("error");
    if (googleError) {
      throw new HttpError(
        googleError === "access_denied"
          ? "Google sign-in was cancelled."
          : "Google sign-in failed. Try again.",
        400,
      );
    }

    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state") ?? "";
    const expected =
      parseCookies(request.headers.cookie)[OAUTH_STATE_COOKIE] ?? "";

    if (!code || !state || !expected || state !== expected) {
      throw new HttpError(
        "Google sign-in could not be verified. Try again.",
        400,
      );
    }

    const redirectUri = googleRedirectUri(request);
    const accessToken = await exchangeGoogleCode(code, redirectUri);
    const profile = await fetchGoogleProfile(accessToken);

    await runExclusive(async () => {
      let user = store.users.find(
        (entry) => entry.googleId === profile.sub,
      );

      if (!user) {
        const byEmail = store.users.find(
          (entry) => entry.email === profile.email,
        );

        if (byEmail) {
          if (byEmail.googleId && byEmail.googleId !== profile.sub) {
            throw new HttpError(
              "That email is already linked to a different Google account.",
              409,
            );
          }
          byEmail.googleId = profile.sub;
          byEmail.avatarUrl = profile.avatarUrl ?? byEmail.avatarUrl ?? null;
          user = byEmail;
        } else {
          const taken = new Set(store.users.map((entry) => entry.username));
          const created: StoredUser = {
            id: randomUUID(),
            username: uniqueUsername(deriveUsername(profile.email), taken),
            email: profile.email,
            passwordHash: "",
            createdAt: Date.now(),
            theme: "system",
            googleId: profile.sub,
            avatarUrl: profile.avatarUrl,
            learningConsent: false,
            learningDecidedAt: null,
          };

          store.users.push(created);
          store.states[created.id] = emptyState();

          // The first account adopts tasks saved before authentication existed.
          if (store.users.length === 1 && store.legacy) {
            store.states[created.id] = store.legacy;
            store.legacy = null;
          }

          user = created;
        }
      } else if (profile.avatarUrl) {
        user.avatarUrl = profile.avatarUrl;
      }

      const token = createSession(user.id);
      await persistStore();

      redirect(response, `${appOrigin(request)}/`, [
        sessionCookie(token),
        clearedOauthStateCookie(),
      ]);
    });
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      redirectAuthError(request, response, error.message);
      return;
    }

    console.error("[tally] Google sign-in failed:", error);
    redirectAuthError(request, response, "Google sign-in failed. Try again.");
  }
}

/* ---------- API routes ---------- */

async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname === "/api/health") {
    sendJson(response, 200, { ok: true });
    return true;
  }

  if (pathname === "/api/auth/providers") {
    if (request.method !== "GET") {
      methodNotAllowed(response, "GET");
      return true;
    }

    sendJson(response, 200, { google: googleConfigured });
    return true;
  }

  if (pathname === "/api/auth/google/start") {
    if (request.method !== "GET") {
      methodNotAllowed(response, "GET");
      return true;
    }

    handleGoogleStart(request, response);
    return true;
  }

  if (pathname === "/api/auth/google/callback") {
    if (request.method !== "GET") {
      methodNotAllowed(response, "GET");
      return true;
    }

    await handleGoogleCallback(request, response, url);
    return true;
  }

  if (pathname === "/api/auth/register") {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return true;
    }

    const payload = await readJsonBody(request);
    const username = normalizeUsername(payload.username);
    const email = normalizeEmail(payload.email);
    const password = typeof payload.password === "string" ? payload.password : "";
    const theme = parseThemePreference(payload.theme) ?? "system";

    if (!isValidUsername(username)) {
      sendJson(response, 400, {
        error: `Username must be ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} characters using letters, numbers, _ or -.`,
      });
      return true;
    }

    if (!isValidEmail(email)) {
      sendJson(response, 400, { error: "Enter a valid email address." });
      return true;
    }

    if (password.length < PASSWORD_MIN_LENGTH) {
      sendJson(response, 400, {
        error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
      });
      return true;
    }

    if (password.length > PASSWORD_MAX_LENGTH) {
      sendJson(response, 400, {
        error: `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`,
      });
      return true;
    }

    await runExclusive(async () => {
      if (store.users.some((user) => user.username === username)) {
        sendJson(response, 409, {
          error: "That username is already taken.",
        });
        return;
      }

      if (store.users.some((user) => user.email === email)) {
        sendJson(response, 409, {
          error: "An account with that email already exists.",
        });
        return;
      }

      const passwordHash = await hashPassword(password);
      const user: StoredUser = {
        id: randomUUID(),
        username,
        email,
        passwordHash,
        createdAt: Date.now(),
        theme,
        learningConsent: false,
        learningDecidedAt: null,
      };

      store.users.push(user);
      store.states[user.id] = emptyState();

      // The first account adopts tasks saved before authentication existed.
      if (store.users.length === 1 && store.legacy) {
        store.states[user.id] = store.legacy;
        store.legacy = null;
      }

      const token = createSession(user.id);
      await persistStore();

      sendJson(
        response,
        200,
        { user: publicUser(user) },
        { "Set-Cookie": sessionCookie(token) },
      );
    });

    return true;
  }

  if (pathname === "/api/auth/login") {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return true;
    }

    const payload = await readJsonBody(request);
    const identifier = normalizeUsername(
      payload.identifier ?? payload.email ?? payload.username,
    );
    const password = typeof payload.password === "string" ? payload.password : "";
    const key = loginKey(request, identifier);

    if (tooManyFailures(key)) {
      sendJson(response, 429, {
        error: "Too many attempts. Try again in a few minutes.",
      });
      return true;
    }

    if (!identifier || !password) {
      sendJson(response, 400, {
        error: "Enter your username or email and password.",
      });
      return true;
    }

    await runExclusive(async () => {
      const user = store.users.find(
        (entry) =>
          entry.email === identifier || entry.username === identifier,
      );
      const passwordHash = user ? user.passwordHash : dummyPasswordHash;
      const valid = await verifyPassword(password, passwordHash);

      if (!user || !valid) {
        recordFailure(key);
        sendJson(response, 401, {
          error: "Incorrect username, email, or password.",
        });
        return;
      }

      loginFailures.delete(key);
      const token = createSession(user.id);
      await persistStore();

      sendJson(
        response,
        200,
        { user: publicUser(user) },
        { "Set-Cookie": sessionCookie(token) },
      );
    });

    return true;
  }

  if (pathname === "/api/auth/logout") {
    if (request.method !== "POST") {
      methodNotAllowed(response, "POST");
      return true;
    }

    await runExclusive(async () => {
      const current = getSession(request);
      if (current) {
        store.sessions = store.sessions.filter(
          (session) => session.tokenHash !== current.session.tokenHash,
        );
        await persistStore();
      }

      sendJson(
        response,
        200,
        { ok: true },
        { "Set-Cookie": clearedSessionCookie() },
      );
    });

    return true;
  }

  if (pathname === "/api/auth/me") {
    if (request.method !== "GET") {
      methodNotAllowed(response, "GET");
      return true;
    }

    const current = getSession(request);
    sendJson(response, 200, {
      user: current ? publicUser(current.user) : null,
    });
    return true;
  }

  if (pathname === "/api/auth/theme") {
    if (request.method !== "PUT" && request.method !== "POST") {
      methodNotAllowed(response, "PUT, POST");
      return true;
    }

    const user = requireUser(request, response);
    if (!user) return true;

    const payload = await readJsonBody(request);
    const theme = parseThemePreference(payload.theme);

    if (!theme) {
      sendJson(response, 400, {
        error: "Choose light, dark, or system for your theme.",
      });
      return true;
    }

    await runExclusive(async () => {
      user.theme = theme;
      await persistStore();
    });

    sendJson(response, 200, { user: publicUser(user) });
    return true;
  }

  if (pathname === "/api/learning") {
    const user = requireUser(request, response);
    if (!user) return true;

    if (request.method === "GET") {
      // A fresh visit may be the first one since the profile was last saved.
      if (user.learningConsent && !store.learningProfiles[user.id]) {
        await runExclusive(async () => {
          refreshLearningProfile(user.id);
          await persistStore();
        });
      }

      sendJson(response, 200, learningSnapshot(user));
      return true;
    }

    if (request.method === "DELETE") {
      await runExclusive(async () => {
        user.learningConsent = false;
        user.learningDecidedAt = Date.now();
        delete store.learningProfiles[user.id];
        await persistStore();
      });

      sendJson(response, 200, learningSnapshot(user));
      return true;
    }

    methodNotAllowed(response, "GET, DELETE");
    return true;
  }

  if (pathname === "/api/learning/consent") {
    if (request.method !== "PUT" && request.method !== "POST") {
      methodNotAllowed(response, "PUT, POST");
      return true;
    }

    const user = requireUser(request, response);
    if (!user) return true;

    const payload = await readJsonBody(request);
    if (typeof payload.consent !== "boolean") {
      sendJson(response, 400, {
        error: "Choose whether Tally may learn from your tasks.",
      });
      return true;
    }
    const consent = payload.consent;

    await runExclusive(async () => {
      user.learningConsent = consent;
      user.learningDecidedAt = Date.now();
      refreshLearningProfile(user.id);
      await persistStore();
    });

    sendJson(response, 200, {
      ...learningSnapshot(user),
      user: publicUser(user),
    });
    return true;
  }

  const contactsPath = parseContactsPath(pathname);
  if (contactsPath !== null) {
    const user = requireUser(request, response);
    if (!user) return true;

    if (contactsPath === "") {
      if (request.method === "GET") {
        const contacts = store.contacts
          .filter((entry) => entry.ownerId === user.id)
          .map((entry) =>
            store.users.find((person) => person.id === entry.contactId),
          )
          .filter((person): person is StoredUser => person !== undefined)
          .sort((a, b) => a.username.localeCompare(b.username))
          .map(publicMember);
        sendJson(response, 200, { contacts });
        return true;
      }

      if (request.method === "POST") {
        const payload = await readJsonBody(request);
        const target = findUserByIdentifier(
          payload.identifier ?? payload.username ?? payload.email,
        );

        if (target && target.id === user.id) {
          sendJson(response, 400, { error: "You are already on your list." });
          return true;
        }
        if (!target) {
          const value = normalizeIdentifier(
            payload.identifier ?? payload.username ?? payload.email,
          );
          sendJson(response, 404, {
            error: value
              ? `No account matches “${value}”. Ask them to create a Tally account first.`
              : "Enter a username or email address.",
          });
          return true;
        }
        if (hasContact(user.id, target.id)) {
          sendJson(response, 409, {
            error: `@${target.username} is already saved in your people.`,
          });
          return true;
        }
        if (
          store.contacts.filter((entry) => entry.ownerId === user.id).length >=
          MAX_CONTACTS
        ) {
          sendJson(response, 400, {
            error: `You can save up to ${MAX_CONTACTS} people.`,
          });
          return true;
        }

        await runExclusive(async () => {
          addContactRecord(user.id, target.id);
          await persistStore();
        });

        sendJson(response, 200, { contact: publicMember(target) });
        return true;
      }

      methodNotAllowed(response, "GET, POST");
      return true;
    }

    if (request.method !== "DELETE") {
      methodNotAllowed(response, "DELETE");
      return true;
    }

    const removed = await runExclusive(async () => {
      const before = store.contacts.length;
      store.contacts = store.contacts.filter(
        (entry) =>
          !(entry.ownerId === user.id && entry.contactId === contactsPath),
      );
      if (store.contacts.length !== before) await persistStore();
      return store.contacts.length !== before;
    });

    sendJson(response, 200, { ok: true, removed });
    return true;
  }

  const sharedTaskRoute = parseSharedTaskPath(pathname);
  if (sharedTaskRoute) {
    const user = requireUser(request, response);
    if (!user) return true;

    if (sharedTaskRoute.id === null) {
      if (request.method === "GET") {
        const toPublic = (entry: SharedTaskRequestRecord) =>
          publicSharedTaskRequest(entry);
        const incoming = store.sharedTaskRequests
          .filter(
            (entry) =>
              entry.recipientId === user.id && entry.status === "pending",
          )
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(toPublic)
          .filter(
            (entry): entry is PublicSharedTaskRequest => entry !== null,
          );
        const outgoing = store.sharedTaskRequests
          .filter(
            (entry) =>
              entry.ownerId === user.id && entry.status !== "declined",
          )
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(toPublic)
          .filter(
            (entry): entry is PublicSharedTaskRequest => entry !== null,
          );

        sendJson(response, 200, { incoming, outgoing });
        return true;
      }

      if (request.method === "POST") {
        const payload = await readJsonBody(request);
        const rawIdentifiers = Array.isArray(payload.identifiers)
          ? payload.identifiers
          : [payload.identifier ?? payload.username ?? payload.email];
        const identifiers: string[] = [];
        for (const value of rawIdentifiers) {
          const normalized = normalizeIdentifier(value);
          if (normalized && !identifiers.includes(normalized)) {
            identifiers.push(normalized);
          }
        }
        const task = normalizeSharedTask(payload.task);

        if (!task) {
          sendJson(response, 400, {
            error: "That task could not be shared.",
          });
          return true;
        }
        if (identifiers.length === 0) {
          sendJson(response, 400, {
            error: "Choose at least one person to share this task with.",
          });
          return true;
        }
        if (identifiers.length > MAX_SHARED_TASK_RECIPIENTS) {
          sendJson(response, 400, {
            error: `You can share a task with up to ${MAX_SHARED_TASK_RECIPIENTS} people at once.`,
          });
          return true;
        }

        if (
          identifiers.some(
            (identifier) => findUserByIdentifier(identifier)?.id === user.id,
          )
        ) {
          sendJson(response, 400, {
            error: "Add the task to your own list without sharing it with yourself.",
          });
          return true;
        }

        const missing = identifiers.filter(
          (identifier) => findUserByIdentifier(identifier) === null,
        );
        if (missing.length > 0) {
          sendJson(response, 404, {
            error:
              missing.length === 1
                ? `No account matches “${missing[0]}”. Ask them to create a Tally account first.`
                : `No accounts match ${missing.map((value) => `“${value}”`).join(", ")}. Ask them to create a Tally account first.`,
          });
          return true;
        }

        const targets: StoredUser[] = [];
        for (const identifier of identifiers) {
          const target = findUserByIdentifier(identifier);
          if (target && !targets.some((entry) => entry.id === target.id)) {
            targets.push(target);
          }
        }

        const taskId = String(task.id);
        const duplicates = store.sharedTaskRequests
          .filter(
            (entry) =>
              entry.ownerId === user.id &&
              entry.status !== "declined" &&
              entry.recipientId !== user.id &&
              shareTaskId(entry) === taskId &&
              targets.some((target) => target.id === entry.recipientId),
          )
          .map((entry) => {
            const target = targets.find(
              (candidate) => candidate.id === entry.recipientId,
            );
            return target ? `@${target.username}` : "";
          })
          .filter(Boolean);

        if (duplicates.length > 0) {
          sendJson(response, 409, {
            error:
              duplicates.length === 1
                ? `${duplicates[0]} already has this task.`
                : `${duplicates.join(", ")} already have this task.`,
          });
          return true;
        }

        const ownedRequests = store.sharedTaskRequests.filter(
          (entry) => entry.ownerId === user.id,
        ).length;
        if (ownedRequests + targets.length > MAX_SHARED_TASK_REQUESTS) {
          sendJson(response, 400, {
            error: `You can have up to ${MAX_SHARED_TASK_REQUESTS} shared task requests.`,
          });
          return true;
        }

        const result = await runExclusive(async () => {
          const createdAt = Date.now();
          const created: SharedTaskRequestRecord[] = [];

          for (const target of targets) {
            const share: SharedTaskRequestRecord = {
              id: randomUUID(),
              ownerId: user.id,
              recipientId: target.id,
              status: "pending",
              task: { ...task },
              createdAt,
            };
            store.sharedTaskRequests.push(share);
            created.push(share);

            if (payload.saveContact !== false) {
              addContactRecord(user.id, target.id);
            }
          }

          const state = store.states[user.id] ?? emptyState();
          store.states[user.id] = state;
          if (!findStateTask(state, taskId)) {
            state.tasks.push({ ...task });
          }

          if (created[0]) rebuildSharedCopies(created[0]);

          await persistStore();
          return created
            .map((entry) => publicSharedTaskRequest(entry))
            .filter(
              (entry): entry is PublicSharedTaskRequest => entry !== null,
            );
        });

        sendJson(response, 200, { requests: result, request: result[0] ?? null });
        return true;
      }

      methodNotAllowed(response, "GET, POST");
      return true;
    }

    const share = store.sharedTaskRequests.find(
      (entry) => entry.id === sharedTaskRoute.id,
    );
    if (!share) {
      sendJson(response, 404, {
        error: "That shared task request is no longer available.",
      });
      return true;
    }

    const owner = store.users.find((entry) => entry.id === share.ownerId);
    const recipient = store.users.find((entry) => entry.id === share.recipientId);
    if (!owner || !recipient) {
      sendJson(response, 404, {
        error: "One of the accounts for this task no longer exists.",
      });
      return true;
    }

    const isParticipant =
      user.id === share.ownerId || user.id === share.recipientId;
    if (!isParticipant) {
      sendJson(response, 403, {
        error: "This shared task belongs to someone else.",
      });
      return true;
    }

    const action = sharedTaskRoute.action;

    if (action === "accept") {
      if (request.method !== "POST") {
        methodNotAllowed(response, "POST");
        return true;
      }
      if (user.id !== share.recipientId) {
        sendJson(response, 403, {
          error: "Only the invited person can accept this task.",
        });
        return true;
      }
      if (share.status !== "pending") {
        sendJson(response, 409, {
          error: "This request has already been handled.",
        });
        return true;
      }

      const result = await runExclusive(async () => {
        const taskId = shareTaskId(share);
        const ownerState = store.states[owner.id] ?? emptyState();
        store.states[owner.id] = ownerState;
        if (!findStateTask(ownerState, taskId)) {
          const fallback = normalizeSharedTask(share.task);
          if (fallback) {
            ownerState.tasks.push(fallback);
          }
        }

        const recipientState = store.states[recipient.id] ?? emptyState();
        store.states[recipient.id] = recipientState;
        const recipientTask = normalizeSharedTask(share.task) ?? {
          id: taskId,
          text: "Shared task",
        };
        // Each person starts with their own unchecked copy.
        recipientTask.completed = false;
        recipientTask.completedAt = null;
        recipientTask.progress = 0;
        recipientTask.shared = null;

        const existing = findStateTask(recipientState, taskId);
        if (existing) {
          Object.assign(existing, recipientTask);
        } else {
          recipientState.tasks.push(recipientTask);
        }

        share.status = "accepted";
        addContactRecord(recipient.id, owner.id);
        rebuildSharedCopies(share);
        await persistStore();
        return publicSharedTaskRequest(share);
      });

      sendJson(response, 200, { request: result });
      return true;
    }

    if (action === "decline") {
      if (request.method !== "POST") {
        methodNotAllowed(response, "POST");
        return true;
      }
      if (user.id !== share.recipientId) {
        sendJson(response, 403, {
          error: "Only the invited person can decline this task.",
        });
        return true;
      }
      if (share.status !== "pending") {
        sendJson(response, 409, {
          error: "This request has already been handled.",
        });
        return true;
      }

      await runExclusive(async () => {
        share.status = "declined";
        rebuildSharedCopies(share);
        await persistStore();
      });

      sendJson(response, 200, { request: publicSharedTaskRequest(share) });
      return true;
    }

    if (share.status !== "accepted") {
      sendJson(response, 409, {
        error: "This task is not shared and active yet.",
      });
      return true;
    }

    if (action === "completion") {
      if (request.method !== "PUT" && request.method !== "POST") {
        methodNotAllowed(response, "PUT, POST");
        return true;
      }

      const payload = await readJsonBody(request);
      if (typeof payload.completed !== "boolean") {
        sendJson(response, 400, { error: "Choose complete or incomplete." });
        return true;
      }
      const completed = payload.completed;
      const completedAt = completed
        ? (finiteNumber(payload.completedAt) ?? Date.now())
        : null;

      const result = await runExclusive(async () => {
        const taskId = shareTaskId(share);
        const state = store.states[user.id] ?? emptyState();
        store.states[user.id] = state;
        const task = findStateTask(state, taskId);
        if (task) {
          task.completed = completed;
          task.completedAt = completedAt;
          task.progress = completed ? 100 : 0;
        }

        rebuildSharedCopies(share);
        await persistStore();
        return findStateTask(state, taskId)?.shared ?? null;
      });

      sendJson(response, 200, { shared: result });
      return true;
    }

    if (action === "details") {
      if (request.method !== "PUT" && request.method !== "POST") {
        methodNotAllowed(response, "PUT, POST");
        return true;
      }

      const payload = await readJsonBody(request);
      const scope =
        payload.scope === "both" || payload.scope === "mine"
          ? payload.scope
          : null;
      const details = normalizeSharedDetails(payload.details);

      if (!scope || !details) {
        sendJson(response, 400, {
          error: "Choose whether to update one copy or both, and check the details.",
        });
        return true;
      }

      const result = await runExclusive(async () => {
        const taskId = shareTaskId(share);
        const siblings = shareSiblings(share);
        const ownTask = findStateTask(store.states[user.id], taskId);

        if (scope === "both") {
          const targets = [owner, ...siblings.flatMap((entry) => {
            if (entry.status !== "accepted") return [];
            const member = store.users.find(
              (candidate) => candidate.id === entry.recipientId,
            );
            return member ? [member] : [];
          })];
          if (!targets.some((target) => target.id === user.id)) {
            targets.push(user);
          }
          for (const entry of siblings) {
            if (isRecord(entry.task)) Object.assign(entry.task, details);
          }

          const seen = new Set<string>();
          for (const currentUser of targets) {
            if (seen.has(currentUser.id)) continue;
            seen.add(currentUser.id);
            const state = store.states[currentUser.id] ?? emptyState();
            store.states[currentUser.id] = state;
            const task = findStateTask(state, taskId);
            if (!task) continue;
            Object.assign(task, details);
            appendSharedActivity(
              task,
              user,
              `Updated the shared details (${details.text})`,
            );
          }
        }

        rebuildSharedCopies(share);
        await persistStore();
        return findStateTask(store.states[user.id], taskId)?.shared ?? ownTask?.shared ?? null;
      });

      sendJson(response, 200, { shared: result });
      return true;
    }

    if (action === null && request.method === "DELETE") {
      const payload = await readJsonBody(request);
      const scope: "mine" | "all" = payload.scope === "all" ? "all" : "mine";

      const result = await runExclusive(async () => {
        const taskId = shareTaskId(share);
        const siblings = shareSiblings(share);
        let removed: "all" | "mine" = "mine";

        if (user.id === owner.id) {
          if (scope === "all") {
            removed = "all";
            const removeIds = new Set(siblings.map((entry) => entry.id));
            store.sharedTaskRequests = store.sharedTaskRequests.filter(
              (entry) => !removeIds.has(entry.id),
            );
            const participants = [owner.id, ...siblings.map((entry) => entry.recipientId)];
            for (const userId of participants) {
              const state = store.states[userId];
              if (!state) continue;
              state.tasks = state.tasks.filter(
                (task) => !isRecord(task) || task.id !== taskId,
              );
            }
          } else {
            // The owner leaves, which ends the share for everyone but keeps
            // each recipient's standalone copy.
            const state = store.states[owner.id];
            if (state) {
              state.tasks = state.tasks.filter(
                (task) => !isRecord(task) || task.id !== taskId,
              );
            }
            for (const entry of siblings) {
              entry.status = "declined";
            }
            if (siblings[0]) rebuildSharedCopies(siblings[0]);
          }
        } else {
          const state = store.states[user.id];
          if (state) {
            state.tasks = state.tasks.filter(
              (task) => !isRecord(task) || task.id !== taskId,
            );
          }
          const mine = latestShareByRecipient(siblings).get(user.id) ?? share;
          mine.status = "declined";
          rebuildSharedCopies(mine);
        }

        await persistStore();
        return removed;
      });

      sendJson(response, 200, { ok: true, removed: result });
      return true;
    }

    methodNotAllowed(response, "POST, PUT, DELETE");
    return true;
  }

  const spaceRoute = parseSpacePath(pathname);
  if (spaceRoute) {
    const user = requireUser(request, response);
    if (!user) return true;

    /* ----- List all shared lists for the signed-in user ----- */
    if (spaceRoute.spaceId === null) {
      if (request.method === "GET") {
        sendJson(response, 200, {
          spaces: userSpaces(user.id).map(publicSpace),
        });
        return true;
      }

      if (request.method === "POST") {
        const payload = await readJsonBody(request);
        const name = normalizeSpaceName(payload.name);

        if (!name) {
          sendJson(response, 400, { error: "Give this shared list a name." });
          return true;
        }

        const owned = store.spaces.filter(
          (space) => space.ownerId === user.id,
        ).length;
        if (owned >= MAX_SPACES) {
          sendJson(response, 400, {
            error: `You can create up to ${MAX_SPACES} shared lists.`,
          });
          return true;
        }

        const created = await runExclusive(async () => {
          const space: SpaceRecord = {
            id: randomUUID(),
            name,
            ownerId: user.id,
            memberIds: [user.id],
            requests: [],
            createdAt: Date.now(),
          };
          store.spaces.push(space);
          store.spaceStates[space.id] = emptyState();
          await persistStore();
          return space;
        });

        sendJson(response, 200, { space: publicSpace(created) });
        return true;
      }

      methodNotAllowed(response, "GET, POST");
      return true;
    }

    const space = findSpaceForUser(spaceRoute.spaceId, user.id);
    if (!space) {
      sendJson(response, 404, {
        error: "That shared list is no longer available.",
      });
      return true;
    }

    /* ----- A single shared list ----- */
    if (spaceRoute.section === null) {
      if (request.method === "DELETE") {
        if (space.ownerId !== user.id) {
          sendJson(response, 403, {
            error: "Only the list owner can delete it.",
          });
          return true;
        }

        await runExclusive(async () => {
          store.spaces = store.spaces.filter((entry) => entry.id !== space.id);
          delete store.spaceStates[space.id];
          await persistStore();
        });

        sendJson(response, 200, { ok: true });
        return true;
      }

      if (request.method === "GET") {
        sendJson(response, 200, { space: publicSpace(space) });
        return true;
      }

      methodNotAllowed(response, "GET, DELETE");
      return true;
    }

    /* ----- Members ----- */
    if (spaceRoute.section === "members") {
      if (spaceRoute.memberId === null) {
        if (request.method !== "POST") {
          methodNotAllowed(response, "POST");
          return true;
        }

        const payload = await readJsonBody(request);
        const identifier =
          payload.identifier ?? payload.username ?? payload.email;
        const target = findUserByIdentifier(identifier);

        if (!target) {
          const value = normalizeIdentifier(identifier);
          sendJson(response, 404, {
            error: value
              ? `No account matches “${value}”. Ask them to create an account with that username or email first.`
              : "Enter a username or email address.",
          });
          return true;
        }

        if (space.memberIds.includes(target.id)) {
          sendJson(response, 409, {
            error: `@${target.username} is already in this list.`,
          });
          return true;
        }

        if (space.memberIds.length >= MAX_SPACE_MEMBERS) {
          sendJson(response, 400, {
            error: `A shared list can have up to ${MAX_SPACE_MEMBERS} people.`,
          });
          return true;
        }

        // The owner adds people directly. Members ask the owner to approve.
        if (space.ownerId === user.id) {
          await runExclusive(async () => {
            space.memberIds.push(target.id);
            space.requests = (space.requests ?? []).filter(
              (entry) => entry.userId !== target.id,
            );
            await persistStore();
          });

          sendJson(response, 200, {
            space: publicSpace(space),
            requested: false,
          });
          return true;
        }

        if (target.id === user.id) {
          sendJson(response, 400, { error: "You are already in this list." });
          return true;
        }

        const requests = space.requests ?? [];
        if (requests.some((entry) => entry.userId === target.id)) {
          sendJson(response, 409, {
            error: `A request to add @${target.username} is already waiting for the owner.`,
          });
          return true;
        }

        if (requests.length >= MAX_SPACE_REQUESTS) {
          sendJson(response, 400, {
            error: "There are too many pending requests for this list.",
          });
          return true;
        }

        await runExclusive(async () => {
          space.requests = [
            ...(space.requests ?? []),
            {
              id: randomUUID(),
              userId: target.id,
              requestedBy: user.id,
              createdAt: Date.now(),
            },
          ];
          await persistStore();
        });

        sendJson(response, 200, {
          space: publicSpace(space),
          requested: true,
        });
        return true;
      }

      if (request.method !== "DELETE") {
        methodNotAllowed(response, "DELETE");
        return true;
      }

      const targetId = spaceRoute.memberId;
      const isOwner = space.ownerId === user.id;

      if (targetId === space.ownerId) {
        sendJson(response, 400, {
          error: "The owner can’t leave their own list. Delete it instead.",
        });
        return true;
      }

      if (!space.memberIds.includes(targetId)) {
        sendJson(response, 404, { error: "That person is not in this list." });
        return true;
      }

      if (!isOwner && targetId !== user.id) {
        sendJson(response, 403, {
          error: "Only the list owner can remove people.",
        });
        return true;
      }

      await runExclusive(async () => {
        space.memberIds = space.memberIds.filter((id) => id !== targetId);
        space.requests = (space.requests ?? []).filter(
          (entry) =>
            entry.userId !== targetId && entry.requestedBy !== targetId,
        );
        await persistStore();
      });

      sendJson(response, 200, {
        space: publicSpace(space),
        left: targetId === user.id,
      });
      return true;
    }

    /* ----- Member requests awaiting the owner ----- */
    if (spaceRoute.section === "requests") {
      if (spaceRoute.memberId === null) {
        methodNotAllowed(response, "GET");
        return true;
      }

      const requestId = spaceRoute.memberId;
      const pending = (space.requests ?? []).find(
        (entry) => entry.id === requestId,
      );

      if (!pending) {
        sendJson(response, 404, {
          error: "That membership request is no longer waiting.",
        });
        return true;
      }

      if (spaceRoute.action === "approve") {
        if (request.method !== "POST") {
          methodNotAllowed(response, "POST");
          return true;
        }

        if (space.ownerId !== user.id) {
          sendJson(response, 403, {
            error: "Only the list owner can approve requests.",
          });
          return true;
        }

        if (space.memberIds.length >= MAX_SPACE_MEMBERS) {
          sendJson(response, 400, {
            error: `A shared list can have up to ${MAX_SPACE_MEMBERS} people.`,
          });
          return true;
        }

        const target = store.users.find((entry) => entry.id === pending.userId);
        if (!target) {
          sendJson(response, 404, {
            error: "That account no longer exists.",
          });
          return true;
        }

        await runExclusive(async () => {
          space.requests = (space.requests ?? []).filter(
            (entry) => entry.id !== requestId,
          );
          if (!space.memberIds.includes(target.id)) {
            space.memberIds.push(target.id);
          }
          await persistStore();
        });

        sendJson(response, 200, { space: publicSpace(space) });
        return true;
      }

      if (request.method !== "DELETE") {
        methodNotAllowed(response, "DELETE");
        return true;
      }

      if (space.ownerId !== user.id && pending.requestedBy !== user.id) {
        sendJson(response, 403, {
          error: "Only the owner or the person who asked can remove this request.",
        });
        return true;
      }

      await runExclusive(async () => {
        space.requests = (space.requests ?? []).filter(
          (entry) => entry.id !== requestId,
        );
        await persistStore();
      });

      sendJson(response, 200, { space: publicSpace(space) });
      return true;
    }

    /* ----- Tasks and history for a shared list ----- */
    if (spaceRoute.section === "state") {
      if (request.method === "GET" || request.method === "HEAD") {
        const state = store.spaceStates[space.id] ?? emptyState();

        if (request.method === "HEAD") {
          response.writeHead(200, { "Cache-Control": "no-store" });
          response.end();
          return true;
        }

        sendJson(response, 200, state);
        return true;
      }

      if (request.method === "PUT" || request.method === "POST") {
        const payload = await readJsonBody(request);

        const data = sanitizeState(payload);

        await runExclusive(async () => {
          store.spaceStates[space.id] = data;
          await persistStore();
        });

        sendJson(response, 200, {
          ok: true,
          tasks: data.tasks.length,
          history: data.history.length,
        });
        return true;
      }

      methodNotAllowed(response, "GET, PUT, POST");
      return true;
    }

    sendJson(response, 404, { error: "Unknown API route." });
    return true;
  }

  if (pathname === "/api/state") {
    const user = requireUser(request, response);
    if (!user) return true;

    if (request.method === "GET" || request.method === "HEAD") {
      const state = store.states[user.id] ?? emptyState();
      if (request.method === "HEAD") {
        response.writeHead(200, { "Cache-Control": "no-store" });
        response.end();
        return true;
      }

      sendJson(response, 200, state);
      return true;
    }

    if (request.method === "PUT" || request.method === "POST") {
      const payload = await readJsonBody(request);

      const data = sanitizeState(payload);

      await runExclusive(async () => {
        store.states[user.id] = data;
        rebuildSharesForUser(user.id);
        if (user.learningConsent) refreshLearningProfile(user.id);
        await persistStore();
      });

      sendJson(response, 200, {
        ok: true,
        tasks: data.tasks.length,
        history: data.history.length,
      });
      return true;
    }

    methodNotAllowed(response, "GET, PUT, POST");
    return true;
  }

  sendJson(response, 404, { error: "Unknown API route." });
  return true;
}

/* ---------- Static files ---------- */

function safeStaticPath(pathname: string): string | null {
  const decoded = decodeURIComponent(pathname);
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const resolved = path.resolve(distDir, relative);

  if (resolved !== distDir && !resolved.startsWith(distDir + path.sep)) {
    return null;
  }

  return resolved;
}

async function serveFile(
  response: ServerResponse,
  filePath: string,
  pathname: string,
): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not a file");

    response.writeHead(200, {
      "Content-Type":
        MIME_TYPES[path.extname(filePath).toLowerCase()] ??
        "application/octet-stream",
      "Content-Length": info.size,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    createReadStream(filePath).pipe(response);
    return true;
  } catch {
    return false;
  }
}

async function serveStaticFile(
  response: ServerResponse,
  pathname: string,
): Promise<void> {
  const filePath = safeStaticPath(pathname);
  if (filePath && (await serveFile(response, filePath, pathname))) return;

  // Single-page app fallback.
  const indexFile = path.join(distDir, "index.html");
  if (await serveFile(response, indexFile, pathname)) return;

  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Not found. Run `npm run build` first if using --static.");
}

/* ---------- Server ---------- */

const server = createServer(
  async (request: IncomingMessage, response: ServerResponse) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      const pathname = url.pathname;

      if (pathname.startsWith("/api/")) {
        await handleApi(request, response, pathname, url);
        return;
      }

      if (serveStatic) {
        await serveStaticFile(response, pathname);
        return;
      }

      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Tally API server. The app is served by Vite in development.");
    } catch (error: unknown) {
      console.error("[tally] request failed:", error);

      if (!response.headersSent) {
        const status = error instanceof HttpError ? error.status : 500;
        sendJson(response, status, {
          error:
            error instanceof HttpError
              ? error.message
              : "Could not read or save Tally data.",
        });
      } else {
        response.end();
      }
    }
  },
);

server.requestTimeout = 30_000;

server.listen(port, host, () => {
  console.log(`[tally] data file: ${dataFile}`);
  const shownHost = host === "0.0.0.0" ? "localhost" : host;
  console.log(
    `[tally] API listening on http://${shownHost}:${port}${
      serveStatic ? " (serving dist/)" : ""
    }`,
  );
});

function shutdown(signal: string): void {
  console.log(`[tally] ${signal} received, shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
