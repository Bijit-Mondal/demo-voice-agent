import { defineWebSocketHandler } from "nitro/h3";
import type { WebSocketPeer } from "nitro/h3";
import type { WebSocket } from "ws";
import { gladia } from "@ai-sdk/gladia";
import { lmnt } from '@ai-sdk/lmnt';
import { tool } from "ai";
import { z } from "zod";
import { VoiceAgent } from "voice-agent-ai-sdk";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";


export const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY || "",
});

const timeTool = tool({
  description: "Get the current time",
  inputSchema: z.object({}),
  execute: async () => ({
    time: new Date().toLocaleTimeString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }),
});

const agents = new Map<string, VoiceAgent>();

function createAgent() {
  const agent = new VoiceAgent({
    model: openrouter("z-ai/glm-5"),
    tools: {
      getTime: timeTool,
    },
    instructions:
      "You are a helpful assistant. You can use the tools provided to help you. Keep responses concise and to the point. add emotions like [sarcastic] [laughing] as required for communication",
    outputFormat: "mp3",
    speechModel: lmnt.speech('aurora'),
    voice: 'ava',
    transcriptionModel: gladia.transcription(),
  });

  return agent;
}

function cleanupAgent(peerId: string) {
  const agent = agents.get(peerId);
  if (!agent) {
    return;
  }
  agent.destroy();
  agents.delete(peerId);
}

export default defineWebSocketHandler({
  open(peer: WebSocketPeer) {
    const agent = createAgent();
    agents.set(peer.id, agent);
    agent.handleSocket(peer.websocket as WebSocket);
  },
  close(peer: WebSocketPeer) {
    cleanupAgent(peer.id);
  },
  error(peer: WebSocketPeer) {
    cleanupAgent(peer.id);
  },
});
