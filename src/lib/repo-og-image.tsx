import { ImageResponse } from "next/og";
import { env } from "@/core/config/env";

export const REPO_OG_SIZE = { width: 1200, height: 630 };
export const REPO_OG_CONTENT_TYPE = "image/png";
export const REPO_OG_ALT = "Public repository analysis on Replore";

const BG = "#0b0b0a";
const TEXT = "#f3f0e8";
const MUTED = "#b9b3a6";
const SUBTLE = "#8a857c";
const PRIMARY = "#ff6a3d";

/**
 * Social card for a repository route. The generated image is cached per URL by
 * the platform, so the expensive rendering only happens on the first request.
 */
export function repoOgImage(owner: string, repo: string): ImageResponse {
  const base = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const host = new URL(base).host;
  const name = `${owner}/${repo}`;
  const fontSize = name.length > 48 ? 40 : name.length > 32 ? 52 : 64;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BG,
          color: TEXT,
          padding: "64px 72px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              display: "flex",
              width: 44,
              height: 44,
              borderRadius: 12,
              background: PRIMARY,
            }}
          />
          <div
            style={{
              display: "flex",
              fontSize: 30,
              fontWeight: 600,
              letterSpacing: "-0.02em",
            }}
          >
            Replore
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div
            style={{
              display: "flex",
              fontSize: 24,
              color: PRIMARY,
              letterSpacing: "0.08em",
            }}
          >
            REPOSITORY ANALYSIS
          </div>
          <div
            style={{
              display: "flex",
              fontSize,
              fontWeight: 700,
              lineHeight: 1.05,
              letterSpacing: "-0.04em",
              maxWidth: 1000,
            }}
          >
            {name}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 28,
              color: MUTED,
              lineHeight: 1.35,
              maxWidth: 980,
            }}
          >
            Structure, languages, source-checked answers and dependency diagrams for a public
            GitHub repository.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(243, 240, 232, 0.16)",
            paddingTop: 24,
            fontSize: 22,
            color: SUBTLE,
          }}
        >
          <div style={{ display: "flex" }}>{host}</div>
          <div style={{ display: "flex" }}>Source-checked code intelligence</div>
        </div>
      </div>
    ),
    REPO_OG_SIZE
  );
}
