import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFirebaseAuthError,
  formatDisplayPhone,
  mapFirebaseAuthError,
  sanitizeIndianPhoneDigits,
  validateIndianMobile,
  validateOtpCode,
} from './phoneAuth.ts';

test('sanitizes and validates Indian (+91) mobile numbers accurately', () => {
  assert.equal(sanitizeIndianPhoneDigits('+91 98765-43210'), '9876543210');
  assert.equal(sanitizeIndianPhoneDigits('09876543210'), '9876543210');
  assert.equal(sanitizeIndianPhoneDigits('919876543210'), '9876543210');

  const valid = validateIndianMobile('98765 43210');
  assert.equal(valid.valid, true);
  assert.equal(valid.e164, '+919876543210');
  assert.equal(valid.formatted, '+91 98765 43210');

  const invalidPrefix = validateIndianMobile('5123456789');
  assert.equal(invalidPrefix.valid, false);
  assert.ok(invalidPrefix.error?.includes('6, 7, 8, or 9'));

  const tooShort = validateIndianMobile('98765');
  assert.equal(tooShort.valid, false);

  assert.equal(formatDisplayPhone('+919876543210'), '+91 98765 43210');
});

test('validates 6-digit OTP codes and classifies Firebase Console setup errors accurately', () => {
  assert.equal(validateOtpCode('123456').valid, true);
  assert.equal(validateOtpCode('12 34 56').clean, '123456');
  assert.equal(validateOtpCode('1234').valid, false);

  assert.ok(
    mapFirebaseAuthError({ code: 'auth/invalid-verification-code' }).includes('Incorrect OTP'),
  );
  const domainErr = classifyFirebaseAuthError({ code: 'auth/unauthorized-domain' });
  assert.equal(domainErr.category, 'unauthorized-domain');
  assert.ok(domainErr.message.includes('Authorized domains'));

  const regionErr = classifyFirebaseAuthError({
    code: 'auth/operation-not-allowed',
    message: 'Firebase: SMS unable to be sent until this region enabled by the app developer. (auth/operation-not-allowed).',
  });
  assert.equal(regionErr.category, 'sms-region-disabled');
  assert.ok(regionErr.message.includes('SMS region policy'));

  const billingErr = classifyFirebaseAuthError({ code: 'auth/billing-not-enabled' });
  assert.equal(billingErr.category, 'billing-required');
  assert.ok(billingErr.message.includes('Google (Gmail)'));

  const quotaErr = classifyFirebaseAuthError({ code: 'auth/quota-exceeded' });
  assert.equal(quotaErr.category, 'quota-exceeded');
  assert.ok(quotaErr.message.includes('10/day'));

  assert.ok(
    mapFirebaseAuthError({ code: 'auth/invalid-app-credential' }).includes('reCAPTCHA'),
  );
});
