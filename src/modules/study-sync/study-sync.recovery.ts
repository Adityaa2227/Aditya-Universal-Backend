// Recovery codes, the way back in without email. Only a hash is stored.

import crypto from 'crypto';

// 32 symbols with no I, L, O or U, so nothing is easy to misread. 16 of them = 80 bits.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 16;

/** For example "7K3M-9QXA-2FHD-PN8R". */
export const newRecoveryCode = (): string =>
  Array.from({ length: LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)])
    .join('')
    .match(/.{4}/g)!
    .join('-');

/**
 * Ignores case, spaces and dashes, and reads O as 0 and I or L as 1. A plain SHA-256 is
 * enough: the code is random, not something a person chose.
 */
export const hashRecoveryCode = (code: string): string =>
  crypto
    .createHash('sha256')
    .update(code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'))
    .digest('hex');
