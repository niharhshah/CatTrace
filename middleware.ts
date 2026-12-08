import { NextResponse, type NextRequest } from 'next/server';
import {
  DEVICE_COOKIE_NAME,
  generateDeviceId,
  getDeviceCookieOptions,
  isValidDeviceId,
} from '@/lib/device';

export function middleware(req: NextRequest): NextResponse {
  const existing = req.cookies.get(DEVICE_COOKIE_NAME)?.value;
  if (isValidDeviceId(existing)) {
    const res = NextResponse.next();
    if (req.nextUrl.pathname === '/') {
      res.cookies.set(
        DEVICE_COOKIE_NAME,
        existing.trim().toLowerCase(),
        getDeviceCookieOptions()
      );
    }
    return res;
  }

  const deviceId = generateDeviceId();
  const requestHeaders = new Headers(req.headers);
  const existingCookieHeader = requestHeaders.get('cookie');
  const nextCookiePair = `${DEVICE_COOKIE_NAME}=${deviceId}`;
  requestHeaders.set(
    'cookie',
    existingCookieHeader
      ? `${existingCookieHeader}; ${nextCookiePair}`
      : nextCookiePair
  );

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });
  res.cookies.set(DEVICE_COOKIE_NAME, deviceId, getDeviceCookieOptions());
  return res;
}

export const config = {
  matcher: [
    '/',
    '/api/pets/:path*',
    '/api/logs/:path*',
    '/api/lab-reports/:path*',
  ],
};
