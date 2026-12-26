import { COMMAND_REFERENCE } from "@cartoon/schema/commands";
import { describeStudio } from "./execute";

/** Copy-paste mode: a prompt you paste into any chat (claude.ai works with a Pro plan, no API needed). */
export function buildPrompt(request: string): string {
  const state = JSON.stringify(describeStudio(), null, 1);
  return `You are the scene assistant of "TS Cartoon Studio", a browser app for making short 3D cartoon videos.
You cannot see the app. Turn my request into a list of editor commands that I will paste back into the app.

# Command language
${COMMAND_REFERENCE}

# Current project (what exists right now)
${state}

# My request
${request.trim() || "(describe what you want here)"}

# How to answer
- Reply with ONE JSON code block and nothing else needed: {"commands":[ ... ]}
- Use only models, clips and morph names that are listed in the project above. If something I asked for does not exist, skip it and put a short note AFTER the code block.
- Give every object you add a clear "name" so later commands can refer to it.
- Keep animation simple: a few keyframes per object, times in seconds inside the scene length.`;
}

export { parseReply } from "./parse";
