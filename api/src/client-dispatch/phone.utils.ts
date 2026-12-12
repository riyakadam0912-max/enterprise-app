import { BadRequestException } from '@nestjs/common';

export function normalisePhone(value: string, defaultCountry = '91') {
  const raw = value.trim();
  const digits = raw.replace(/[^0-9+]/g, '');
  let normalized = digits;
  if (normalized.startsWith('+')) normalized = normalized.slice(1);
  else if (normalized.startsWith('00')) normalized = normalized.slice(2);
  else if (normalized.length === 10)
    normalized = `${defaultCountry}${normalized}`;
  if (!/^[1-9][0-9]{9,14}$/.test(normalized))
    throw new BadRequestException('Enter a valid client phone number');
  return `+${normalized}`;
}

export function whatsappUrl(phone: string, message: string) {
  return `https://wa.me/${phone.replace('+', '')}?text=${encodeURIComponent(message)}`;
}
