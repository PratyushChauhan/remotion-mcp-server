import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import React from "react";

interface IntroProps {
  title?: string;
  subtitle?: string;
  tagline?: string;
  backgroundColor?: string;
  accentColor?: string;
  logoUrl?: string;
}

export const Intro: React.FC<IntroProps> = ({
  title = "Your Title",
  subtitle = "",
  tagline = "",
  backgroundColor = "#0a0a0a",
  accentColor = "#00f2fe",
  logoUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  // Timing markers
  const titleStart = 10;
  const subtitleStart = 40;
  const taglineStart = 70;
  const outroStart = durationInFrames - 30;

  // Title animation
  const titleProgress = spring({
    frame: frame - titleStart,
    fps,
    config: { damping: 12, stiffness: 100 },
  });
  const titleY = interpolate(titleProgress, [0, 1], [60, 0]);
  const titleOpacity = interpolate(frame - titleStart, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Subtitle animation
  const subtitleProgress = spring({
    frame: frame - subtitleStart,
    fps,
    config: { damping: 14, stiffness: 80 },
  });
  const subtitleX = interpolate(subtitleProgress, [0, 1], [-80, 0]);
  const subtitleOpacity = interpolate(frame - subtitleStart, [0, 12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Tagline animation
  const taglineProgress = spring({
    frame: frame - taglineStart,
    fps,
    config: { damping: 10, stiffness: 60 },
  });
  const taglineScale = interpolate(taglineProgress, [0, 1], [0.8, 1]);
  const taglineOpacity = interpolate(frame - taglineStart, [0, 15], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Outro fade
  const outroOpacity = interpolate(
    frame - outroStart,
    [0, 20],
    [1, 0],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );

  // Accent line animation
  const lineWidth = interpolate(
    frame,
    [5, 35],
    [0, 200],
    {
      easing: Easing.out(Easing.exp),
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );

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
        opacity: outroOpacity,
      }}
    >
      {/* Accent line */}
      <div
        style={{
          width: lineWidth,
          height: 3,
          backgroundColor: accentColor,
          marginBottom: 40,
          borderRadius: 2,
        }}
      />

      {/* Logo placeholder */}
      {logoUrl && (
        <img
          src={logoUrl}
          style={{
            width: 80,
            height: 80,
            marginBottom: 30,
            opacity: titleOpacity,
            transform: `translateY(${titleY}px)`,
          }}
          alt="Logo"
        />
      )}

      {/* Title */}
      <div
        style={{
          fontSize: 72,
          fontWeight: 800,
          letterSpacing: "-0.02em",
          textAlign: "center",
          opacity: titleOpacity,
          transform: `translateY(${titleY}px)`,
          textShadow: `0 0 40px ${accentColor}40`,
        }}
      >
        {title}
      </div>

      {/* Subtitle */}
      {subtitle && (
        <div
          style={{
            fontSize: 36,
            fontWeight: 300,
            marginTop: 16,
            textAlign: "center",
            opacity: subtitleOpacity,
            transform: `translateX(${subtitleX}px)`,
            color: "#cccccc",
          }}
        >
          {subtitle}
        </div>
      )}

      {/* Tagline */}
      {tagline && (
        <div
          style={{
            fontSize: 20,
            fontWeight: 500,
            marginTop: 24,
            padding: "8px 24px",
            borderRadius: 100,
            border: `1px solid ${accentColor}60`,
            color: accentColor,
            opacity: taglineOpacity,
            transform: `scale(${taglineScale})`,
          }}
        >
          {tagline}
        </div>
      )}
    </AbsoluteFill>
  );
};
