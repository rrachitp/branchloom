import { customAlphabet } from 'nanoid';

// URL/file-name safe, no look-alike characters. 12 chars ~ 1e21 combinations.
const make = customAlphabet('23456789abcdefghjkmnpqrstuvwxyz', 12);

export function newId(prefix = ''): string {
  return prefix + make();
}

export function nowIso(): string {
  return new Date().toISOString();
}
