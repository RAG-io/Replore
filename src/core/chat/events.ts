import { z } from "zod";

/**
 * Request schema for chat pipeline requests.
 * Enforces: message <= 4000 chars, pinnedFiles <= 5, history <= 6 messages (<= 6000 chars combined).
 */
export const ChatRequestSchema = z
  .object({
    owner: z.string().min(1),
    repo: z.string().min(1),
    message: z.string().max(4000).default(""),
    action: z
      .enum(["overview", "explain_file", "start_reading", "how_to_run", "explain_simple"])
      .optional(),
    pinnedFiles: z.array(z.string()).max(5).optional(),
    history: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string(),
        })
      )
      .max(6)
      .optional()
      .refine(
        (items) => !items || items.reduce((acc, i) => acc + i.content.length, 0) <= 6000,
        { message: "Combined chat history exceeds 6,000 characters limit." }
      ),
  })
  .refine((data) => data.action !== undefined || data.message.trim().length > 0, {
    message: "Either a non-empty message or an action must be provided.",
    path: ["message"],
  });

export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/**
 * Structured blocks for rich deterministic or summary payloads.
 */
export const BlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("markdown"),
    data: z.object({
      text: z.string(),
    }),
  }),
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
    type: z.literal("start_reading"),
    data: z.object({
      items: z.array(
        z.object({
          path: z.string(),
          kind: z.string(),
          reason: z.string(),
        })
      ),
    }),
  }),
  z.object({
    type: z.literal("how_to_run"),
    data: z.object({
      sections: z.array(
        z.object({
          title: z.string(),
          items: z.array(
            z.object({
              kind: z.string(),
              command: z.string(),
              description: z.string().optional(),
              source: z.object({ path: z.string() }).optional(),
            })
          ),
        })
      ),
    }),
  }),
]);

export type Block = z.infer<typeof BlockSchema>;

/**
 * Citation item verification record.
 */
export const CitationItemSchema = z.object({
  path: z.string(),
  start: z.number(),
  end: z.number(),
  valid: z.boolean(),
  permalink: z.string(),
});

export type CitationItem = z.infer<typeof CitationItemSchema>;

/**
 * Discriminated union of all streaming events yielded by the chat pipeline.
 */
export const ChatEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("status"),
    stage: z.enum(["indexing", "selecting", "reading", "writing", "verifying"]),
    detail: z.string().optional(),
    progress: z.object({ done: z.number(), total: z.number() }).optional(),
  }),
  z.object({
    type: z.literal("files"),
    files: z.array(z.object({ path: z.string(), lines: z.number() })),
    mode: z.enum(["full", "lite", "deep"]).optional(),
  }),
  z.object({
    type: z.literal("delta"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("block"),
    block: BlockSchema,
  }),
  z.object({
    type: z.literal("citations"),
    items: z.array(CitationItemSchema),
  }),
  z.object({
    type: z.literal("meta"),
    messageId: z.string(),
    cached: z.boolean(),
    provider: z.string(),
    model: z.string(),
    commitSha: z.string(),
    suggestDiagram: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("quota"),
    quota: z.any(),
  }),
  z.object({
    type: z.literal("done"),
  }),
  z.object({
    type: z.literal("error"),
    code: z.string(),
    message: z.string(),
    retryAfterSec: z.number().optional(),
  }),
]);

export type ChatEvent = z.infer<typeof ChatEventSchema>;
