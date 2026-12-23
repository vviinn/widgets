import type { Sorting } from "../../interfaces";

/** The API sorts ascending when no order is given, so a missing order is `asc`. */
export const isSameSorting = (a: Sorting | null, b: Sorting | null) => {
  if (!a || !b) return !a && !b;
  return (
    a.attribute === b.attribute && (a.order ?? "asc") === (b.order ?? "asc")
  );
};
