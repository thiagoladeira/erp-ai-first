import type { Preview, Risk } from "../actions/types";

export type CopilotEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; title: string; summary: string; link?: string; ok: boolean }
  | {
      type: "proposal";
      id: string;
      action: string;
      title: string;
      risk: Risk;
      input: unknown;
      preview: Preview;
    }
  | { type: "error"; text: string };

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface CopilotRequest {
  messages: ChatTurn[];
  page?: string;
  attachments?: { id: string; name: string; kind: "ofx" | "xml" | "outro" }[];
}

export interface CopilotResponse {
  mode: "claude" | "roteiro";
  model?: string;
  events: CopilotEvent[];
}
