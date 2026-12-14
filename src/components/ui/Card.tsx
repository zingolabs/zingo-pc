import React from "react";
import styles from "./Surface.module.css";

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

type BoxProps<T extends keyof JSX.IntrinsicElements> = React.ComponentPropsWithoutRef<T> & { as?: T };

/** A panel on `bg-surface`: dashboard blocks, settings sections, the body of a view. */
export const Card = ({ as, className, ...rest }: BoxProps<"section" | "div" | "article">) => {
  const Tag = as ?? "section";
  return <Tag {...rest} className={join(styles.card, className)} />;
};

/** A block inside a card on `bg-canvas`: detail rows, a memo, an amount. */
export const Inset = ({ className, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
  <div {...rest} className={join(styles.inset, className)} />
);
