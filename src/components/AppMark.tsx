/** The Ordi mark: three stacked bars, one per category. Original artwork for this project. */
export function AppMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="app-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#151515" />
      <rect x="14" y="16" width="36" height="8" rx="4" fill="#338ced" />
      <rect x="14" y="28" width="26" height="8" rx="4" fill="#e76624" />
      <rect x="14" y="40" width="18" height="8" rx="4" fill="#00a888" />
    </svg>
  );
}
