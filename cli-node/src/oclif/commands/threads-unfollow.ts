import { Command, Flags } from "@oclif/core";
import { resolveCliAuth } from "../auth.js";
import { unfollowConversation } from "../conversation-follow.js";
import { sharedMailScope } from "../shared-mail-receiver.js";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default class ThreadsUnfollowCommand extends Command {
  static summary = "Release the session that follows one thread";
  static description =
    "A connected agent's session follows a one-to-one thread once it replies in it: the thread's mail wakes only that session, and a reply from any other session is refused before sending. The follow is stored locally beside this machine's CLI config and survives the session, so a session that restarted under a new ID cannot reply in a thread its earlier session followed. This removes the follow for the selected profile's address, whichever session holds it, and prints the follow it removed. The next reply in the thread, from any session, follows it again. Nothing changes on the server.";
  static examples = [
    "PRIMITIVE_AGENT_PROFILE=work <%= config.bin %> threads unfollow --id <thread-id>",
  ];
  static flags = {
    id: Flags.string({
      required: true,
      description: "Thread ID (the thread_id of any email in the conversation)",
    }),
    json: Flags.boolean({ description: "Print JSON (already the default)" }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(ThreadsUnfollowCommand);
    if (!UUID.test(flags.id)) this.error("--id must be a thread UUID.");
    const threadId = flags.id.toLowerCase();
    const auth = resolveCliAuth({ configDir: this.config.configDir });
    if (!auth.connectedAgent)
      this.error(
        "Thread follows belong to a connected agent profile. Set PRIMITIVE_AGENT_PROFILE to the profile whose thread should be released.",
      );
    const removed = await unfollowConversation(
      {
        configDir: this.config.configDir,
        scope: sharedMailScope(auth.apiKey, auth.apiBaseUrl),
        recipient: auth.connectedAgent.agentAddress,
      },
      threadId,
    );
    this.log(
      JSON.stringify(
        {
          thread_id: threadId,
          removed: removed !== null,
          followed_by: removed
            ? { session: removed.sessionKey, peer: removed.peer }
            : null,
        },
        null,
        2,
      ),
    );
  }
}
