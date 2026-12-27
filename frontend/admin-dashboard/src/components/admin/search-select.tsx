"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { useI18n } from "@/i18n/i18n";

const SEARCH_DELAY_MS = 250;

export type SearchSelectProps<T extends { id: number }> = {
  id: string;
  label: string;
  /** Submits the id of the selected item with the form. */
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  /** The style of the list filters. */
  isCompact?: boolean;
  /** Leave it out to let the component keep the selection. */
  value?: T | null;
  defaultValue?: T | null;
  onChange?: (item: T | null) => void;
};

type SearchSelectOptions<T> = {
  options: T[];
  total: number;
  isFetching: boolean;
  hasError: boolean;
  getLabel: (item: T) => string;
  /** With what is typed, or null once the list is closed. */
  onSearch: (search: string | null) => void;
};

/**
 * Selects one item among any number of them: the search runs on the server.
 * Follows the ARIA combobox pattern, so it works with the keyboard alone.
 */
export function SearchSelect<T extends { id: number }>({
  id,
  label,
  name,
  placeholder,
  disabled = false,
  required = false,
  isCompact = false,
  value,
  defaultValue = null,
  onChange,
  options,
  total,
  isFetching,
  hasError,
  getLabel,
  onSearch,
}: SearchSelectProps<T> & SearchSelectOptions<T>) {
  const { t } = useI18n();
  const listId = useId();
  const [ownValue, setOwnValue] = useState<T | null | undefined>(undefined);
  // What is typed. Null while nothing is: the selected item is shown.
  const [text, setText] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const listRef = useRef<HTMLUListElement>(null);

  const selected =
    value !== undefined
      ? value
      : ownValue !== undefined
        ? ownValue
        : defaultValue;
  const activeOption = isOpen ? options[activeIndex] : undefined;

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    listRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function open() {
    if (!isOpen && !disabled) {
      setIsOpen(true);
      setActiveIndex(-1);
      onSearch(text ?? "");
    }
  }

  function close() {
    clearTimeout(timer.current);
    setIsOpen(false);
    setText(null);
    setActiveIndex(-1);
    onSearch(null);
  }

  function select(item: T | null) {
    setOwnValue(item);
    onChange?.(item);
    close();
  }

  function handleTextChange(nextText: string) {
    setText(nextText);
    setIsOpen(true);
    setActiveIndex(-1);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => onSearch(nextText.trim()),
      SEARCH_DELAY_MS,
    );
  }

  function handleBlur() {
    // An emptied field means no selection, and an unfinished search nothing.
    if (text === "" && selected) {
      select(null);
    } else {
      close();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();

      if (!isOpen) {
        open();
      } else if (options.length > 0) {
        const step = event.key === "ArrowDown" ? 1 : -1;
        const from = activeIndex === -1 && step === -1 ? 0 : activeIndex;
        setActiveIndex((from + step + options.length) % options.length);
      }
    } else if (event.key === "Enter" && isOpen) {
      // Never submits the form while an item is being chosen.
      event.preventDefault();

      if (activeOption) {
        select(activeOption);
      }
    } else if (event.key === "Escape" && isOpen) {
      // Closes the list, not the drawer around it.
      event.stopPropagation();
      close();
    }
  }

  function getStatus(): string {
    if (hasError) {
      return t("Unable to load the results.");
    }

    if (isFetching) {
      return t("Searching...");
    }

    if (total === 0) {
      return t("No result.");
    }

    return total > options.length
      ? t("{shown} of {total} results. Type to narrow the search.", {
          shown: options.length,
          total,
        })
      : t("{count} result.|{count} results.", { count: total });
  }

  return (
    <div className={isCompact ? "space-y-1.5" : "space-y-2"}>
      <label
        className={
          isCompact
            ? "text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
            : "text-sm font-medium text-slate-700"
        }
        htmlFor={id}
      >
        {label}
      </label>

      <div className="relative">
        <input
          aria-activedescendant={
            activeOption ? `${listId}-${activeOption.id}` : undefined
          }
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={isOpen}
          autoComplete="off"
          className={`w-full rounded-xl border border-[var(--color-border)] bg-white text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)] disabled:bg-slate-50 disabled:text-slate-500 ${
            isCompact ? "py-2.5 pl-3 pr-9" : "py-3 pl-4 pr-10"
          }`}
          disabled={disabled}
          id={id}
          onBlur={handleBlur}
          onChange={(event) => handleTextChange(event.target.value)}
          onClick={open}
          onFocus={(event) => event.target.select()}
          onKeyDown={handleKeyDown}
          placeholder={placeholder ?? t("Type to search")}
          required={required}
          role="combobox"
          type="text"
          value={text ?? (selected ? getLabel(selected) : "")}
        />

        {selected && !disabled ? (
          <button
            aria-label={t("Clear {label}", {
              label: label.replace(/\s*\*$/, "").toLowerCase(),
            })}
            className="absolute inset-y-0 right-0 px-3 text-slate-600 transition hover:text-slate-950"
            onClick={() => select(null)}
            // Keeps the focus, whose loss would close the list first.
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            ×
          </button>
        ) : null}

        {name ? (
          <input name={name} type="hidden" value={selected?.id ?? ""} />
        ) : null}

        {isOpen ? (
          <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-[var(--color-border)] bg-white shadow-[0_18px_40px_rgba(15,23,42,0.16)]">
            <ul
              aria-label={label}
              className="max-h-64 overflow-y-auto"
              id={listId}
              ref={listRef}
              role="listbox"
            >
              {options.map((option, index) => (
                <li
                  aria-selected={option.id === selected?.id}
                  className={`cursor-pointer break-words px-4 py-2.5 text-sm text-slate-800 ${
                    index === activeIndex ? "bg-[var(--color-accent-soft)]" : ""
                  }`}
                  data-active={index === activeIndex}
                  id={`${listId}-${option.id}`}
                  key={option.id}
                  onClick={() => select(option)}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  role="option"
                >
                  {getLabel(option)}
                </li>
              ))}
            </ul>
            <p
              className="border-t border-[var(--color-border)] px-4 py-2 text-xs text-slate-600"
              role="status"
            >
              {getStatus()}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
