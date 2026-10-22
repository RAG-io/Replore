import { neon } from "@neondatabase/serverless";
import { drizzle, NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

const dbUrl = process.env.DATABASE_URL;

if (!dbUrl) {
  throw new Error("DATABASE_CONFIG_ERROR: DATABASE_URL must be configured in environment.");
}

const sql = neon(dbUrl);

export const db: NeonHttpDatabase<typeof schema> = drizzle(sql, { schema });
export type Database = typeof db;
