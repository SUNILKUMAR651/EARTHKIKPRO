export interface IndianPhoneValidation {
  valid: boolean;
  digits: string;
  e164: string;
  formatted: string;
  error?: string;
}

export interface OtpValidation {
  valid: boolean;
  clean: string;
  error?: string;
}

/**
 * Strips non-digits and optional leading country code (+91, 91, or 0) from Indian mobile input.
 */
export function sanitizeIndianPhoneDigits(input: string): string {
  const digitsOnly = String(input || '').replace(/\D/g, '');
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return digitsOnly.slice(1);
  }
  return digitsOnly.slice(0, 10);
}

/**
 * Validates a 10-digit Indian mobile number (TRAI mobile series 6-9) and produces E.164 "+91XXXXXXXXXX".
 */
export function validateIndianMobile(input: string): IndianPhoneValidation {
  const digits = sanitizeIndianPhoneDigits(input);
  if (digits.length !== 10) {
    return {
      valid: false,
      digits,
      e164: '',
      formatted: digits,
      error: 'Please enter a valid 10-digit Indian mobile number.',
    };
  }
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      digits,
      e164: '',
      formatted: digits,
      error: 'Indian mobile numbers must start with 6, 7, 8, or 9.',
    };
  }
  return {
    valid: true,
    digits,
    e164: `+91${digits}`,
    formatted: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
  };
}

/**
 * Validates a 6-digit SMS OTP verification code.
 */
export function validateOtpCode(input: string): OtpValidation {
  const clean = String(input || '').replace(/\D/g, '').slice(0, 6);
  if (clean.length !== 6) {
    return {
      valid: false,
      clean,
      error: 'Please enter the complete 6-digit OTP code.',
    };
  }
  return { valid: true, clean };
}

/**
 * Formats an E.164 phone number (e.g. "+919876543210") for clean display.
 */
export function formatDisplayPhone(phone: string): string {
  const digits = sanitizeIndianPhoneDigits(phone);
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone;
}

export type FirebaseErrorCategory =
  | 'unauthorized-domain'
  | 'sms-region-disabled'
  | 'phone-provider-disabled'
  | 'billing-required'
  | 'quota-exceeded'
  | 'generic';

export interface FirebaseErrorDetails {
  category: FirebaseErrorCategory;
  message: string;
}

function extractErrorText(error: unknown): { code: string; message: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : String(error || '');
  return { code, message };
}

/**
 * Classifies Firebase Auth errors so the UI can show pinpoint setup actions (e.g. Copy Domain or fallback sign-in buttons).
 */
export function classifyFirebaseAuthError(error: unknown): FirebaseErrorDetails {
  const { code, message } = extractErrorText(error);
  const lowerMsg = message.toLowerCase();

  if (code === 'auth/unauthorized-domain' || lowerMsg.includes('unauthorized-domain')) {
    return {
      category: 'unauthorized-domain',
      message:
        'This domain is not yet authorized in your earthkikpro Firebase project. Add the domain below in Firebase Console → Authentication → Settings → Authorized domains.',
    };
  }

  if (
    lowerMsg.includes('region enabled') ||
    lowerMsg.includes('sms unable to be sent') ||
    (code === 'auth/operation-not-allowed' && lowerMsg.includes('sms'))
  ) {
    return {
      category: 'sms-region-disabled',
      message:
        'SMS OTP for India (+91) is currently blocked by your Firebase project’s SMS region policy. Enable India (+91) in Firebase Console → Authentication → Settings → SMS region policy, or sign in with Google (Gmail) / Email & Password.',
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      category: 'phone-provider-disabled',
      message:
        'This sign-in provider is not enabled yet in Firebase Console → Authentication → Sign-in method.',
    };
  }

  if (code === 'auth/quota-exceeded') {
    return {
      category: 'quota-exceeded',
      message:
        'Daily SMS OTP limit (10/day) has been reached on this Firebase project. Add a Blaze billing account in Firebase Console to raise the SMS limit, or sign in immediately with Google (Gmail) or Email & Password.',
    };
  }

  if (code === 'auth/billing-not-enabled') {
    return {
      category: 'billing-required',
      message:
        'Live SMS OTP for new mobile numbers requires a Firebase Blaze (pay-as-you-go) billing account on earthkikpro. Please sign in immediately with Google (Gmail) or Email & Password instead.',
    };
  }

  return {
    category: 'generic',
    message: mapFirebaseAuthError(error),
  };
}

/**
 * Converts Firebase Auth error codes into clear, actionable messages for users.
 */
export function mapFirebaseAuthError(error: unknown): string {
  const { code, message } = extractErrorText(error);
  const lowerMsg = message.toLowerCase();

  if (
    lowerMsg.includes('region enabled') ||
    lowerMsg.includes('sms unable to be sent') ||
    (code === 'auth/operation-not-allowed' && lowerMsg.includes('sms'))
  ) {
    return 'SMS OTP for India (+91) is not enabled in your Firebase project yet. Enable India (+91) in Firebase Console → Authentication → Settings → SMS region policy, or sign in with Google (Gmail) / Email & Password.';
  }

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing login.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in request was cancelled. Please try again.';
    case 'auth/unauthorized-domain':
      return 'This app domain is not yet authorized in Firebase Console (Authentication → Settings → Authorized domains).';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled yet in Firebase Console (Authentication → Sign-in method).';
    case 'auth/invalid-phone-number':
      return 'Invalid mobile number format. Enter a valid 10-digit Indian mobile number.';
    case 'auth/missing-phone-number':
      return 'Please enter your 10-digit Indian mobile number.';
    case 'auth/invalid-verification-code':
      return 'Incorrect OTP code. Please check the SMS and try again.';
    case 'auth/code-expired':
      return 'This OTP has expired. Click Resend OTP to receive a fresh code.';
    case 'auth/quota-exceeded':
      return 'Daily SMS OTP quota reached. Please sign in with Google (Gmail) or Email & Password instead.';
    case 'auth/too-many-requests':
      return 'Too many attempts from this device. Please wait a few minutes before retrying.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
    case 'auth/missing-app-credential':
      return 'Security verification (reCAPTCHA) failed. Please refresh the page and retry, or sign in with Google (Gmail).';
    case 'auth/billing-not-enabled':
      return 'Live SMS OTP requires Firebase Blaze billing. Please sign in with Google (Gmail) or Email & Password instead.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Firebase. Check your internet connection and retry.';
    default:
      if (message.includes('confirmationResult')) {
        return 'Please request a new OTP first before verifying.';
      }
      return message || 'Authentication failed. Please try again.';
  }
}
