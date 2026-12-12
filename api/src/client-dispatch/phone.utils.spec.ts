import { BadRequestException } from '@nestjs/common';
import { normalisePhone, whatsappUrl } from './phone.utils';

describe('phone utilities', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['0091-9876543210', '+919876543210'],
  ])('normalises %s', (input, expected) =>
    expect(normalisePhone(input)).toBe(expected),
  );
  it('rejects invalid numbers', () =>
    expect(() => normalisePhone('123')).toThrow(BadRequestException));
  it('encodes the WhatsApp message', () =>
    expect(whatsappUrl('+919876543210', 'Hello & link')).toContain(
      'Hello%20%26%20link',
    ));
});
