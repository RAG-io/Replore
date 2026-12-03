import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "drizzle-kit";

// Read .env.local manually if environment variables are not already set.
function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf-8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}

loadEnv();

const directUrl = process.env.DATABASE_URL_UNPOOLED?.trim();
const pooledUrl = process.env.DATABASE_URL?.trim();

if (!directUrl) {
  throw new Error(
    "DATABASE_URL_UNPOOLED must be set to the direct (unpooled) connection string before running migrations."
  );
}

if (pooledUrl && directUrl === pooledUrl) {
  throw new Error(
    "DATABASE_URL_UNPOOLED must differ from DATABASE_URL. Migrations need the direct connection, not the pooled one."
  );
}

try {
  const host = new URL(directUrl).hostname;
  if (host.includes("-pooler")) {
    throw new Error(
      "DATABASE_URL_UNPOOLED points at a pooled host. Use the direct (unpooled) Neon connection string."
    );
  }
} catch (error: unknown) {
  if (error instanceof Error && error.message.startsWith("DATABASE_URL_UNPOOLED")) {
    throw error;
  }
  throw new Error("DATABASE_URL_UNPOOLED must be a valid postgres URL.");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/core/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: directUrl,
  },
});
