import React, { useId } from "react";
import { ChevronDownIcon } from "lucide-react";
import Icon from "./Icon";
import { FieldFrame, FieldTone, inputClasses } from "./TextField";
import styles from "./Field.module.css";

export type SelectOption = { value: string; label: string; disabled?: boolean };

export type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  options: readonly SelectOption[];
  label?: React.ReactNode;
  help?: React.ReactNode;
  tone?: FieldTone;
};

/** The system's own select, drawn as a field. */
const Select = ({ options, label, help, tone = "neutral", id, className, ...rest }: SelectProps) => {
  const ownId = useId();
  const fieldId = id ?? ownId;
  return (
    <FieldFrame id={fieldId} label={label} help={help} tone={tone}>
      <div className={styles.control}>
        <select
          {...rest}
          id={fieldId}
          aria-invalid={tone === "invalid" || undefined}
          aria-describedby={help ? `${fieldId}-help` : undefined}
          className={inputClasses(tone, [className])}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon icon={ChevronDownIcon} size="md" className={styles.chevron} />
      </div>
    </FieldFrame>
  );
};

export default Select;
