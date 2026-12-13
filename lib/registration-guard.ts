// SEC-2026-12-14-375: chốt chặn lạm dụng đăng ký công khai.
// Logic thuần để test hồi quy không cần D1/Worker.
export const MAX_BODY_BYTES = 8192;
export const IP_LIMIT_PER_HOUR = 5;
export const STUDENT_LIMIT_PER_HOUR = 3;
export const RATE_WINDOW_MS = 60 * 60 * 1000;
// Thông báo trùng trung tính: không xác nhận MSSV đã đăng ký hay chưa.
export const DUPLICATE_MESSAGE =
  "Không thể hoàn tất đăng ký với thông tin này. Liên hệ BTC nếu cần hỗ trợ.";

export function bucketStart(nowMs: number): number {
  return Math.floor(nowMs / RATE_WINDOW_MS) * RATE_WINDOW_MS;
}

export function retryAfterSeconds(nowMs: number): number {
  return Math.max(1, Math.ceil((bucketStart(nowMs) + RATE_WINDOW_MS - nowMs) / 1000));
}

export function isOverLimit(count: number, limit: number): boolean {
  return count > limit;
}

export function bodyTooLarge(contentLength: string | null, byteLength: number): boolean {
  const declared = contentLength === null ? NaN : Number(contentLength);
  return (Number.isFinite(declared) && declared > MAX_BODY_BYTES) || byteLength > MAX_BODY_BYTES;
}

type HeaderReader = { get(name: string): string | null };

export function clientIp(headers: HeaderReader): string {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}
