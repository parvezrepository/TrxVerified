import { describe, expect, it } from 'vitest';
import {
  formatMinorUnits,
  normalizePhoneNumber,
  normalizeProvider,
  normalizeTrxId,
  parseAmountToMinorUnits,
  receiverAccountsMatch,
} from './normalize';
import { PaymentProvider } from './enums';

describe('shared normalizers', () => {
  it('normalizes transaction IDs cleanly', () => {
    expect(normalizeTrxId('  bka 9x12\u200Bmno  ')).toBe('BKA9X12MNO');
    expect(normalizeTrxId('   ')).toBeNull();
    expect(normalizeTrxId(null)).toBeNull();
  });

  it('normalizes Bangladeshi phone numbers across formats', () => {
    expect(normalizePhoneNumber('+880 1712-345678')).toBe('01712345678');
    expect(normalizePhoneNumber('8801812345678')).toBe('01812345678');
    expect(normalizePhoneNumber('1912345678')).toBe('01912345678');
    expect(normalizePhoneNumber('01712345678')).toBe('01712345678');
    expect(normalizePhoneNumber('+1 415 555 0100')).toBe('+14155550100');
  });

  it('normalizes payment provider strings', () => {
    expect(normalizeProvider('bKash Personal')).toBe(PaymentProvider.BKASH);
    expect(normalizeProvider('NAGAD')).toBe(PaymentProvider.NAGAD);
    expect(normalizeProvider('DBBL Rocket')).toBe(PaymentProvider.ROCKET);
    expect(normalizeProvider('City Bank EFT')).toBe(PaymentProvider.BANK_TRANSFER);
    expect(normalizeProvider('Some Wallet')).toBe(PaymentProvider.OTHER);
    expect(normalizeProvider('')).toBeNull();
  });

  it('parses monetary values into integer minor units without float drift', () => {
    expect(parseAmountToMinorUnits('500.00')).toBe(50000);
    expect(parseAmountToMinorUnits('৳ 1,250.5')).toBe(125050);
    expect(parseAmountToMinorUnits(19.99)).toBe(1999);
    expect(parseAmountToMinorUnits('BDT 0.01')).toBe(1);
    expect(parseAmountToMinorUnits('-50')).toBeNull();
    expect(parseAmountToMinorUnits('12.345')).toBeNull();
    expect(parseAmountToMinorUnits('abc')).toBeNull();
  });

  it('formats minor units accurately', () => {
    expect(formatMinorUnits(50050)).toBe('500.50');
    expect(formatMinorUnits(0)).toBe('0.00');
    expect(formatMinorUnits(-125)).toBe('-1.25');
  });

  it('matches claimed receiver account against masked suffix', () => {
    expect(receiverAccountsMatch('01812345678', '****5678')).toBe(true);
    expect(receiverAccountsMatch('01812345678', '01812345678')).toBe(true);
    expect(receiverAccountsMatch('01812345679', '****5678')).toBe(false);
  });
});
