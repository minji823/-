// Demo build: reservation managers used to be picked from the members of an
// operations group in Lark (messenger). That integration is removed. The
// candidates are a fixed, fictional operations team so the admin
// "reservation managers" screen still works end to end.

export interface LarkChatMember {
  name: string;
  openId: string;
}

const DEMO_TEAM: LarkChatMember[] = [
  { name: '김운영', openId: 'demo_manager_01' },
  { name: '이예약', openId: 'demo_manager_02' },
  { name: '박현지', openId: 'demo_manager_03' },
  { name: '최매니저', openId: 'demo_manager_04' },
];

export function isLarkAppConfigured(): boolean {
  return true;
}

export async function listLarkChatMembers(_chatId: string): Promise<LarkChatMember[]> {
  return DEMO_TEAM;
}
