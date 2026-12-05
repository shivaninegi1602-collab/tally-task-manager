import type { ReactNode } from "react";
import type { Space } from "../lib/api";
import { UsersIcon } from "./Icons";

interface PageHeaderProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  spaces?: Space[];
  activeSpaceId?: string | null;
  onSelectSpace?: (spaceId: string | null) => void;
  onManageSpace?: () => void;
}

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  spaces,
  activeSpaceId = null,
  onSelectSpace,
  onManageSpace,
}: PageHeaderProps) {
  const showSwitcher = spaces !== undefined && onSelectSpace !== undefined;

  return (
    <header className="page-head">
      <div className="page-head__copy">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="page-head__subtitle">{subtitle}</p>
      </div>

      {(actions || showSwitcher) && (
        <div className="page-head__side">
          {actions && <div className="page-head__actions">{actions}</div>}

          {showSwitcher && (
            <div className="list-switch">
              <label className="list-switch__label" htmlFor="listSwitch">
                Working list
              </label>
              <div className="list-switch__row">
                <select
                  className="list-switch__select"
                  id="listSwitch"
                  value={activeSpaceId ?? ""}
                  onChange={(event) =>
                    onSelectSpace(event.target.value || null)
                  }
                >
                  <option value="">My tasks</option>
                  {spaces.map((space) => (
                    <option key={space.id} value={space.id}>
                      {space.name}
                    </option>
                  ))}
                </select>
                {activeSpaceId && onManageSpace && (
                  <button
                    className="list-switch__manage"
                    type="button"
                    onClick={onManageSpace}
                  >
                    <UsersIcon />
                    Manage
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
