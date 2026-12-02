/**
 * The Open Sourcebook mark, as the app draws it (web/src/design/Mark.tsx): a violet rounded tile with a white
 * open book and an amber dot under the spine. Decorative; the link it sits in carries the name.
 */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="var(--osb-primary)" />
      <path d="M7 22V10c3-1.5 6-1.5 9 0 3-1.5 6-1.5 9 0v12c-3-1.5-6-1.5-9 0-3-1.5-6-1.5-9 0z" fill="#FFFFFF" />
      <path d="M16 10v12" strokeWidth="2" stroke="var(--osb-primary)" />
      <circle cx="16" cy="26" r="2" fill="var(--osb-dot)" />
    </svg>
  );
}
