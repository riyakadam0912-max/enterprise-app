import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';

@Injectable()
export class DocumentHasher {
  hash(document: Record<string, unknown>): string {
    const canonical = JSON.stringify(this.sort(document));
    return createHash('sha256').update(canonical).digest('hex');
  }

  private sort(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.sort(item));
    if (value && typeof value === 'object') {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((result, key) => {
          result[key] = this.sort((value as Record<string, unknown>)[key]);
          return result;
        }, {});
    }
    return value;
  }
}
