import React from "react";
import { SearchIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Field.module.css";

export type SearchFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "aria-label"> & {
  /** Names the search for screen readers; also its placeholder unless one is given. */
  label: string;
};

/** A pill search over a list, the loupe inside it: Receive's addresses, History's transfers. */
const SearchField = ({ label, placeholder, className, ...rest }: SearchFieldProps) => (
  <div className={[styles.search, className ?? ""].filter(Boolean).join(" ")}>
    <Icon icon={SearchIcon} size="sm" className={styles.searchIcon} />
    <input
      {...rest}
      type="search"
      aria-label={label}
      placeholder={placeholder ?? label}
      className={styles.searchInput}
    />
  </div>
);

export default SearchField;
