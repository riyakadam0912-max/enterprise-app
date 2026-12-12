import { DocumentHasher } from './document-hasher.service';

describe('DocumentHasher', () => {
  it('hashes equivalent canonical objects identically', () => {
    const hasher = new DocumentHasher();
    expect(hasher.hash({ b: 2, a: { d: 4, c: 3 } })).toBe(
      hasher.hash({ a: { c: 3, d: 4 }, b: 2 }),
    );
  });

  it('changes when a client-visible field changes', () => {
    const hasher = new DocumentHasher();
    expect(hasher.hash({ total: 10 })).not.toBe(hasher.hash({ total: 11 }));
  });
});
