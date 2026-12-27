import { encode } from "uqr";

/** Drawn here: the secret that it holds must not go to a third party. */
export function QrCode({ label, value }: { label: string; value: string }) {
  const { data, size } = encode(value, { border: 2 });
  const path = data
    .flatMap((row, y) =>
      row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : "")),
    )
    .join("");

  return (
    <svg
      aria-label={label}
      className="size-52 rounded-xl border border-[var(--color-border)] bg-white"
      role="img"
      shapeRendering="crispEdges"
      viewBox={`0 0 ${size} ${size}`}
    >
      <path d={path} fill="black" />
    </svg>
  );
}
