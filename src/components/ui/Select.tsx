import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import Icon from "./Icon";
import { FieldFrame, FieldTone, inputClasses } from "./TextField";
import styles from "./Field.module.css";

export type SelectOption = { value: string; label: string; disabled?: boolean };

export type SelectProps = {
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
  label?: React.ReactNode;
  help?: React.ReactNode;
  tone?: FieldTone;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
};

const GAP = 5;
const MARGIN = 8;
/** About nine options; the rest scroll. */
const LIST_MAX = 304;
/** How long typed letters add up to one search. */
const TYPING_MS = 600;

type Place = { left: number; width: number; maxHeight: number; top?: number; bottom?: number };

/** Under the field, or over it when there is more room there. */
const placeFor = (field: DOMRect): Place => {
  const below = window.innerHeight - field.bottom - GAP - MARGIN;
  const above = field.top - GAP - MARGIN;
  const at = { left: field.left, width: field.width };
  return below >= LIST_MAX || below >= above
    ? { ...at, top: field.bottom + GAP, maxHeight: Math.min(below, LIST_MAX) }
    : { ...at, bottom: window.innerHeight - field.top + GAP, maxHeight: Math.min(above, LIST_MAX) };
};

/**
 * One choice out of a few, drawn as a field that opens a list. The focus stays
 * on the field, so the list works from the keyboard inside a modal too.
 */
const Select = ({
  options,
  value,
  onChange,
  label,
  help,
  tone = "neutral",
  disabled,
  id,
  className,
  "aria-label": ariaLabel,
}: SelectProps) => {
  const ownId = useId();
  const fieldId = id ?? ownId;
  const listId = `${fieldId}-list`;
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const [place, setPlace] = useState<Place | null>(null);
  const [active, setActive] = useState<number>(-1);
  const open = place !== null;
  const chosen = options.find((o) => o.value === value);

  const close = () => setPlace(null);

  const show = () => {
    if (disabled || !trigger.current) return;
    const at = options.findIndex((o) => o.value === value && !o.disabled);
    setActive(at >= 0 ? at : options.findIndex((o) => !o.disabled));
    setPlace(placeFor(trigger.current.getBoundingClientRect()));
  };

  const pick = (option: SelectOption | undefined) => {
    if (!option || option.disabled) return;
    close();
    if (option.value !== value) onChange(option.value);
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!trigger.current?.contains(target) && !list.current?.contains(target)) close();
    };
    // Placed once on open: what would leave it behind closes it.
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", outside);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const step = (from: number, by: 1 | -1) => {
    for (let i = from + by; i >= 0 && i < options.length; i += by) {
      if (!options[i].disabled) return setActive(i);
    }
  };

  /** Goes to the next option that starts with what is being typed. */
  const search = (key: string, now: number) => {
    const text = (now - typed.current.at < TYPING_MS ? typed.current.text : "") + key.toLowerCase();
    typed.current = { text, at: now };
    const found = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(text));
    if (found >= 0) setActive(found);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Tab") {
      close();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      // Closes the list, not the dialog the field is in.
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" || e.key === " ") pick(options[active]);
    else if (e.key === "ArrowDown") step(active, 1);
    else if (e.key === "ArrowUp") step(active, -1);
    else if (e.key === "Home") step(-1, 1);
    else if (e.key === "End") step(options.length, -1);
    else if (e.key.length === 1) search(e.key, e.timeStamp);
    else return;
    e.preventDefault();
  };

  return (
    <FieldFrame id={fieldId} label={label} help={help} tone={tone}>
      <div className={styles.control}>
        <button
          ref={trigger}
          id={fieldId}
          type="button"
          role="combobox"
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={tone === "invalid" || undefined}
          aria-describedby={help ? `${fieldId}-help` : undefined}
          disabled={disabled}
          className={inputClasses(tone, [styles.select, open && styles.selectOpen, className])}
          onClick={() => (open ? close() : show())}
          onKeyDown={onKeyDown}
        >
          <span className={styles.selectValue}>{chosen?.label}</span>
          <Icon icon={ChevronDownIcon} size="md" className={styles.chevron} />
        </button>
      </div>
      {place &&
        createPortal(
          <div
            ref={list}
            id={listId}
            role="listbox"
            aria-label={ariaLabel ?? (typeof label === "string" ? label : undefined)}
            className={styles.listbox}
            style={place}
            // The field keeps the focus.
            onMouseDown={(e) => e.preventDefault()}
          >
            {options.map((o, i) => (
              <div
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                className={[
                  styles.option,
                  o.value === value && styles.optionSelected,
                  i === active && styles.optionActive,
                  o.disabled && styles.optionDisabled,
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => pick(o)}
                onMouseMove={() => !o.disabled && i !== active && setActive(i)}
              >
                <span className={styles.selectValue}>{o.label}</span>
                {o.value === value && <Icon icon={CheckIcon} size="sm" />}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </FieldFrame>
  );
};

export default Select;
