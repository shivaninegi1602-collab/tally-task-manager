import type { ThemePreference } from "../lib/api";
import { MonitorIcon, MoonIcon, SunIcon } from "./Icons";

interface ThemeSwitchProps {
  value: ThemePreference;
  onChange: (theme: ThemePreference) => void;
}

const options = [
  { value: "light", label: "Light theme", Icon: SunIcon },
  { value: "dark", label: "Dark theme", Icon: MoonIcon },
  { value: "system", label: "Match system theme", Icon: MonitorIcon },
] as const;

export default function ThemeSwitch({ value, onChange }: ThemeSwitchProps) {
  return (
    <div className="theme-switch" role="group" aria-label="Colour theme">
      {options.map(({ value: option, label, Icon }) => (
        <button
          key={option}
          className={`theme-switch__btn${value === option ? " is-active" : ""}`}
          type="button"
          aria-pressed={value === option}
          aria-label={label}
          title={label}
          onClick={() => onChange(option)}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}
