// AES-256-GCM 대칭 암호화. OAuth 토큰처럼 서버가 다시 복호화해 써야 하는
// 시크릿을 DB에 저장하기 전에 암호화한다 (CLAUDE.md §개인정보·시크릿 — 평문
// 저장 금지). 단방향 해시가 아닌 가역 암호인 이유: provider API 재호출 시
// access/refresh token 원문이 필요하기 때문.
//
// 키: 환경변수 SOCIAL_TOKEN_ENC_KEY 에 base64-encoded 32바이트(256비트). 생성:
//   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
// 키가 없으면 import 시점이 아니라 암·복호화 호출 시점에만 throw 한다 — 데모
// 단계(OAuth 비활성)에선 이 모듈이 아예 호출되지 않으므로 부팅을 막지 않는다.

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // GCM 권장 nonce 길이
const KEY_BYTES = 32;
const AUTH_TAG_BYTES = 16; // GCM 기본(최대) 태그 길이

function getKey(): Buffer {
  const raw = process.env.SOCIAL_TOKEN_ENC_KEY ?? '';
  if (!raw) {
    throw new Error('SOCIAL_TOKEN_ENC_KEY 환경변수가 설정되지 않았습니다.');
  }
  const key = Buffer.from(raw, 'base64');
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `SOCIAL_TOKEN_ENC_KEY는 base64 인코딩된 ${KEY_BYTES}바이트여야 합니다 (현재 ${key.length}바이트).`,
    );
  }
  return key;
}

// 평문 → "ivB64:tagB64:ciphertextB64". 각 호출마다 새 IV를 쓰므로 같은 입력도
// 매번 다른 출력이 된다.
export function encryptSecret(plaintext: string): string {
  const key = getKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

// encryptSecret 출력 → 평문. 포맷이 깨졌거나 tag 검증 실패(변조) 시 throw.
export function decryptSecret(payload: string): string {
  const key = getKey();
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('암호문 포맷이 올바르지 않습니다.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  // GCM은 짧은 태그도 받아들인다 — 길이를 고정하지 않으면 잘린 태그(최소 4바이트)로
  // 위조 난이도가 크게 떨어진다. encryptSecret은 항상 16바이트 태그·12바이트 IV를 쓴다.
  if (iv.length !== IV_BYTES || tag.length !== AUTH_TAG_BYTES) {
    throw new Error('암호문 포맷이 올바르지 않습니다.');
  }
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return plaintext.toString('utf8');
}
