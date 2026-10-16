import { z } from "zod";

export const BlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("overview"),
    data: z.object({
      summary: z.string(),
      stars: z.number(),
      forks: z.number(),
      language: z.string().nullable(),
      defaultBranch: z.string(),
      keyAreas: z.array(z.object({ path: z.string(), description: z.string() })),
      explore: z.array(z.string()),
    }),
  }),
  z.object({
    type: z.literal("issues_list"),
    data: z.object({
      issues: z.array(
        z.object({
          number: z.number(),
          title: z.string(),
          score: z.number(),
          labels: z.array(z.string()),
        })
      ),
    }),
  }),
  z.object({
    type: z.literal("findings"),
    data: z.object({
      summary: z.string(),
      count: z.number(),
    }),
  }),
]);

export type Block = z.infer<typeof BlockSchema>;

export type ChatEvent =
  | {
      type: "status";
      stage: "indexing" | "selecting" | "reading" | "writing" | "verifying";
      detail?: string;
      progress?: { done: number; total: number };
    }
  | {
      type: "files";
      files: { path: string; lines: number }[];
      mode: "lite" | "deep";
    }
  | {
      type: "delta";
      text: string;
    }
  | {
      type: "block";
      block: Block;
    }
  | {
      type: "citations";
      items: {
        path: string;
        start: number;
        end: number;
        valid: boolean;
        permalink: string;
      }[];
    }
  | {
      type: "meta";
      messageId: string;
      conversationId?: string;
      cached: boolean;
      provider: string;
      model: string;
      commitSha: string;
    }
  | {
      type: "done";
    }
  | {
      type: "error";
      code: string;
      message: string;
      retryAfterSec?: number;
    };
