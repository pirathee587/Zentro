/** ids to put in aria-describedby for a Field's control. */
export const describedBy = (id: string, error?: unknown, hint?: unknown) =>
  error ? `${id}-error` : hint != null ? `${id}-hint` : undefined;
