import { useEffect, useRef, useState } from "react";
import {
  MAX_CATEGORY_LENGTH,
  NO_CATEGORY_LABEL,
  normalizeCategoryName,
  parseCategory,
  type TaskCategory,
} from "../lib/storage";
import { CloseIcon } from "./Icons";

interface CategorySelectProps {
  value: TaskCategory;
  /** All choices: built-in categories plus anything this list has added. */
  categories: readonly string[];
  onChange: (value: TaskCategory) => void;
  /** Called with a cleaned name when someone types a new category. */
  onCreate: (name: string) => void;
  /** Heading above the control. Pass null to render just the control. */
  label?: string | null;
}

const NEW_CATEGORY_VALUE = "__new_category__";

/**
 * Category picker with an inline "new category" step, so people can file a
 * task under their own area without leaving the form.
 */
export default function CategorySelect({
  value,
  categories,
  onChange,
  onCreate,
  label = "Category",
}: CategorySelectProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (adding) inputRef.current?.focus();
  }, [adding]);

  function cancelAdding() {
    setAdding(false);
    setName("");
  }

  function commit() {
    const cleaned = normalizeCategoryName(name);
    if (!cleaned) {
      cancelAdding();
      return;
    }
    onCreate(cleaned);
    onChange(cleaned);
    cancelAdding();
  }

  return (
    <div className={`field field--category${adding ? " is-adding" : ""}`}>
      {label && <span className="field__label">{label}</span>}
      {adding ? (
        <div className="category-add">
          <input
            ref={inputRef}
            className="field__input"
            type="text"
            value={name}
            maxLength={MAX_CATEGORY_LENGTH}
            placeholder="Name your category"
            aria-label="New category name"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancelAdding();
              }
            }}
          />
          <button
            className="category-add__save"
            type="button"
            onClick={commit}
            disabled={name.trim().length === 0}
          >
            Add
          </button>
          <button
            className="category-add__cancel"
            type="button"
            onClick={cancelAdding}
            aria-label="Cancel new category"
          >
            <CloseIcon />
          </button>
        </div>
      ) : (
        <select
          className="field__input"
          value={value ?? ""}
          onChange={(event) => {
            if (event.target.value === NEW_CATEGORY_VALUE) {
              setAdding(true);
              return;
            }
            onChange(parseCategory(event.target.value));
          }}
        >
          <option value="">{NO_CATEGORY_LABEL}</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
          <option value={NEW_CATEGORY_VALUE}>+ New category…</option>
        </select>
      )}
    </div>
  );
}
