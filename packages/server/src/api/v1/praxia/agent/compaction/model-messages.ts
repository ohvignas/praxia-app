export type PlainRoleMessage = { role: string; content: string };

export type CompactedDialogue = {
  systemBlocks: string[];
  dialogue: PlainRoleMessage[];
};

/**
 * Split compacted plain messages into system blocks vs user/assistant dialogue.
 * A `tool` turn is concatenated (`\n`) onto the previous assistant so the
 * result stays valid as `ModelMessage[]` (no standalone `tool` role).
 *
 * If a tool message has no preceding assistant (not covered by current tests),
 * keep the payload as an assistant turn rather than dropping it or emitting
 * an invalid `tool` role.
 */
export function compactedPlainToDialogue(
  messages: ReadonlyArray<PlainRoleMessage>,
): CompactedDialogue {
  const systemBlocks: string[] = [];
  const dialogue: PlainRoleMessage[] = [];

  for (const message of messages) {
    if (message.role === "system") {
      systemBlocks.push(message.content);
      continue;
    }

    if (message.role === "tool") {
      const previous = dialogue[dialogue.length - 1];
      if (previous && previous.role === "assistant") {
        previous.content = `${previous.content}\n${message.content}`;
      } else {
        dialogue.push({ role: "assistant", content: message.content });
      }
      continue;
    }

    dialogue.push({ role: message.role, content: message.content });
  }

  return { systemBlocks, dialogue };
}
