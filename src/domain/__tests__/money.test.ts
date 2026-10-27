import { divRound, formatRate, parseAmount, parseRateBp, parseUserAmount, toInputString, vatFromGross, vatFromNet } from '../money';

describe('money', () => {
  test('parseAmount handles common printed formats', () => {
    expect(parseAmount('12.50')).toBe(1250);
    expect(parseAmount('12,50')).toBe(1250);
    expect(parseAmount('€4.99')).toBe(499);
    expect(parseAmount('1,234.56')).toBe(123456);
    expect(parseAmount('1.234,56')).toBe(123456);
    expect(parseAmount('-3.00')).toBe(-300);
    expect(parseAmount('3.00-')).toBe(-300);
    expect(parseAmount('(2.00)')).toBe(-200);
    expect(parseAmount('12.5')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });

  test('parseUserAmount is tolerant of typed input', () => {
    expect(parseUserAmount('12')).toBe(1200);
    expect(parseUserAmount('12.5')).toBe(1250);
    expect(parseUserAmount('0,99')).toBe(99);
    expect(parseUserAmount('')).toBeNull();
    expect(parseUserAmount('1.2.3')).toBeNull();
  });

  test('round-half-away-from-zero integer division', () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(4, 3)).toBe(1);
  });

  test('VAT from gross and net uses correct rounding', () => {
    expect(vatFromGross(1230, 2300)).toBe(230);
    expect(vatFromGross(1000, 2300)).toBe(187); // 186.99
    expect(vatFromGross(240, 1350)).toBe(29); // 28.54
    expect(vatFromGross(1184, 2300)).toBe(221); // 221.4
    expect(vatFromGross(500, 0)).toBe(0);
    expect(vatFromNet(1000, 2300)).toBe(230);
    expect(vatFromNet(211, 1350)).toBe(28); // 28.485 -> 28
    expect(vatFromNet(-1000, 2300)).toBe(-230);
  });

  test('rates', () => {
    expect(parseRateBp('13.5%')).toBe(1350);
    expect(parseRateBp('13,5 %')).toBe(1350);
    expect(parseRateBp('23.00%')).toBe(2300);
    expect(parseRateBp('4.8%')).toBe(480);
    expect(formatRate(1350)).toBe('13.5%');
    expect(formatRate(2300)).toBe('23%');
  });

  test('toInputString', () => {
    expect(toInputString(1205)).toBe('12.05');
    expect(toInputString(-5)).toBe('-0.05');
    expect(toInputString(null)).toBe('');
  });
});
