export type Role = 'influencer' | 'admin' | 'brand';

export const ROLE_LABEL: Record<Role, string> = {
  influencer: '인플루언서',
  admin: '관리자',
  brand: '입점사',
};
