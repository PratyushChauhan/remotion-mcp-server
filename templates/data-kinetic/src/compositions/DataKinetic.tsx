import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import React, { useMemo } from "react";

interface Metric {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
}

interface DataKineticProps {
  title?: string;
  metrics?: Metric[];
  backgroundColor?: string;
  primaryColor?: string;
  secondaryColor?: string;
}

const formatNumber = (num: number): string => {
  if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
  if (num >= 1000) return (num / 1000).toFixed(1) + "K";
  return num.toString();
};

export const DataKinetic: React.FC<DataKineticProps> = ({
  title = "Key Metrics",
  metrics = [],
  backgroundColor = "#0a0a0a",
  primaryColor = "#00f2fe",
  secondaryColor = "#ff6b6b",
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleProgress = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 100 },
  });

  const titleY = interpolate(titleProgress, [0, 1], [40, 0]);
  const titleOpacity = interpolate(frame, [0, 15], [0, 1]);

  const gridOpacity = interpolate(frame, [20, 40], [0, 1]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#ffffff",
      }}
    >
      {/* Title */}
      <div
        style={{
          fontSize: 48,
          fontWeight: 700,
          marginBottom: 60,
          textAlign: "center",
          opacity: titleOpacity,
          transform: `translateY(${titleY}px)`,
          color: "#ffffff",
        }}
      >
        {title}
      </div>

      {/* Metrics Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${Math.min(metrics.length, 3)}, 1fr)`,
          gap: 48,
          maxWidth: 1400,
          width: "100%",
          padding: "0 80px",
          opacity: gridOpacity,
        }}
      >
        {metrics.map((metric, index) => (
          <MetricCard
            key={index}
            metric={metric}
            frame={frame}
            fps={fps}
            index={index}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
          />
        ))}
      </div>
    </AbsoluteFill>
  );
};

const MetricCard: React.FC<{
  metric: Metric;
  frame: number;
  fps: number;
  index: number;
  primaryColor: string;
  secondaryColor: string;
}> = ({ metric, frame, fps, index, primaryColor, secondaryColor }) => {
  const delay = 30 + index * 20;

  const cardProgress = spring({
    frame: frame - delay,
    fps,
    config: { damping: 14, stiffness: 80 },
  });

  const cardY = interpolate(cardProgress, [0, 1], [60, 0]);
  const cardOpacity = interpolate(frame - delay, [0, 15], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const countStart = delay + 20;
  const countDuration = 60;
  const countProgress = interpolate(
    frame - countStart,
    [0, countDuration],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const displayValue = useMemo(() => {
    const eased = interpolate(countProgress, [0, 1], [0, 1], {
      easing: (t) => 1 - Math.pow(1 - t, 3),
    });
    return metric.value * eased;
  }, [countProgress, metric.value]);

  return (
    <div
      style={{
        background: "rgba(255,255,255,0.03)",
        borderRadius: 16,
        padding: "40px 32px",
        textAlign: "center",
        border: `1px solid rgba(255,255,255,0.06)`,
        opacity: cardOpacity,
        transform: `translateY(${cardY}px)`,
      }}
    >
      <div
        style={{
          fontSize: 14,
          fontWeight: 500,
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          color: "#888888",
          marginBottom: 16,
        }}
      >
        {metric.label}
      </div>

      <div
        style={{
          fontSize: 64,
          fontWeight: 800,
          color: primaryColor,
          lineHeight: 1,
          marginBottom: 8,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {metric.prefix || ""}
        {formatNumber(displayValue)}
        <span style={{ color: secondaryColor }}>{metric.suffix || ""}</span>
      </div>

      {/* Progress bar */}
      <div
        style={{
          width: "100%",
          height: 4,
          background: "rgba(255,255,255,0.06)",
          borderRadius: 2,
          marginTop: 20,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${countProgress * 100}%`,
            height: "100%",
            background: primaryColor,
            borderRadius: 2,
            transition: "none",
          }}
        />
      </div>
    </div>
  );
};
