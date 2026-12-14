// Demo build: operational alerts used to go to a Lark (messenger) group through
// an incoming webhook. That integration is removed. The functions keep their
// signatures so call sites stay unchanged, and they never leave the server.

export type LarkSendResult = { ok: true } | { ok: false; error: string };

export async function postLarkCard(_input: {
  webhookUrl: string | undefined;
  secret: string | undefined;
  urlEnvName: string;
  card: Record<string, unknown>;
}): Promise<LarkSendResult> {
  return { ok: true };
}

export async function sendLarkNotice(_input: {
  title: string;
  body: string;
  template?: 'blue' | 'orange' | 'red';
}): Promise<LarkSendResult> {
  return { ok: true };
}
