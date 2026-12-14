import { describe, expect, it } from 'vitest'
import { deliveryAddressSchema } from '../src/checkout/address.js'

const address = {
  fullName: 'Mika Santos',
  mobile: '0917 000 0000',
  street: '24 Acacia Street',
  barangay: 'Central',
  city: 'Quezon City',
  region: 'Metro Manila',
  postalCode: '1100',
}
describe('delivery address validation', () => {
  it.each(['0917 000 0000', '+63 917 000 0000', '639170000000'])(
    'accepts Philippine mobile %s',
    (mobile) => {
      expect(
        deliveryAddressSchema.safeParse({ ...address, mobile }).success,
      ).toBe(true)
    },
  )
  it.each([
    { mobile: '12345' },
    { postalCode: '110' },
    { barangay: '' },
    { street: 'line\nbreak' },
    { email: 'injected@example.test' },
  ])('rejects invalid input %j', (change) => {
    expect(
      deliveryAddressSchema.safeParse({ ...address, ...change }).success,
    ).toBe(false)
  })
})
