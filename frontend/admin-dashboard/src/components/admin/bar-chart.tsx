"use client";

import { useEffect, useRef, useState } from "react";

export type BarSeries = {
  color: string;
  label: string;
  values: number[];
};

type BarChartProps = {
  /** Short, under the bars. */
  categories: string[];
  formatAxis: (value: number) => string;
  formatValue: (value: number) => string;
  /** What the chart shows, for a screen reader. The values are in a table. */
  label: string;
  series: BarSeries[];
};

const HEIGHT = 260;
const MARGIN = { top: 12, right: 4, bottom: 28, left: 52 };
const GAP = 2;
const MAX_BAR = 24;
const RADIUS = 4;

/**
 * Vertical bars around one axis. Each category shows its values when the
 * pointer or the arrow keys reach it.
 */
export function BarChart({
  categories,
  formatAxis,
  formatValue,
  label,
  series,
}: BarChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  const ticks = ticksOf(series.flatMap(({ values }) => values));
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 0);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const y = (value: number) =>
    MARGIN.top + ((max - value) / (max - min)) * plotHeight;
  const step = plotWidth / categories.length;
  const bar = Math.max(
    Math.min((step * 0.7) / series.length - GAP, MAX_BAR),
    1,
  );
  const groupWidth = series.length * bar + (series.length - 1) * GAP;
  const centerOf = (index: number) => MARGIN.left + (index + 0.5) * step;
  // As many labels as they have room for.
  const every = Math.max(Math.ceil(64 / Math.max(step, 1)), 1);

  return (
    <div>
      {series.length > 1 ? (
        <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
          {series.map((each) => (
            <li className="flex items-center gap-2" key={each.label}>
              <span
                aria-hidden="true"
                className="size-3 rounded-[3px]"
                style={{ backgroundColor: each.color }}
              />
              {each.label}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative" ref={containerRef} style={{ height: HEIGHT }}>
        {width > 0 ? (
          <svg
            aria-label={label}
            className="block rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
            height={HEIGHT}
            onBlur={() => setActive(null)}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible")) {
                setActive(categories.length - 1);
              }
            }}
            onKeyDown={(event) => {
              const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];

              if (move) {
                event.preventDefault();
                setActive((current) =>
                  Math.min(
                    Math.max((current ?? 0) + move, 0),
                    categories.length - 1,
                  ),
                );
              }
            }}
            onPointerLeave={() => setActive(null)}
            role="img"
            tabIndex={0}
            width={width}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  stroke={tick === 0 ? "#c2c2c2" : "#e7e7e7"}
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text
                  className="fill-slate-600 text-[11px] tabular-nums"
                  dominantBaseline="middle"
                  textAnchor="end"
                  x={MARGIN.left - 8}
                  y={y(tick)}
                >
                  {formatAxis(tick)}
                </text>
              </g>
            ))}

            {categories.map((category, index) => (
              <g key={category}>
                {active === index ? (
                  <rect
                    fill="#0f172a"
                    fillOpacity={0.05}
                    height={plotHeight}
                    width={step}
                    x={MARGIN.left + index * step}
                    y={MARGIN.top}
                  />
                ) : null}
                {series.map(({ color, label: name, values }, position) => (
                  <path
                    d={barPath(
                      centerOf(index) - groupWidth / 2 + position * (bar + GAP),
                      bar,
                      y(0),
                      y(values[index]),
                    )}
                    fill={color}
                    key={name}
                  />
                ))}
                {index % every === 0 ? (
                  <text
                    className="fill-slate-600 text-[11px]"
                    textAnchor="middle"
                    x={centerOf(index)}
                    y={HEIGHT - 8}
                  >
                    {category}
                  </text>
                ) : null}
                <rect
                  fill="transparent"
                  height={plotHeight}
                  onPointerEnter={() => setActive(index)}
                  width={step}
                  x={MARGIN.left + index * step}
                  y={MARGIN.top}
                />
              </g>
            ))}
          </svg>
        ) : null}

        {active !== null ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-2 z-10 w-max max-w-56 rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm shadow-lg"
            // On the side that has room.
            style={
              centerOf(active) < width / 2
                ? { left: centerOf(active) + step / 2 + 4 }
                : { right: width - centerOf(active) + step / 2 + 4 }
            }
          >
            <p className="text-xs text-slate-600">{categories[active]}</p>
            {series.map((each) => (
              <p className="mt-1 flex items-center gap-2" key={each.label}>
                <span
                  className="h-0.5 w-3"
                  style={{ backgroundColor: each.color }}
                />
                <span className="font-semibold text-slate-950">
                  {formatValue(each.values[active])}
                </span>
                <span className="text-xs text-slate-600">{each.label}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Round values from the lowest to the highest, with zero among them. */
function ticksOf(values: number[]): number[] {
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const rough = (max - min || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((each) => each * power >= rough)! * power;
  const first = Math.floor(min / step);
  // Always something above the baseline, even with zeros only.
  const last = Math.max(Math.ceil(max / step), first + 1);

  return Array.from(
    { length: last - first + 1 },
    (_, index) => (first + index) * step,
  );
}

/** Square on the baseline, round at the other end. */
function barPath(x: number, width: number, base: number, end: number): string {
  const radius = Math.min(RADIUS, width / 2, Math.abs(end - base));
  const towardBase = end < base ? radius : -radius;

  return `M${x},${base}V${end + towardBase}Q${x},${end} ${x + radius},${end}H${
    x + width - radius
  }Q${x + width},${end} ${x + width},${end + towardBase}V${base}Z`;
}
