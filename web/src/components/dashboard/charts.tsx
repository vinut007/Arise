"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Slice, TrendPoint } from "@/lib/app-api";
import { monthLabel } from "@/lib/app-api";

const PALETTE = [
  "#6366f1",
  "#8b5cf6",
  "#06b6d4",
  "#f59e0b",
  "#10b981",
  "#f43f5e",
  "#a855f7",
  "#3b82f6",
];

const tooltipStyle: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--line)",
  borderRadius: "0.75rem",
  fontSize: "12px",
  color: "var(--ink)",
  boxShadow: "0 12px 30px -12px rgb(15 23 42 / 0.25)",
};

export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <div className="h-[230px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" stopOpacity={0.32} />
              <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
          <XAxis
            dataKey="month"
            tickFormatter={monthLabel}
            tick={{ fontSize: 11, fill: "var(--ink-muted)" }}
            axisLine={false}
            tickLine={false}
            dy={6}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fontSize: 11, fill: "var(--ink-muted)" }}
            axisLine={false}
            tickLine={false}
            width={44}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(label) => monthLabel(String(label))}
            formatter={(value) => [`${value} members`, "Joined"]}
          />
          <Area
            type="monotone"
            dataKey="members"
            stroke="#6366f1"
            strokeWidth={2.4}
            fill="url(#trendFill)"
            activeDot={{ r: 4, strokeWidth: 0 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DistributionChart({ data }: { data: Slice[] }) {
  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (data.length === 0) {
    return (
      <div className="grid h-[230px] place-items-center text-sm text-muted">
        No student data yet
      </div>
    );
  }

  return (
    <div className="flex h-[230px] items-center gap-2">
      <div className="relative h-full w-[55%]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={3}
              strokeWidth={0}
            >
              {data.map((entry, i) => (
                <Cell key={entry.label} fill={PALETTE[i % PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name) => [`${value} students`, String(name)]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center">
            <p className="font-display text-2xl font-extrabold text-ink">{total}</p>
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-muted">
              students
            </p>
          </div>
        </div>
      </div>
      <ul className="w-[45%] space-y-2 overflow-hidden">
        {data.slice(0, 6).map((d, i) => (
          <li key={d.label} className="flex items-center gap-2 text-xs">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: PALETTE[i % PALETTE.length] }}
            />
            <span className="min-w-0 flex-1 truncate font-medium text-muted">
              {d.label}
            </span>
            <span className="font-display font-bold text-ink">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
