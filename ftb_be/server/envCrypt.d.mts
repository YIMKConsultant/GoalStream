// Types for envCrypt.mjs (plain JavaScript so the backup scripts can use it).
export const PLAIN_FILE: string;
export const SEALED_FILE: string;
export function findKey(env?: NodeJS.ProcessEnv): { key: Buffer; source: string } | null;
export function newKeyText(): string;
export function seal(plain: string, key: Buffer): string;
export function open(sealed: string, key: Buffer): string;
export function tooOpen(file: string): boolean;
export function readSettings(root: string, env?: NodeJS.ProcessEnv): { values: Record<string, string>; source: string | null; warnings: string[] };
export function apply(values: Record<string, string>, env?: NodeJS.ProcessEnv): void;
