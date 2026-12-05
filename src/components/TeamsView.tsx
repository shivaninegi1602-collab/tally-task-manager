import type { Space } from "../lib/api";
import {
  CheckIcon,
  LockIcon,
  PlusIcon,
  UsersIcon,
} from "./Icons";

interface TeamsViewProps {
  spaces: Space[];
  activeSpaceId: string | null;
  currentUserId: string;
  onCreate: () => void;
  onOpenTasks: (spaceId: string | null) => void;
  onManage: (spaceId: string) => void;
}

export default function TeamsView({
  spaces,
  activeSpaceId,
  currentUserId,
  onCreate,
  onOpenTasks,
  onManage,
}: TeamsViewProps) {
  return (
    <div className="teams">
      <div className="team-cards">
        <article
          className={`team-card team-card--personal${
            activeSpaceId === null ? " is-active" : ""
          }`}
        >
          <header className="team-card__head">
            <span className="team-card__avatar" aria-hidden="true">
              <LockIcon />
            </span>
            <div className="team-card__title">
              <h2>My tasks</h2>
              <p>Private to you</p>
            </div>
            {activeSpaceId === null && (
              <span className="team-card__current">Current</span>
            )}
          </header>

          <p className="team-card__copy">
            Your own list for plans, errands, and anything you finish on your
            own terms.
          </p>

          <footer className="team-card__actions">
            <button
              className="team-card__primary"
              type="button"
              onClick={() => onOpenTasks(null)}
            >
              <CheckIcon />
              Open my tasks
            </button>
          </footer>
        </article>

        {spaces.map((space) => {
          const isOwner = space.ownerId === currentUserId;
          const isActive = activeSpaceId === space.id;

          return (
            <article
              className={`team-card${isActive ? " is-active" : ""}`}
              key={space.id}
            >
              <header className="team-card__head">
                <span
                  className="team-card__avatar team-card__avatar--team"
                  aria-hidden="true"
                >
                  {space.name.charAt(0).toUpperCase()}
                </span>
                <div className="team-card__title">
                  <h2>{space.name}</h2>
                  <p>
                    {isOwner ? "You own this list" : "You are a member"} ·{" "}
                    {space.members.length}{" "}
                    {space.members.length === 1 ? "person" : "people"}
                  </p>
                </div>
                {isActive && (
                  <span className="team-card__current">Current</span>
                )}
              </header>

              <ul className="team-card__members" aria-label="Members">
                {space.members.slice(0, 4).map((member) => (
                  <li key={member.id}>
                    <span aria-hidden="true">
                      {member.username.charAt(0).toUpperCase()}
                    </span>
                    <span>@{member.username}</span>
                  </li>
                ))}
                {space.members.length > 4 && (
                  <li className="is-more">+{space.members.length - 4} more</li>
                )}
              </ul>

              {space.requests.length > 0 && (
                <p className="team-card__pending">
                  <UsersIcon />
                  {space.requests.length} pending{" "}
                  {space.requests.length === 1 ? "request" : "requests"}
                </p>
              )}

              <footer className="team-card__actions">
                <button
                  className="team-card__primary"
                  type="button"
                  onClick={() => onOpenTasks(space.id)}
                >
                  <CheckIcon />
                  Open tasks
                </button>
                <button
                  className="team-card__secondary"
                  type="button"
                  onClick={() => onManage(space.id)}
                >
                  Manage
                </button>
              </footer>
            </article>
          );
        })}

        <button className="team-card team-card--new" type="button" onClick={onCreate}>
          <span className="team-card__new-icon" aria-hidden="true">
            <PlusIcon />
          </span>
          <span>
            <strong>New shared list</strong>
            <small>Work on tasks with other people.</small>
          </span>
        </button>
      </div>
    </div>
  );
}
