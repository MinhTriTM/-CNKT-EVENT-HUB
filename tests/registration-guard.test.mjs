import assert from "node:assert/strict";
import test from "node:test";
import {
  DUPLICATE_MESSAGE,
  IP_LIMIT_PER_HOUR,
  MAX_BODY_BYTES,
  STUDENT_LIMIT_PER_HOUR,
  bodyTooLarge,
  bucketStart,
  clientIp,
  isOverLimit,
  retryAfterSeconds,
} from "../lib/registration-guard.ts";

test("20 POST/IP trong một cửa sổ: từ ngưỡng trở đi bị chặn", () => {
  let allowed = 0;
  for (let count = 1; count <= 20; count++) {
    if (!isOverLimit(count, IP_LIMIT_PER_HOUR)) allowed++;
  }
  assert.equal(allowed, IP_LIMIT_PER_HOUR);
  assert.equal(isOverLimit(IP_LIMIT_PER_HOUR + 1, IP_LIMIT_PER_HOUR), true);
});

test("giới hạn theo MSSV chặt hơn theo IP", () => {
  assert.ok(STUDENT_LIMIT_PER_HOUR < IP_LIMIT_PER_HOUR);
  assert.equal(isOverLimit(STUDENT_LIMIT_PER_HOUR, STUDENT_LIMIT_PER_HOUR), false);
  assert.equal(isOverLimit(STUDENT_LIMIT_PER_HOUR + 1, STUDENT_LIMIT_PER_HOUR), true);
});

test("trần kích thước nội dung theo khai báo và thực tế", () => {
  assert.equal(bodyTooLarge(String(MAX_BODY_BYTES + 1), 10), true);
  assert.equal(bodyTooLarge(null, MAX_BODY_BYTES + 1), true);
  assert.equal(bodyTooLarge(String(MAX_BODY_BYTES), MAX_BODY_BYTES), false);
  assert.equal(bodyTooLarge("khong-phai-so", 100), false);
});

test("địa chỉ khách ưu tiên cf-connecting-ip, không tin chuỗi forwarded dài", () => {
  const h = (map) => ({ get: (n) => map[n] ?? null });
  assert.equal(clientIp(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })), "203.0.113.7");
  assert.equal(clientIp(h({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })), "198.51.100.1");
  assert.equal(clientIp(h({})), "unknown");
});

test("cửa sổ cố định và Retry-After dương", () => {
  const now = bucketStart(1797200918775) + 1000;
  assert.equal(bucketStart(now + 60 * 60 * 1000), bucketStart(now) + 60 * 60 * 1000);
  assert.ok(retryAfterSeconds(now) > 0 && retryAfterSeconds(now) <= 3600);
});

test("thông báo trùng trung tính, không lộ trạng thái MSSV", () => {
  assert.doesNotMatch(DUPLICATE_MESSAGE, /đã đăng ký|MSSV này/i);
});
