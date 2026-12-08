import type { NextRequest, NextResponse } from 'next/server';

export const DEVICE_COOKIE_NAME = 'cattrace_device_id';

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 400; // Browser max (~400 days)

export function isValidDeviceId(value: string | undefined): value is string {
  return typeof value === 'string' && UUID_V4_RE.test(value.trim());
}

export function generateDeviceId(): string {
  return crypto.randomUUID();
}

export function getDeviceCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: COOKIE_MAX_AGE_SECONDS,
  };
}

export function resolveDeviceId(req: NextRequest): {
  deviceId: string;
  isNew: boolean;
} {
  const existing = req.cookies.get(DEVICE_COOKIE_NAME)?.value;
  if (isValidDeviceId(existing)) {
    return { deviceId: existing.trim().toLowerCase(), isNew: false };
  }
  return { deviceId: generateDeviceId(), isNew: true };
}

export function attachDeviceCookie(
  res: NextResponse,
  deviceId: string
): NextResponse {
  res.cookies.set(DEVICE_COOKIE_NAME, deviceId, getDeviceCookieOptions());
  return res;
}
